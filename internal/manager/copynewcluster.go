// SPDX-License-Identifier: AGPL-3.0-only

package manager

import (
	"context"
	"fmt"

	"github.com/MagicalWig34653/db-cluster-manager/internal/api"
	"github.com/MagicalWig34653/db-cluster-manager/internal/authz"
	"github.com/MagicalWig34653/db-cluster-manager/internal/dbbackup"
	"github.com/MagicalWig34653/db-cluster-manager/internal/galera"
	"github.com/MagicalWig34653/db-cluster-manager/internal/runner"
)

// Restore of a backup copy into a NEW cluster (ADR 0009 full restore,
// ADR 0021 copies). The person first requests the read-only proposal
// (ProposeCopyRestore), then requests the restore with the proposal's
// digest and the shape of the new cluster. The proposal is computed again
// (the copy is verified deeply again) and must have the same digest; the
// operation (dbbackup.ClusterRestorePlan: the cluster-creation plan with
// the restore job before n1's first start) then waits for the approval of
// its own definition digest, as every restore does. The new cluster gets a
// new identity and its own network; the source cluster is not touched, and
// nothing is routed to the new cluster.

// RestoreCopyIntoNewCluster implements api.BackupTransfers.
func (b *Backups) RestoreCopyIntoNewCluster(ctx context.Context, actor authz.Subject, copyID string, in api.CopyRestoreInput) (api.CopyRestoreStarted, error) {
	s, err := b.restoreCopyIntoNewCluster(ctx, actor, copyID, in)
	return s, MapCommandError(err)
}

func (b *Backups) restoreCopyIntoNewCluster(ctx context.Context, actor authz.Subject, copyID string, in api.CopyRestoreInput) (api.CopyRestoreStarted, error) {
	l, err := b.Ops.leadership()
	if err != nil {
		return api.CopyRestoreStarted{}, err
	}
	nc := in.Cluster
	cp, p, dst, err := b.copyProposal(ctx, actor, copyID, api.RestoreProposalInput{TargetSwarm: nc.Swarm, TargetCluster: nc.Name})
	if err != nil {
		return api.CopyRestoreStarted{}, err
	}
	if err := b.Ops.authorize(actor, authz.ActionCreate, authz.Resource{Type: authz.ResourceCluster, Scope: authz.SwarmScope(nc.Swarm)}); err != nil {
		return api.CopyRestoreStarted{}, err
	}
	now := b.now()
	approval, err := p.Approve(in.Digest, actor.ID, now)
	if err != nil {
		return api.CopyRestoreStarted{}, fmt.Errorf("%w: the digest is not the one of the current restore proposal; request a new proposal", ErrConflict)
	}
	st, err := b.Ops.settings()
	if err != nil {
		return api.CopyRestoreStarted{}, err
	}
	bs := st.Backup
	backendSecret := bs.TargetSecrets[cp.Target]
	if bs.JobImage == "" || bs.KeySecret == "" || backendSecret == "" {
		return api.CopyRestoreStarted{}, fmt.Errorf("%w: backup jobImage, keySecret and targetSecrets[%q] required", ErrSettingsIncomplete, cp.Target)
	}
	_, m, err := dbbackup.VerifyTransfer(ctx, dst, cp.Objects[0], b.Keys, false)
	if err != nil {
		return api.CopyRestoreStarted{}, fmt.Errorf("%w: %v", ErrConflict, err)
	}
	if err := b.checkOrigin(m); err != nil {
		return api.CopyRestoreStarted{}, err
	}
	hosts, err := b.Ops.enrolledHosts(nc.Swarm)
	if err != nil {
		return api.CopyRestoreStarted{}, err
	}
	svcHost, err := b.Ops.serviceHostFor(nc.Swarm)
	if err != nil {
		return api.CopyRestoreStarted{}, err
	}
	clusterID, opID := newID("clu"), newID("op")
	toks := map[string]string{}
	for i := range nc.Size {
		toks[fmt.Sprintf("n%d", i+1)] = newID("tok")
	}
	req, err := dbbackup.TransferRestoreRequest(p, approval, m, dbbackup.ClusterRestoreRequest{
		OpID:   opID,
		Source: dbbackup.RestoreSource{BackendSecret: backendSecret, KeySecret: bs.KeySecret},
		Target: galera.Topology{
			Cluster: galera.Cluster{InstallationID: st.InstallationID, ClusterID: clusterID, Name: nc.Name, Image: nc.Image,
				Network: nc.Network, RootPasswordSecret: nc.RootPasswordSecret, GcacheSize: nc.GcacheSize, Binlog: nc.Binlog,
				Accounts: st.Accounts},
			Size: nc.Size, Resources: nc.Resources,
		},
		Hosts: hosts, Placement: nc.Placement,
		Bindings: runner.GaleraBindings{InstallationID: st.InstallationID, VolumeBase: st.VolumeBase, TokenIDs: toks,
			StepTimeout: b.Ops.StepTimeout, MaxRetries: b.Ops.MaxRetries, ServiceHost: svcHost},
		JobImage: bs.JobImage, Job: bs.job(),
	})
	if err != nil {
		return api.CopyRestoreStarted{}, err
	}
	// The proposal approval binds the request to the reviewed copy and
	// target; the operation's own approval binds its definition.
	req.ApprovalID = newID("apr")
	inv, err := productionInventory(b.store())
	if err != nil {
		return api.CopyRestoreStarted{}, err
	}
	res, err := dbbackup.ClusterRestorePlan(req, inv)
	if err != nil {
		return api.CopyRestoreStarted{}, err
	}
	op, plan := res.Operation, res.Plan
	refs := clusterRefs(plan.Cluster)
	refs.Secrets = append(refs.Secrets, backendSecret, bs.KeySecret)
	if err := b.Ops.allowReferenced(&op, nc.Swarm, st.InstallationID, append(nodeHosts(plan.Nodes), svcHost), refs); err != nil {
		return api.CopyRestoreStarted{}, err
	}
	digest, err := DefinitionDigest(op)
	if err != nil {
		return api.CopyRestoreStarted{}, err
	}
	cluster := ClusterRecord{
		ID: clusterID, Swarm: nc.Swarm, Name: nc.Name, Engine: "mariadb-galera", Spec: plan.Cluster, Size: nc.Size,
		Resources: nc.Resources, Placement: nc.Placement, Nodes: plan.Nodes, LastKnownSize: nc.Size,
		AutoReplace: nc.AutoReplace, CreatedBy: actor.ID, CreatedAt: now, CreateOp: opID,
	}
	rec := OperationRecord{ID: opID, Kind: op.Kind, Swarm: nc.Swarm, Cluster: clusterID, RequestedBy: actor.ID, RequestedAt: now,
		Definition: op, Nodes: plan.Nodes, Backend: cp.Target, ApprovalID: req.ApprovalID, ApprovalDigest: digest,
		// The operation pauses for its approval and continues through a
		// resume (or a new leader); saveGaleraSuccess then records the
		// nodes' service IDs with the completion, whichever path ends it.
		GaleraPlan: &plan}
	if err := b.Ops.commit(rec, &cluster); err != nil {
		return api.CopyRestoreStarted{}, err
	}
	msg := fmt.Sprintf("%s requested the restore of copy %s (backup %s of cluster %s) into new cluster %s (%d nodes) of Swarm %s, operation %s (waits for approval)",
		actor.ID, cp.ID, cp.Backup, cp.Cluster, nc.Name, nc.Size, nc.Swarm, opID)
	b.Ops.Svc.recordEvent(nc.Swarm, clusterID, api.SeverityWarning, msg)
	if cp.Swarm != nc.Swarm || cp.Cluster != clusterID {
		b.Ops.Svc.recordEvent(cp.Swarm, cp.Cluster, api.SeverityWarning, msg)
	}
	b.Ops.start(l, op, nil)
	return api.CopyRestoreStarted{ID: opID, Kind: op.Kind, Cluster: clusterID, Approval: api.OperationApproval{Digest: digest}}, nil
}

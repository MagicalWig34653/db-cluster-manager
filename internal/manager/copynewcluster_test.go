// SPDX-License-Identifier: AGPL-3.0-only

package manager

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/agent"
	"github.com/MagicalWig34653/db-cluster-manager/internal/api"
	"github.com/MagicalWig34653/db-cluster-manager/internal/backup"
	"github.com/MagicalWig34653/db-cluster-manager/internal/dbbackup"
	"github.com/MagicalWig34653/db-cluster-manager/internal/runner"
)

// TestRestoreCopyIntoNewCluster: the approved restore proposal of a
// verified copy becomes a cluster-restore operation for a NEW cluster (new
// ID, the proposal's name and Swarm) whose restore job reads the copy
// through the target's own Swarm secret. The request is bound to the
// proposal digest, the operation waits for the approval of its own
// definition, and the source cluster stays untouched (STATUS: "restore of
// a copy into a new cluster" ended at the proposal).
func TestRestoreCopyIntoNewCluster(t *testing.T) {
	env, dr, _ := copyEnv(t)
	ctx := context.Background()
	obj := env.completedBackupWithData(t, "b1", env.clock.Now().Add(-time.Hour))
	cp, err := env.b.StartBackupCopy(ctx, adminSubject, "clu-1", api.BackupCopyInput{Backup: "b1", Target: "dr"})
	if err != nil {
		t.Fatal(err)
	}
	waitCopy(t, env, cp.ID, CopySucceeded)
	p, err := env.b.ProposeCopyRestore(ctx, adminSubject, cp.ID, api.RestoreProposalInput{TargetSwarm: "sw1", TargetCluster: "restored"})
	if err != nil {
		t.Fatal(err)
	}
	newCluster := api.CreateClusterRequest(createReq())
	newCluster.Swarm, newCluster.Name, newCluster.Network, newCluster.RootPasswordSecret = "sw1", "restored", "dbcm-restored-galera", "dbcm-restored-root-pw"
	in := api.CopyRestoreInput{Digest: p.Digest, Cluster: newCluster}
	countOps := func() int { ops, _ := List[OperationRecord](env.svc.Store(), CollOperations); return len(ops) }
	before := countOps()

	if _, err := env.b.RestoreCopyIntoNewCluster(ctx, nobody, cp.ID, in); !errors.Is(err, api.ErrForbidden) {
		t.Fatalf("unauthorized: %v", err)
	}
	// Without the target's Swarm secret the job could not read the copy.
	if _, err := env.b.RestoreCopyIntoNewCluster(ctx, adminSubject, cp.ID, in); !errors.Is(err, api.ErrSettingsIncomplete) || !strings.Contains(err.Error(), "targetSecrets") {
		t.Fatalf("without target secret: %v", err)
	}
	if _, _, err := Update(env.svc.Store(), CollSettings, SettingsKey, func(s Settings, _ bool) (Settings, error) {
		s.Backup.TargetSecrets = map[string]string{"dr": "dbcm-backend-dr"}
		return s, nil
	}); err != nil {
		t.Fatal(err)
	}
	for name, bad := range map[string]func(*api.CopyRestoreInput){
		"no digest":            func(i *api.CopyRestoreInput) { i.Digest = "" },
		"other digest":         func(i *api.CopyRestoreInput) { i.Digest = "sha256:" + strings.Repeat("0", 64) },
		"other name":           func(i *api.CopyRestoreInput) { i.Cluster.Name = "other" }, // not the proposal's target
		"production network":   func(i *api.CopyRestoreInput) { i.Cluster.Network = "dbcm-shop-galera" },
		"existing name":        func(i *api.CopyRestoreInput) { i.Cluster.Name = "shop" },
		"unknown target swarm": func(i *api.CopyRestoreInput) { i.Cluster.Swarm = "ghost" },
	} {
		req := in
		bad(&req)
		if _, err := env.b.RestoreCopyIntoNewCluster(ctx, adminSubject, cp.ID, req); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	if _, err := env.b.RestoreCopyIntoNewCluster(ctx, adminSubject, "cp-nope", in); !errors.Is(err, api.ErrNotFound) {
		t.Fatalf("unknown copy: %v", err)
	}
	if n := countOps(); n != before {
		t.Fatalf("refused requests left %d operations", n-before)
	}

	res, err := env.b.RestoreCopyIntoNewCluster(ctx, adminSubject, cp.ID, in)
	if err != nil {
		t.Fatal(err)
	}
	if res.Kind != dbbackup.OpRestoreCluster || res.Cluster == "" || res.Cluster == "clu-1" || len(res.Approval.Digest) != 64 {
		t.Fatalf("started %+v", res)
	}
	rec := opRecord(t, env.svc, res.ID)
	if rec.Backend != "dr" || rec.Cluster != res.Cluster || rec.Swarm != "sw1" || rec.ApprovalID == "" {
		t.Fatalf("operation %+v", rec)
	}
	if d, _ := DefinitionDigest(rec.Definition); d != res.Approval.Digest || rec.ApprovalDigest != d {
		t.Fatal("digest does not cover the definition")
	}
	var run agent.RunRestoreArgs
	for _, st := range rec.Definition.Steps {
		if st.Command == agent.KindRunRestore {
			if err := json.Unmarshal(st.Args, &run); err != nil {
				t.Fatal(err)
			}
		}
	}
	if run.BackendSecret != "dbcm-backend-dr" || run.KeySecret != testBackupSettings.KeySecret || run.Object != obj ||
		run.SourceClusterID != "clu-1" || run.Expected.ClusterID != res.Cluster || run.ApprovalID != rec.ApprovalID {
		t.Fatalf("restore job %+v", run)
	}
	cr, ok, _ := Get[ClusterRecord](env.svc.Store(), CollClusters, res.Cluster)
	if !ok || cr.Value.Name != "restored" || cr.Value.Spec.ClusterID != res.Cluster || cr.Value.CreateOp != res.ID ||
		cr.Value.Spec.Network != "dbcm-restored-galera" || len(cr.Value.Nodes) != newCluster.Size {
		t.Fatalf("new cluster record %+v", cr.Value)
	}
	src, _, _ := Get[ClusterRecord](env.svc.Store(), CollClusters, "clu-1")
	if src.Value.Name != "shop" || src.Value.DeleteOp != "" || src.Value.Spec.Network != "dbcm-shop-galera" {
		t.Fatal("the source cluster was changed")
	}
	// Nothing runs on a host before a person approves the definition.
	time.Sleep(50 * time.Millisecond)
	if cmds := env.commandsFor(res.ID); slices.ContainsFunc(cmds, func(c agent.Command) bool { return c.Kind == agent.KindRunRestore || c.Kind == agent.KindCreateService }) {
		t.Fatalf("commands before the approval: %v", cmds)
	}
	if v := rec.View; v != nil && v.Status == runner.StatusSucceeded {
		t.Fatal("operation finished without approval")
	}
	// The same proposal cannot be used twice: the name is taken now.
	if _, err := env.b.RestoreCopyIntoNewCluster(ctx, adminSubject, cp.ID, in); err == nil {
		t.Fatal("second restore under the same name accepted")
	}

	// Approved, the operation runs to the end: the restore gate reads the
	// job status from the copy's target, then the nodes are created.
	rc := env.svc.cfg.Checker.(*RoutingChecker)
	rc.Backup = &dbbackup.Checker{Backend: env.be}
	rc.Targets = map[string]backup.Backend{"dr": dr}
	st, _ := json.Marshal(dbbackup.JobStatus{Job: run.JobName, BackupID: "b1", Succeeded: true, StreamVerified: true})
	if err := dr.Put(ctx, dbbackup.StatusName(run.JobName), bytes.NewReader(st)); err != nil {
		t.Fatal(err)
	}
	if _, err := env.ops.Approve(adminSubject, res.ID, res.Approval.Digest); err != nil {
		t.Fatal(err)
	}
	done := waitOpStatus(t, env.svc, res.ID, runner.StatusSucceeded)
	var order []agent.Kind
	for _, c := range env.commandsFor(res.ID) {
		if c.Kind == agent.KindRunRestore || c.Kind == agent.KindCreateService {
			order = append(order, c.Kind)
		}
	}
	if len(order) != 1+newCluster.Size || order[0] != agent.KindRunRestore {
		t.Fatalf("commands %v (status %s)", order, done.View.Status)
	}
	waitFor(t, "service IDs recorded", func() bool {
		cr, _, _ = Get[ClusterRecord](env.svc.Store(), CollClusters, res.Cluster)
		return len(cr.Value.ServiceID) == newCluster.Size
	})
}

// SPDX-License-Identifier: AGPL-3.0-only

package manager

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/agent"
	"github.com/MagicalWig34653/db-cluster-manager/internal/api"
	"github.com/MagicalWig34653/db-cluster-manager/internal/galera"
	"github.com/MagicalWig34653/db-cluster-manager/internal/manager/swarm"
	"github.com/MagicalWig34653/db-cluster-manager/internal/runner"
	"github.com/MagicalWig34653/db-cluster-manager/internal/service"
)

// Fakes only: fake agents, a fake Swarm connector and an in-process store.

func TestServiceHoldGate(t *testing.T) {
	_, svcs, _ := serviceFixture(t)
	conn := &svcConn{}
	now := time.Date(2026, 12, 3, 12, 0, 0, 0, time.UTC)
	rc := &RoutingChecker{Store: svcs.Ops.Svc.Store(), Now: func() time.Time { return now },
		Ops: &Operations{Svc: svcs.Ops.Svc, Swarms: &Swarms{Dial: func(string) (swarm.Connector, error) { return conn, nil }}}}
	if _, err := Put(rc.Store, CollServices, "svc-x", ServiceRecord{ID: "svc-x", Swarm: "sw1", Name: "web", Type: "container",
		Spec: json.RawMessage(`{"image":"nginx:1.27.2","replicas":2}`)}, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := Put(rc.Store, CollSwarms, "sw1", SwarmRecord{ID: "sw1", DockerHost: "unix:///fake"}, nil); err != nil {
		t.Fatal(err)
	}
	hold := runner.Condition{Kind: runner.CondServiceHealthyFor, Target: "svc-x", Seconds: 60}
	check := func(op string) (bool, string, error) {
		return rc.Check(context.Background(), op, runner.Step{ID: "02-hold-canary-web"}, hold)
	}

	// The canary is still starting: wait, no failure.
	conn.set(tasks("svc-x", 2, 3, ""))
	if ok, why, err := check("op1"); ok || err != nil || !strings.Contains(why, "2 of 3 instances run") {
		t.Fatalf("starting: %v %q %v", ok, why, err)
	}
	// Healthy, but not yet for the whole hold.
	conn.set(tasks("svc-x", 3, 3, ""))
	if ok, why, err := check("op1"); ok || err != nil || !strings.Contains(why, "0s of 60s") {
		t.Fatalf("hold start: %v %q %v", ok, why, err)
	}
	now = now.Add(59 * time.Second)
	if ok, why, err := check("op1"); ok || err != nil || !strings.Contains(why, "59s of 60s") {
		t.Fatalf("hold 59s: %v %q %v", ok, why, err)
	}
	now = now.Add(time.Second)
	if ok, why, err := check("op1"); !ok || err != nil {
		t.Fatalf("hold done: %v %q %v", ok, why, err)
	}

	// A task that stops during the hold fails the gate.
	if ok, _, err := check("op2"); ok || err != nil {
		t.Fatalf("op2 start: %v %v", ok, err)
	}
	conn.set(tasks("svc-x", 2, 3, ""))
	if ok, why, err := check("op2"); ok || !errors.Is(err, runner.ErrConditionFatal) || !strings.Contains(why, "during the hold") {
		t.Fatalf("interrupted hold: %v %q %v", ok, why, err)
	}
}

func TestServiceUpdateWithCanary(t *testing.T) {
	l, svcs, agents, conn := updateFixture(t)
	ctx := context.Background()
	ctl := &Control{Ops: svcs.Ops, Swarms: &Swarms{}}
	in := containerInput(t, func(c *service.ContainerSpec) { c.Volumes, c.Replicas = nil, 2; c.Placement.HostID = "" })
	started, err := svcs.CreateService(ctx, adminSubject, in)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ctl.ApproveOperation(ctx, adminSubject, started.Operation.ID, started.Approval.Digest); err != nil {
		t.Fatal(err)
	}
	waitOpStatus(t, l, started.Operation.ID, runner.StatusSucceeded)
	id := started.Service
	conn.set(tasks(id, 2, 2, "completed"))

	next := containerInput(t, func(c *service.ContainerSpec) {
		c.Volumes, c.Replicas, c.Image = nil, 2, "nginx:1.27.3"
		c.Placement.HostID = ""
	})
	upd := api.ServiceUpdateInput{Spec: next.Spec, Strategy: api.ServiceUpdateStrategy{}}
	upd.Strategy.Canary = &struct {
		Replicas    int `json:"replicas"`
		HoldSeconds int `json:"holdSeconds,omitempty"`
	}{Replicas: 1}
	pv, err := svcs.PreviewServiceUpdate(ctx, adminSubject, id, upd)
	if err != nil || !pv.Executable || len(pv.Blockers) != 0 || len(pv.AgentSteps) != 6 {
		t.Fatalf("preview %+v %v", pv, err)
	}
	if !slices.Contains(pv.AgentSteps[1].Preconditions, runner.CondServiceHealthyFor+" "+id) {
		t.Fatalf("hold gate %+v", pv.AgentSteps[1])
	}
	u, err := svcs.UpdateService(ctx, adminSubject, id, upd)
	if err != nil {
		t.Fatal(err)
	}
	waitOpStatus(t, l, u.Operation.ID, runner.StatusPaused)
	n := len(agents.commands())
	if _, err := ctl.ApproveOperation(ctx, adminSubject, u.Operation.ID, u.Approval.Digest); err != nil {
		t.Fatal(err)
	}
	waitOpStatus(t, l, u.Operation.ID, runner.StatusSucceeded)
	var kinds []agent.Kind
	var canary agent.ServiceSpec
	var removed agent.RemoveClusterServiceArgs
	for _, c := range agents.commands()[n:] {
		kinds = append(kinds, c.Cmd.Kind)
		switch c.Cmd.Kind {
		case agent.KindCreateService:
			_ = json.Unmarshal(c.Cmd.Args, &canary)
		case agent.KindRemoveClusterService:
			_ = json.Unmarshal(c.Cmd.Args, &removed)
		}
	}
	if !slices.Equal(kinds, []agent.Kind{agent.KindCreateService, agent.KindRemoveClusterService, agent.KindUpdateService, agent.KindAwaitService}) {
		t.Fatalf("commands %v", kinds)
	}
	if canary.Name != "dbcm-svc-web-canary" || canary.Image != "nginx:1.27.3" || canary.Replicas != 1 || canary.Labels[agent.LabelCluster] != id ||
		removed.ServiceName != canary.Name || removed.ClusterID != id {
		t.Fatalf("canary %+v removed %+v", canary, removed)
	}
	waitFor(t, "spec recorded", func() bool {
		rec, _, _ := Get[ServiceRecord](l.Store(), CollServices, id)
		return rec.Value.UpdateOp == "" && strings.Contains(string(rec.Value.Spec), "1.27.3")
	})
}

func galeraServiceFixture(t *testing.T) (*Service, *Services, *fakeAgents) {
	t.Helper()
	agents := newFakeAgents()
	c := newClusterWith(t, 1, func(_ string, cfg *Config) { cfg.Agents = agents },
		func(_ string, s *Service) { s.cfg.Checker = operationChecker{s} })
	l := c.leader()
	return l, &Services{Ops: seedOperationCluster(t, l, 3)}, agents
}

func galeraUpdate(t *testing.T, svcs *Services, f func(*service.GaleraSpec)) api.ServiceUpdateInput {
	t.Helper()
	info, err := svcs.Service(context.Background(), "clu-ops")
	if err != nil {
		t.Fatal(err)
	}
	s, err := service.DecodeGaleraSpec(info.Spec)
	if err != nil {
		t.Fatal(err)
	}
	f(&s)
	raw, err := json.Marshal(s)
	if err != nil {
		t.Fatal(err)
	}
	return api.ServiceUpdateInput{Spec: raw}
}

func TestGaleraServiceUpdateAndResizeRunTheClusterOperations(t *testing.T) {
	l, svcs, agents := galeraServiceFixture(t)
	ctx := context.Background()
	ctl := &Control{Ops: svcs.Ops, Swarms: &Swarms{}}

	grow := galeraUpdate(t, svcs, func(s *service.GaleraSpec) { s.Size = 4 })
	if _, err := svcs.UpdateService(ctx, nobody, "clu-ops", grow); !errors.Is(err, api.ErrForbidden) {
		t.Fatalf("unauthorized resize: %v", err)
	}
	withStrategy := grow
	withStrategy.Strategy.Order = "start-first"
	if _, err := svcs.UpdateService(ctx, adminSubject, "clu-ops", withStrategy); !errors.Is(err, api.ErrInvalidInput) {
		t.Fatalf("generic strategy on galera: %v", err)
	}
	if _, err := svcs.UpdateService(ctx, adminSubject, "clu-ops", api.ServiceUpdateInput{Rollback: true}); !errors.Is(err, api.ErrConflict) {
		t.Fatalf("galera rollback: %v", err)
	}
	if _, err := svcs.UpdateService(ctx, adminSubject, "clu-ops", galeraUpdate(t, svcs, func(s *service.GaleraSpec) { s.Size = 5 })); !errors.Is(err, api.ErrConflict) {
		t.Fatalf("two nodes at once: %v", err)
	}

	// Resize: the preview persists nothing; the update is the cluster's
	// scale-out operation, waiting for its digest-bound approval.
	pv, err := svcs.PreviewServiceUpdate(ctx, adminSubject, "clu-ops", grow)
	if err != nil || pv.Kind != string(galera.PlanScaleOut) || pv.Type != service.TypeGalera || !pv.ProvisionalIDs || len(pv.AgentSteps) == 0 || !pv.RequiresApproval {
		t.Fatalf("preview %+v %v", pv, err)
	}
	if ops, _ := List[OperationRecord](l.Store(), CollOperations); len(ops) != 0 {
		t.Fatalf("preview persisted %d operations", len(ops))
	}
	u, err := svcs.UpdateService(ctx, adminSubject, "clu-ops", grow)
	if err != nil {
		t.Fatal(err)
	}
	if u.Service != "clu-ops" || u.Operation.Kind != "galera/"+string(galera.PlanScaleOut) || len(u.Approval.Digest) != 64 || u.Plan.Kind != string(galera.PlanScaleOut) {
		t.Fatalf("started %+v", u)
	}
	waitOpStatus(t, l, u.Operation.ID, runner.StatusPaused)
	if len(agents.commands()) != 0 {
		t.Fatal("agent command before approval")
	}
	if _, err := svcs.UpdateService(ctx, adminSubject, "clu-ops", grow); !errors.Is(err, api.ErrBusy) {
		t.Fatalf("second update while the first waits: %v", err)
	}
	if _, err := ctl.ApproveOperation(ctx, adminSubject, u.Operation.ID, u.Approval.Digest); err != nil {
		t.Fatal(err)
	}
	waitOpStatus(t, l, u.Operation.ID, runner.StatusSucceeded)
	info, err := svcs.Service(ctx, "clu-ops")
	if err != nil {
		t.Fatal(err)
	}
	if s, _ := service.DecodeGaleraSpec(info.Spec); s.Size != 4 {
		t.Fatalf("size after resize %+v", s)
	}

	// An upgrade right after the resize is refused until every node of the
	// new size is observed Synced.
	image := "mariadb:11.4.14@sha256:" + strings.Repeat("b", 64)
	upgrade := galeraUpdate(t, svcs, func(s *service.GaleraSpec) { s.Image = image })
	if _, err := svcs.UpdateService(ctx, adminSubject, "clu-ops", upgrade); !errors.Is(err, api.ErrRequiresGuidedRecovery) {
		t.Fatalf("upgrade on stale evidence: %v", err)
	}
	if _, _, err := Update(l.Store(), CollClusters, "clu-ops", func(c ClusterRecord, _ bool) (ClusterRecord, error) {
		for _, n := range c.Nodes {
			c.Health[n.Slot] = NodeObservation{ObservedAt: l.cfg.Now(), Health: galera.NodeHealth{State: galera.HealthHealthy, ClusterStatus: "Primary",
				LocalState: "Synced", ClusterSize: len(c.Nodes), Ready: true, Connected: true, StateUUID: "history"}}
		}
		return c, nil
	}); err != nil {
		t.Fatal(err)
	}

	// Update: a same-series image change is the minor upgrade.
	up, err := svcs.UpdateService(ctx, adminSubject, "clu-ops", upgrade)
	if err != nil {
		t.Fatal(err)
	}
	if up.Operation.Kind != "galera/"+string(galera.PlanMinorUpgrade) {
		t.Fatalf("upgrade %+v", up)
	}
	if _, err := ctl.ApproveOperation(ctx, adminSubject, up.Operation.ID, up.Approval.Digest); err != nil {
		t.Fatal(err)
	}
	waitOpStatus(t, l, up.Operation.ID, runner.StatusSucceeded)
	cr, _, err := Get[ClusterRecord](l.Store(), CollClusters, "clu-ops", Consistent())
	if err != nil || cr.Value.Spec.Image != image || cr.Value.Size != 4 {
		t.Fatalf("cluster after upgrade %+v %v", cr.Value, err)
	}
	// A major upgrade stays refused.
	if _, err := svcs.UpdateService(ctx, adminSubject, "clu-ops", galeraUpdate(t, svcs, func(s *service.GaleraSpec) {
		s.Image = "mariadb:12.0.1@sha256:" + strings.Repeat("c", 64)
	})); !errors.Is(err, api.ErrMajorUpgradeApproval) {
		t.Fatalf("major upgrade: %v", err)
	}
}

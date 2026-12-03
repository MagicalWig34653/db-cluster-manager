// SPDX-License-Identifier: AGPL-3.0-only

package runner

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/MagicalWig34653/db-cluster-manager/internal/agent"
	"github.com/MagicalWig34653/db-cluster-manager/internal/fencing"
	"github.com/MagicalWig34653/db-cluster-manager/internal/service"
)

// Real planner, conversion and executor for a canary update; Docker is an
// in-memory fake and the gates are judged by the manager (not here).
func TestServiceCanaryUpdateRunsAgainstExecutor(t *testing.T) {
	root := t.TempDir()
	volumeBase := filepath.Join(root, "volumes")
	if err := os.Mkdir(volumeBase, 0700); err != nil {
		t.Fatal(err)
	}
	d := &memDocker{objects: map[string]agent.Object{}, specs: map[string]agent.ServiceSpec{}}
	guard, err := fencing.NewGuard(fencing.NewFilePersister(filepath.Join(root, "term")))
	if err != nil {
		t.Fatal(err)
	}
	e, err := agent.NewExecutor(agent.Config{InstallationID: "inst", StatePath: filepath.Join(root, "state.json"), VolumeBase: volumeBase, Guard: guard, Docker: d})
	if err != nil {
		t.Fatal(err)
	}
	spec := func(image string) json.RawMessage {
		raw, err := json.Marshal(service.ContainerSpec{Image: image, Replicas: 2, Ports: []service.Port{{Target: 80, Published: 8080}}})
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	ctx := service.Context{InstallationID: "inst", ServiceID: "svc", Name: "web"}
	run := func(p service.Plan, opID string, after func(Step)) {
		t.Helper()
		op, err := FromServicePlan(p, ServiceBindings{OpID: opID, InstallationID: "inst", VolumeBase: volumeBase, ServiceHost: "h1"})
		if err != nil {
			t.Fatal(err)
		}
		for _, s := range op.Steps {
			if s.Command != "" {
				res, err := e.Handle(context.Background(), agent.Command{Term: 1, OpID: opID, StepID: s.ID, Kind: s.Command, Args: s.Args})
				if err != nil || res.Status != agent.StatusSucceeded {
					t.Fatalf("%s: %+v %v", s.ID, res, err)
				}
			}
			if after != nil {
				after(s)
			}
		}
	}
	created, err := service.Container{}.Plan(service.PlanInput{Context: ctx, Spec: spec("nginx:1.27.2")})
	if err != nil {
		t.Fatal(err)
	}
	run(created, "create", nil)

	p, err := service.UpdatePlan(service.Container{}, service.UpdateInput{Context: ctx, Current: spec("nginx:1.27.2"), Spec: spec("nginx:1.27.3"),
		Strategy: service.UpdateStrategy{Canary: &service.Canary{Replicas: 1, HoldSeconds: 30}}})
	if err != nil {
		t.Fatal(err)
	}
	byName := func() map[string]agent.ServiceSpec {
		out := map[string]agent.ServiceSpec{}
		for id, o := range d.objects {
			if o.Kind == agent.KindService {
				out[o.Name] = d.specs[id]
			}
		}
		return out
	}
	sawCanary := false
	run(p, "update", func(s Step) {
		svcs := byName()
		switch s.Command {
		case "":
			// The hold gate: the canary runs beside the untouched service.
			if s.Preconditions[len(s.Preconditions)-1].Kind != CondServiceHealthyFor {
				return
			}
			c, ok := svcs["dbcm-svc-web-canary"]
			if !ok || c.Image != "nginx:1.27.3" || c.Replicas != 1 || len(c.Ports) != 0 || c.Labels[agent.LabelCluster] != "svc" ||
				svcs["dbcm-svc-web"].Image != "nginx:1.27.2" {
				t.Fatalf("at the hold: %+v", svcs)
			}
			sawCanary = true
		case agent.KindRemoveClusterService:
			if _, ok := svcs["dbcm-svc-web-canary"]; ok || svcs["dbcm-svc-web"].Image != "nginx:1.27.2" {
				t.Fatalf("after the canary removal: %+v", svcs)
			}
		}
	})
	if !sawCanary {
		t.Fatal("no hold gate")
	}
	svcs := byName()
	if len(svcs) != 1 || svcs["dbcm-svc-web"].Image != "nginx:1.27.3" || svcs["dbcm-svc-web"].Replicas != 2 || len(svcs["dbcm-svc-web"].Ports) != 1 {
		t.Fatalf("after the update: %+v", svcs)
	}
	// The rollback removes an absent canary without error and restores the image.
	run(*p.Rollback, "rollback", nil)
	if svcs := byName(); len(svcs) != 1 || svcs["dbcm-svc-web"].Image != "nginx:1.27.2" {
		t.Fatalf("after the rollback: %+v", svcs)
	}
}

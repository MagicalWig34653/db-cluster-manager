// SPDX-License-Identifier: AGPL-3.0-only

package agent

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

// hostDocker adds the two listing calls of the host report to the fake.
type hostDocker struct {
	*fakeDocker
	containers []HostContainer
	ports      []HostServicePort
	listErr    error
}

func (d hostDocker) HostContainers(context.Context) ([]HostContainer, error) {
	return d.containers, d.listErr
}

func (d hostDocker) PublishedServicePorts(context.Context) ([]HostServicePort, error) {
	return d.ports, nil
}

func writeProc(t *testing.T, dir, cpu string) {
	t.Helper()
	files := map[string]string{
		"stat":    cpu + "\ncpu0 1 0 1 1 0 0 0 0 0 0\ncpu1 1 0 1 1 0 0 0 0 0 0\nintr 1\n",
		"meminfo": "MemTotal:        4000 kB\nMemFree:          500 kB\nMemAvailable:    1000 kB\n",
		"uptime":  "3600.55 100.00\n",
	}
	for name, content := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

func hostReport(t *testing.T, f *fixture, step string) HostReport {
	t.Helper()
	r := f.mustDo(1, "op", step, KindCollectHost, CollectHostArgs{})
	wantStatus(t, r, StatusSucceeded, "")
	var out HostReport
	if err := json.Unmarshal(r.Output, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestCollectHostReportsLoadAndContainers(t *testing.T) {
	f := newFixture(t)
	proc := t.TempDir()
	writeProc(t, proc, "cpu  100 0 100 800 0 0 0 0 0 0")
	f.exec.cfg.ProcDir = proc
	f.exec.cfg.DiskUsage = func(string) (uint64, uint64, error) { return 30, 100, nil }
	f.exec.docker = hostDocker{fakeDocker: f.docker,
		containers: []HostContainer{{Name: "web.1.x", Service: "web", Image: "nginx:1", State: "running", Networks: []string{"shop"}}},
		ports:      []HostServicePort{{Service: "web", Published: 8080, Protocol: "tcp"}},
	}

	first := hostReport(t, f, "h1")
	if first.MemTotal != 4000*1024 || first.MemUsed != 3000*1024 || first.DiskUsed != 30 || first.DiskTotal != 100 || first.UptimeSeconds != 3600 || first.CPUs != 2 {
		t.Fatalf("load: %+v", first)
	}
	// 600 more ticks, 300 of them busy.
	writeProc(t, proc, "cpu  300 0 200 1100 0 0 0 0 0 0")
	second := hostReport(t, f, "h2")
	if second.CPURatio == nil || *second.CPURatio != 0.5 {
		t.Fatalf("cpu ratio: %v", second.CPURatio)
	}
	if len(second.Containers) != 1 || second.Containers[0].Service != "web" || second.ContainersUnknown {
		t.Fatalf("containers: %+v", second)
	}
	if len(second.ServicePorts) != 1 || second.ServicePorts[0].Published != 8080 {
		t.Fatalf("ports: %+v", second.ServicePorts)
	}
}

// Unknown is never reported as zero or empty.
func TestCollectHostMarksUnreadableValues(t *testing.T) {
	f := newFixture(t)
	f.exec.cfg.ProcDir = filepath.Join(t.TempDir(), "missing")
	f.exec.cfg.DiskUsage = func(string) (uint64, uint64, error) { return 0, 0, errors.New("statfs") }
	f.exec.docker = hostDocker{fakeDocker: f.docker, listErr: errors.New("daemon down")}

	r := hostReport(t, f, "h1")
	if r.CPURatio != nil || r.MemTotal != 0 || r.DiskTotal != 0 || !r.ContainersUnknown || len(r.Containers) != 0 {
		t.Fatalf("report: %+v", r)
	}
}

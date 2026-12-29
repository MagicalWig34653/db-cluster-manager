// SPDX-License-Identifier: AGPL-3.0-only

package manager

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/agent"
	"github.com/MagicalWig34653/db-cluster-manager/internal/agentrt"
	"github.com/MagicalWig34653/db-cluster-manager/internal/api"
)

// reportAgents answers collect-host for every host that is not marked down.
type reportAgents struct {
	mu     sync.Mutex
	down   map[string]bool
	sent   []string
	probed []string
	old    map[string]bool // agents built before host reports
	report agent.HostReport
}

func (r *reportAgents) Send(_ context.Context, target string, cmd agent.Command) (agent.Result, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if cmd.Kind == agent.KindListOwned {
		r.probed = append(r.probed, target)
		return agent.Result{Status: agent.StatusSucceeded}, nil
	}
	if r.old[target] {
		return agent.Result{}, agent.ErrInvalidCommand // what routing answers
	}
	if cmd.Kind != agent.KindCollectHost {
		return agent.Result{}, errors.New("unexpected command " + string(cmd.Kind))
	}
	r.sent = append(r.sent, target)
	if r.down[target] {
		return agent.Result{}, errors.New("no route to host")
	}
	raw, err := json.Marshal(r.report)
	if err != nil {
		return agent.Result{}, err
	}
	return agent.Result{Status: agent.StatusSucceeded, Output: raw}, nil
}

func (r *reportAgents) setDown(host string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.down[host] = true
}

func TestHostReportsCollectFromEnrolledHosts(t *testing.T) {
	clock := &testClock{t: time.Date(2026, 12, 29, 6, 0, 0, 0, time.UTC)}
	agents := &reportAgents{down: map[string]bool{"n2": true},
		report: agent.HostReport{CPUs: 4, MemUsed: 3, MemTotal: 4, DiskUsed: 10, DiskTotal: 100}}
	c := newCluster(t, 1, func(_ string, cfg *Config) { cfg.Agents, cfg.Now = agents, clock.Now })
	s := c.leader()
	for node, enrollment := range map[string]Enrollment{"n1": EnrollEnrolled, "n2": EnrollEnrolled, "n3": EnrollDiscovered} {
		if _, err := Put(s.Store(), CollHosts, HostKey("sw1", node), HostRecord{Swarm: "sw1", NodeID: node, Enrollment: enrollment}, nil); err != nil {
			t.Fatal(err)
		}
	}
	reports := &HostReports{Svc: s}
	ctx := context.Background()

	snap, err := reports.Stats(ctx)
	if err != nil {
		t.Fatal(err)
	}
	slices.Sort(agents.sent)
	if !slices.Equal(agents.sent, []string{"n1", "n2"}) {
		t.Fatalf("asked %v; only enrolled hosts may be asked", agents.sent)
	}
	if !snap.ObservedAt.Equal(clock.Now()) || len(snap.Hosts) != 1 {
		t.Fatalf("snapshot %+v", snap)
	}
	h := snap.Hosts[0]
	if h.Swarm != "sw1" || h.Host != "n1" || h.MemRatio != 0.75 || h.DiskUsed != 10 || h.DiskTotal != 100 {
		t.Fatalf("host stats %+v", h)
	}
	if !math.IsNaN(h.CPURatio) {
		t.Fatalf("unknown CPU load must stay unknown, got %v", h.CPURatio)
	}

	status := func(node string) HostReportStatus {
		rec, _, err := Get[HostRecord](s.Store(), CollHosts, HostKey("sw1", node))
		if err != nil {
			t.Fatal(err)
		}
		return reports.Status(rec.Value)
	}
	if got := status("n1"); got.Reporting != ReportingCurrent || got.Report == nil || got.Report.CPUs != 4 || !got.At.Equal(clock.Now()) {
		t.Fatalf("n1 %+v", got)
	}
	if got := status("n2"); got.Reporting != ReportingNone || got.Report != nil {
		t.Fatalf("n2 never answered: %+v", got)
	}

	// An agent the manager heard from long ago and cannot reach now is silent.
	if _, _, err := Update(s.Store(), CollHosts, HostKey("sw1", "n2"), func(cur HostRecord, _ bool) (HostRecord, error) {
		cur.AgentSeenAt = clock.Now().Add(-time.Hour)
		return cur, nil
	}); err != nil {
		t.Fatal(err)
	}
	if got := status("n2"); got.Reporting != ReportingSilent || !got.At.Equal(clock.Now().Add(-time.Hour)) {
		t.Fatalf("n2 %+v", got)
	}

	// One missed answer is not silence; a minute without one is, and the last
	// report stays visible with its age.
	answered := clock.Now()
	agents.setDown("n1")
	clock.Set(answered.Add(20 * time.Second))
	if _, err := reports.Stats(ctx); err != nil {
		t.Fatal(err)
	}
	if got := status("n1"); got.Reporting != ReportingCurrent {
		t.Fatalf("after one missed answer: %+v", got)
	}
	clock.Set(answered.Add(20*time.Second + HostSilentAfter))
	snap, err = reports.Stats(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(snap.Hosts) != 0 {
		t.Fatalf("a silent host has no current values: %+v", snap.Hosts)
	}
	if got := status("n1"); got.Reporting != ReportingSilent || got.Report == nil || !got.At.Equal(answered) {
		t.Fatalf("n1 silent: %+v", got)
	}

	// A revoked host loses its report.
	if _, _, err := Update(s.Store(), CollHosts, HostKey("sw1", "n1"), func(cur HostRecord, _ bool) (HostRecord, error) {
		cur.Enrollment = EnrollRevoked
		return cur, nil
	}); err != nil {
		t.Fatal(err)
	}
	if got := status("n1"); got.Reporting != ReportingNone || got.Report != nil {
		t.Fatalf("revoked host: %+v", got)
	}
}

// An agent without the report ability is named as such, and is asked something
// it can answer, so the manager learns about an upgrade: the answer carries
// the agent's abilities.
func TestHostReportsProbeOutdatedAgents(t *testing.T) {
	agents := &reportAgents{old: map[string]bool{"n1": true}, down: map[string]bool{}}
	c := newCluster(t, 1, func(_ string, cfg *Config) { cfg.Agents = agents })
	s := c.leader()
	rec := HostRecord{Swarm: "sw1", NodeID: "n1", Enrollment: EnrollEnrolled, AgentReports: map[agentrt.Runtime]agentrt.Info{
		agentrt.Container: {Runtime: agentrt.Container, Capabilities: []agentrt.Capability{agentrt.DockerObjects, agentrt.GaleraSteps}},
	}}
	if _, err := Put(s.Store(), CollHosts, HostKey("sw1", "n1"), rec, nil); err != nil {
		t.Fatal(err)
	}
	reports := &HostReports{Svc: s}
	if _, err := reports.Stats(context.Background()); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(agents.probed, []string{"n1"}) {
		t.Fatalf("probed %v", agents.probed)
	}
	if got := reports.Status(rec); got.Reporting != ReportingOutdated {
		t.Fatalf("status %+v", got)
	}
}

// The host list carries what the server pages show.
func TestHostListCarriesReports(t *testing.T) {
	cpu := 0.25
	agents := &reportAgents{down: map[string]bool{}, report: agent.HostReport{CPURatio: &cpu, CPUs: 2, MemUsed: 1, MemTotal: 2,
		Containers: []agent.HostContainer{{Name: "web.1", Service: "web", Stack: "shop", Image: "nginx:1.27", State: "running", Health: "healthy",
			Ports: []agent.HostPort{{Published: 80, Protocol: "tcp"}}, Networks: []string{"shop"}}},
		ServicePorts: []agent.HostServicePort{{Service: "web", Published: 443, Protocol: "tcp"}}}}
	c := newCluster(t, 1, func(_ string, cfg *Config) { cfg.Agents = agents })
	s := c.leader()
	for node, enrollment := range map[string]Enrollment{"n1": EnrollEnrolled, "n2": EnrollDiscovered} {
		if _, err := Put(s.Store(), CollHosts, HostKey("sw1", node), HostRecord{Swarm: "sw1", NodeID: node, Enrollment: enrollment}, nil); err != nil {
			t.Fatal(err)
		}
	}
	reports := &HostReports{Svc: s}
	if _, err := reports.Stats(context.Background()); err != nil {
		t.Fatal(err)
	}
	control := &Control{Ops: &Operations{Svc: s}, Reports: reports}
	hosts, err := control.Hosts(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	byNode := map[string]api.Host{}
	for _, h := range hosts {
		byNode[h.NodeID] = h
	}
	got := byNode["n1"]
	if got.Reporting != "current" || got.ReportedAt.IsZero() || got.Report == nil {
		t.Fatalf("n1 %+v", got)
	}
	raw, err := json.Marshal(got.Report)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"cpuRatio":0.25,"cpus":2,"memoryUsedBytes":1,"memoryTotalBytes":2,` +
		`"containers":[{"name":"web.1","service":"web","stack":"shop","image":"nginx:1.27","state":"running","health":"healthy",` +
		`"ports":[{"published":80,"protocol":"tcp"}],"networks":["shop"]}],` +
		`"servicePorts":[{"service":"web","published":443,"protocol":"tcp"}]}`
	if string(raw) != want {
		t.Fatalf("report\n got %s\nwant %s", raw, want)
	}
	if got := byNode["n2"]; got.Reporting != "" || got.Report != nil {
		t.Fatalf("a host that is not enrolled has no reporting state: %+v", got)
	}
}

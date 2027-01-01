// SPDX-License-Identifier: AGPL-3.0-only

package manager

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sync"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/agent"
	"github.com/MagicalWig34653/db-cluster-manager/internal/agentrt"
	"github.com/MagicalWig34653/db-cluster-manager/internal/api"
	"github.com/MagicalWig34653/db-cluster-manager/internal/collect"
)

// HostSilentAfter is how long a host may go unheard before it counts as
// silent. A single missed answer within it changes nothing.
const HostSilentAfter = time.Minute

const (
	hostReportOpID     = "host-report"
	hostReportTimeout  = 10 * time.Second
	hostReportParallel = 16
)

// Reporting says whether the manager currently hears from a host.
type Reporting string

// Reporting states.
const (
	// ReportingNone: nothing was ever received (yet).
	ReportingNone Reporting = "none"
	// ReportingCurrent: the last report is current.
	ReportingCurrent Reporting = "current"
	// ReportingSilent: the host answered before and does not any more.
	ReportingSilent Reporting = "silent"
	// ReportingOutdated: the host's agent is too old to report.
	ReportingOutdated Reporting = "outdated"
)

// HostReportStatus is what the manager knows about one host. At is the last
// time the host was heard; Report may be older than "now" or nil.
type HostReportStatus struct {
	Reporting Reporting
	At        time.Time
	Report    *agent.HostReport
}

// HostReports asks the agents of all enrolled hosts for their report and
// keeps the latest one in memory of the leader, like the metric data: after a
// failover the new leader fills it with its first collection. It is the
// collect.StatsSource of the monitoring service.
type HostReports struct {
	Svc *Service

	mu    sync.Mutex
	hosts map[string]hostEntry // by HostKey
}

type hostEntry struct {
	at     time.Time // of report
	report *agent.HostReport
	failed bool // the latest attempt got no report
}

var _ collect.StatsSource = (*HostReports)(nil)

// Stats implements collect.StatsSource. A host that does not answer yields no
// values; it does not fail the collection of the others.
func (h *HostReports) Stats(ctx context.Context) (collect.Snapshot, error) {
	l := h.Svc.Current()
	if l == nil || !l.Valid() {
		return collect.Snapshot{}, ErrNotLeader
	}
	recs, err := List[HostRecord](h.Svc.store, CollHosts)
	if err != nil {
		return collect.Snapshot{}, err
	}
	var enrolled []HostRecord
	for _, r := range recs {
		if r.Value.Enrollment == EnrollEnrolled {
			enrolled = append(enrolled, r.Value)
		}
	}
	reports := make([]*agent.HostReport, len(enrolled))
	var wg sync.WaitGroup
	slots := make(chan struct{}, hostReportParallel)
	for i, host := range enrolled {
		wg.Add(1)
		slots <- struct{}{}
		go func() {
			defer func() { <-slots; wg.Done() }()
			rep, err := h.ask(ctx, l, host)
			if err != nil {
				h.Svc.log.Debug("manager: no host report", "swarm", host.Swarm, "host", host.NodeID, "err", err)
				return
			}
			reports[i] = rep
		}()
	}
	wg.Wait()

	now := h.Svc.cfg.Now()
	snap := collect.Snapshot{ObservedAt: now}
	h.mu.Lock()
	defer h.mu.Unlock()
	next := make(map[string]hostEntry, len(enrolled))
	for i, host := range enrolled {
		key := HostKey(host.Swarm, host.NodeID)
		rep := reports[i]
		if rep == nil {
			e := h.hosts[key]
			e.failed = true
			next[key] = e
			continue
		}
		next[key] = hostEntry{at: now, report: rep}
		snap.Hosts = append(snap.Hosts, hostStats(host, *rep))
	}
	h.hosts = next
	return snap, nil
}

// outdated reports whether the host's container agent is known to lack the
// report ability.
func outdated(host HostRecord) bool {
	info, ok := host.AgentReports[agentrt.Container]
	return ok && !info.Has(agentrt.HostReport)
}

func (h *HostReports) ask(ctx context.Context, l *Leadership, host HostRecord) (*agent.HostReport, error) {
	ctx, cancel := context.WithTimeout(ctx, hostReportTimeout)
	defer cancel()
	cmd := agent.Command{Term: l.Term, OpID: hostReportOpID, StepID: newID("m"), Kind: agent.KindCollectHost, Args: json.RawMessage(`{}`)}
	if outdated(host) {
		// The stored abilities only change when the agent answers, and a
		// report is refused before it is sent. A read an old agent knows
		// lets an upgraded one announce itself.
		cmd.Kind, cmd.Args = agent.KindListOwned, json.RawMessage(`{"object_kind":"network"}`)
		if _, err := l.Agents.Send(ctx, host.NodeID, cmd); err != nil {
			return nil, err
		}
		return nil, errors.New("agent cannot report yet")
	}
	res, err := l.Agents.Send(ctx, host.NodeID, cmd)
	if err != nil {
		return nil, err
	}
	if res.Status != agent.StatusSucceeded {
		return nil, fmt.Errorf("agent answered %s/%s", res.Status, res.Code)
	}
	var out agent.HostReport
	if err := json.Unmarshal(res.Output, &out); err != nil {
		return nil, fmt.Errorf("decode host report: %w", err)
	}
	return &out, nil
}

// hostStats maps a report to metric values. NaN and a zero disk size mean
// unknown; the collector stores neither.
func hostStats(host HostRecord, r agent.HostReport) collect.HostStats {
	s := collect.HostStats{Swarm: host.Swarm, Host: host.NodeID, CPURatio: math.NaN(), MemRatio: math.NaN(),
		DiskUsed: float64(r.DiskUsed), DiskTotal: float64(r.DiskTotal)}
	if r.CPURatio != nil {
		s.CPURatio = *r.CPURatio
	}
	if r.MemTotal > 0 {
		s.MemRatio = float64(r.MemUsed) / float64(r.MemTotal)
	}
	return s
}

// Status returns what is known about the host of rec. Only enrolled hosts are
// reported on.
func (h *HostReports) Status(rec HostRecord) HostReportStatus {
	if rec.Enrollment != EnrollEnrolled {
		return HostReportStatus{Reporting: ReportingNone}
	}
	h.mu.Lock()
	e := h.hosts[HostKey(rec.Swarm, rec.NodeID)]
	h.mu.Unlock()
	st := HostReportStatus{Reporting: ReportingNone, At: e.at, Report: e.report}
	if rec.AgentSeenAt.After(st.At) && e.report == nil {
		st.At = rec.AgentSeenAt
	}
	switch {
	case outdated(rec):
		st.Reporting = ReportingOutdated
	case e.failed && !st.At.IsZero() && h.Svc.cfg.Now().Sub(st.At) >= HostSilentAfter:
		st.Reporting = ReportingSilent
	case e.report != nil:
		st.Reporting = ReportingCurrent
	}
	return st
}

// toAPIReport maps an agent report to the API form; nil stays nil.
func toAPIReport(r *agent.HostReport) *api.HostReport {
	if r == nil {
		return nil
	}
	out := &api.HostReport{CPURatio: r.CPURatio, CPUs: r.CPUs, MemoryUsedBytes: r.MemUsed, MemoryTotalBytes: r.MemTotal,
		DiskUsedBytes: r.DiskUsed, DiskTotalBytes: r.DiskTotal, UptimeSeconds: r.UptimeSeconds,
		ContainersUnknown: r.ContainersUnknown, ContainersDropped: r.ContainersDropped}
	for _, c := range r.Containers {
		x := api.HostContainer{Name: c.Name, Service: c.Service, Stack: c.Stack, Image: c.Image, State: c.State, Health: c.Health, Networks: c.Networks}
		for _, p := range c.Ports {
			x.Ports = append(x.Ports, api.HostPort(p))
		}
		out.Containers = append(out.Containers, x)
	}
	for _, p := range r.ServicePorts {
		out.ServicePorts = append(out.ServicePorts, api.HostServicePort(p))
	}
	return out
}

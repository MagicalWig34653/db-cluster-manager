// SPDX-License-Identifier: AGPL-3.0-only

package agent

import (
	"context"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// The host report is the agent's read-only answer to "is this server fine and
// what runs on it": load of the host and the list of its containers. It never
// carries environment variables, commands, mounts or free-form labels.

// CollectHostArgs are the arguments of KindCollectHost.
type CollectHostArgs struct{}

// HostReport is the output of KindCollectHost. A value that could not be read
// is absent (nil or zero total), never reported as zero usage.
type HostReport struct {
	// CPURatio is the busy share of all processors since the previous report,
	// 0..1.
	CPURatio      *float64 `json:"cpu_ratio,omitempty"`
	CPUs          int      `json:"cpus,omitempty"`
	MemUsed       uint64   `json:"mem_used,omitempty"`
	MemTotal      uint64   `json:"mem_total,omitempty"`
	DiskUsed      uint64   `json:"disk_used,omitempty"`
	DiskTotal     uint64   `json:"disk_total,omitempty"`
	UptimeSeconds uint64   `json:"uptime_seconds,omitempty"`

	Containers []HostContainer `json:"containers,omitempty"`
	// ContainersUnknown: the container list could not be read.
	ContainersUnknown bool `json:"containers_unknown,omitempty"`
	// ContainersDropped counts entries left out above MaxHostContainers.
	ContainersDropped int `json:"containers_dropped,omitempty"`
	// ServicePorts are the ports Swarm services publish (only a Swarm manager
	// node can list them).
	ServicePorts []HostServicePort `json:"service_ports,omitempty"`
}

// HostContainer is one container of the host.
type HostContainer struct {
	Name    string `json:"name"`
	Service string `json:"service,omitempty"` // Swarm or Compose service
	Stack   string `json:"stack,omitempty"`
	Image   string `json:"image,omitempty"`
	State   string `json:"state"`            // Docker state: running, restarting, exited, ...
	Health  string `json:"health,omitempty"` // healthy, unhealthy, starting
	// Ports are the ports published on the host by this container.
	Ports []HostPort `json:"ports,omitempty"`
	// Networks are the user defined networks the container is attached to.
	Networks []string `json:"networks,omitempty"`
}

// HostPort is one published port.
type HostPort struct {
	Published uint16 `json:"published"`
	Protocol  string `json:"protocol"`
}

// HostServicePort is one port published by a Swarm service (routing mesh).
type HostServicePort struct {
	Service   string `json:"service"`
	Published uint16 `json:"published"`
	Protocol  string `json:"protocol"`
}

// MaxHostContainers bounds the containers of one report.
const MaxHostContainers = 200

// HostInventory lists what runs on the host. internal/dockerclient implements
// it; a DockerAPI without it reports the containers as unknown.
type HostInventory interface {
	HostContainers(context.Context) ([]HostContainer, error)
	PublishedServicePorts(context.Context) ([]HostServicePort, error)
}

type cpuTimes struct {
	busy, total uint64
	at          time.Time
}

const (
	// cpuBaselineAge is the oldest previous sample a load ratio is computed
	// against; without one the agent samples over cpuSampleWait.
	cpuBaselineAge = 5 * time.Minute
	cpuSampleWait  = 500 * time.Millisecond
)

func (e *Executor) collectHost(ctx context.Context) Result {
	var r HostReport
	r.CPURatio, r.CPUs = e.cpuLoad(ctx)
	r.MemTotal, r.MemUsed = readMemory(filepath.Join(e.cfg.ProcDir, "meminfo"))
	if used, total, err := e.cfg.DiskUsage(e.volumeBase); err == nil {
		r.DiskUsed, r.DiskTotal = used, total
	}
	if b, err := os.ReadFile(filepath.Join(e.cfg.ProcDir, "uptime")); err == nil {
		if f := strings.Fields(string(b)); len(f) > 0 {
			s, _ := strconv.ParseFloat(f[0], 64)
			r.UptimeSeconds = uint64(s)
		}
	}
	inv, ok := e.docker.(HostInventory)
	if !ok {
		r.ContainersUnknown = true
		return succeeded(r)
	}
	cs, err := inv.HostContainers(ctx)
	if err != nil {
		r.ContainersUnknown = true
	} else {
		if len(cs) > MaxHostContainers {
			r.ContainersDropped = len(cs) - MaxHostContainers
			cs = cs[:MaxHostContainers]
		}
		r.Containers = cs
	}
	// A worker cannot list services; its report simply has no service ports.
	if ports, err := inv.PublishedServicePorts(ctx); err == nil {
		r.ServicePorts = ports
	}
	return succeeded(r)
}

// cpuLoad returns the busy share since the previous report and the number of
// processors. The ratio is nil when /proc/stat is unreadable or has not moved.
func (e *Executor) cpuLoad(ctx context.Context) (*float64, int) {
	path := filepath.Join(e.cfg.ProcDir, "stat")
	now, cpus, ok := readCPU(path)
	if !ok {
		return nil, 0
	}
	e.cpuMu.Lock()
	prev := e.cpuPrev
	e.cpuPrev = now
	e.cpuMu.Unlock()
	if prev.total == 0 || now.at.Sub(prev.at) > cpuBaselineAge {
		prev = now
		select {
		case <-ctx.Done():
			return nil, cpus
		case <-time.After(cpuSampleWait):
		}
		if now, _, ok = readCPU(path); !ok {
			return nil, cpus
		}
		e.cpuMu.Lock()
		e.cpuPrev = now
		e.cpuMu.Unlock()
	}
	if now.total <= prev.total || now.busy < prev.busy {
		return nil, cpus
	}
	ratio := min(float64(now.busy-prev.busy)/float64(now.total-prev.total), 1)
	return &ratio, cpus
}

// readCPU parses the "cpu" total and counts the "cpuN" lines of /proc/stat.
func readCPU(path string) (t cpuTimes, cpus int, ok bool) {
	b, err := os.ReadFile(path)
	if err != nil {
		return t, 0, false
	}
	for line := range strings.Lines(string(b)) {
		f := strings.Fields(line)
		if len(f) == 0 || !strings.HasPrefix(f[0], "cpu") {
			continue
		}
		if f[0] != "cpu" {
			cpus++
			continue
		}
		// user nice system idle iowait irq softirq steal; guest time is
		// already part of user and nice.
		for i, v := range f[1:min(len(f), 9)] {
			n, err := strconv.ParseUint(v, 10, 64)
			if err != nil {
				return t, 0, false
			}
			t.total += n
			if i != 3 && i != 4 {
				t.busy += n
			}
		}
		ok = true
	}
	t.at = time.Now()
	return t, cpus, ok
}

// readMemory returns total and used bytes (total minus available); zeros when
// unreadable.
func readMemory(path string) (total, used uint64) {
	b, err := os.ReadFile(path)
	if err != nil {
		return 0, 0
	}
	var available uint64
	found := false
	for line := range strings.Lines(string(b)) {
		f := strings.Fields(line)
		if len(f) < 2 {
			continue
		}
		n, err := strconv.ParseUint(f[1], 10, 64)
		if err != nil {
			continue
		}
		switch f[0] {
		case "MemTotal:":
			total = n * 1024
		case "MemAvailable:":
			available, found = n*1024, true
		}
	}
	if !found || available > total {
		return 0, 0
	}
	return total, total - available
}

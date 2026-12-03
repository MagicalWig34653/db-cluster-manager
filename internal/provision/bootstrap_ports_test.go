// SPDX-License-Identifier: AGPL-3.0-only

package provision

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// TestPreflightPortCheckWithoutSS runs the preflight's port check with
// /bin/sh on a PATH that has no ss but a busybox-style netstat, as on a
// fresh Alpine 3.22 (lab E20: the bootstrap stopped with "host preflight
// failed" because iproute2 is not installed there).
func TestPreflightPortCheckWithoutSS(t *testing.T) {
	bin := t.TempDir()
	for _, tool := range []string{"awk", "grep", "tr", "sort", "sed", "cat"} {
		p, err := exec.LookPath(tool)
		if err != nil {
			t.Skip(tool + " not available")
		}
		if err := os.Symlink(p, filepath.Join(bin, tool)); err != nil {
			t.Fatal(err)
		}
	}
	netstat := `#!/bin/sh
cat <<'OUT'
Active Internet connections (only servers)
Proto Recv-Q Send-Q Local Address           Foreign Address         State
tcp        0      0 0.0.0.0:22              0.0.0.0:*               LISTEN
tcp        0      0 :::2377                 :::*                    LISTEN
udp        0      0 0.0.0.0:7946            0.0.0.0:*
udp        0      0 192.168.5.15:68         0.0.0.0:*
OUT
`
	if err := os.WriteFile(filepath.Join(bin, "netstat"), []byte(netstat), 0o755); err != nil {
		t.Fatal(err)
	}
	run := func(script string) (string, error) {
		cmd := exec.Command("/bin/sh", "-c", "set -eu\n"+script)
		cmd.Env = []string{"PATH=" + bin}
		out, err := cmd.CombinedOutput()
		return string(out), err
	}
	snippet := busyPortsCheck("2377|7946|4789")
	out, err := run(snippet)
	if err != nil || strings.TrimSpace(out) != "busyports=2377,7946" {
		t.Fatalf("netstat fallback: %v %q", err, out)
	}
	// Neither tool: a clear failure, never "no busy ports".
	if err := os.Remove(filepath.Join(bin, "netstat")); err != nil {
		t.Fatal(err)
	}
	if out, err := run(snippet); err == nil || strings.Contains(out, "busyports=") {
		t.Fatalf("without ss and netstat: %v %q", err, out)
	}
	if !strings.Contains(bootstrapPreflight(BootstrapProfile{ServiceUser: "dbcm", Runtime: "docker",
		Cluster: ClusterChoice{Platform: "swarm", Role: "init"}}), "elif command -v netstat") {
		t.Fatal("the preflight does not use the port check")
	}
}

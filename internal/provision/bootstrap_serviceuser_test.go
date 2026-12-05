// SPDX-License-Identifier: AGPL-3.0-only

package provision

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// runServiceUser executes the real service-user step script under sh with stub
// system tools; the two root-owned directories are moved into a temp dir.
func runServiceUser(t *testing.T, stubs map[string]string) (string, error) {
	t.Helper()
	plan, _ := inspectAndBuild(t, newSimHost("almalinux", "10.2"), fullProfile())
	dir := t.TempDir()
	script := strings.NewReplacer("/etc/sudoers.d", dir, bootstrapStateDir, dir+"/state").Replace(plan.Step("service-user").Script)
	all := map[string]string{"id": "exit 1", "passwd": "exit 0", "visudo": "exit 0"}
	for name, body := range stubs {
		all[name] = body
	}
	bin := t.TempDir()
	for name, body := range all {
		if err := os.WriteFile(filepath.Join(bin, name), []byte("#!/bin/sh\n"+body+"\n"), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	// Only the stubs and these file tools are on PATH, so a useradd of the test
	// host is never reached.
	for _, tool := range []string{"chmod", "mkdir", "mv", "rm"} {
		path, err := exec.LookPath(tool)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(path, filepath.Join(bin, tool)); err != nil {
			t.Fatal(err)
		}
	}
	cmd := exec.Command("/bin/sh", "-c", script)
	cmd.Env = []string{"PATH=" + bin}
	out, err := cmd.CombinedOutput()
	return string(out), err
}

// shadow's useradd when another account's subordinate ID range covers the
// whole SUB_UID_MIN..SUB_UID_MAX window (lab E22, Rocky 10.3 / AlmaLinux 10.2).
const useraddNoSubIDs = `case "$*" in
*"SUB_UID_COUNT=0"*"SUB_GID_COUNT=0"*) exit 0 ;;
esac
echo "useradd: Can't get unique subordinate UID range" >&2
exit 16`

// On RHEL adduser is a link to useradd, where -D means something else.
const adduserRHEL = `echo "Usage: useradd [options] LOGIN" >&2
exit 2`

func TestServiceUserNeedsNoSubordinateIDRange(t *testing.T) {
	out, err := runServiceUser(t, map[string]string{"useradd": useraddNoSubIDs, "adduser": adduserRHEL})
	if err != nil || !strings.Contains(out, "dbcm:result=changed") {
		t.Fatalf("service-user step failed: %v\n%s", err, out)
	}
}

func TestServiceUserKeepsUseraddError(t *testing.T) {
	out, err := runServiceUser(t, map[string]string{"useradd": "echo 'useradd: disk full' >&2; exit 1", "adduser": adduserRHEL})
	if err == nil || !strings.Contains(out, "useradd: disk full") || strings.Contains(out, "Usage:") {
		t.Fatalf("want the useradd error and no adduser fallback, got %v\n%s", err, out)
	}
}

// Alpine has busybox adduser and no useradd.
func TestServiceUserUsesAdduserWithoutUseradd(t *testing.T) {
	out, err := runServiceUser(t, map[string]string{"adduser": `[ "$1" = -D ] || exit 2`})
	if err != nil || !strings.Contains(out, "dbcm:result=changed") {
		t.Fatalf("service-user step failed: %v\n%s", err, out)
	}
}

#!/usr/bin/env bash
# Remote snippets are single-quoted on purpose (they expand inside the VM).
# shellcheck disable=SC2016
# SPDX-License-Identifier: AGPL-3.0-only
#
# P0 experiment E20 part b: a backup copy to an SFTP target served by a real
# OpenSSH server. One lab VM (Debian 13, 1 vCPU / 2 GiB / 10 GiB) gets a
# dedicated key-only lab user; the Go test TestCopyBackupToSFTPTarget
# (internal/dbbackup) then copies a real physical backup stream to it
# through the VM's forwarded SSH port (copy, deep verify, idempotent second
# copy, restore proposal, a flipped byte written through SFTP refused, and
# removal), pinned by the VM's ECDSA host key fingerprint.
#
#   E20S_LOG=FILE   log (default tests/p0/results/e20-sftp-copy.log)
set -u -o pipefail

REPO_ROOT=$(cd "$(dirname "$0")/../.." && pwd)
LOG=${E20S_LOG:-"$REPO_ROOT/tests/p0/results/e20-sftp-copy.log"}
export REPO_ROOT LOG
mkdir -p "$(dirname "$LOG")"
: >"$LOG"
. "$REPO_ROOT/tests/p0/common.sh"

VM=dbcm-lab-m1
STATE="$REPO_ROOT/.lab/e20-sftp"
install -d -m 0700 "$STATE"

cleanup() {
	lab_cleanup || true
	sanitize_log "$LOG"
}
trap cleanup EXIT

section "Host"
rec "host load" uptime
rec "host free disk" host_free_disk
(cd "$REPO_ROOT" && go build -o bin/lab ./cmd/lab) || die "build failed"
(cd "$REPO_ROOT" && rec "bin/lab apply" "$LAB" apply -vms 1 -cpus 1 -ram 2 -disk 10 -templates debian-13 --apply) || die "lab apply failed"

section "SFTP target"
rm -f "$STATE/sftp_key" "$STATE/sftp_key.pub"
ssh-keygen -q -t ed25519 -N "" -C dbcm-e20-sftp -f "$STATE/sftp_key"
rec "OpenSSH version" vm_sh "$VM" 'ssh -V 2>&1; grep PRETTY_NAME /etc/os-release'
rec "lab SFTP user (key only, own directory)" sh -c "limactl shell --workdir / $VM -- sudo sh -c '
	set -e
	id dbcme20 >/dev/null 2>&1 || useradd -m -s /bin/sh dbcme20
	install -d -o dbcme20 -g dbcme20 -m 0700 /home/dbcme20/.ssh /home/dbcme20/copies
	cat >/home/dbcme20/.ssh/authorized_keys
	chown dbcme20:dbcme20 /home/dbcme20/.ssh/authorized_keys; chmod 600 /home/dbcme20/.ssh/authorized_keys
	echo user ready' <'$STATE/sftp_key.pub'"
FP=$(vm_sh "$VM" 'sudo ssh-keygen -lf /etc/ssh/ssh_host_ecdsa_key.pub | cut -d" " -f2')
PORT=$(limactl list --json "$VM" | jq -r .sshLocalPort)
say "pinned host key fingerprint (ecdsa) $FP, forwarded port $PORT"

section "Copy test against OpenSSH"
(cd "$REPO_ROOT" && rec "go test TestCopyBackupToSFTPTarget (in-process and OpenSSH)" env \
	DBCM_LAB_SFTP_ADDR="127.0.0.1:$PORT" DBCM_LAB_SFTP_USER=dbcme20 DBCM_LAB_SFTP_KEY="$STATE/sftp_key" \
	DBCM_LAB_SFTP_FP="$FP" DBCM_LAB_SFTP_DIR=/home/dbcme20/copies \
	go test ./internal/dbbackup/ -run TestCopyBackupToSFTPTarget -count=1 -v)
RC=$?
rec "target directory after the test (objects removed by the test)" vm_sh "$VM" 'sudo ls -la /home/dbcme20/copies'
# Debian 13 logs logins from the per-connection sshd-session, not the ssh unit.
rec "sshd log of the lab user" vm_sh "$VM" 'sudo journalctl --no-pager | grep -c "Accepted publickey for dbcme20" | sed "s/^/accepted logins: /"; sudo journalctl --no-pager | grep -m1 "subsystem request for sftp by user dbcme20" || echo "no sftp subsystem line"'
say "result: go test exit $RC"
exit "$RC"

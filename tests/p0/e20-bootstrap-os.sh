#!/usr/bin/env bash
# Remote snippets are single-quoted on purpose (they expand inside the VM).
# shellcheck disable=SC2016
# SPDX-License-Identifier: AGPL-3.0-only
#
# P0 experiment E20: fresh-server bootstrap (ADR 0027) on the support-matrix
# systems that E17 and E19 did not run: Ubuntu 24.04, Rocky Linux 9, Alpine
# 3.22 and Debian 13. One fresh lab VM per system (bin/lab, 1 vCPU / 3 GiB /
# 15 GiB each), driven by cmd/bootlab (the real provision.BootstrapService
# with the real SSH runner and host key probe over the VM's forwarded SSH
# port; only the manager-side actions are stubs, as in E17).
#
# Profile per host: service user, firewall (not on Alpine: ufw/firewalld only),
# Docker, Swarm init; unattended upgrades on Ubuntu and Rocky; on Debian 13
# the dedicated key and root lockdown phase also runs and is verified.
#
#   E20_LOG=FILE      log (default tests/p0/results/e20-bootstrap-os.log)
#   E20_TEMPLATES=a,b subset of the systems (default all four), e.g. a rerun
#                     of one system after a fix; E22 runs the remaining
#                     matrix versions with
#                     E20_TEMPLATES=ubuntu-22.04,rocky-10,almalinux-10,alpine-3.21
#   E20_KEEP=1        keep the VMs (no cleanup)
set -u -o pipefail

REPO_ROOT=$(cd "$(dirname "$0")/../.." && pwd)
LOG=${E20_LOG:-"$REPO_ROOT/tests/p0/results/e20-bootstrap-os.log"}
export REPO_ROOT LOG
mkdir -p "$(dirname "$LOG")"
: >"$LOG"
. "$REPO_ROOT/tests/p0/common.sh"

IFS=, read -r -a TEMPLATES <<<"${E20_TEMPLATES:-ubuntu-24.04,rocky-9,alpine-3.22,debian-13}"
N=${#TEMPLATES[@]}
STATE="$REPO_ROOT/.lab/e20"
BOOTLAB="$REPO_ROOT/bin/bootlab"
install -d -m 0700 "$STATE"

cleanup() {
	if [ "${E20_KEEP:-0}" != 1 ]; then
		lab_cleanup || true
	fi
	sanitize_log "$LOG"
}
trap cleanup EXIT

section "Host"
rec "host load" uptime
rec "host free disk" host_free_disk
(cd "$REPO_ROOT" && rec "bin/lab status before" "$LAB" status)
(cd "$REPO_ROOT" && go build -o bin/lab ./cmd/lab && go build -o bin/bootlab ./cmd/bootlab) || die "build failed"

section "VMs"
tpls=$(
	IFS=,
	echo "${TEMPLATES[*]}"
)
(cd "$REPO_ROOT" && rec "bin/lab apply" "$LAB" apply -vms "$N" -cpus 1 -ram 3 -disk 15 -templates "$tpls" --apply) || die "lab apply failed"

ssh-keygen -q -t ed25519 -N "" -C dbcm-e20-lab -f "$STATE/root_key" <<<y >/dev/null 2>&1 || true

pids=()
for i in $(seq 1 "$N"); do
	vm="dbcm-lab-m$i"
	tpl=${TEMPLATES[$((i - 1))]}
	(
		HL="$STATE/$tpl.log"
		: >"$HL"
		{
			echo "== $vm ($tpl)"
			limactl shell --workdir / "$vm" -- sh -c 'grep PRETTY_NAME /etc/os-release; uname -m; nproc; command -v docker || echo "docker: absent"'
			# Lab-own key for root (as in E17); the harness, not the product, prepares it.
			limactl shell --workdir / "$vm" -- sudo sh -c 'install -d -m 0700 /root/.ssh; cat >/root/.ssh/authorized_keys; chmod 600 /root/.ssh/authorized_keys' <"$STATE/root_key.pub"
			port=$(limactl list --json "$vm" | jq -r .sshLocalPort)
			echo "ssh port $port"
			args=(-port "$port" -key "$STATE/root_key" -id "e20-$tpl" -plan-out "$STATE/plan-$tpl.json")
			case "$tpl" in
			debian-13) args+=(-lockdown -dedicated-key-out "$STATE/dedicated-$tpl") ;;
			ubuntu-* | rocky-* | almalinux-*) args+=(-unattended) ;;
			alpine-*) args+=(-firewall=false) ;; # the firewall option supports ufw/firewalld only
			esac
			"$BOOTLAB" "${args[@]}"
			echo "bootlab exit $?"
			limactl shell --workdir / "$vm" -- sudo sh -c '
				docker version --format "docker {{.Server.Version}}" 2>&1
				docker info --format "swarm={{.Swarm.LocalNodeState}} control={{.Swarm.ControlAvailable}}" 2>&1
				id dbcm 2>&1
				ls /var/lib/dbcm-bootstrap 2>/dev/null || true
				(ufw status 2>/dev/null || firewall-cmd --list-ports 2>/dev/null || iptables -S INPUT 2>/dev/null | head -12) | head -15
				(rc-service docker status 2>/dev/null || systemctl is-active docker 2>/dev/null)'
			if [ "$tpl" = debian-13 ]; then
				echo "-- after lockdown: root key must be refused, dedicated key as dbcm must work"
				"$BOOTLAB" -port "$port" -key "$STATE/root_key" -user root -run 'id -un' && echo "UNEXPECTED: root login still works" || echo "root login refused (expected)"
				"$BOOTLAB" -port "$port" -key "$STATE/dedicated-$tpl" -user dbcm -run 'id -un; sudo -n true && echo "sudo -n ok"; sudo -n sshd -T | grep -E "^permitrootlogin|^passwordauthentication"'
			fi
		} >>"$HL" 2>&1
	) &
	pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done

section "Results per system"
for tpl in "${TEMPLATES[@]}"; do
	{
		printf '### %s\n\n```\n' "$tpl"
		sed -e '/BEGIN OPENSSH PRIVATE KEY/,/END OPENSSH PRIVATE KEY/d' "$STATE/$tpl.log"
		printf '```\n\n'
	} >>"$LOG"
	say "$tpl: $(grep -E '^RESULT' "$STATE/$tpl.log" | head -1)"
done
rec "lab status (unrelated entries)" lab_status_unrelated

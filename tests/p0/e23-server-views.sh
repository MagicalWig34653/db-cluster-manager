#!/usr/bin/env bash
# Remote snippets are single-quoted on purpose (they expand inside the VM).
# shellcheck disable=SC2016
# SPDX-License-Identifier: AGPL-3.0-only
#
# P0 E23: the server pages (map, one page per server, load) against a real
# three-server Swarm on lab VMs: the real manager on m1, real agents deployed
# by the manager, native patch agents for the waiting updates, and the browser
# test web/e2e-real/servers.spec.ts on the host (screenshots in
# web/e2e-results/shots).
#
# Layout: dbcm-lab-m1..m3 (bin/lab, lima:user-v2, rootful Docker). The manager
# listens on m1's loopback; Lima forwards that port to the host's localhost.
# The committed source tree builds the agent image on m1 (nothing is pushed).
#
# Usage:  make build && tests/p0/e23-server-views.sh
#   E23_REUSE_VMS=1  use lab VMs that already exist
#   E23_KEEP_VMS=1   keep them afterwards (run `bin/lab cleanup -apply`)
set -eu -o pipefail

REPO_ROOT=$(cd "$(dirname "$0")/../.." && pwd)
LOG=${E23_LOG:-"$REPO_ROOT/tests/p0/results/e23-server-views.log"}
export REPO_ROOT LOG
mkdir -p "$(dirname "$LOG")"
: >"$LOG"
# shellcheck source=tests/p0/common.sh
. "$REPO_ROOT/tests/p0/common.sh"

M1=dbcm-lab-m1
VMS="dbcm-lab-m1 dbcm-lab-m2 dbcm-lab-m3"
INST=e23
IMAGE=db-cluster-manager:e23
SRC=/var/tmp/dbcm-e23-src
RUN=/var/lib/dbcm-e23
VOLBASE=/var/lib/dbcm-e23/volumes
PORT=4199
PUBLISHED=8088
WEB=nginx:1.29-alpine@sha256:5616878291a2eed594aee8db4dade5878cf7edcb475e59193904b198d9b830de
BIN="$REPO_ROOT/bin/e23"

finish() {
	local rc=$?
	trap - EXIT INT TERM
	if [ "$rc" != 0 ]; then
		rec "manager log (setup token removed)" vm_sh "$M1" "sudo journalctl -u dbcm-e23 --no-pager -n 80 | grep -v 'setup token'" || true
		rec "agent service" vm_docker "$M1" service ps --no-trunc "dbcm-agent-$INST" || true
	fi
	if [ "${E23_KEEP_VMS:-0}" = 1 ]; then
		say "E23_KEEP_VMS=1: VMs kept; run bin/lab cleanup -apply"
	else
		lab_cleanup || rc=1
	fi
	sanitize_log "$LOG"
	say "E23 finished with exit $rc"
	exit "$rc"
}
trap finish EXIT
trap 'exit 130' INT TERM

ip_of() { vm_sh "$1" "ip -4 -o addr show | awk '{print \$4}' | cut -d/ -f1 | grep '^192\.168\.104\.' | head -n 1"; }

section "Phase vms"
if [ "${E23_REUSE_VMS:-0}" != 1 ]; then
	(cd "$REPO_ROOT" && rec "bin/lab apply" "$LAB" apply -apply -vms 3 -cpus 2 -ram 3 -disk 20)
fi
prepare_guests

if [ "${E23_REUSE_VMS:-0}" = 1 ]; then
	for vm in $VMS; do
		rec "reset $vm from an earlier run" vm_sh "$vm" "sudo systemctl stop dbcm-e23 dbcm-e23-patch >/dev/null 2>&1; sudo systemctl reset-failed >/dev/null 2>&1; sudo docker swarm leave --force >/dev/null 2>&1; sudo rm -rf $RUN /var/lib/dbcm-agent /var/lib/dbcm-patch; true"
	done
fi

section "Phase swarm"
# Readable server names, so the pictures can be understood without the lab.
rec "name m1" vm_sh dbcm-lab-m1 'sudo hostnamectl set-hostname hafen'
rec "name m2" vm_sh dbcm-lab-m2 'sudo hostnamectl set-hostname mole'
rec "name m3" vm_sh dbcm-lab-m3 'sudo hostnamectl set-hostname werft'
for vm in $VMS; do rec "restart docker on $vm (new name)" vm_sh "$vm" 'sudo systemctl restart docker'; done
A1=$(ip_of "$M1")
rec "swarm init on m1" vm_docker "$M1" swarm init --advertise-addr "$A1"
token=$(vm_docker "$M1" swarm join-token -q worker)
for vm in dbcm-lab-m2 dbcm-lab-m3; do
	require_lab_vm "$vm"
	limactl shell --workdir / "$vm" -- sudo docker swarm join --advertise-addr "$(ip_of "$vm")" --token "$token" "$A1:2377" >/dev/null
	say "$vm joined"
done
for vm in $VMS; do
	rec "host directories on $vm" vm_sh "$vm" "sudo install -d -m 0755 /var/lib/dbcm-agent $RUN $VOLBASE"
done

section "Phase images: manager and agent binary (cross-built), agent image from the committed tree"
mkdir -p "$BIN"
(cd "$REPO_ROOT" && rec "cross-build manager and agent (linux/arm64)" sh -c \
	"GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -o '$BIN/' ./cmd/manager ./cmd/agent")
for vm in $VMS; do
	limactl copy "$BIN/agent" "$vm:/tmp/dbcm-agent"
	rec "install the native agent binary on $vm" vm_sh "$vm" 'sudo install -m 0755 /tmp/dbcm-agent /usr/local/bin/dbcm-agent && rm -f /tmp/dbcm-agent'
done
limactl copy "$BIN/manager" "$M1:/tmp/dbcm-manager"
rec "install the manager on m1" vm_sh "$M1" 'sudo install -m 0755 /tmp/dbcm-manager /usr/local/bin/dbcm-manager && rm -f /tmp/dbcm-manager'
rec "copy the committed source tree into m1" sh -c \
	"cd '$REPO_ROOT' && git log -1 --format='%h %s' && git archive --format=tar HEAD cmd internal web go.mod go.sum deploy .dockerignore | limactl shell --workdir / $M1 -- sudo sh -c 'rm -rf $SRC && mkdir -p $SRC && tar -x -C $SRC'"
rec "build the image on m1" vm_sh "$M1" "cd $SRC && sudo docker build -q -f deploy/Dockerfile -t $IMAGE . 2>&1 | tail -5"
rec "pull the web image on m1" vm_sh "$M1" "sudo docker pull -q $WEB && sudo docker tag $WEB dbcm-e23-web:local"
for vm in dbcm-lab-m2 dbcm-lab-m3; do
	rec "copy the images to $vm" sh -c \
		"limactl shell --workdir / $M1 -- sudo docker save $IMAGE dbcm-e23-web:local | limactl shell --workdir / $vm -- sudo docker load"
done

section "Phase services: one web service per server on a shared network"
host_of() { vm_sh "$1" hostname; }
H1=$(host_of "$M1")
H2=$(host_of dbcm-lab-m2)
H3=$(host_of dbcm-lab-m3)
rec "overlay network" vm_docker "$M1" network create -d overlay shopnet
service() { # name node [publish]
	rec "service $1 on $2" vm_docker "$M1" service create --detach --quiet --no-resolve-image --name "$1" --network shopnet \
		--constraint "node.hostname==$2" ${3:+--publish "$3"} dbcm-e23-web:local
}
service shop_web "$H1" "$PUBLISHED:80"
service shop_api "$H2"
service shop_worker "$H3"

section "Phase manager"
cat >"$BIN/manager.json" <<EOF
{
  "auth": { "enabled": true, "rpId": "localhost", "origins": ["http://localhost:$PORT"] },
  "manager": {
    "nodeId": "manager-1", "dataDir": "$RUN/data", "bind": "127.0.0.1:7497", "bootstrap": true,
    "agentTransport": { "enrollListen": "$A1:7444", "managerUrl": "https://$A1:7444", "serverIps": ["$A1"] },
    "settings": { "installationId": "$INST", "volumeBase": "$VOLBASE", "agentImage": "$IMAGE" },
    "patch": { "enabled": true, "agentPort": 7445, "pollIntervalSeconds": 60 }
  }
}
EOF
limactl copy "$BIN/manager.json" "$M1:/tmp/manager.json"
rec "start the manager on m1" vm_sh "$M1" "sudo install -m 0600 /tmp/manager.json $RUN/manager.json && rm -f /tmp/manager.json && sudo systemd-run --quiet --unit dbcm-e23 /usr/local/bin/dbcm-manager -listen 127.0.0.1:$PORT -config $RUN/manager.json"
wait_until 90 "manager reachable from the host" curl -fsS "http://localhost:$PORT/api/v1/health"
# The token is printed once the manager leads, after it already answers. Only
# this start of the unit counts: the journal keeps the tokens of earlier runs.
current_token() {
	TOKEN=$(vm_sh "$M1" "sudo journalctl _SYSTEMD_INVOCATION_ID=\$(systemctl show -p InvocationID --value dbcm-e23) --no-pager -o cat | sed -n 's/.*[Ss]etup token[^:]*: \([^ ]*\).*/\1/p' | head -n 1")
	[ -n "$TOKEN" ]
}
wait_until 60 "manager printed its setup token" current_token

# start_patch_agents: native patch agents (report only) on every server. They
# enroll with the same one-time token as the container agents (ADR 0024).
cat >"$BIN/start-patch-agents.sh" <<EOF
#!/bin/sh
set -eu
fp=\$(limactl shell --workdir / $M1 -- sudo docker service inspect -f '{{range .Spec.TaskTemplate.ContainerSpec.Args}}{{println .}}{{end}}' dbcm-agent-$INST | awk 'prev=="-ca-fingerprint"{print} {prev=\$0}')
for vm in $VMS; do
  limactl shell --workdir / \$vm -- sudo sh -c '
    set -e
    cid=\$(docker ps -q --filter label=com.docker.swarm.service.name=dbcm-agent-$INST | head -n 1)
    node=\$(docker info -f "{{.Swarm.NodeID}}")
    pid=\$(docker inspect -f "{{.State.Pid}}" "\$cid")
    install -d -m 0700 /var/lib/dbcm-patch
    umask 077
    cat /proc/\$pid/root/run/secrets/dbcm-agent-enroll-* > /var/lib/dbcm-patch/token
    systemd-run --quiet --unit dbcm-e23-patch /usr/local/bin/dbcm-agent patch -listen 0.0.0.0:7445 \
      -state /var/lib/dbcm-patch -installation $INST -host-id "\$node" -manager-url https://$A1:7444 \
      -ca-fingerprint "\$1" -enroll-token-file /var/lib/dbcm-patch/token' sh "\$fp"
done
sleep 10
EOF
chmod +x "$BIN/start-patch-agents.sh"

section "Phase test: browser on the host against the manager on m1"
rec "browser test" env DCM_E2E_URL="http://localhost:$PORT" DCM_E2E_SETUP_TOKEN="$TOKEN" \
	DCM_E2E_NODES="$H1,$H2,$H3" DCM_E2E_PORT="$PUBLISHED" \
	DCM_E2E_SILENCE="limactl shell --workdir / dbcm-lab-m2 -- sudo sh -c 'docker pause \$(docker ps -q --filter label=com.docker.swarm.service.name=dbcm-agent-$INST)'" \
	DCM_E2E_UPDATES="$BIN/start-patch-agents.sh" \
	sh -c "cd '$REPO_ROOT/web' && npx playwright test -c playwright.real.config.ts servers"
rec "what the manager logged about reports (setup token removed)" vm_sh "$M1" "sudo journalctl -u dbcm-e23 --no-pager -o cat | grep -v 'setup token' | grep -i -E 'report|enroll|warn|error' | tail -30" || true

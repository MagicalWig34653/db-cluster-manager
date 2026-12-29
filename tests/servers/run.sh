#!/bin/sh
# Prepares a real two-server Swarm on this Linux machine, starts the real
# manager and runs the given command against them (web/e2e-real/servers.spec.ts):
#
#   make build && tests/servers/run.sh sh -c 'cd web && npx playwright test -c playwright.real.config.ts servers'
#
# The second server is a Docker-in-Docker worker. For a throwaway machine only
# (CI runner, lab VM): it creates a Swarm and removes it again, and refuses to
# touch a machine that already is in one. Needs sudo for the agent directories.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
node2=dbcm-e2e-node2
image=dbcm-e2e:local
dind=docker:29-dind@sha256:2e5afaf0dca61bfd7da2939d4d446772b9fdcd2f9da0d18a4613d4a454dfb30c
web=nginx:1.29-alpine@sha256:5616878291a2eed594aee8db4dade5878cf7edcb475e59193904b198d9b830de
port=4199
published=8088

[ "$(uname -s)" = Linux ] || { echo "needs Linux" >&2; exit 1; }
[ "$(docker info -f '{{.Swarm.LocalNodeState}}')" = inactive ] || { echo "refusing: this machine is already in a Swarm" >&2; exit 1; }
for d in /var/lib/dbcm-agent /var/lib/dbcm-e2e; do
  [ ! -e "$d" ] || { echo "refusing: $d already exists" >&2; exit 1; }
done

dir=$(mktemp -d)
manager=
cleanup() {
  status=$?
  if [ "$status" != 0 ]; then
    tail -n 60 "$dir/manager.log" >&2 || true
    docker service ps --no-trunc dbcm-agent-e2e >&2 || true
    docker service logs --tail 40 dbcm-agent-e2e >&2 || true
  fi
  [ -z "$manager" ] || kill "$manager" 2>/dev/null || true
  docker rm -fv "$node2" >/dev/null 2>&1 || true
  docker swarm leave --force >/dev/null 2>&1 || true
  sudo rm -rf /var/lib/dbcm-agent /var/lib/dbcm-e2e "$dir"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 1' INT TERM

# The machine's main address: the agent on this server connects from it, and
# the manager only enrolls an agent that connects from its Swarm address. The
# worker in the container reaches it over the default bridge.
ip=$(ip -4 route get 192.0.2.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')
[ -n "$ip" ] || { echo "no IPv4 address found" >&2; exit 1; }
docker swarm init --advertise-addr "$ip" >/dev/null
sudo mkdir -p /var/lib/dbcm-agent /var/lib/dbcm-e2e/volumes
docker build -q -f "$root/deploy/Dockerfile" -t "$image" "$root" >/dev/null
docker pull -q "$web" >/dev/null
docker tag "$web" dbcm-e2e-web:local

docker run -d --privileged --name "$node2" --hostname "$node2" -e DOCKER_TLS_CERTDIR= "$dind" >/dev/null
for _ in $(seq 1 60); do
  if docker exec "$node2" docker info >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$node2" docker swarm join --token "$(docker swarm join-token -q worker)" "$ip:2377" >/dev/null
docker save "$image" dbcm-e2e-web:local | docker exec -i "$node2" docker load >/dev/null
docker exec "$node2" mkdir -p /var/lib/dbcm-agent /var/lib/dbcm-e2e/volumes

docker network create -d overlay shopnet >/dev/null
# service <name> <node> [publish]: one web service on the shared network.
service() {
  docker service create --detach --quiet --no-resolve-image --name "$1" --network shopnet \
    --constraint "node.hostname==$2" ${3:+--publish "$3"} dbcm-e2e-web:local >/dev/null
}
service shop_web "$(hostname)" "$published:80"
service shop_api "$node2"

cat >"$dir/manager.json" <<EOF
{
  "auth": { "enabled": true, "rpId": "localhost", "origins": ["http://localhost:$port"] },
  "manager": {
    "nodeId": "manager-1", "dataDir": "$dir/data", "bind": "127.0.0.1:7497", "bootstrap": true,
    "agentTransport": { "enrollListen": "$ip:7444", "managerUrl": "https://$ip:7444", "serverIps": ["$ip"] },
    "settings": { "installationId": "e2e", "volumeBase": "/var/lib/dbcm-e2e/volumes", "agentImage": "$image" }
  }
}
EOF
"$root/bin/manager" -listen "127.0.0.1:$port" -config "$dir/manager.json" >"$dir/manager.log" 2>&1 &
manager=$!
token=
for _ in $(seq 1 60); do
  token=$(sed -n 's/.*[Ss]etup token[^:]*: \([^ ]*\).*/\1/p' "$dir/manager.log" | head -n 1)
  [ -z "$token" ] || break
  sleep 1
done
[ -n "$token" ] || { echo "manager printed no setup token" >&2; exit 1; }

DCM_E2E_URL="http://localhost:$port" DCM_E2E_SETUP_TOKEN="$token" \
DCM_E2E_NODES="$(hostname),$node2" DCM_E2E_PORT=$published \
DCM_E2E_SILENCE="docker exec $node2 sh -c 'docker pause \$(docker ps -q --filter label=com.docker.swarm.service.name=dbcm-agent-e2e)'" \
"$@"

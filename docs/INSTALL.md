---
title: Installation and packaging
---

# Installation and packaging

Technical guide for installing the manager. The arm64 manager image and single-instance stack ran on lab VMs in [E7](../tests/p0/results/e7-stack-deploy.md); the whole path below, including backups and a point-in-time restore, was followed from this page and the linked guides in [E16](../tests/p0/results/e16-install-walkthrough.md), by a reader who also knew the code, (three lab VMs, arm64, Docker 29.9.2). The three-service HA stack ran on lab Swarms in [E9](../tests/p0/results/e9-ha-proxy-writer.md) and [E12](../tests/p0/results/e12-recovery-autofailover-rolling.md) through test scripts; a deploy by hand from this page has not been run (the [independent walkthrough](INSTALL-WALKTHROUGH.md) stopped before it). Native amd64 deployment, Compose and the updated CI/release workflows remain unverified. Static deployment checks do not prove image builds or runtime compatibility. Release archives and images are published ([v0.2.0](https://github.com/MagicalWig34653/db-cluster-manager/releases/tag/v0.2.0), 2026-12-24); the steps on this page build from the repository, installing from a release image has not been tested and the image signatures have not been verified. Manager configuration backup has no scheduler or API.

## One server with setup.sh

For one manager on its own Linux server (systemd, amd64 or arm64), ideally a small VM that is not one of the watched servers. No Docker or Swarm is needed. Unpack a release archive of this version on the server and run:

```sh
sudo ./deploy/setup.sh                  # install; run it again from a newer archive to update
sudo /opt/dbcm/settings.sh              # show settings
sudo /opt/dbcm/settings.sh port 8443    # change one: port, backup-dir, backup-hours, backup-keep
sudo /opt/dbcm/setup.sh rollback        # back to the version before the last update
```

Defaults: HTTPS on port 443 under the server's full host name (`.internal` is appended to a name without a dot; `--host NAME` chooses another one at installation, later changes would orphan every passkey), backups of the manager's own data in `/var/backups/dbcm` every 24 hours, 14 kept. `setup.sh` creates the recovery key, the `origin_key` and a private certificate authority. `openssl` and `useradd` must be present. The server certificate is valid for 825 days; running `setup.sh` again renews it in the last 60.

Before the first login, once (`setup.sh` prints these with your host name, address and user; `SERVER`, `ADDRESS` and `USER` are placeholders here):

1. Point `SERVER` to the server in DNS. Without DNS, on a Mac or Linux computer: `echo 'ADDRESS SERVER' | sudo tee -a /etc/hosts`.
2. Fetch the CA certificate and the recovery key. The key is readable by root only, so hand a copy to your login user first (logged in as `root`, a plain `scp` of the two `/etc/dbcm` paths is enough):

   ```sh
   sudo install -m 0600 -o USER -t ~USER /etc/dbcm/tls/ca.crt /etc/dbcm/recovery.key   # on the server
   scp USER@ADDRESS:ca.crt USER@ADDRESS:recovery.key .                                  # on your computer
   sudo rm ~USER/ca.crt ~USER/recovery.key                                             # on the server
   ```

3. Trust the certificate; browsers accept passkeys only with a trusted one.
   - Mac: `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain ca.crt`
   - Windows, as administrator: `certutil -addstore -f Root ca.crt`
   - iPhone and iPad: send `ca.crt` to the device (AirDrop), install it under Settings > General > VPN & Device Management, then enable it under Settings > General > About > Certificate Trust Settings. The name must resolve through DNS there.
4. Move `recovery.key` to a safe place off the server, for example a password manager.

An update takes a safety copy of the data, and the first update that introduces the origin proof waits for a new backup, because older backups are refused. A rollback restores the binaries and configuration from before the last version change and keeps the current data; settings changed after that update are lost. Running `setup.sh` again with the same version, for example to renew the certificate, keeps this rollback point.

Restoring a backup into an empty manager (the recovery key must be readable by the service user for this one command):

```sh
sudo systemctl stop dbcm-manager
sudo mv /var/lib/dbcm /var/lib/dbcm.old
sudo install -d -o dbcm -g dbcm -m 0700 /var/lib/dbcm
sudo install -o dbcm -m 0400 /etc/dbcm/recovery.key /var/lib/dbcm.key
sudo runuser -u dbcm -- /opt/dbcm/current/manager metastore-import -config /etc/dbcm/manager.json \
  -in /var/backups/dbcm/metastore-NAME.dbcms -recovery-key-file /var/lib/dbcm.key
sudo rm /var/lib/dbcm.key && sudo systemctl start dbcm-manager
```

Limits: the published versions (up to v0.2.0) do not contain `setup.sh` yet, so build the release directory from this repository; agents, Swarm features and database backups are not configured by it. Tested by `tests/install/smoke.sh` (new installation, setting, update from v0.2.0, rollback) on fresh Ubuntu 24.04 machines; other distributions are untested.

## Before you start

- **A Docker Swarm that you own**, at least three nodes for a three-node Galera cluster (the manager does not create the Swarm): `docker swarm init --advertise-addr <ip>` on the first node, then on each other node the `docker swarm join ...` command that `docker swarm join-token manager` (or `worker`) prints on the first node (managers if you want a redundant Swarm; the HA stack needs three managers). Docker 29.x with Buildx (`docker buildx version`) on the node that builds the images.
- **The repository** (a `git clone` or an unpacked source archive) on the node where you build the images and deploy the stack: the commands below use `deploy/Dockerfile`, `deploy/Dockerfile.jobs` and `deploy/stack.yaml` from it. The steps below build the images from it; the published release images have not been tried with them.
- **Rootful Docker.** The stacks mount `/var/run/docker.sock` and rely on Swarm's host networking; rootless Docker (for example the default of Lima's `docker` template) is not supported. The lab enabled the system daemon instead.
- **Docker access.** The commands assume your user may run `docker` (group `docker`). With `sudo`, environment variables are dropped: write `sudo env DBCM_MANAGER_NODE=... docker stack deploy ...` (step 5), not `VAR=... sudo docker ...`.
- **Internet access** from every node to pull the database image, or a registry/`docker save | docker load` path (the manager never pulls images).
- **Names you will reuse.** Choose the installation ID (`-installation`, for example `prod1`) once: the secrets, networks and the agent service are all named after it.

## What the manager does today

Without a configuration the image serves only the web UI, `GET /api/v1/health` and `GET /api/v1/version`, stores no state and has no Docker access (prototype mode). `deploy/stack.yaml` and `deploy/compose.yaml` start **managed mode**: they require a configuration file (from `manager init`), mount a data volume and the local Docker socket, and pin the manager to one Swarm manager node ([ADR 0014](decisions/0014-manager-container-docker-access.md)). Configuration fields are documented in the [configuration reference](guides/en/12-configuration-reference.md); unknown fields are rejected.

## Artifacts

| Artifact | Source | Notes |
| --- | --- | --- |
| Release archives `db-cluster-manager_<version>_<os>_<arch>.tar.gz` | `.github/workflows/release.yml` on tag `v*` | linux/darwin, amd64/arm64, CGO disabled; contain `manager`, `agent`, `cli`, `deploy/`, per-binary `go version -m` listings |
| `SHA256SUMS` | same workflow | verify with `sha256sum -c SHA256SUMS` |
| Container image `ghcr.io/<owner>/db-cluster-manager:<version>` | same workflow, `deploy/Dockerfile` | linux/amd64 and linux/arm64; distroless, uid 65532, `/var/lib/dbcm` owned by 65532, healthcheck via `manager -healthcheck`; contains the agent binary, so it is also the agent image |
| Job image (backup/restore) | same workflow, `deploy/Dockerfile.jobs` | `mariadb:11.4.13` pinned by digest plus `dbcm-job` (`cmd/dbcm-job`); runs as uid/gid 999 (the image's `mysql`); linux/amd64 and linux/arm64; updated release path not yet run ([ADR 0011](decisions/0011-galera-endpoints-and-bootstrap-sql.md)) |
| Example configuration `deploy/manager.example.json` | `manager init` (below) | single instance, no backups; a Go test checks that `manager init` reproduces it byte for byte |
| Offline bundle | `scripts/make-offline-bundle.sh` | binaries, compose/stack files, example configuration, checksums, manifest, optional `docker save` image |

`cmd/metad` and `cmd/lab` are test harnesses and are not shipped. `cmd/proxy` exists and ran as a lab container in E5; the manager does not deploy it and no release artifact contains it.

## Managed mode as a Swarm stack (single instance) [ran on a lab Swarm, E7]

Lab E7 ([results](../tests/p0/results/e7-stack-deploy.md)) ran exactly these steps on three arm64 lab VMs (Docker 29.9.2): image built from `deploy/Dockerfile`, `manager init` from the image, `docker stack deploy`, administrator setup, agent enrollment, Galera create through the API, container kill, forced update and drain of the pinned node. Steps for the first Swarm trial. Per project rules, use a dedicated test Swarm and an explicit Docker context until then; never a production daemon.

1. **Images.** Build or pull the manager image and the job image and make both available on every node (registry, or `docker save | docker load` as in E4):
   `docker buildx build -f deploy/Dockerfile -t db-cluster-manager:local --build-arg VERSION=0.0.0-dev --load .`
   `docker buildx build -f deploy/Dockerfile.jobs -t db-cluster-manager-jobs:local --load .`
   Beyond a trial, pin both by digest in the configuration (`-agent-image`, `-job-image`). The database image the cluster wizard asks for (for example `mariadb:11.4.13`, the same version as the job image) must be on every node as well (`docker pull` or load it): the manager never pulls images, and a missing image shows as service tasks stuck in `preparing`.
2. **Configuration skeleton.** With the `manager` binary (or `docker run --rm db-cluster-manager:local init ...`):

   ```sh
   manager init -rp-id dbcm.example.com -manager-addr 192.0.2.10 -installation example -out manager.json
   ```

   `-rp-id` is the host name users open the UI on (passkey relying party; origin `https://<rp-id>` unless `-origin` is given). `-manager-addr` is the address of the pinned manager node that agents reach (enrollment endpoint `https://<addr>:7444`). Without `-installation` a random ID is chosen. The command writes the JSON (mode 0600, never overwriting a file; without `-out` to stdout) and prints first-run instructions to stderr: host directories, the Swarm secrets and networks to create, the deploy command and how to read the setup token. It prints no secret values; the configuration holds only Swarm secret **names** and container paths. `deploy/manager.example.json` is exactly the output of the command above.
   When you run it from the image, give the container your own uid and a writable directory, because the image runs as uid 65532 and cannot write to a root-owned bind mount: `docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/out" db-cluster-manager:local init ... -out /out/manager.json`. For a trial on one machine use `-rp-id localhost -origin http://localhost:8080` and reach the UI with an SSH forward (`ssh -L 8080:127.0.0.1:8080 <node>`); passkeys accept `http://localhost`. On a Lima VM the guest port is already forwarded to the host's `localhost:8080` and an extra `ssh -L` fails because the port is taken; check `curl http://localhost:8080/api/v1/health` first.
   With `-backup -recovery-key-out <file>` it also configures backups: it generates a recovery key into the new file (0600; keep a copy outside the Swarm) and puts only its public half into `settings.backup.recipientKey`; `-backup -recipient-key <dbcmpk1:...>` uses an existing key instead. The manager then reads the backend configuration from `/run/secrets/dbcm-backend.json`: uncomment the `backend` secret in `deploy/stack.yaml` and set `DBCM_BACKEND_SECRET` to the backend secret's name.
3. **Prerequisites** listed by `init` (the manager creates or checks none of them): `/var/lib/dbcm-agent` and the volume base on every node; the root, monitoring and backup password secrets and the cluster network, labelled `dbcm.installation=<installation ID>`; for backups also the backup option file (`[client]` section with `user=dbcm_backup` and `password=`), the backend configuration (`dbbackup.BackendConfig` JSON) and the recovery key as secrets, and the inspection network. See also the E4 observations below.
4. **Store the configuration** as a Swarm config. Configs are immutable: use a new name per change and redeploy with it. `docker config create dbcm-manager-config-1 manager.json`
5. **Deploy** on a Swarm manager node:

   ```sh
   DBCM_MANAGER_NODE=<hostname of the pinned node> \
   DBCM_DOCKER_GID=$(stat -c %g /var/run/docker.sock) \
   DBCM_CONFIG_NAME=dbcm-manager-config-1 \
   docker stack deploy -c deploy/stack.yaml dbcm
   ```

   Optional: `DBCM_IMAGE` (default `db-cluster-manager:local`), `DBCM_PORT` (default 8080). Unset required variables fail the deploy (also `DBCM_BACKEND_SECRET`, once the backend secret blocks are uncommented, see "Backups" below). Check with `docker service ls` (the manager shows `1/1`) before reading the log.
6. **First administrator.** The setup token is printed to the service log only while no administrator exists: `docker service logs dbcm_manager 2>&1 | grep 'setup token'`. Put a TLS reverse proxy on the pinned node in front of `127.0.0.1:8080` for `https://<rp-id>` (passkeys need an https origin) and create the administrator in the UI: token, account ID, passkey label, then the browser's passkey dialog. **Ten recovery codes are shown once**; store them before pressing "Continue to the manager".
7. **Register the Swarm** in the UI (page Swarms, "Connect a Swarm": any display name, Docker endpoint `unix:///var/run/docker.sock`), press **Sync**, then enroll the hosts and press **Deploy agents** as in the [user guide](guides/en/02-hosts-and-agents.md). The Hosts page then shows every host as "Enrolled" with "Certificate recorded" within seconds.
8. **Create a cluster** on the Clusters page ([guide 3](guides/en/03-create-cluster.md)). The wizard needs the overlay network and the root-password secret from step 3 by name, a CPU and a memory limit or reservation (for example 1 CPU and 1 GiB on 4 GiB hosts), and, if you want point-in-time recovery later, the **Binary log** option, which cannot be switched on afterwards. The image may be given by tag (`mariadb:11.4.13`); a digest is recommended beyond a trial.

What `deploy/stack.yaml` sets: one replica constrained to `node.role == manager` and `node.hostname == ${DBCM_MANAGER_NODE}`; host network; API and healthcheck on `127.0.0.1:${DBCM_PORT}`; metastore on `127.0.0.1:7445` (not 7946, Swarm's gossip port); the configuration as external Swarm config at `/etc/dbcm/manager.json` (`DCM_CONFIG`); the local volume `manager-data` at `/var/lib/dbcm` (metastore, data key `data.key`, monitoring store); the Docker socket; uid 65532 with the socket's group; read-only root filesystem; all capabilities dropped; stop-first updates with rollback; limits 1 CPU and 512 MiB.

**Docker socket.** Mounting `/var/run/docker.sock` is root-equivalent on the pinned node. It is needed because the manager's Docker client speaks only `unix://` and plain `tcp://` (no TLS); alternatives and limits are in [ADR 0014](decisions/0014-manager-container-docker-access.md). Do not mount it into anything else.

**Data volume.** The volume exists only on the pinned node. A task on another node would find an empty volume and start a **new, empty installation**; that is why the service is pinned. The image ships `/var/lib/dbcm` owned by uid 65532 so that a new volume is writable (Docker copies that ownership into a new named volume; not verified on the trial engine).

**Stack options.** On Docker 29.9.2 (E7) `docker stack deploy` honoured `cap_drop`, the interpolated `user` group, the external `host` network and the config `uid`/`gid`/`mode`, and a new named volume was writable by uid 65532 (ownership copied from the image). Other engine versions are untested.

**Behaviour observed in E7.** A killed manager container is replaced by Swarm in about 6 s and leads again about 8 s after the kill; sessions and clusters survive (data volume). `docker service update --force` is stop-first (about 14 s). Draining the pinned node leaves the manager `Pending` (no other node satisfies the constraint) and the API down until the node is `active` again; the agent and any database slots on that node leave too, so drain only a node whose clusters keep a majority, and expect about a minute until the manager leads again after reactivation. Replicas above 1 are not supported by this file.

### Single host with Docker Compose [not run]

`deploy/compose.yaml` is the same setup without Swarm scheduling, on one Swarm manager node: `DBCM_CONFIG_FILE=/path/to/manager.json DBCM_DOCKER_GID=$(stat -c %g /var/run/docker.sock) docker compose -f deploy/compose.yaml up -d`. The configuration file is bind-mounted read-only and must be readable by uid 65532 or the socket group; the backend file is an optional `secrets:` entry (commented out).

### Managed mode on a lab Swarm (what lab E4 ran)

Lab E4 ([results](../tests/p0/results/e4-manager-galera.md)) ran the manager as a plain process on a Swarm manager node with `unix:///var/run/docker.sock` and the `manager.settings` configuration section (installation ID, volume base, agent image, accounts, backup settings; see `cmd/manager/main.go`). Host and operator prerequisites observed there, none of which the manager creates or checks yet:

- On **every** host: the agent state directory `/var/lib/dbcm-agent` and the volume base (for example `/var/lib/dbcm/volumes`) must exist; Swarm rejects the agent task otherwise (`bind source path does not exist`).
- At least one enrolled **Swarm manager node** with an agent: service and backup-job commands are sent to its agent, because workers cannot change services.
- The cluster's attachable overlay network and the root, monitoring and backup password secrets (plus the backup option file, backend configuration and recovery key secrets) must exist with the label `dbcm.installation=<installation ID>`; the secrets the agent reads for `exec-sql` are listed in `manager.agentTransport.dbSecrets` before the agent service is created.
- Images are referenced by tag or digest; without a registry they must be present on every node (E4 used `docker save | docker load`).

## Backups: targets, secrets and stack changes [ran on a lab Swarm, E14]

`manager init -backup` only writes the configuration. Everything below you create yourself; names follow the `init` output for installation `<inst>`. Lab E14 ([results](../tests/p0/results/e14-backup-restore.md)) ran this with MinIO over TLS as main target and a `local` target for copies.

1. **Backup account password and option file.** The password secret `dbcm-<inst>-backup-pw` and the option file secret (`settings.backup.dbCredentialSecret`) must hold the **same** password. The generic loop printed by `init` would give the first one a random value, so create both from one value:

   ```sh
   BPW=$(head -c 24 /dev/urandom | base64 | tr -d '\n')
   printf '%s' "$BPW" | docker secret create --label dbcm.installation=<inst> dbcm-<inst>-backup-pw -
   printf '[client]\nuser=dbcm_backup\npassword=%s\n' "$BPW" | docker secret create --label dbcm.installation=<inst> dbcm-<inst>-backup-cred -
   ```

2. **Backend configuration** (`dbbackup.BackendConfig`; a Swarm secret named in `settings.backup.backendSecret`, which the manager also mounts at `/run/secrets/dbcm-backend.json`). Backup jobs write from their own containers, so the main target must be `s3` or `sftp` (a `local` target does not work for jobs). The endpoint must be reachable from every Swarm node by address, not `localhost`. S3 with a private CA, the PEM as JSON string in `ca_pem` (a plain `http://` endpoint without `ca_pem` also works, as in E16; use it only on a trusted network):

   ```json
   {"type": "s3", "s3": {"endpoint": "https://192.0.2.20:9000", "region": "us-east-1", "bucket": "dbcm-backups",
     "prefix": "<inst>", "addressing_style": "path", "access_key": "...", "secret_key": "...", "ca_pem": "-----BEGIN CERTIFICATE-----\n..."}}
   ```

   `ca_pem` is the whole PEM file as one JSON string with `\n` for line breaks; `jq -Rs . ca.pem` prints it in that form. The bucket must already exist; the manager does not create it. Object names are `<prefix><cluster id>-<backup id>...` (the prefix is concatenated without a slash).
3. **Copy targets** (optional, for `POST /clusters/{id}/backup-copies`): add `"targets": {"<name>": "<path of a backend file inside the manager container>"}` below `manager.backup`. The manager itself writes these, so `{"type": "local", "dir": "/var/lib/dbcm/copies"}` (in the manager data volume) works.
4. **Mount the secrets into the manager.** Work on a copy of `deploy/stack.yaml`. Uncomment **both** the service-level `secrets:` block (below `configs:`, six lines) and the top-level `secrets:` block (at the end, four lines) and keep the YAML indentation: the service-level `secrets:` sits under `manager:` (4 spaces), `- source: backend` 6 spaces, its fields 8 spaces; the top-level `secrets:` has no indentation and `backend:` 2 spaces. Add one entry per extra target (`target: dbcm-target-<name>.json`, uid/gid 65532, mode 0400). Deploy this copy with a new config name and `DBCM_BACKEND_SECRET=<installation secret name of the backend, e.g. dbcm-<inst>-backend>`; the secret must have been created before the deploy.
5. Create the recovery-key secret from the file `init` wrote and the inspection network; keep a copy of the recovery key outside the Swarm. Before creating the backend secret, add `"origin_key"` to the backend JSON: the value printed by `manager backup-origin-key -recovery-key-file <file>`. Without it no backup is written or restored ([ADR 0033](decisions/0033-backup-origin.md)).

Check the chain before trusting it: start a backup on the Backups page ("Start backup now"; about 3 s for a small data set), look for the objects in the bucket, run an inspection restore and compare row counts and `CHECKSUM TABLE` with the source. The restore wizard's "Run inspection" needs a host you choose yourself and an acknowledgement checkbox; the one-time inspection password is shown once. After approval (the card on the Backups or Operations page: tick "I have reviewed this plan", press Approve) a small restore takes under a minute. Connect from the host that runs it: `docker exec -i <inspection container> mariadb -udbcm_inspect -p<password> -S /dbcm/run/mysqld.sock`.

### Point-in-time recovery

Needs the **Binary log** option at cluster creation (step 8) and the backup chain above. Order of operations, each as a button on the Backups page ([guide 5](guides/en/05-backup-restore.md)): backup now, later "Archive binary log now" (or the archive schedule in the backup policy), then "Point in time" in the restore wizard with the time in **UTC**. The archive run closes the open binary log file, so a time shortly before the run is covered. Compare the restored instance with what you wrote before the chosen time (E16).

## Three-replica HA stack [ran on lab Swarms, E9 and E12]

[`deploy/stack-ha.yaml`](../deploy/stack-ha.yaml) contains three services, one per Swarm manager node, with separate configs and local volumes, pinned hostnames, stop-first updates, host networking and the socket guard from [ADR 0014](decisions/0014-manager-container-docker-access.md). Lab E4 re-run B2 exercised three replicas as **plain processes**, including leader SIGKILLs ([results](../tests/p0/results/e4-rerun-B2.md)); this stack ran on three-manager lab Swarms in E9 (2026-10-26: election, forwarding, peer mTLS, leader kill, node drain; [results](../tests/p0/results/e9-ha-proxy-writer.md)) and E12 (2026-10-28/29: rolling image update, certificate renewal at start; [results](../tests/p0/results/e12-recovery-autofailover-rolling.md)), both driven by test scripts. Not covered: loss of two replicas, renewal of a running replica by the 12-hourly check, the backend secret. A TLS front for the loopback API is needed when proxies coordinate over HTTPS (E9 used socat on :8443). Each host must be a Swarm manager and must have the same numeric Docker socket group ID (`stat -c %g /var/run/docker.sock` on each); otherwise set the task group correctly per host rather than weakening socket permissions. The commands in steps 2 to 5 have not all been run from this page; the [independent walkthrough](INSTALL-WALKTHROUGH.md) says which ran and what it found.

The commands below use `jq` on the node where you run them.

1. Generate one config per replica with the same installation ID, RP ID, origin, peer list and backup recovery public key. For replica N: `manager init -rp-id <ui-host> -manager-addr <node-N-address> -installation <id> -node-id manager-N -peers manager-1=<addr1>:7445,manager-2=<addr2>:7445,manager-3=<addr3>:7445 -out manager-N.json` (from the image: `docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/out" db-cluster-manager:local init ... -out /out/manager-N.json`). With backups, give replica 1 `-backup -recovery-key-out recovery.key` and replicas 2 and 3 `-backup -recipient-key "$(jq -r .manager.settings.backup.recipientKey manager-1.json)"`, so all three share one recovery key. Every run prints the full instruction list; create the secrets and networks it names **once** (Swarm secrets are cluster-wide, a second `docker secret create` fails with "already exists"). The HA output sets `keyring: true`, peer mTLS, `apiForwardBind` on `<addrN>:7447`, each `peers[].apiAddress`, and certificate renewal. Ports 7445 and 7447 must be reachable among the three manager nodes; 7444 is the agent enrollment endpoint. The public API remains loopback on 8080 and needs a TLS proxy on each node or a load balancer. Requests sent to a follower are forwarded once over peer mTLS. On a leader change or an uncertain write outcome, the follower returns 503; the client must inspect operation state before retrying.
2. Choose a CA passphrase of at least 12 characters and keep it in a file, then issue the certificates (from the image; this ran in the walkthrough):

   ```sh
   umask 077; head -c 24 /dev/urandom | base64 | tr -d '\n' > ca-pass
   docker run --rm --user "$(id -u):$(id -g)" -e DBCM_PEER_CA_PASSPHRASE="$(cat ca-pass)" \
     -v "$PWD:/out" db-cluster-manager:local -issue-peer-certs /out/peers -installation <id> -peer-ids manager-1,manager-2,manager-3
   ```

   This writes `peers/ca.pem`, `peers/ca.sealed` and one directory per replica. Keep `ca.sealed` and `ca-pass` outside the cluster as recovery copies. Before the first deploy, put each replica's bundle into the volume its service will use (stack name `dbcm`: volume `dbcm_manager-data-N` on the node of `DBCM_MANAGER_NODE_N`). The volume is a Docker named volume, not the host directory `/var/lib/dbcm`. Because a volume you pre-fill is no longer initialised from the image, also give its root to uid 65532 (E9 did exactly this). On node N, as root, with `manager-N/peer-bundle.pem` copied to that node:

   ```sh
   docker volume create dbcm_manager-data-N
   mp=$(docker volume inspect dbcm_manager-data-N | jq -r '.[0].Mountpoint')
   install -d -m 0700 "$mp/peer"
   install -m 0600 peer-bundle.pem "$mp/peer/peer-bundle.pem"
   chown -R 65532:65532 "$mp"
   ```

   The bundle contains that replica's leaf chain and private key. Never copy one replica's bundle to another node.
3. Create external Swarm secrets from `peers/ca.pem`, `peers/ca.sealed` and `ca-pass` (for example `docker secret create dbcm-<id>-peer-ca peers/ca.pem`, `... dbcm-<id>-peer-ca-sealed peers/ca.sealed`, `... dbcm-<id>-peer-ca-pass ca-pass`) and set `DBCM_PEER_CA_NAME`, `DBCM_PEER_CA_SEALED_NAME`, `DBCM_PEER_CA_PASSPHRASE_NAME` to those names. The stack mounts them read-only at `/run/secrets/dbcm-peer-ca.pem`, `/run/secrets/dbcm-peer-ca-sealed`, `/run/secrets/dbcm-peer-ca-passphrase`. **This opts into online custody of the peer CA on every manager node:** compromise of one node and its mounted passphrase can issue peer identities. Restrict access to the three manager nodes, rotate the CA after compromise, and keep the external recovery copy separate. If this risk is unacceptable, omit `peerTLS.renew` and renew manually before expiry; the stack's default HA configuration expects the three secrets.
4. Create three external configs from `manager-N.json` (`docker config create dbcm-manager-config-manager-N manager-N.json`). With `manager init -backup`, also add the backend secret to the shared secret list in `stack-ha.yaml` (target `dbcm-backend.json`, uid/gid 65532, mode 0400) and its external declaration; the unmodified HA stack serves configurations without a backend. Set `DBCM_CONFIG_NAME_1..3`, three distinct `DBCM_MANAGER_NODE_1..3` (the HOSTNAME column of `docker node ls`), `DBCM_DOCKER_GID`, and `DBCM_IMAGE`; then deploy with `docker stack deploy -c deploy/stack-ha.yaml dbcm`. Check that `docker stack ps dbcm` shows each `dbcm_manager-N` running on its own node, read the setup token from the leader's log (`docker service logs dbcm_manager-N 2>&1 | grep 'setup token'`) and create the administrator as in step 6 of the single-instance path.
5. Register the other replicas' data-key recipients; until then those replicas cannot lead. On each node print the replica key with `docker exec <container of dbcm_manager-N> /usr/local/bin/manager -print-replica-key -config /etc/dbcm/manager.json`, compare the fingerprint out of band, and enter the public key (`dbcmpk1:...`) in the UI under **Settings > Manager replicas and keyring** (or `PUT /api/v1/settings/replicas/{id}/data-key-recipient`; see the [operator runbook](guides/en/11-operator-runbook.md#5-replicas-key-ring-and-peer-certificates)).

The renewal loop checks on start and every 12 hours, renews within 30 days of expiry, writes a new bundle atomically and uses it on new metastore/API-forwarding handshakes without restart. A failed renewal is logged and retried on the next interval; if the CA or secret is unavailable past expiry, peer communication fails closed. A cert revoked for a removed replica remains denied. Expired serials with recorded `not_after` are compacted by the leader and redistributed; legacy entries without expiry remain until separately resolved. The default runtime still does not expose membership-changing endpoints. Do not turn a single-instance metastore volume into a three-member installation by editing its peer list.

## Binary install (without containers)

Release archives for linux amd64 and arm64 are published ([v0.2.0](https://github.com/MagicalWig34653/db-cluster-manager/releases/tag/v0.2.0)); `main` is ahead of them (use `make build` from the repository for the current state). Without `-config` the binary starts in prototype mode: UI, health and version only, no state (see "What the manager does today"). Download the archive for your platform, verify, extract, run:

```sh
sha256sum -c SHA256SUMS --ignore-missing
tar -xzf db-cluster-manager_<version>_linux_amd64.tar.gz
./db-cluster-manager_<version>_linux_amd64/manager -listen 127.0.0.1:8080
```

For managed mode add `-config manager.json` (a file from `manager init` whose paths, such as `dataDir` and the `/run/secrets/...` files, exist on this host). No service unit is provided yet.

## Offline installation

Internet egress is the default; offline use is optional (P10). On a connected machine:

```sh
make build                                    # binaries in bin/
docker save db-cluster-manager:<version> -o image.tar   # optional, needs a built image
scripts/make-offline-bundle.sh -v <version> -i db-cluster-manager:<version>
```

The script's `-i` flag runs `docker save`; it never builds or pulls. Without `-i` the bundle holds binaries and files only. Transfer, then `sha256sum -c <bundle>.tar.gz.sha256`, extract, `sha256sum -c SHA256SUMS`, `docker load -i image/image.tar`, and continue with the steps above. The job image and database images are not part of this bundle yet. The non-docker parts of the script were tested; the `docker save` path was not.

## Upgrade

**Upgrading to a version with proof of origin for backups ([ADR 0033](decisions/0033-backup-origin.md)): without `origin_key` no backup runs after the update, and backups made before it are no longer accepted** (not for restores, inspection restores, copies or `metastore-import`; there is no override). Installations with backups configured need these steps together with the image update:

1. Print the key from your recovery key file (the file stays where it is; the key is secret):

   ```bash
   docker run --rm --user "$(id -u):$(id -g)" -v /secure/recovery.key:/recovery.key:ro \
     <new manager image> backup-origin-key -recovery-key-file /recovery.key
   ```

2. Add `"origin_key": "<printed value>"` to **every** backend JSON: the manager's main target, each entry of `manager.backup.targets`, and the job secrets (`settings.backup.backendSecret`, `targetSecrets`).
3. Swarm secrets cannot be changed: create them under new names, put the new names into `settings.backup` of `manager.json`, set `DBCM_BACKEND_SECRET` to the new name and use a new `DBCM_CONFIG_NAME`.
4. Set `settings.backup.jobImage` to the job image of the same version; an older job image rejects a backend JSON with `origin_key`.
5. Redeploy, then start a new backup of every cluster (and a manager metadata backup, if used) and check that it succeeds. Until then there is no backup that can be restored.

General steps: 1. Read the release notes. 2. Pull or load the new image on the pinned node. 3. `docker service update --image <new> dbcm_manager` (or redeploy the stack with `DBCM_IMAGE=<new>`): stop-first, automatic rollback on a failed update. Compose: `DBCM_IMAGE=<new> docker compose -f deploy/compose.yaml up -d`. 4. Confirm `GET /api/v1/version` and health. The volume is kept. Managed mode keeps state in the volume, but no data migration mechanism or tested downgrade exists; roll back only to the previous image. A changed configuration needs a new config name (`DBCM_CONFIG_NAME`) and a redeploy. Updating the agent service to a new `settings.agentImage` is not part of this procedure [not implemented]. Major-version upgrades will need explicit approval once they exist.

## Backup and restore of manager configuration (not implemented)

Managed mode keeps its state (metastore, data key, monitoring store) in the `manager-data` volume on the pinned node; without `manager.keyring` the data key `data.key` is a plain file there. There is no backup or restore tool for it (requirement B08, R1 gate). Keep the `manager.json` you deployed and, with backups configured, the recovery key outside the Swarm; with `manager.keyring` and a recovery key the data keys are recoverable (ADR 0013), the rest of the state is not.

## Teardown and uninstall

Scoped to this installation only; none of these commands touches other projects:

```sh
docker stack rm dbcm                                   # stops the manager service; the volume remains
docker volume rm dbcm_manager-data                     # on the pinned node: deletes ALL manager state
docker config rm dbcm-manager-config-1
# Compose variant
docker compose -f deploy/compose.yaml down             # add -v to delete the manager-data volume
docker image rm db-cluster-manager:local               # remove the image you built/loaded
```

Objects the manager created stay in the Swarm: the agent service `dbcm-agent-<installation ID>`, database services and secrets labelled `dbcm.installation=<installation ID>` (list them with `docker service ls --filter label=dbcm.installation=<id>` and `docker secret ls --filter label=dbcm.installation=<id>`), node volumes below the volume base and the agent state in `/var/lib/dbcm-agent` on each host. Remove databases through the manager before removing it. Do not use `docker system prune`. Binary install: delete the extracted directory.

## Image details and reproducibility

- Base images are pinned by tag and digest in `deploy/Dockerfile` (resolved from the registries on 2026-10-20) and `deploy/Dockerfile.jobs` (`mariadb:11.4.13`, resolved 2026-10-22); refresh them deliberately. The job image's MariaDB version must match the clusters' server image.
- Go builds use `-trimpath`, CGO disabled, `-ldflags "-s -w -X ...Version -X ...Commit"`. Node dependencies come from `npm ci` and the lockfile.
- Bit-for-bit reproducibility has not been verified.
- The [release policy](RELEASING.md) documents version tags, artifacts and verification. The workflow is configured to publish per-binary CycloneDX JSON SBOMs, SHA-256 checksums, BuildKit image SBOM/provenance attestations and keyless cosign signatures for both GHCR image indexes. It has **not run**; no published artifact, signature or attestation is verified. Binary archives have no independent signed provenance attestation. Existing Actions are pinned to commit SHAs and the workflow uses no secret besides `GITHUB_TOKEN`.
- Build and release Actions reuse the repository's existing commit-SHA pins (not refreshed or independently verified). The release image builds request BuildKit SBOM (`sbom: true`) and provenance (`mode=max`), then keyless cosign signing of the pushed index digest. Their presence and contents must be inspected after a real tag build. No vulnerability scan runs in the release workflow. Only the image publication job has `packages: write` and `id-token: write`; it uses `GITHUB_TOKEN` for GHCR on version-tag pushes after native CI passes.

## Native manager HTTPS (fakes only)

An external TLS proxy is optional when `manager.tls.acme` or an imported
`manager.tls.certFile`/`keyFile` pair terminates HTTPS in the manager. See the
[English ACME guide](guides/en/17-manager-tls.md),
[German guide](guides/de/17-manager-tls.md) and
[configuration reference](guides/en/12-configuration-reference.md#managertls-and-managertlsacme).
The default ACME CA is staging and is not publicly trusted. Plain HTTP outside
numeric loopback now requires explicit `manager.tls.allowPlainHttp`; the image
prototype default binds loopback. The shipped stack/compose remain on loopback
HTTP; native TLS requires configuring listener ports, external forwarding,
trust roots and startup grace period. No real deployment of this new mode was
performed.

What a stack change for an imported certificate involves (derived from the
[walkthrough](INSTALL-WALKTHROUGH.md), where the binary served HTTPS with an
imported certificate on loopback; **not run in a container**): mount the
certificate and key as Swarm secrets (uid/gid 65532, mode 0400) and point
`manager.tls.certFile`/`keyFile` at their `/run/secrets/...` paths; change the
service `command` to the TLS listen address; and change the healthcheck to
`-healthcheck -config /etc/dbcm/manager.json -listen <same address>`. The
shipped healthcheck has no `-config`, speaks plain HTTP and reports
`unhealthy: status 400` against a TLS listener, so Swarm would restart the
task. For a private CA the healthcheck also needs the CA in the container's
trust store (`SSL_CERT_FILE` pointing at a mounted file).

## Architecture validation and publication

[Build and test](../.github/workflows/build.yml) runs Go builds, vet, race tests and frontend build/check/tests on native `ubuntu-24.04` (amd64) and `ubuntu-24.04-arm` (arm64) runners. Each runner builds both Dockerfiles for its own architecture with Buildx into temporary OCI archives with SBOM/provenance, without login or push. The archives are validation outputs discarded with the runner, not downloadable release artifacts.

[Release](../.github/workflows/release.yml) calls the same checks before publishing archives or images. Only exact stable `vMAJOR.MINOR.PATCH` tags pass the tag guard. The workflow would publish two Linux archives, six per-binary CycloneDX SBOMs, checksums and the multi-platform manager/agent and `ghcr.io/<owner>/db-cluster-manager-jobs:<version>` images. Both images target `linux/amd64,linux/arm64`; the tag publication build uses QEMU for foreign-platform build steps. A multi-platform build is not native P0 evidence. No workflow has been run for this change and no registry publication is claimed; see [release policy](RELEASING.md).

See the [deployment architecture plan](../deploy/README.md) and [native amd64 P0 plan](TESTING.md#native-amd64-p0-evidence-plan). The owner must still choose an amd64 host or cloud VM for multi-node P0; no resource is provisioned by CI.

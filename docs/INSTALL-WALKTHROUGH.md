---
title: Independent INSTALL walkthrough (2026-12-01)
---

# Independent INSTALL walkthrough, 2026-12-01

Goal: follow [INSTALL.md](INSTALL.md), including the native HTTPS section and the three-replica HA stack, as an operator who knows Docker but not the code. Every step was taken from the page and the guides it links; where the page did not say what to do next or was wrong, that is a finding. Lab only through `bin/lab` with `dbcm-lab-` VMs; no foreign host, no release, no published image.

**Honest limits.** The reader was an agent session, not a human first-time reader. It did not read the Go code to decide what to do, but it did look into the lab scripts (`tests/p0/e9-phases.sh`, `tests/p0/common.sh`) once INSTALL.md gave no command, to see how earlier labs had solved the same step; such steps are marked "from the E9 script". The lab part stopped early (see "What ran"), so the HA deploy itself was **not** repeated: the HA commands written into INSTALL.md are either run here (marked) or taken from the E9/E12 lab scripts that ran them.

## What ran

| Step | Result |
| --- | --- |
| `bin/lab apply -vms 3 -cpus 2 -ram 4 -disk 20 -network lima:user-v2 --apply` | three arm64 VMs, Docker 29.10.1; m3's first provisioning failed (`apt-get` segmentation fault, then a read-only root file system) and needed a restart |
| Switch to rootful Docker (as the lab harness does), `docker swarm init --advertise-addr`, `docker swarm join-token manager`, `docker swarm join` | Swarm with m1 and m2 as managers; m3 joined only partly |
| `docker buildx build -f deploy/Dockerfile -t db-cluster-manager:local --build-arg VERSION=0.0.0-dev --load .` on m1 (INSTALL step 1) | worked, 1 min 14 s, image 98 MB |
| `docker save \| docker load` to m2 and m3 | worked |
| `-issue-peer-certs` **from the image** with a passphrase file (`docker run --rm --user ... -e DBCM_PEER_CA_PASSPHRASE="$(cat ca-pass)" -v "$PWD:/out" db-cluster-manager:local -issue-peer-certs /out/peers ...`) | worked; `ca.pem`, `ca.sealed`, three replica directories |
| HA `docker stack deploy` | **not run**: the host's data volume was 99 % full (12 GiB free); the sparse VM disks of m2 and m3 hit write I/O errors (`EXT4-fs (vda1): I/O error while writing superblock`, remounted read-only) and the Swarm lost its leader. Lab stopped; `bin/lab cleanup --apply` removed exactly the three VMs, the three unrelated Lima/Colima entries stayed intact. |
| `manager init` single instance, HA for three replicas with `-backup -recovery-key-out` (replica 1) and `-backup -recipient-key` (replicas 2, 3), compared with INSTALL and the printed instructions | done locally with the binary built from the commit (`go build ./cmd/manager`) |
| Native HTTPS with an imported certificate: `manager -config m.json -listen 127.0.0.1:18443` with `manager.tls.certFile/keyFile` (self-signed, `localhost`) | `curl --cacert cert.pem https://localhost:18443/api/v1/health` = `{"status":"ok"}`; plain HTTP to the same port = 400; `SSL_CERT_FILE=cert.pem manager -healthcheck -config m.json -listen ...` = exit 0; `manager -healthcheck -listen ...` **without** `-config` = `unhealthy: status 400` |
| ACME, S3 over HTTPS with `ca_pem`, Compose, binary archive, offline bundle with image | not run (no public DNS/CA, no MinIO, no release archive); text checked only |

## Findings (16)

Severity: **high** = an operator following the page ends up with a broken installation; **medium** = the page leaves the operator without the needed command or contradicts itself; **low** = wording, structure, missing hint. "Fixed" means fixed in this change.

| # | Severity | Where | Finding | State |
| --- | --- | --- | --- | --- |
| 1 | high | `manager init` HA output, step 3 | Told the operator to copy `manager-N/peer-bundle.pem` "into this node's local `/var/lib/dbcm/peer/`". That is a path **inside** the container; on the host `/var/lib/dbcm` is the parent of the volume base. The bundle belongs into the named volume `dbcm_manager-data-N`, otherwise the replica starts without its peer identity. | fixed (output names the volume; test `TestInitHAWithBackup` extended, red before the change) |
| 2 | high | INSTALL HA step 2 | "Initialize its local manager volume's `.../peer-bundle.pem`" without a command. A volume pre-filled by hand is no longer initialised from the image, so its root stays root-owned and uid 65532 cannot write the metastore. The E9 script needed `docker volume create`, `install` and `chown -R 65532:65532` on the mount point. | fixed (exact commands, from the E9 script) |
| 3 | medium | INSTALL HA heading and text, `deploy/stack-ha.yaml` header, `deploy/README.md`, operator runbook en/de, `init` output | Status contradicts itself: heading "static checks and in-process tests only", file header "has never run on Swarm", runbook "fake/static evidence only", while the same section says the stack ran in E9, and E12 ran rolling updates and certificate renewal that the text lists as "not covered". | fixed everywhere (anchors updated) |
| 4 | medium | INSTALL HA step 1 | "Same backup recovery public key" for all replicas, but not how. Answer: replica 1 `-recovery-key-out`, replicas 2 and 3 `-recipient-key` with `settings.backup.recipientKey` from `manager-1.json`. | fixed |
| 5 | medium | `init` HA output, INSTALL HA step 1 | Every replica's output repeats the secret and network creation; an operator following the output three times gets "already exists" on the second run. | fixed (output and INSTALL say "once") |
| 6 | medium | INSTALL HA step 2 | `-issue-peer-certs` shown only as a `manager` binary command, but the page's path has only the image; the passphrase minimum (12 characters) and that the secret file must hold the same value were missing. | fixed (image command, run in this walkthrough) |
| 7 | medium | INSTALL HA step 4 | Data-key recipients only via `manager -print-replica-key` and a raw `PUT`, without the `docker exec` form and without mentioning the UI page **Settings > Manager replicas and keyring**. | fixed |
| 8 | medium | INSTALL "Native manager HTTPS", `deploy/stack.yaml` | The shipped healthcheck (`-healthcheck -listen 127.0.0.1:8080`, no `-config`) speaks plain HTTP; against a TLS listener it fails with `status 400` (measured), so Swarm would restart a manager configured for native TLS. The page also gave no stack changes (cert/key secrets, command, healthcheck, trust root). | documented (stack change list, marked not run in a container); stack files unchanged |
| 9 | medium | INSTALL "Binary install" | Reads as a working install path, but no release archive exists, and without `-config` the binary runs in prototype mode (no state). | fixed (both stated, `-config` added) |
| 10 | low | INSTALL "Before you start" | Rootless Docker (default of Lima's `docker` template and of some distributions) not mentioned; the stacks need the rootful socket and Swarm networking. | fixed |
| 11 | low | INSTALL "Before you start" | `docker swarm join` without how to get the token (`docker swarm join-token manager`). | fixed |
| 12 | low | INSTALL "What the manager does today" | Configuration fields "documented in the header of `cmd/manager/main.go`": source code for an operator, while the configuration reference guide exists. | fixed (link to the guide) |
| 13 | low | INSTALL backups step 2 | `ca_pem` must be the PEM as one JSON string; no way to produce it was given. | fixed (`jq -Rs . ca.pem`) |
| 14 | low | INSTALL "Native manager HTTPS" | A bullet about release-workflow Action pins, SBOM and cosign sat inside the HTTPS section. | fixed (moved to "Image details") |
| 15 | low | INSTALL intro | "The new three-service HA stack ... remain unverified" contradicted E9/E12. | fixed |
| 16 | low | INSTALL intro | Claimed E16 was followed "by a reader who used only this page", while the E16 report says that reader knew the code and was not an independent novice. | fixed |

Also noticed, not changed (lab tool, not INSTALL): `bin/lab apply` gave up after 10 minutes on m3, whose provisioning had failed, and no check of host free disk was found in `bin/lab`. The likely cause of the corrupted VMs is the nearly full host volume under the sparse VM disks; this was not proven.

## Not verified

The HA deploy itself, setup token and administrator on the HA stack, data-key registration, native TLS inside the container, ACME, S3 over HTTPS with `ca_pem`, Compose, offline bundle with image, amd64. A repeat needs at least about 40 GiB free on the host before `bin/lab apply`.

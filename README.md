<p align="center">
  <img src="docs/assets/icon/logo-256.png" alt="Application icon: three database nodes connected as a cluster" width="128" height="128">
</p>

# cluster-manager

An AGPLv3, self-hosted manager for clusters and services, starting with MariaDB Galera on existing Docker Swarm clusters. The name is **cluster-manager** for now (owner decision 2026-10-25); the repository and folder stay `db-cluster-manager`. **Early implementation, not production software.** [v0.2.0](https://github.com/MagicalWig34653/db-cluster-manager/releases/tag/v0.2.0) is published (2026-12-24); its archive is the starting point of the install test, its images have not been installed.

[![Build](https://github.com/MagicalWig34653/db-cluster-manager/actions/workflows/build.yml/badge.svg)](https://github.com/MagicalWig34653/db-cluster-manager/actions/workflows/build.yml)
[![Docs](https://github.com/MagicalWig34653/db-cluster-manager/actions/workflows/docs-check.yml/badge.svg)](https://github.com/MagicalWig34653/db-cluster-manager/actions/workflows/docs-check.yml)
[Documentation site](https://magicalwig34653.github.io/db-cluster-manager/)

## Where it stands (2026-12-24)

- **Shown on test VMs with a real manager (arm64 only), in the web UI:** sign in, connect a Swarm, create and restart a MariaDB Galera cluster, back up, restore into a test instance (also to a point in time).
- **Shown with a real manager through the API only, not through the web UI:** detecting a node outage, recovering from a full outage, applying OS updates (Debian), restic host backups (S3).
- **Also shown:** three manager replicas, and setting up fresh servers (in the web UI only joining a Swarm).
- **Only tested against fakes or invented data:** logical (SQL export) backups (one container run aside), services, image builds, vulnerabilities, key rotation, notification delivery, dashboards, and most newer web pages, including those for patching and host backups.
- **Missing:** any run on an amd64 server, more users and roles, database and database-user management, adopting existing clusters, an observe-only mode for servers.

Releases are built by a tag-triggered [pipeline](docs/RELEASING.md). `main` is ahead of v0.2.0.

![Cluster detail page of the web UI](docs/assets/screenshots/real/real-cluster-detail.png)

*Real screenshot: the UI against a real manager on lab VMs (E13, 2026-10-30).*

## Features and verification status

Nothing has run on a production Swarm; the first Swarm trial has not started. **Real** = ran with the real manager (and agents and MariaDB 11.4 where needed) on dedicated Lima VMs (arm64), a few times, mostly once; **Fakes** = unit tests against fakes only; **Mock** = UI driven against invented data only; **Missing** = not built. "API" is the manager, "UI" the web interface. Lab records: [tests/p0/results](tests/p0/results/). Details: [current status](docs/STATUS.md). Setup and options: [user guides](docs/guides/en/index.md) and the [configuration reference](docs/guides/en/12-configuration-reference.md) ([Deutsch](docs/guides/de/12-configuration-reference.md)).

| Feature | API | UI |
| --- | --- | --- |
| First administrator, passkey sign-in (Chromium on `localhost`) | Real (E13, E16) | Real |
| Account recovery | Fakes | Mock |
| Further users and roles | Missing | Missing |
| Connect a Swarm, enroll hosts, deploy agents (mTLS) | Real (E4, E13) | Real |
| Revoke a host or agent | Fakes | Mock |
| Create a 3-node Galera cluster, rolling restart with approval | Real (E4, E13) | Real |
| Detect a node outage | Real (E4) | Mock |
| Full-outage diagnosis and recovery | Real (E6, E18) | Mock; no UI for recovery from a zero cluster UUID (Galera has lost the cluster's identity, for example after a total power loss) |
| Scale, MariaDB update, replace a node | Fakes | Mock |
| Delete a cluster | Real (E4 re-run) | Mock |
| SQL proxy and writer switch | Real, as a lab container (E5, E9, E12); the manager does not deploy it | Mock |
| Physical backup now, schedule, retention, inspection restore, point-in-time recovery | Real (E14, E16, E19) | Real |
| Logical backup (SQL export of selected databases) | Fakes and one container run (MariaDB 11.4, 2026-12-26); never run on VMs or through the UI | Mock (method choice in the schedule form) |
| Backup copy to a second target | Real (E14, E19) | Creating a copy: Missing; restore from it: Real |
| Restore a copy into a new cluster | Fakes | Mock |
| Back up and restore the manager itself | Fakes | Missing |
| Three manager replicas, leader loss, rolling redeploy | Real (E9, E12); no real version upgrade yet | — |
| Fresh-server setup over SSH | Real through the manager (E19); more distributions through a test harness (E17, E20, E22) | Real for joining a Swarm only |
| OS package reports / applying updates | Real (E17): reports with apt and dnf; approved apply with apt on Debian only. Not run: dnf apply, reboot after a kernel update, Galera guard | Mock |
| Host file backups with restic | Real (E17, S3 repository; schedule not run) | Mock; creating a source: Missing |
| Services, registries, image builds, image updates, vulnerabilities, notifications to mail or webhook, dashboards, host maintenance, drift | Fakes | Mock |
| Image composer | Catalog and four builds ran on a VM without the manager (E17) | Mock |
| Docker Engine update plans | Fakes; no package-version source, so no runbook export | Mock |
| Kubernetes, SSH cluster provisioning (experimental, off by default) | Fakes | Mock |
| Traefik and storage service types (SFTP, FTP, NFS, S3-compatible) | Fakes | Mock |
| A dedicated web server service type; adopting existing clusters; database and database-user management; observe-only server mode | Missing | Missing |

## Screenshots

Files named `real-*` show a real manager on lab VMs. All others come from the development mock server with invented data; they show the interface, not verified behaviour.

| Operations with approval and progress | Full-outage recovery plan |
| --- | --- |
| ![Operations list](docs/assets/screenshots/real/real-operations.png) | ![Full-outage diagnosis and recovery plan](docs/assets/screenshots/en-light-outage-recovery.png) |
| **Cluster wizard** | **Dark mode** |
| ![Cluster creation wizard](docs/assets/screenshots/real/real-wizard.png) | ![Cluster detail in dark mode](docs/assets/screenshots/en-dark-cluster-detail.png) |

| **Services (earlier mock capture: container request, plan, approval)** | **Image composer with Dockerfile and plan** |
| --- | --- |
| ![Services page](docs/assets/screenshots/en-light-services.png) | ![Image composer](docs/assets/screenshots/en-light-images.png) |
| Extended service forms, health and updates: [EN guide](docs/guides/en/13-services.md), [DE-Anleitung](docs/guides/de/13-services.md). New mock captures pending: sandbox blocks local ports and Chromium. | [DE/EN mock capture script](scripts/screenshots/services.mjs) (browser flow not executed) |
| **Host maintenance plan** | **Drift check** |
| ![Host maintenance plan](docs/assets/screenshots/en-light-host-maintenance.png) | ![Drift check](docs/assets/screenshots/en-light-drift.png) |
| **Replicas and keyring** | **Logical backup and retention** |
| ![Replicas and keyring](docs/assets/screenshots/en-light-keyring.png) | ![Backup schedule form](docs/assets/screenshots/en-light-backup-policy.png) |

| **Galera operation plan with approval digest (mock capture)** | **Proxy writer switch (mock capture)** |
| --- | --- |
| ![Galera operations card](docs/assets/screenshots/en-light-cluster-operation-plan-mock.png) | ![Proxy writer switch](docs/assets/screenshots/en-light-proxy-writer-mock.png) |
| **Data-key rotation preview (mock capture)** | **Metastore membership removal preview (mock capture)** |
| ![Data-key rotation](docs/assets/screenshots/en-light-key-rotation-mock.png) | ![Metastore membership](docs/assets/screenshots/en-light-metastore-membership-mock.png) |

| **Vulnerabilities: findings** | **Finding detail with proposal and plan** |
| --- | --- |
| ![Vulnerability findings](docs/assets/screenshots/en-light-vulnerabilities.png) | ![Finding detail with a proposal](docs/assets/screenshots/en-light-vulnerability-detail.png) |
| **Policy with the auto-approval warning** | **AI providers and the consent step** |
| ![Vulnerability policy](docs/assets/screenshots/en-light-vulnerability-policy.png) | ![AI providers and consent](docs/assets/screenshots/en-light-vulnerability-providers.png) |

More views, also in German, are in [docs/assets/screenshots](docs/assets/screenshots/) and in the user guides ([English](docs/guides/en/index.md), [Deutsch](docs/guides/de/index.md)). Docker Engine update plans are documented in [English](docs/guides/en/18-docker-engine-updates.md) and [German](docs/guides/de/18-docker-engine-updates.md); the shipping manager has no package-version source and cannot export a real runbook yet.

## Scope

Scope (2026-10-22, [ADR 0012](docs/decisions/0012-broadened-scope-platform.md)): Galera on Swarm is priority 1 and the first release target. Proposals for later releases include Kubernetes, web servers with detailed composition (for example Nginx + PHP with chosen extensions), storage protocol servers (SFTP, FTP, S3-compatible, NFS), generic containers, Traefik management, image builds with a managed or external registry, and Docker engine updates — operable through the UI with reviewable plans. Experimental Swarm host provisioning code and a Kubernetes script preview exist only with fake-test evidence ([ADR 0018](docs/decisions/0018-ssh-cluster-provisioning.md)).

The user deploys the manager; it deploys agents and database services. Swarm comes first, Kubernetes later. Local storage and replicated managers are required. Initial validation uses isolated Colima/Lima environments, not the user's existing Swarm.

## Development

Backend: Go for manager, agent and CLI. The [operator CLI guide](docs/guides/en/20-cli.md) ([Deutsch](docs/guides/de/20-cli.md)) covers contexts, session login and REST commands (fakes only). Monorepo with separate SvelteKit frontend source, distributed with the manager. The application icon is an Icon Composer document in [assets/icon](assets/icon/AppIcon.icon/icon.json); see [docs/DESIGN.md](docs/DESIGN.md#icon-and-screenshots) for how icon files and screenshots are produced.

Start with the [documentation](docs/index.md), [current status](docs/STATUS.md), and [release plan](docs/RELEASES.md). Claude Code: read [the bootstrap handover](docs/handoffs/CLAUDE-START.md) and [execution workplan](docs/WORKPLAN.md). Git initialization and public publication by Claude are authorized.

The repository is the source of truth; sessions are disposable. Technical documentation and code are English. The UI and user guides support German and English.

License: `AGPL-3.0-only` (SPDX), see [LICENSE](LICENSE).

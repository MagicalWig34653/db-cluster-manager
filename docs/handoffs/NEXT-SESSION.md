---
title: Hand-off for the next session
---

# Hand-off for the next session

State of 2026-12-03. Read this first, then `docs/STATUS.md` (per-topic sections, newest first), `docs/WORKPLAN.md`, `docs/ENTSCHEIDUNGEN.md` and `docs/RELEASE-CANDIDATE.md`. Nothing is tagged or published; a tag (for example `v0.1.0-rc1`) and any publication need the owner's approval.

## Where the project stands

Self-hosted service and cluster platform ("cluster-manager", provisional name; folder, repository and module path stay `db-cluster-manager`). Priority 1 is MariaDB Galera on Docker Swarm with a web UI, CLI, replicated managers and agents.

Verified on real lab VMs (Lima, arm64, Docker 29.9.2, MariaDB 11.4.13), with the result files under `tests/p0/results/`:

| Area | Evidence |
| --- | --- |
| Swarm Galera, host loss, manager failover, real manager and mTLS agents | E1-E8 |
| Zero-UUID incident, guided recovery (approval-gated), autoFailover, rolling update, certificate renewal | E12, E18 (autoRecover default off and policy-approved run) |
| Real-browser UI: setup, passkey, connect, enroll, create 3-node Galera, rolling restart, abort | E13 |
| Backup (S3/MinIO TLS and local), inspection restore, scheduled verify, retention, copy to a second target, failure cases | E14 |
| Point-in-time recovery: binlog archive, coverage check, approval, restore into an isolated instance | E15 (job helper), E16 (through manager and UI) |
| `INSTALL.md` walkthrough, German UI with real screenshots | E16 (by a reader who knew the code, not a novice) |
| Fresh-server bootstrap (Debian 12, AlmaLinux 9.8), image composer catalog and four builds, patch management with native agent, native restic, module registry | E17 |
| Agent port 7443 blips (not reproduced) | E18 |
| Restore of a backup copy (UI), archive schedule, PITR over several files, gap named in the proposal, bootstrap through API and UI wizard on a fresh Debian 12 | E19 |
| Backup copy to a real OpenSSH SFTP target; bootstrap on Ubuntu 24.04, Rocky 9, Alpine 3.22 and Debian 13 (with dedicated key and root lockdown) | E20 |

Image composer catalog: 2026.10.30-2, includes a Minecraft server (vanilla and Paper, EULA acceptance mandatory) and an optional Geyser/Floodgate crossplay add-on for Paper 26.3. Bedrock Dedicated Server is deliberately not included (see ADR 0026 addendum).

## Not verified (do not report these as working)

- Restore of a copy into a **new cluster** on VMs (implemented through `POST /backup-copies/{id}/restore` with fakes only; UI view `/backups/copy-restore` against the mock only, 2026-12-03; lab step `drive.mjs newcluster` prepared, never run), a missing manifest on real storage (job tests with fakes, 2026-12-03), the container agent and `join-manager` through the bootstrap, bootstrap on Ubuntu 22.04, AlmaLinux/Rocky 10, Alpine 3.19-3.21 and amd64. E20 (2026-12-03) ran the copy to a real OpenSSH SFTP server and the bootstrap on Ubuntu 24.04, Rocky 9, Alpine 3.22 and Debian 13 with lockdown.
- Release workflow (`docs/RELEASING.md`) has never run. Container images were not built in the release-candidate cycle.
- amd64 on real hosts (GitHub runners test amd64 in CI only), load tests, Kubernetes real runs.
- Real Bedrock client against the crossplay image; Geyser `transport` setting is not managed by the recipe.
- Web UI: patch management has a view (hosts, updates, history, poll, plans with propose/approve/apply/decline; branch `ui/patch-view`); groups/policy, image updates, restic source editing and restore, engine-guard details and the agent runtime panel exist (browser E2E against the mock backend, 2026-12-02); policy editing for image updates, creating/deleting restic sources and a run against a real manager are open.
- Hypothesis for the short "node became unknown" events right after agents are deployed (settling) is unproven.

## Open owner decisions

- Enrollment token for a not-yet-enrolled bootstrap host: decided 2026-11-07 (pre-issued at run start, ADR 0028 addendum, guide 27); implemented with fakes only, to be confirmed on a lab host.
- `autoRecover` is opt-in per cluster, default off; Phase 1 auto-approval deviates from "only if all positions are readable" (ADR 0029). Recommendation: leave it off.
- Whether and when to cut a release candidate for a separate test Swarm (needs a clean independent `INSTALL.md` run first).

## Next steps, in this order

1. E19 landed on branch `worktree-agent-ae7f803e7f86b152b` (merged with main on 2026-11-01); merge it and run the verify script.
2. Independent first-time-reader walkthrough of `INSTALL.md` (an agent that has not seen the code), including HTTPS backend and the HA stack.
3. Decide the enrollment-token gap with the owner (confirmed on a real host in E19: native agent step fails before the Swarm join, and a joined node is refused; options in the E19 result).
4. UI views behind the module switches: done in the mock (patch groups/policy, image updates, restic source edit/restore, engine-guard details, runtime panel); next is a run against the real manager (lab) and the remaining gaps in STATUS.
5. Release dry run in a fork or with a throwaway tag only after owner approval; build and test the container images.
6. Galera update/resize through the service API and the canary executor exist with fakes (2026-12-03, ADR 0032); run both on lab VMs, together with the restore of a copy into a new cluster (E19 layout, then `node drive.mjs newcluster` through the UI view; blocked on 2026-12-03 because the host had only 6-10 GiB free disk). Then SBOM and rescan, real Kubernetes after the Swarm gates.
7. After all features exist (owner decision, 2026-11-03): redesign navigation and operation. "Cluster", "Swarm" and "Kubernetes" are separate top-level entries today although Swarm and Kubernetes are clusters too, which confuses. The owner wants the new structure designed by the model `gpt-6-astra`; visual style may follow the owner's project `/Users/linolaske/Documents/Code Projekte/PhpstormProjects/timetrack-pwa` (read only, never change it). Not started.

## Working rules that matter

- Communicate with the owner in German; code and technical docs in English; UI and guides in German and English.
- Quality over quantity: small diffs, no speculative abstractions, remove dead code. Optional features are switchable modules and default to off (`internal/modules`, ADR 0030).
- Lab limits: combined 16 GB RAM, 50% host CPU, about 100 GB SSD; at least 40 GiB free disk and load below 40 before a lab run. Only `dbcm-lab-` VMs through `bin/lab`; end with `bin/lab cleanup --apply`. Never touch unrelated Lima/Colima profiles, never prune Docker globally, no production credentials in tests or tracked files.
- Never report an unexecuted check as passing; update `STATUS.md` and `WORKPLAN.md` with actual results.
- Git: worktree per agent, integrate on branch `integration`, run the full verify (gofmt, `go vet`, `go test -race -count=1 -p 2 ./...`, `scripts/check_docs.py`, `npm run check`, vitest, `npm run build`), then `git push origin integration:main`. No force pushes, no attribution lines, no secrets. `npm run build` deletes `internal/webui/assets/.gitkeep`; `touch` it afterwards. `go test` can be flaky under host load above about 25; wait for low load.
- Host disk: a Time Machine local snapshot can hold freed space for hours. Big non-project consumers (Xcode DerivedData, `~/Library/Caches`, CoreSimulator, loose folders in `/private/tmp/claude-501`) are not ours to delete without the owner's say.
- Codex was unavailable during this phase (usage limit); Claude agents were used instead.

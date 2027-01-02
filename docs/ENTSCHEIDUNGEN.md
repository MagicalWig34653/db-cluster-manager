# Decisions and remaining questions

Updated: 2026-10-26. [Requirements](KONZEPT.md) are the canonical detailed record of confirmed user choices. [ADR 0001](decisions/0001-product-direction.md) records the resulting product direction.

## Server map and server pages (2026-12-29, card 00CFF02C)

Built after the owner approved the visualization draft on 2026-12-28 (question D2C0362B). Colours and navigation stay (ADC0A84B).

- **The host table is replaced**, not supplemented: the route stays `/hosts`, the entry is called "Server", with a map tab, a load tab and one page per server. Reason: one way to each thing.
- **Read-only host report** (`collect-host`, capability `host-report`): load, memory, disk, uptime, containers with published ports and networks. No environment variables, commands, mounts or labels, so no secret can travel. Alternative: extend the metrics collector with Docker inspect output; rejected because it carries all of those.
- **Unknown is never zero.** A value the agent could not read is shown as "unbekannt".
- **Reports live in the leader's memory**, not in the replicated store. Reason: a report every few seconds would grow the Raft log for data that is replaced by the next poll. Limit: after a leader change the pages wait for the next poll.
- **Silent after one minute** without a report; the last values are marked as old. An agent without the capability is reported as outdated, not as silent.
- **Host metrics are now recorded** from these reports, so the existing "disk almost full" default alert receives data for the first time.
- **No MCP tools here**; read-only server list and detail for assistants belong to card K4.
- **The agent service switches the image health check off.** It runs the product image, whose check probes a manager, so Swarm replaced every agent about every 45 s (found while testing these pages). Rejected: a health check for the agent, which needs a listener or a state file it does not have. Existing services are not changed by "Deploy agents"; the fix for them is in the troubleshooting guide.

## Dead ends in the web UI (2027-01-02)

- **A failed operation offers "Abort operation".** The manager keeps its locks until it is aborted, so the next operation was refused and only the CLI could end it. An operation whose locks are already released can be aborted too; that only closes the record.
- **A refused recovery request can be repeated** without reloading the page; the button disappears only once a plan exists.
- **A backup schedule can be edited only after the stored one was loaded.** Rejected: an editable form with defaults, because saving it replaces the real schedule.

## Unverified pages and alerts without data (2026-12-28, card E5A24127)

- Unfinished pages are marked "unverified", not hidden. Reason: they work against fakes and can be tried; hiding them would also hide them from the person who has to check them. The list of proven pages is the only source (`web/src/lib/verification.ts`), so whatever is not listed is marked.
- A rule that never had a series raises no notification while nothing could deliver one (no collector for the metric, or no cluster to observe). The state stays unknown, never ok. Rejected: making these rules quiet, which would also hide a source that fails once it exists.

- 2026-12-31: the method "logical" is marked "unverified" in the UI instead of changing the status claim. Reason: its one run with real binaries (container, 2026-12-26) did not use the web UI or a Swarm. The missing warnings are named once, on the notifications page. The test message carries the language of the requesting UI (`language`, default English). Rejected: a bilingual message, and a manager-wide language setting nobody asked for.

## One-command installation (2026-12-28, card 2E277CF9)

`deploy/setup.sh` installs the release binaries as a systemd service with HTTPS from a private CA; `deploy/settings.sh` changes settings. Rejected: a container install (needs Docker on a fresh server and published images) and a self-signed certificate without CA (browsers refuse passkeys). `/etc/dbcm/setup.conf` is the only source; all other files are generated from it. A host name without a dot gets `.internal`, because the passkey library rejects single labels. A rollback restores binaries and configuration and keeps the current data; the rollback point moves only when the release changes, so running `setup.sh` again (certificate renewal) keeps it. Rejected: keeping several earlier states, which nobody asked for. A metadata backup recorded without an origin proof no longer postpones the next one, and none is written before the data key has its recovery envelope (both would otherwise leave only backups that cannot be imported).

## Review correction mechanisms (2026-11-17; static evidence only)

Backup inspection pins and retention reservations now contend through the same backup record version in replicated transactions. A process-local mutex was rejected because it would not fence another manager after a leadership change. Reservations remain durable until cleanup finishes. Metrics archive readers use copied metadata plus Store-lock-protected file pins; pending uploads also block retention, with sample admission refusing work when the disk budget is exhausted. Holding the Store lock across remote uploads was rejected because it would block ingestion and queries for network latency. SFTP publication now requires atomic `posix-rename`; deleting the destination before ordinary rename was rejected because a disconnect destroys the previous backup. These mechanisms follow the existing safety requirements; they do not introduce new product permissions or automatic recovery. Regression tests were authored but not executed under the owner's command restrictions. [The report](../BERICHT-FIXES.md) lists limitations and the caller's verification steps.

**Bootstrap service user without subordinate IDs (2026-12-05, lab E22 on VMs):** the `service-user` step creates the account with `useradd -K SUB_UID_COUNT=0 -K SUB_GID_COUNT=0` and falls back to busybox `adduser` only where `useradd` is missing. Reason: on Rocky 10.3 `useradd` exited 16 (`Can't get unique subordinate UID range`) because another account's range covered the whole allocation window, and the old `|| adduser` fallback hid that message. The service user runs no rootless containers. Rejected: editing `/etc/subuid` on the managed host (changes another account's configuration).

## Shared document store package (2026-12-22)

- `internal/docstore` holds the metastore adapter (`KV`, `KVPut`, `MetastoreKV`, `MemoryKV`, `ErrConflict`) and the plan store helpers of `patch` and `imageupdate`; `vuln`, `patch` and `imageupdate` use it. Reason: the helpers were verbatim copies and `imageupdate` imported `vuln` only for the adapter (card 5F370444). Each service keeps its own `ErrConflict`; collection names and stored JSON are unchanged, so no migration.

## Tables, operation names and confirmations in the web UI (2026-12-25, card F9FA128A)

- A table that does not fit never scrolls sideways: cells wrap first, then every row becomes a block with the column heading above each value (`web/src/lib/stack-table.ts`). Reason: the HIG audit found names and actions hidden behind sideways scrolling.
- A revoke confirmation is a row of its own below the record, so asking does not re-lay out the table.
- Operation and step kinds are translated in `web/src/lib/names.ts`; a unit test reads the Go sources and fails for a kind without a name.
- Raw step notes and conditions from the manager are no longer shown; they are technical English with configuration keys. API and audit data are unchanged.
- Drift, risk and event texts carry no API calls or configuration keys.
- 2026-12-25 (after acceptance): event and notification texts of the cluster repair, automatic recovery, leader change and backup schedule also carry no database internals (positions, state UUID, SST); `internal/manager/plain_texts_test.go` checks the repair and policy events. The exact positions stay in the outage diagnosis. Events already stored keep their old wording; rewriting them was rejected because events are a record.
- 2026-12-31 (second acceptance follow-up): the sentences about a failed node, cluster or service and about manager membership carry no status variables, reason codes, update states or raw error texts either; `internal/manager/plain_texts_test.go` checks those events and notifications. The raw values stay in the cluster health view, the outage diagnosis, notification details and audit data. The same applies to image updates: the page names policy, kind, source, route and runner in everyday words and shows a general sentence instead of an unknown technical error. Reason: the raw text helps nobody at the screen. Rejected: translating only in the web UI, because mail and webhook notifications would keep the raw text. Backup, archive, copy and restore test events followed on 2027-01-01 (see below).
- 2027-01-01: messages about scheduled backups, change-log archive runs, manager data backups, backup copies, retention and restore tests name the cluster and a plain reason; the raw error goes to the manager log, record IDs stay in notification details. `internal/manager/plain_backup_texts_test.go` checks them. Not covered: messages about a user's own actions (requested, started, planned), the repair messages of the damaged-state recovery (English, carry operation IDs), vulnerability notifications.
- 2026-12-25: the choice on the cluster page uses the same names as the operations list (one name per operation); Swarm update states and backup run states are shown as words.

## Confirmed direction

**Native host backups (X14, 2026-10-27):** The owner requested restic for individual managed hosts and external hosts without cluster membership. [ADR 0022](decisions/0022-native-restic-host-backups.md) records the CLI JSON, secret handling, host transport and restore mechanisms, plus the fake-only implementation limits. External SSH has a fake-tested adapter; real SSH/restic evidence, external agent enrollment, managed-agent secret delivery and UI remain open, not a support claim.

**E9 zero-UUID response (2026-10-26, implementation verified with fakes):** A reported Primary component with the zero Galera state UUID is a critical incident and unsafe as donor/quorum evidence. It still blocks full-outage recovery and does not trigger automatic repair. The outage API returns a stable 409 reason. Alternatives considered: treat the node as healthy (misses the SST/IST failure) or treat the component as absent (could enable recovery while it still serves writes). E9 provides the real failure observation; the new behavior has unit tests only, with no repair verified on VMs.

The operator CLI increment uses the existing session-cookie REST API, keeps tokens out of command arguments and context files, and requires explicit digest approval ([ADR 0020](decisions/0020-operator-cli.md), 2026-10-26, fakes only). General operator API tokens remain unavailable in the manager.

Swarm-native deployment first; manager-deployed agent services; multiple Swarms; local storage; manager HA with at least three instances; MariaDB Galera first; small installations; staged releases; AGPLv3; English technical documentation/code and bilingual UI/user guides. The earlier external-Docker-first suggestion is superseded.

Automatic single-node replacement is allowed by policy/capacity. Full-cluster recovery and major upgrades require explicit approval. Cross-cluster copies have one source and no automatic promotion. All detailed defaults are recorded in the requirements rather than duplicated here.

**Scope broadened (2026-10-22, [ADR 0012](decisions/0012-broadened-scope-platform.md)):** the product becomes a general self-hosted platform for clusters and services: Swarm or Kubernetes (including provisioning new clusters), additional server types (web servers with detailed composition, storage protocol servers, generic containers, optionally Traefik), image building with a managed or external registry, and Docker engine updates — fully operable through the UI while keeping the system understandable. MariaDB Galera remains priority 1; R1 scope and gates are unchanged. Requirements: X01–X12 in [KONZEPT.md](KONZEPT.md#scope-extension). A09 is partly superseded by X09.

**Technical decisions of 2026-10-23 (proposed, fakes-only evidence):** data-key distribution through a replicated keyring with per-replica and recovery-key envelopes, administrator registration of replicas, metastore peer mTLS and certificate deny-list distribution to the agents ([ADR 0013](decisions/0013-replica-keys-peer-tls-and-revocation.md)); keyed backup chunk digests in manifest format 2 ([ADR 0009 amendment](decisions/0009-cluster-backup-method.md)). Approving a guided full-outage recovery needs the new `recover` permission (administrator preset only). Host maintenance never reboots or drains a host and does not change its Swarm availability (consistent with the open X09 question below).

**Packaging decision of 2026-10-23 (proposed, static checks only):** the managed-mode manager container mounts the local Docker socket on one pinned Swarm manager node, runs non-root with the socket group, read-only and without capabilities, on the host network with a loopback-only API; configuration comes from `manager init` as a non-secret Swarm config ([ADR 0014](decisions/0014-manager-container-docker-access.md)).

**Proxy writer decision of 2026-10-25 (fakes only):** E8 showed independent stable proxies choose different writers. [ADR 0017](decisions/0017-coordinated-proxy-writer.md) records a replicated manager choice with an all-member freeze and acknowledgement before a writer change. A partitioned member blocks failover; no automatic fencing or E8 rerun exists yet.

**W10 provisioning experiment (2026-10-25, fakes only):** [ADR 0018](decisions/0018-ssh-cluster-provisioning.md) records SSH host preflight, sealed credentials, reviewed scripts, two digest checks, the term-fenced operation runner and a confirmed-host ownership manifest. Swarm is the only executable variant behind an explicit manager flag; the separately flagged k3s variant is a script preview. No real host was contacted, and this does not settle Kubernetes timing or distribution support.

**Release pipeline mechanism (2026-10-26, static checks only):** [RELEASING.md](RELEASING.md) defines stable SemVer tags and a CI pipeline for Linux archives and two multi-platform images. The existing Buildx action supplies image SBOM/provenance; a pinned CycloneDX Go tool produces per-binary dependency SBOMs; a pinned cosign Go tool signs image digests with GitHub OIDC. Alternatives considered: introducing new SBOM/cosign/attestation Actions (would require new SHA pins against this task's constraint), module-wide SBOMs (would include dependencies absent from individual binaries), and unsigned tag-only images (would leave consumers without a signature). `actionlint`, Python unit tests and static deployment guards passed locally; the workflow, tool downloads, actual attestations and signatures remain unverified. Binary archive provenance is still open.

**OS patch management and native agent (owner decision 2026-10-27, [ADR 0023](decisions/0023-os-patch-management.md), requirement X15):** The manager gets general patch management for servers, modelled on PatchMon. The owner explicitly approves installing an agent directly in the host OS (native binary, systemd service) where necessary, in addition to the Docker-based agent. Constraints: (1) installation only through a reviewed plan delivered with the SSH provisioning approach (ADR 0018: preflight, sealed credentials, digest-bound approval, binary checksum verified on the host); (2) enrollment only with the existing one-time token and mTLS flow, token on stdin only; (3) report-only is the default and the report mode runs as a dedicated unprivileged user under a hardened unit, while applying runs as root and only when the unit is installed in apply mode; (4) packages change only through an approved plan with explicit package lists, inside maintenance windows, and a reboot never happens unless the policy says so; (5) a Galera member is never patched or rebooted without cluster planner coordination; (6) the native agent does not use the Docker socket and does not replace the Docker agent on Swarm nodes; (7) removal of the native agent must be possible and is documented.

**Owner decisions of 2026-10-27:** (1) amd64 verification runs on GitHub-hosted runners (CI), not on owner hardware or a cloud VM; Swarm/Galera load evidence on amd64 stays limited to what runners allow. (2) AI-assisted vulnerability response defaults to *approval mode*: a plan is generated and, after one explicit approval per incident, executed; `notify_only` stays selectable. Execution intent IDs and audit remain mandatory. (3) Docker updates may be executed through the Docker socket in the manner of Watchtower (pull a newer image, update the service/container, health check, roll back on failure). Interpretation, not yet confirmed: this covers image/service updates; upgrading the Docker engine itself stays a reviewed plan (ADR 0019) because the lab boundaries forbid engine upgrades. Implementation follows as a separate work package; the socket access must stay opt-in, allow-listed and journaled. (4) File headers keep SPDX identifiers without a copyright-holder name.

**Native agent for further features (owner, 2026-10-27):** Besides patch management, other host-level features may run through the native (systemd) agent instead of the Docker container agent, where that fits better (for example restic with host paths and an SSH client, host maintenance, node diagnostics). Binding constraint: it must always be clearly visible whether a function runs through the native agent or the container agent: each agent reports its runtime kind (`native` or `container`) and capability list, the API and later the UI show it per host and per function, and operations record which runtime executed them. The Docker container agent stays the default for Swarm objects. Moving a function needs an explicit mapping, tests and docs; nothing moves silently.

Implementation of the Docker update decision (interpretation as stated above, image/service updates of managed objects only): [ADR 0025](decisions/0025-image-update-service.md), requirement X16 (fakes only).

Implementation of the native-agent decision: [ADR 0024](decisions/0024-agent-runtimes.md) (explicit runtimes, capability table, no silent fallback; fakes only).

**Owner additions of 2026-10-29:** (1) Fresh servers: the manager must be able to manage completely fresh servers. The operator enters root SSH credentials and the manager installs everything needed (OS preparation, container runtime or Kubernetes, native and/or container agent, enrollment) through the reviewed SSH plan flow of ADR 0018 with preflight, sealed credentials, digest checks and explicit approval; no silent changes, credentials are write-only and not stored after the run unless sealed by the operator. (2) Image composer: the contents of a service image are assembled by point-and-click from components, for example for a web server the distribution/base, nginx with version and settings, PHP with version, selectable extensions and php.ini settings; the result is a reviewed build recipe for the image build service (X08) with SBOM, scan and registry push, plus variants per distro. Both build on ADR 0018 and X08; detailed work packages follow. Part 1 is specified as X18 and [ADR 0027](decisions/0027-fresh-server-bootstrap.md) (simulated host only).

Implementation of the image composer: [ADR 0026](decisions/0026-image-composer.md), requirement X17 (fakes only; catalog unverified, no real build).

**Owner decisions of 2026-10-30:** (1) Galera zero-UUID recovery (E12): the owner delegated the design. Decision: the manager offers a guided *full-cluster recovery* operation (read all positions, mandatory pre-recovery backup/snapshot of data directories, choose the highest-seqno node, bootstrap with a new state UUID, SST for the others). The default is approval-gated; a per-cluster opt-in policy `autoRecover` may run it without approval only when every node's position is readable and the highest seqno is unique, and every run, approved or automatic, notifies the admins before and after and is journaled. Anything ambiguous (equal top seqno, unreadable positions, diverged data directories) always needs approval. This is the product-level approval AGENTS.md requires for full-cluster recovery; it does not extend to major upgrades. (2) The Docker *engine* is updated by the system-wide patch management (X15, ADR 0023) like any other OS package, with the Galera/Swarm guards; the Docker update module (X16, ADR 0025) handles container images only. ADR 0019 stays the plan format for engine changes that need special handling. (3) All remaining open points are delegated to the implementing side: Kubernetes follows after the Swarm gates, no managed registry/BuildKit yet (external registries first), AI feeds/models stay configurable with CLI providers opt-in, composer Go payloads via a digest-pinned payload image, amd64 verification via GitHub runners.

**Claude API calls (2026-12-22, implementing side, card 2228BFD0):** (1) `refusal`, `max_tokens` and `model_context_window_exceeded` are errors, so partial text is never parsed as a proposal; reason: Claude 5.6 answers with these as HTTP 200. (2) `output_config.effort` is sent as `medium`, the documented default for 5.6, so it cannot change silently with a model; omitted for Haiku 4.x, Sonnet 4.x up to 4.5, Opus 4.0/4.1 and Claude 3, which reject it. (3) The Claude API default output cap is 16000 (was 2048) because thinking counts against it; a configured `maxOutputTokens` wins. Other providers keep 2048.

## Remaining product decisions

- Final project name/GitHub owner, release naming and Pages setup. Public visibility and Git initialization/public push by Claude are explicitly authorized.
- Copyright identity (the license is decided: `AGPL-3.0-only`, confirmed again by the owner on 2026-10-25; the copyright holder name for file headers is still open, SPDX identifiers are used meanwhile).
- Choose initial supported database/Docker versions and LTS/Rolling mapping. Go and the monorepo are confirmed; see ADR 0002.
- Numerical recovery objectives (RPO/RTO), failure detection/replacement delays, retention/storage defaults beyond metrics.
- Initial DNS provider integrations; email delivery setup and webhook authentication.
- Exact host selection precedence, available-capacity definition and admission/eviction behavior.
- Query collection default, SQL redaction and query-log retention.
- Credential export/import behavior and separate phpMyAdmin-login policy.
- Confirm the proposed release allocation after feasibility work; staged releases themselves are approved.

## Open decisions from the scope extension

None of these is decided. Ask the owner one focused question at a time when the dependent work becomes current; R1 work does not depend on them.

- **Docker engine update boundaries (X09, supersedes A09 in part).** Who restarts hosts (always the user, or the manager after opt-in)? Which steps may run automatically (for example in maintenance windows) and which always need approval? Are OS package updates beyond the Docker engine in scope? Which installation methods are supported (distribution packages, Docker's repository, others)? Until confirmed, the manager performs no host restarts and no unattended engine updates. [ADR 0019](decisions/0019-docker-engine-update-plans.md) proposes plans and an operator-only runbook; the shipping manager has no package-version source and export remains blocked.
- **Product name (decided 2026-10-25, provisional).** The product is called **cluster-manager** for now; the repository and folder name stay `db-cluster-manager` and the Go module path is unchanged. A final brand name and a repository rename can still follow later.
- **Kubernetes timing.** [ADR 0016](decisions/0016-kubernetes-groundwork.md) records opt-in W10 groundwork and open implementation alternatives; it does not settle timing or distribution support. Whether Kubernetes (X02) stays after the service-type, build and storage phases (proposed R9) or moves earlier; which distributions to support first (for example k3s, kubeadm, existing managed clusters).
- **Managed registry implementation.** For example CNCF Distribution (`registry`), Harbor, Zot or another; criteria: resource use within the lab budget, multi-architecture, garbage collection, authentication, replication to external registries, license.
- **Build tool.** BuildKit (proposed) vs alternatives such as Buildah/Podman, Kaniko or ko-style builders; rootless operation, build host placement, cache limits, multi-architecture (emulation vs native builders).
- **Web server composition scope (X04).** Supported web servers (Nginx only first, or also Apache/Caddy), PHP distribution source (official images vs distribution packages), curated extension list vs arbitrary PECL/source builds, config editing depth (templates vs free-form files), multiple sites per instance.
- **Storage server scope (X05).** Which protocols first; NFS feasibility under Swarm; whether S3-compatible storage is a managed third-party server (license check required) or an external integration.
- **Traefik scope (X07).** Manager-deployed Traefik only, or adoption of an existing user-managed Traefik; overlap with the R1/R2 database endpoint proxies.
- **AI-assisted vulnerability response (X13, [ADR 0015](decisions/0015-ai-assisted-vulnerability-response.md), proposed 2026-10-23).** (a) Provider login mechanics: how Claude Code and Codex CLI logins work on a server (device login, token storage/refresh, sandboxed subprocess without cluster access). (b) Legal and licensing: whether the providers' terms allow subscription CLI logins in unattended use; otherwise API keys and OpenAI-compatible endpoints only. (c) Feeds: which first (NVD, OSV, distribution and upstream feeds), rate limits, data licensing, offline mirror. (d) Default policy: approval-required as default, whether any auto-apply ships in the first version and which severities/service types may qualify (databases, major upgrades and Galera quorum rules never). (e) Minimum local-model quality and whether a rule-based mitigation catalog comes first. (f) Inventory scope for images the manager did not build. Status 2026-10-24: W11 groundwork exists with fakes only and is not wired into the manager, so still no data leaves it; it uses `notify_only` as default (stricter than (d), to confirm), offers `auto_for_policy` only as an explicit opt-in, marks CLI logins experimental (a, b open), has adapters for OSV, GitHub, NVD and KEV without default URLs (c open) and matches images the manager did not build by name and tag only (f open).
- **Order of R6–R9 relative to R2–R5** in [RELEASES.md](RELEASES.md#scope-extension-phases-proposal).
- **License implications of bundled third-party images** are unchanged in principle: each image and recipe keeps its upstream license; document per type, and do not redistribute images whose terms forbid it.

## Technical decisions requiring evidence

| Topic | Required output |
| --- | --- |
| Manager HA without shared storage | Replicated metadata/secret store, coordination/fencing, recovery and membership ADR |
| Swarm ownership and node-local data | Manager/agent/scheduler responsibility and returning-host behavior ADR |
| Endpoint HA | Proxy selection, DNS/VIP feasibility, client failover and latency-routing evidence |
| Warm and periodic reserves | Membership semantics, refresh strategy, catch-up thresholds and full-transfer fallback |
| Backups and PITR | Consistent backup/log positions, version support, tested restore pipeline and retention coupling |
| Cross-cluster copies | Supported source/target matrix, filters, account/DDL behavior and lag handling |
| Standalone migration | Compatibility preflight, port handover, cutover checks and limits of rollback |
| Manager recovery | Key recovery, old-manager fencing, passkey origin and live-state reconciliation |
| Telemetry | Embedded storage/aggregation, archive index, bounded cache and access control |
| Multi-architecture | Native ARM64 and actual AMD64 validation strategy within local limits |
| Service-type definition | Format (Go code plus schema vs data-only), versioning, how Galera's explicit safety logic is expressed, UI schema generation |
| Image builds and supply chain | Reproducibility limits, SBOM format, scan tool integration, signing (for example cosign), build isolation and cache budget |
| Kubernetes back end and provisioning | Storage identity for stateful types, SSH/agent bootstrap security, removal and cleanup |

Ask one focused question at a time and wait for the user's response. Do not ask a new question while continuing decisions dependent on its answer. Technical experiments may resolve implementation choices without turning them into unnecessary product questions.

## Release job and an existing release (2026-12-25)

If a release or draft already exists for the tag, the release job uploads the assets (`--clobber`) and keeps title, notes and draft state; generated notes are filled in only when the notes are empty. `gh release create` failed on a release made by hand and left it without assets. A draft is not published automatically. Test: `scripts/test-release-step.sh`.

## HIG medium and minor findings (2026-12-25, card 07FA146E)

- **Menu grouping (M1) and overview order (M2) are not built.** Both change the look of the app; the rule is picture first, build after the owner's yes, and design card ADC0A84B redraws this navigation at the end. Only a picture proposal exists.
- **Image base digest stays a typed field (part of M9).** Choosing it needs a registry lookup, which is a new function.
- **Manager texts are translated in the UI** by known sentence (`web/src/lib/manager-text.ts`); unknown text is shown unchanged. Alternative: message codes from the manager API, which changes the API and every producer; do that when the API is touched anyway.
- **Schedules are chosen from presets**, a cron expression is only for the unusual case, so no stored schedule is rewritten.
- **One solid primary button per view.** Repeated row actions and secondary forms use the outline style; a selected option (`aria-pressed`) does not count as an action.

## First usable version (2026-12-26, owner input of 2026-12-25)

Owner scope: install the manager, click through it, put agents on all servers and let an AI inspect them read-only over MCP, with much visualization; finding vulnerabilities belongs to it. Swarm and Galera management follow, then Kubernetes.

Planning decisions for the work cards (reason: smallest usable path, each step testable):

- Order: one-command install (with the inventory gaps alongside), agents, server pages, read-only MCP, vulnerabilities, then Swarm and Galera pictures. The security review findings are fixed.
- The server pages replace the hosts table; there is no second page for the same content.
- amd64 install smokes run on hosted CI runners; no owner server is needed for them.

Corrected 2026-12-27:

- An agent is added with one command shown in the UI, on every server (with or without Swarm, amd64 and arm64). It only observes and cannot change anything. This was already part of the owner input of 2026-12-25, not an open decision.
- AI access extends the existing `cli mcp`, no second server: its own revocable key, for which the manager itself refuses every change. Reason: a CLI session carries all rights of the account, including the UPS write tools.

Open owner decisions: where the manager runs, and approval of the visualization draft.

- 2026-12-28: the outdated "no release" statements belong to the first-version gap card, not to a second cleanup card. Reason: one piece of work, one card.

## 2026-12-26: UPS devices through NUT (card AC8C82CB)

- **Read-only by construction:** the client has no `SET`, `INSTCMD` or `FSD`. Reason: owner's approval covers reading only.
- **MCP as `cli mcp`** (stdio, session of the CLI context, same REST API and therefore same rights). Reason: the product had no MCP server yet; this needs no new authentication. MCP tools take no password, so no secret passes through an assistant.
- **Certificate pinned on first use** for `STARTTLS`; upsd certificates are usually self-signed.
- **A stored password is reused only for the same address, port and user** and is sealed together with them, so neither an edit nor a concurrent edit can send it elsewhere.
- **The password is sent only after `ACCESS-DENIED`** (security review): upsd reads without it, so a normal poll never puts it on the wire. Alternative: send at connect, as other NUT clients do.
- **Another certificate needs an explicit yes** (security review). Re-entering the password or renaming a device keeps the remembered one, and accepting another one never takes the stored password along (MCP can set the flag but has no password). Remaining limit: the first contact cannot be verified.
- **`ups_discover` returns no server descriptions**, so a NUT server cannot put instructions in front of an assistant.
- **Own evaluator for the UPS rules**, polled every 5 s: the first power failure is told at once. "Power is back" waits for 60 s of stable power and counts short interruptions.
- **Rights:** viewers and operators read, administrators manage.
- "Access refused" can only appear on servers that restrict reading; upsd normally accepts any password for reading. The help page says so.

## Proof of origin for backups and certificate revocation (2026-12-25)

- Backups and metadata exports must prove that this installation wrote them; the proof uses a key derived from the recovery key ([ADR 0033](decisions/0033-backup-origin.md)). Reason: encryption for a public key alone says nothing about the writer, and recovery must not need a further secret. Objects without the proof are refused.
- Certificate revocation is checked for every agent command, not only when the connection is opened. Reason: a revocation must take effect immediately, also for long-lived connections.
- 2026-12-26: logical dumps are loaded with `mariadb --sandbox`. Reason: a dump needs SQL only, so client commands for the shell and files stay off as a second line behind the proof of origin. Needs a MariaDB client 11.4.2 or newer in the jobs image (shipped: 11.4.13).
- 2026-12-27: a backup without any proof of origin is refused with its own reason (message "made before the update …", API reason `backup_no_origin`), a wrong proof keeps the old one. Reason: people with older backups must not be led to suspect a wrong key or an attack.
- 2026-12-27 (owner): no way to restore backups made before this change; they stay refused and a new backup is made right after the update.

## Server map and server pages (2026-12-29, card 00CFF02C)

- **From five servers on, one numbered line per group of connected servers** replaces a line per pair; up to four servers the map stays as drafted. Reason: eight servers on one network make 28 pairs, which nobody can follow.
- **`GET /hosts` answers `withheld: true`** when servers exist and the caller may read none. Reason: an empty list read as "there are no servers"; the pages now name the missing role. It tells only that servers exist, not which or how many. Alternative: answer 403, which would break clients that expect the filtered list.
- 2027-01-01: disconnecting a server keeps the "unverified" note on the server page, where the action moved from the host table. Reason: the marking decision of card E5A24127 covers the action, not the table.

## CI does not test the same files twice (2027-01-02)

- A push to `main` first looks for the green pull request run of exactly the same files (`scripts/green_tree.py`). Found: the native builds do not start again. Anything unclear (the branch did not contain `main`, a job missing or red, a run older than 24 hours, changed dependencies, no answer from GitHub) gets a full run. Releases and runs by hand always run in full. Reason: runners are scarce, and all nine runs on `main` since 2026-12-28 repeated the pull request run. No test is removed.
- A newer commit cancels the run of its pull request. On `main` one run at a time and only the newest commit waits; a run that started always finishes. Consequence: a replaced commit has no result of its own.

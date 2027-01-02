# Current status

Updated: 2027-01-02.

Start of a new session: read the summary below; lab rules are in [TESTING](TESTING.md), decisions in [ENTSCHEIDUNGEN](ENTSCHEIDUNGEN.md).

## CI does not test the same files twice (2027-01-02)

`build.yml` skips the run on `main` when the pull request run of the same files was green (`scripts/green_tree.py`) and cancels superseded pull request runs; see [decisions](ENTSCHEIDUNGEN.md#ci-does-not-test-the-same-files-twice-2027-01-02). Limitation: not yet observed on a push to `main`.

## Dead ends in the web UI removed (2027-01-02; mock backend only)

Failed operations offer "Abort operation", a refused recovery request can be repeated without reloading, and a backup schedule can be edited only after the stored one was loaded. Tests: `web/e2e/dead-ends.spec.ts` (five cases) and `web/src/lib/operations.test.ts`. Not run against a real manager. Still open: the operations list and the cluster page do not refresh on their own.

## Disturbance messages and image updates in everyday words (2026-12-31; mock backend and CI, no Swarm)

- Node, cluster, service and manager-membership events and notifications carry no status variables, reason codes, Swarm update states or raw error texts; the web UI shows them in German or English, also for events stored with the old wording.
- The Image updates page names policy, kind, source, route and runner in everyday words, shows a general sentence for unknown technical errors and no longer shows the plan digest.
- Limits: messages about a user's own actions and the repair messages of the damaged-state recovery stay English in the German UI and carry IDs; vulnerability notifications were not reviewed; the manager writes English sentences, so mail and webhook notifications are English. Nothing of this ran against a real Swarm.

## Outage messages in German, logical backup marked, missing warnings named (2026-12-31; no Swarm, no VM run of the manager)

- Events and notifications about a failed, recovered or damaged node, a full cluster outage and its end, and a failed or not started host backup now read in German in the UI. The test message of a channel is written in the language of the UI that asks for it (`language` of `POST /settings/notifications/test`, English when omitted).
- The method "logical" is marked "unverified" in the schedule form and in the shown policy.
- The notifications page says that the warnings for backup age, certificate expiry, full disk and proxy without a writer node never arrive. Collecting these values is not built.
- The text a database or an agent itself returns (for example `context deadline exceeded`) is shown unchanged behind the German sentence.

**Still English in the German UI** (events and notifications; complete as of this change):

- Approval of the destructive steps of an operation; guided recovery requested.
- Damaged-cluster-state repair: both steps, stopped after step 1, automatic recovery turned on or off.
- Backups: schedule turned on or off, backup started, scheduled runs missed or not started, retention deletions, binary log archive started or not started.
- Restore checks: inspection requested, not torn down or expired, restore verification started, passed or failed.
- Copies: started, verified, failed, interrupted; restore of a copy requested.
- Manager metadata backup done or failed.
- Services: create, update or deletion requested, deleted, update not successful, unhealthy and healthy again.
- Cluster: deletion requested and done, a planned operation that awaits approval.
- Host backup sources configured or deleted.
- Keys and manager replicas: key rotation approved and completed, keyring set up, certificates revoked or issued, recipient registered, membership change.
- Vulnerability notifications (their titles) and the notification dispatcher's own entries (suppressed, escalated, acknowledged).
- Events stored before a sentence was translated are translated too where the sentence is unchanged; API responses and CLI output stay English.

**Outside the UI:** notifications sent by webhook or email are English (including outages), except the test message asked for in German; the field labels of the mail are English. Elsewhere in the UI, step notes, drift details, error messages, image update check results and bootstrap findings can still be English.

## Unverified pages marked, click-through against the real manager (2026-12-28; no Swarm, no VM)

- **Marked:** every page without a run against a real manager shows "unverified" in the navigation and on the page; unverified actions on proven pages (maintenance, agent runtimes, host revoke, node replacement, scaling and database update, drift, writer switch) say so too. One list: `web/src/lib/verification.ts`; a new page starts out marked.
- **Click-through:** `web/e2e-real/core.spec.ts` (setup, sign-in, hosts, events, notifications, settings) passed against the real manager binary on linux/amd64 in a container. The Docker API and the NUT server were small stand-ins written into the test; no Docker, Swarm or agent ran.
- **Fixed on the way:** a manager with nothing to observe filled its inbox with "no usable data" notifications (rules about backups, certificates, disk and proxy have no collector wired in `cmd/manager`); events and alerts appeared in English in the German UI.
- **Open:** backup age, certificate expiry, disk and proxy alerts never fire in the shipped manager, because nothing collects those metrics. The sentences still English are listed in the section above.
- **Release:** the latest published version is v0.2.0 (2026-12-24); it does not contain `setup.sh`.

## Server map and server pages (2026-12-29; lab VMs and CI runner)

The host table is gone. `/hosts` ("Server") shows a map of all servers with their services and connections and a load view; `/hosts/{id}` shows one server: condition, what runs on it, waiting updates, load over time and the administration actions that were in the table. Agents report load and containers read-only (`collect-host`). Verified with a real manager and agents on three arm64 lab VMs ([E23](../tests/p0/results/e23-server-views.md)) and on an amd64 CI runner; every state (empty, loading, error, missing rights, silent, light, dark, phone, desktop) with the mock backend (`web/e2e/servers.spec.ts`). Fixed on the way, already present before: the agent service ran the manager's image health check, so Swarm replaced every agent about every 45 s. Existing installations must switch it off once ([troubleshooting](guides/en/09-troubleshooting.md)). Open: agents of an older version show "cannot report" until updated; reports are lost on a leader change until the next poll; no MCP access to servers (card K4); not checked in Safari or on a real phone. Rework after the first acceptance (mock backend only): an hour of the load view can be chosen by touch and keyboard; from five servers on, numbered lines per group of connected servers replace a line per pair; without the right to see servers the pages say which role is missing; plain names in the administration (`Server trennen`, `Agent anzeigen`). Observed outside this change: the browser console logs a `ResizeObserver` loop error on the table pages `/clusters`, `/databases`, `/events`, `/host-backups` and `/image-updates`.

## One-command installation (2026-12-28; arm64 lab VM and CI runners)

`deploy/setup.sh` (install, update, rollback) and `deploy/settings.sh`, see [INSTALL](INSTALL.md#one-server-with-setupsh). `tests/install/smoke.sh` passed on a `dbcm-lab` VM (Ubuntu 24.04, arm64): new installation with defaults, HTTPS passkey login with a software authenticator, backup and import, port change, update from the v0.2.0 release with an existing backup (old one refused, new one imported), rollback with a working backup. The workflow `install` runs the same on amd64 and arm64 runners plus a browser sign-in. Found and fixed on the way: backups in the first seconds after a start could never be imported. Open: not published as a release; no agents or Swarm configured by the installation; other distributions untested; the manager accepts a host name without a dot in its configuration and then cannot serve the API (`setup.sh` avoids it).

Acceptance rework (commit df27b39): the rollback point survives a second `setup.sh` run and a failed update; `setup.sh` prints how to fetch and trust the CA certificate and the recovery key. Install smoke green on amd64 and arm64 (run 52275321091). Some amd64 runners already hold 127.0.0.2:443 (`outbound-proxy`); the job fails there and passes on another runner. Copy and trust commands for Mac, Windows and iPhone were not run on a second device.

## UPS devices through NUT (2026-12-26; real manager, simulated NUT server)

Read-only NUT client (`internal/nut`), several servers and UPSes, sealed password, `STARTTLS` with certificate pinning, UI `/ups` with help page (de/en), four alert rules with flicker summary, `cli mcp`. Verified against upsd 2.8.1 with `dummy-ups` in containers (`tests/nut/run.sh`): mains, battery, low, replace, missing values, disconnected, stopped server, `STARTTLS`; and the whole flow with the real manager binary, a browser with a virtual passkey and `cli mcp` (`web/e2e-real/ups.spec.ts`). Not verified: a real UPS or appliance NUT server, restricted servers that refuse reading (fake only), several manager replicas, notification delivery by mail or webhook for these events. Observed outside this change: a manager without a Swarm fills the inbox with "no usable data" entries of the cluster rules. See [the guide](guides/en/29-ups.md).

## HIG medium and minor findings (2026-12-25; mock backend, no VM or manager run)

Fixed: M3 to M8, M10 to M12, N1, N2 and, except the image base digest, M9 (content-shaped loading placeholders, next step on empty views and errors, German manager texts that the UI knows, touch targets, one primary button per view, schedule and time zone lists, short explanations with "Mehr dazu", digest wrapping, one state style). `web/e2e/hig-minor.spec.ts` checks this in Chromium at 390 px and desktop. Open: M1 (menu groups) and M2 (overview order), which wait for the owner's yes to a picture; the digest field; unknown manager messages still appear in English. Not checked: Safari or a real phone, screen readers, a real manager.

## Backup origin, encrypted import and certificate revocation (2026-12-25; fakes only)

- Backups and metadata exports carry a proof of origin and are refused without it ([ADR 0033](decisions/0033-backup-origin.md)); `metastore-import` reads exports from encrypted targets; a metadata backup counts as verified only when size and SHA-256 match; agent certificate revocation applies to every command.
- **Upgrade impact:** `origin_key` must be added to the backend configuration and job secrets before backups run again; older backups are refused.
- Tests first red (commits `0893de7`, `0ae6bd6`); `go test -race -count=1 -p 4 ./...` passed locally. No VM or Swarm run; the lab scripts that now set `origin_key` (E4, E15, E19) were only syntax-checked.
- 2026-12-26, after merging the UPS work: logical restores load the dump with `mariadb --sandbox`. Walkthrough with the real `manager` and `dbcm-job` binaries (linux/arm64) against MariaDB 11.4.14 in a throwaway container: logical backup and restore, refusal of backups and exports without proof of origin, import from an encrypted target. Certificate revocation: tests over real TLS on localhost only.
- 2026-12-27: both upgrade guides ([INSTALL](INSTALL.md#upgrade), operator runbook section 2 de/en) name the `origin_key` step and the refusal of older backups; a backup without proof is refused with that reason (CLI, API reason `backup_no_origin`, UI de/en). Tests with fakes and the mock backend only.
- Open: owner decision on restoring older backups. Scope limits: [ADR 0033](decisions/0033-backup-origin.md).

## HIG blocker and high findings (2026-12-25; mock backend, no VM or manager run)

The audit's blocker B1 and high findings H-1 to H-6 are fixed in the web UI: tables wrap or stack, operations and steps have everyday names, UI and drift texts carry no API calls or configuration keys, the abort confirmation has two distinct buttons, destructive text reaches 4.5:1 and the provision button fits 390 px. `web/e2e/hig.spec.ts` checks this in Chromium. After the acceptance the same day: the cluster page names operations like the operations list, texts read before approval and the repair, recovery and leader events use plain words, and service update and host backup states are words (`plain-language.test.ts`, `plain_texts_test.go`, `hig.spec.ts`). Not checked: Safari or a real phone, screen readers, a real manager. Open: the audit's medium findings, and many manager messages (step notes, drift details, errors) remain English in the German UI.

## Where the project stands (2026-12-24; inventory of records and code, no VM or manager run)

This section and the [README feature table](../README.md#features-and-verification-status) win over older sections below, which are a dated history and partly outdated.

- **Release:** [v0.1.0](https://github.com/MagicalWig34653/db-cluster-manager/releases/tag/v0.1.0) was published on 2026-12-06 (v0.2.0 followed on 2026-12-24) (tag `97226a5`; archives for linux amd64/arm64, SBOMs, images on `ghcr.io`, the manager image manifest is readable anonymously and lists amd64 and arm64). Nothing has been installed from these artifacts. `main` is ahead of the tag.
- **Real manager on arm64 lab VMs:** Galera create and rolling restart (API and UI), outage detection and full-outage recovery (API), backup, inspection restore and point-in-time recovery (API and UI), cluster deletion (API), three replicas with leader loss and rolling redeploy, fresh-server setup, patch reports and an approved apt apply on Debian (API, E17), restic host backups to S3 (API).
- **Fakes or mock data only:** account recovery, scale and database update, node replacement, restore of a copy into a new cluster, manager configuration backup, logical (SQL export) backups, dnf apply and reboot handling in patching, host and agent revocation, services, registries, image build and update, vulnerabilities, notification delivery, dashboards, maintenance, drift, key and membership operations, Kubernetes and SSH provisioning. Most of their UI pages have never run against a real manager.
- **Missing:** further users and roles (no API), database and database-user management (library only), adoption of existing clusters, observe-only server mode, UI for zero-UUID recovery, creating backup copies and restic sources.
- **Not verified:** any real amd64 host, a version upgrade of a running manager, load or production-sized data, an independent security review, an installation by a reader without code knowledge including the HA stack.

Next, in this order: security review; amd64 run from the release image; VM checks (copy restore into a new cluster, UI against the real manager, cluster changes, bootstrap with container agent and `join-manager`, manager backup and upgrade); independent installation walkthrough.

## Shared document store package (2026-12-22; refactoring)

- The metastore adapter moved from `internal/vuln` to `internal/docstore`, together with the copied store helpers of `patch` and `imageupdate`; `imageupdate` uses the window check of `patch` ([decision](ENTSCHEIDUNGEN.md)). No behavior or data change.
- Test first red (commit `ad091fa`), then `make build`, `make test` and `make check` passed locally.

## Claude API calls hardened (2026-12-22; fakes only)

- A `refusal` or cut-off answer (`max_tokens`, context window) is now an error; its billed tokens count against the daily budget. `output_config.effort` is `medium` (omitted for older models that reject it); the default output cap for the Claude API is 16000 ([decision](ENTSCHEIDUNGEN.md)).
- Tests first red (commit `4be4db4`), then `go test ./...` passed. No real Claude API call was made.
- Open: the UI shows only the generic provider error for these two cases; the OpenAI-compatible and CLI adapters do not check the stop reason.

## EL10 bootstrap fixed (2026-12-05; lab VMs)

- **Cause** (Rocky Linux 10.3, `sh -x` on a kept VM, [diagnosis log](../tests/p0/results/e22-rocky10-diag.log)): `useradd` exited 16, `Can't get unique subordinate UID range`, because Lima gives its own account the range `524288:1073741824`, which covers the whole `SUB_UID_MIN..SUB_UID_MAX` window. The step discarded that message and fell back to `adduser -D`, which on EL is a link to `useradd` and only prints its usage. The trigger is the lab VM's range; a server without such a range was not tested.
- **Fix** (tests first red: `TestServiceUserNeedsNoSubordinateIDRange`, `TestServiceUserKeepsUseraddError`, which run the real step script with stub tools): the service user is created without subordinate IDs, and `adduser` is used only where `useradd` is missing ([decision](ENTSCHEIDUNGEN.md)).
- **E22 rerun**: Rocky Linux 10.3 and AlmaLinux 10.3 **completed** all seven steps (Docker 29.10.1, Swarm active, firewalld) and the VMs were removed ([log](../tests/p0/results/e22-bootstrap-os.log)). VM disks were on external storage through `LIMA_HOME`; the disk guards now measure that path.
- `TestScheduledVerificationOverdueIsAbortedAndNotified` failed three times in a row (also alone) and passed on the next full run and 8 of 8 times alone, on this branch and on unchanged main; it is flaky and was not changed.

Not verified: Ubuntu, Rocky 9, Debian 13 and Alpine were not rerun with the new `useradd` call; amd64. E21 stays open (below).

## Unverified areas, second pass: E22 bootstrap, E21 attempt (2026-12-04; lab VMs)

- **E22 bootstrap** ([results](../tests/p0/results/e22-bootstrap-os.md)) on fresh VMs through the real bootstrap service and SSH: Ubuntu 22.04.5 and Alpine 3.21.10 **completed** (Docker 29.10.1 / 27.3.1, Swarm active, ufw on Ubuntu). **Rocky Linux 10.3 and AlmaLinux 10.2 failed**: after `base-packages` the step `service-user` ended "remote outcome unknown", no user was created and nothing else ran. Both are in the support matrix; the cause is not known yet because the step's error text is not kept (board card 496A7589). `bin/lab` gained the templates `ubuntu-22.04`, `rocky-10`, `almalinux-10`, `alpine-3.21` (test first red). Alpine 3.19/3.20 have no Lima template.
- **Step error text kept** (ac72866, tests first red: `TestFailedStepKeepsRemoteErrorText`, `TestSSHRunnerFailureKeepsExitStatusAndOutputTail`): a failed bootstrap step now reports the exit status and the last three output lines of the remote command (stdin tokens redacted, control characters dropped, at most 400 bytes, kept past the 64 KiB output cap), for example `provision: remote outcome unknown: step service-user: provision: remote command failed (exit 1): ...`. Before, the SSH runner returned only "remote command failed" and the step dropped even that. Fakes and an in-process SSH server only; the EL10 diagnosis on a Rocky 10 VM was not run: from 21:38 to 00:13 the disk had 13-37 GiB free (rule at least 40, used by other projects) and the 1-minute load reached 344; the guarded run never started and no VM was created. Owner question FF009C40 on card 496A7589 (exception for 1-2 VM runs from 20 GiB) is open.
- **E21 (restore of a copy into a new cluster on VMs), run 1**: the E19 infrastructure came up (three VMs, Swarm, two TLS MinIO targets, manager with `targetSecrets`), but the driver's `setup` step met "This manager is not the leader right now" 30 s after the health check and stopped (picture `tests/p0/results/e21-run1-failure-setup.png`). A lab driver race, not a product defect: the driver now retries the setup page until the manager leads. VMs removed. The rerun was refused by the script's own guard: free disk had dropped to 35 GiB (rule: at least 40), used by other projects (`tests/p0/results/e21-rerun-guard.log`; run-1 driver log `e21-run1-drive.log`). When the disk was back at 45 GiB (14:21) the rerun waited 90 minutes for a machine-wide heavy-run slot and was stopped unstarted at 15:51; no VM was created.

Not verified: E21 itself (the restore of a copy into a new cluster through the UI on VMs) and the missing manifest on real storage; EL10 bootstrap; amd64.

Next: when a heavy-run slot is free and the disk has at least 40 GiB: `tests/p0/e19-copy-archive.sh`, then the driver steps `setup swarm cluster data backup copy newcluster archive 3 dropmanifest 2 propose pitr 1 pitr 3`, `bin/lab cleanup --apply` (the EL10 diagnosis named here before is done, see above).

## Race-test flakes on main (2026-12-04; local macOS arm64 and CI logs)

Both flakes were already fixed before this check; no code changed.

- `TestTCPClusterRestartsFromDisk` (`internal/metastore`): CI run 47211030158 failed with `bootstrap peers repeat ID "node3" or address` because separate port probes could return the same loopback port. Fixed by 2367aef (all ports reserved at once).
- `TestSchedulerIntervalJitterAndSelfMetrics` (`internal/collect`): CI run 46772174131 failed with `runs = 3` because a job still counted as running after `RunDue` returned. Fixed by 58905bb; its regression test `TestSchedulerJobIsIdleWhenRunDueReturns`.

Verified at 96098c9: both tests 20/20 with `go test -race -count=20`; with the 58905bb scheduler change reverted, the regression test fails again; `go test -race ./...` and `python3 scripts/check_docs.py` pass.

Limitation: the metastore tests release the reserved ports before the nodes bind them, so another process could still take one in between. Not observed.

## Copy restore view: acceptance R2 follow-up (2026-12-03, night; mock browser E2E only, no VM)

Acceptance R2 said "needs changes" (no blocker). Changed:

- **Topology choice visible.** The chosen Galera size is the filled primary button with a check mark; the other one is outlined without a mark (shared `TopologyPicker`, also used by "New cluster"). Before, the chosen `secondary` button was hard to tell apart and in dark mode the unchosen one looked stronger.
- **Step 3 summarises everything.** "Review and start" now also lists root password secret, CPU limit and memory limit.
- **One word for operations in German.** The navigation says „Vorgänge“; every German text now says „Vorgang/Vorgänge“ instead of „Operation(en)“ (38 strings), and links name the page as „Vorgänge“.
- **Started view.** No operation ID in the status sentence; the approval box is titled "Approval" only, because the badge already says it waits.
- **Copy choice.** The option shows cluster, target and a short local time (no ISO/UTC time, fits 390 px); the full backup ID is shown below the field. The proposal shows "copied by" in local time.
- **Missing target secret.** Plain wording without the half-technical "(backup settings, target secrets)"; it says to start again here once the access is added.
- **Pictures.** The E2E waits for every loading spinner to disappear before a screenshot (unless loading is the subject), moves the pointer away (no hover colour) and blurs the last filled field.
- **Keyboard pictures (acceptance R3).** The keyboard-only run now runs in light and dark and takes two pictures: focus on "Start restore" in step 3 and focus on "Approve" after the start (`copy-restore-keyboard-start-*`, `copy-restore-keyboard-approve-*`). Before, one light picture showed "Start restore" while its caption named "Approve".

Verified (executed): new E2E assertions seen red against 45ce39e (4 of 25 failed), then green (25). Full suite green: `make check`, `make test` (Go, 282 vitest), all 45 Playwright tests, `make build`.

Not verified: still no run against a real manager or lab VMs (E21 prepared, not run; host disk), so the plan's step count and reason text on the approval card are only seen with mock data. The Backups table scrolls inside its own frame at 390 px (no page overflow); unchanged.

## Copy restore view: acceptance follow-up (2026-12-03, late evening; mock browser E2E only, no VM)

Acceptance R1 of the view said "needs changes" (no blocker). Changed:

- **Screenshots after settling.** The E2E takes a screenshot only when no finite CSS transition runs (`document.getAnimations()`), with `animations: 'disabled'` and, for full-page captures, from the top. Six earlier pictures had caught buttons half-way between enabled and disabled.
- **Two digests, each named.** The proposal shows a hint that its digest binds only the start to the checked copy and target; the started view says the approval binds to the plan digest in the box, not the proposal digest. The mock's plan digest is a hex hash like the manager's instead of `ffff…`.
- **Messages with a way out.** An existing name marks the name field (`aria-invalid`, focus, "choose another name"); 403 names both permissions (restore on the source cluster's backups, create in the target Swarm) and that only the Administrator preset has both; a missing target secret names the target in plain words and links to the configuration reference (the settings cannot be edited in the UI yet, so no settings link exists that would help).
- **Entry.** The view is a button in the header of Backups (visible without scrolling, wraps under the title at 390 px; `PageHeader` title got a flex basis). The inspection wizard is now titled "Test restore (isolated instance)", its copy option "Copy on a second target (test only)", with a link to the new-cluster view.
- **Operation card.** Plain kind label ("Restore of a copy into a new cluster" instead of `dbbackup/restore-cluster`), cluster and Swarm by name on this view, no "Pending" next to "Waiting for your approval", no current-step line while the approval gate waits. Placeholders read "e.g. …" so an empty required field does not look filled.

Verified (executed): `web/e2e/copy-restore.spec.ts` extended first and seen red (12 of 25 failed; later the 390 px header overlap, 2 of 2), then green: 25 tests (eleven scenarios in light and dark, German at 390 px for every step in light and dark, keyboard-only run to the approval button). Full suite green: `make check`, `make test` (Go, 282 vitest), all 45 Playwright tests, `make build`. Screenshots inspected one by one.

Not verified: still no run against a real manager or lab VMs (E21 prepared, not run; host disk). Keyboard use was checked with Playwright key presses only, not with a screen reader. ISO time in the German UI and the cut-off copy option at 390 px (acceptance nits B9, B10) are unchanged.

## Restore of a copy into a new cluster in the UI, gap by a missing archive manifest (2026-12-03, evening; mock browser E2E and fakes, no VM)

New:

- **UI view `/backups/copy-restore`** ("Restore a copy into a new cluster", linked from Backups). Step 1: verified copy (succeeded copies of every cluster, newest first), target Swarm, new name, then `POST /backup-copies/{id}/restore-proposal`; the proposal shows backup, source cluster, copy target, checksums, digest and the four plan steps; a target changed after the check needs a new check. Step 2: image, network, root password secret, size, CPU/memory limits, binary log (validation of the create wizard). Step 3: summary, confirmation that a new separate cluster is created, `POST /backup-copies/{id}/restore` with the proposal digest; the operation card then waits for the approval of the plan digest and lists the plan steps (`dbbackup/restore-cluster` now has documented steps and a "kept" line). Named refusals: existing name (`cluster_exists`), no permission, missing target secret (`settings_incomplete`, no "check again"), proposal no longer matching (409 `conflict`, "check again" returns to step 1). Empty state names where copies come from and links to Backups. The dev mock answers both routes and lets the browser E2E override single answers (`window.__mockOverrides`).
- **Missing archive manifest** (W21 follow-up from E19): `TestArchiveJobRewritesAFileWhoseManifestIsMissing` and `TestMissingManifestInTheMiddleIsAGap` (archive job with the real job code, in-memory backend). Result: no product change was needed. A missing manifest of the last file leaves that file out of the coverage (a time in it is refused as not archived yet) and the next archive run writes it again under the same sequence (byte-identical, chain whole). A missing manifest in the middle is a gap: coverage stops before it with "sequence 2 is missing after 1", later times are refused with that reason, earlier ones stay restorable, and the archive job refuses to extend the broken chain ("take a new full backup"). Guide 05 (DE/EN) describes it.
- **Prepared, not executed:** `node drive.mjs newcluster` in `tests/p0/e19/drive.mjs` (E21: restore of the E19 copy into a new cluster `e21db` through the new UI view on the E19 lab layout, approval in the operation card, checksum comparison with the source).

Verified (executed): E2E written first and seen red (13 of 13 failed: no route), then green: `web/e2e/copy-restore.spec.ts` 15 tests (seven scenarios in light and dark, plus German at 390 px without horizontal scroll); screenshots inspected (proposal, review, started with approval card, empty, name taken, no permission, missing secret, German 390 px). Unit tests first red, then green: `restorableCopies`, `planSteps`/`planKept` for `dbbackup/restore-cluster`. Full web suite: `svelte-check` 0 errors, vitest 281 tests, Playwright 35 tests. The two manifest tests passed on their first run (the behavior already existed); a mutation check (gap check disabled, sequence numbering changed) turned each of them red.

Not verified / blocked: no lab run in this session. The host had 10 GiB and later 6 GiB free disk (project rule: at least 40 GiB) and a load of 13-44; the disk is used by other data that is not this project's to delete. Therefore still open: restore of a copy into a new cluster on lab VMs (E21 prepared), the container agent and `join-manager` through the bootstrap, a missing manifest on real storage, and amd64 on a real host (no amd64 machine is available here; GitHub runners only run CI).

Next: when the host has at least 40 GiB free and load below 40, run `tests/p0/e19-copy-archive.sh` (infrastructure), the E19 driver steps `setup swarm cluster data backup copy`, then `newcluster`; then the bootstrap with the container agent and `join-manager` on two VMs. amd64 needs a real amd64 host from the owner.

## Unverified areas checked: SFTP copy, restore of a copy into a new cluster, bootstrap on four more systems (2026-12-03; lab E20 and fakes)

New:

- **Restore of a copy into a new cluster** (`POST /backup-copies/{id}/restore`, [ADR 0021 addendum](decisions/0021-backup-targets-copies-and-metastore-backup.md)). Before, the path ended at the restore proposal; `ClusterRestorePlan` was never called by the manager. The request carries the proposal digest and a full `CreateClusterRequest`; the manager recomputes and approves the proposal for that Swarm and name (another name, Swarm or copy: 409), needs restore on the source and create in the target Swarm, needs the target's Swarm secret (`targetSecrets`, else 409 `settings_incomplete`), verifies the transfer and starts a `dbbackup/restore-cluster` operation for a new cluster ID that waits for the approval of its definition digest. After approval the restore job reads the copy from the target before the first node starts; the source cluster is not touched. API only, no UI view.
- **Bootstrap port check without `ss`.** A fresh Alpine has no iproute2; the preflight now falls back to `netstat` and still fails when neither exists (found by E20).
- **Lab E20** ([bootstrap](../tests/p0/results/e20-bootstrap-os.md), [SFTP copy](../tests/p0/results/e20-sftp-copy.md)): `tests/p0/e20-bootstrap-os.sh`, `tests/p0/e20-sftp-copy.sh`, lab templates `ubuntu-24.04`, `rocky-9`, `alpine-3.22`, `debian-13`, `bootlab -plan-out`; `internal/backup/sftptest` shares the in-process SFTP test server.

Verified (executed): tests written first and seen red (`TestRestoreCopyIntoNewClusterRoute` 404 before the route, `TestPreflightPortCheckWithoutSS` on the missing check, `TestPlanTemplates` on the unknown templates; `TestRestoreCopyIntoNewCluster` first failed on unrecorded service IDs, which led to the durable Galera plan on the operation record), then green. Manager test with fake agents and Swarm: refusals (no permission, missing target secret, missing or other digest, other name, production network, existing name, unknown Swarm and copy) leave no operation; the started operation has the copy's target as backend, the restore job binds object, secrets, source and new cluster ID and the approval; nothing runs before the approval; after it the restore job runs first, then three create-service steps, and the service IDs are recorded. Lab E20 on fresh VMs through the real bootstrap service and SSH: Ubuntu 24.04, Rocky 9 and Debian 13 completed (Docker 29.10.1, Swarm active, ufw/firewalld, unattended upgrades on Ubuntu and Rocky); Debian 13 also ran the lockdown, after which the root key was refused and the dedicated key worked as `dbcm` with `sudo -n` and `permitrootlogin no`. Alpine 3.22 failed in the preflight, completed after the fix in a rerun (chrony added, Docker 28.3.3 from the Alpine repository, Swarm active). The copy to a real OpenSSH 10.0 SFTP server on a Debian 13 VM (key-only lab user, pinned host key) passed `TestCopyBackupToSFTPTarget`: encrypted copy, deep verify, byte-identical read-back, idempotent second copy, restore proposal, a flipped byte refused, removal. All VMs were removed with `bin/lab cleanup --apply`; the unrelated Lima/Colima entries stayed.

Not verified: the restore of a copy into a new cluster on VMs (real restore job reading an SFTP or S3 copy into a fresh Galera) and a UI view for it; a gap by a missing manifest; the container agent and `join-manager` through the bootstrap; Ubuntu 22.04, AlmaLinux/Rocky 10, Alpine 3.19-3.21, amd64.

Next: run the restore of a copy into a new cluster on lab VMs with a real manager (E19 layout plus an SFTP target), then add the UI view.

## Canary executor and Galera update/resize through the service API (2026-12-03; fakes only, [ADR 0032](decisions/0032-canary-executor-and-galera-service-updates.md))

Already on main before this step (not rebuilt): the `galera` service type delegating create/replace/recovery/maintenance (W07), the cluster operation planner for scale-out/scale-in/rolling restart/minor upgrade with API and UI (`0214166`, `7e8bb8e`), and the update strategy with a `canary` field that only blocked.

New:

- **Canary executor.** A canary strategy plans `create-service` of `<name>-canary` (new spec, `canary.replicas` tasks, no published ports), the `hold-healthy` gate (`service-healthy-for`: service and canary healthy without interruption for `holdSeconds`; a task that stops during the hold fails the operation before the running service is touched), removal of the canary, then the unchanged rolling update. The rollback plan removes a left-over canary first. Refused for local volumes and for more canary than service replicas. UI label "Canary rollout" / "Canary-Rollout"; mock plans show the canary steps.
- **Galera update/resize through `POST /services/{id}/update(-plan)`.** A size change by one node becomes the cluster's scale-out (lowest free slot) or scale-in (last member), a same-series image change the minor upgrade; the plan, gates, approval and authorization (`operate` on the cluster) are those of `POST /clusters/{id}/operations`. The preview stores nothing. Refused: generic strategy (400), rollback, other changed fields, size and image together, more than one node (409), major upgrade (409 `major_upgrade_requires_product_approval`, now also on the service routes), missing Synced evidence for the new size (409 `requires_guided_recovery`).

Verified (executed): new tests were written first and seen red (build failures on the missing API, then `no checker for service-healthy-for`, the galera update refused with 409, the API answering 503 instead of 409, the vitest mock still blocking canaries); then `go test` of `internal/service`, `internal/runner` (including a canary update against the real agent executor with in-memory Docker), `internal/manager` (canary update with fake agents and fake Swarm, hold gate clock, galera resize and minor upgrade through the service API with approval) and `internal/api`; vitest 280 passed; Playwright `e2e/service-canary.spec.ts` 3 passed, light and dark screenshots inspected. Full `go test -count=1 -p 2 ./...` at host load 220-390: every package passed except `internal/manager`, whose one real failure (the old "galera update refused" expectation in `TestGaleraServiceCreatesTheSameOperationAsCreateCluster`) was updated; reruns of `internal/manager` then failed only on load timeouts of unrelated tests (`TestRecoverOutageWaitsForApprovalThenRunsTheGuidedPlan` passed isolated; `TestScheduledVerificationOverdueIsAbortedAndNotified` also fails intermittently on unchanged origin/main, 1 of 2 runs). `svelte-check` 0 errors, `check_docs.py` 0 errors, Playwright full suite 20 passed.

Not verified: any run on a real Swarm or lab VMs; canary traffic behaviour (the canary gets no published ports and no service VIP traffic by design).

Next: run a canary update and a galera resize through the service API on lab VMs with a real manager.

## UI views: restic source edit/restore, engine-guard details, agent runtimes (2026-12-02; browser E2E against the mock backend)

New in the UI, all behind their existing module pages (`host-backups`, `patch`; the host runtime panel is on `/hosts`), German and English:

- **Host backups** (`/host-backups`): "Edit" opens a form for name, paths, excludes, repository, schedule and check subset (`PUT /host-sources/{id}`; kind, host and transport are shown fixed). The password is write-only: the field starts empty and is only sent when typed; empty keeps the stored secret (manager behavior, `host_sources.go`). "Restore" plans a restore of a snapshot ID into a new absolute target path (`POST /host-sources/{id}/restore`) and links the approval-gated operation (`/operations`); nothing runs before the digest approval. Restore is disabled while no agent runtime reports restic and absent for external SSH-plan sources. Client checks mirror the manager (name, absolute paths, five-field cron, subset percent, snapshot ID, absolute target).
- **Engine guard** (`/patch`, plan table): "Guard details" on a container-runtime plan shows allowed/blocked, engine version, the restart note, each of the six checks (probe, docker-info, node-ready, tasks, manager-quorum, live-restore) with passed/failed and detail, the acknowledged Swarm tasks and the version change after an apply. The guard is a snapshot of the last evaluation; `internal/patch/service.go` re-evaluates it at apply and refuses while a check fails, so **Approve stays enabled** and the panel says so.
- **Agent runtimes** (`/hosts`): "Runtimes" opens the slots of a host (native, container) with certificate state, expiry, capabilities and an inconsistent-report warning; "Revoke certificate" revokes one slot (`POST /hosts/{id}/agents/{runtime}/revoke`) after a confirmation that names the consequence (new enrollment needed, other runtime unaffected).
- **Defect found and fixed with a test first:** `editablePatchPolicy` used `structuredClone`, which throws on Svelte state proxies, so `/patch` crashed with a 500 in the browser as soon as the groups section rendered (never seen before because the patch module was off in the mock). Now a JSON copy (`patch.test.ts`).

Verified (executed, in `web/`): `npm run test:e2e` 17 Playwright tests (Chromium) passed, written first and red (17 failed on the missing views) before the implementation; every scenario runs in light and dark mode and the screenshots under `web/e2e-results/shots` were inspected (error frames, badges, checks readable in both); one German-text test. `npm run check` 0 errors, `npm run check:i18n` passed, `npm test` 280 tests passed (new `hostsource.test.ts`, patch proxy regression), `npm run build`, `go test -count=1 -p 2 ./...` all packages ok. Not verified: the views against a real manager (the E2E drives the development mock that replays `api/openapi.yaml`; the `PUT` body and the restore request follow the contract), real restic snapshots (there is no snapshot listing endpoint, so the snapshot ID is typed), creating and deleting sources, proposing an engine plan with acknowledged tasks from the UI, role-dependent hiding of buttons. CI runs the browser E2E once (amd64 job).

## Review corrections (2026-11-17; static inspection only, not executed)

Follow-up: the caller reports the full suite and race regressions passing except `TestHostRestoreApprovalRouteUsesSourcePermission` (404 instead of 403). Static inspection confirms this is the intended `hideUnreadable` behavior (ADR 0011, decision 2). The test now covers an unreadable other source (404), a readable other source without restore permission (403), and successful approval with restore permission only on the home source. It also asserts that only the home approval reaches the backend. No handler change. The revised test has not been executed; only formatting and diff inspection were performed. Next action: the caller reruns the focused API race regression from [the report](../BERICHT-FIXES.md).

All eight high/medium findings in the supplied review were confirmed against the code and addressed in separate commits, with regression tests written before each implementation change. Changes cover metrics archive snapshots and retention, replicated backup deletion reservations versus inspection pins, safe SFTP publication, complete deletion confirmation, durable logout revocation, SSH setup deadlines/cancellation, and source-scoped host restore approval. The API contract includes logout persistence errors and operation `hostSource`.

No builds, tests, Docker commands, network calls or pushes were performed, as explicitly requested. Changed Go files were formatted and `git diff --check` was inspected; compilation, test outcomes and race safety remain unverified. [The correction report](../BERICHT-FIXES.md) records each finding, commit, exact caller test commands and compatibility limits. SFTP uploads now require `posix-rename`; unavailable metric archives retain pending blocks and can cause sample admission to stop at the disk budget. Legacy host operations without source identity keep their restrictive approval fallback.

Next action: the caller runs the report's focused regression commands, then the affected package suites. No release gate is closed by these static changes.

## Pre-issued enrollment token for a not-yet-enrolled bootstrap host (2026-11-07; branch `worktree-agent-a9019bd2b22d981f9`, not merged; fakes only)

Owner decision of 2026-11-07 implemented ([ADR 0028 addendum](decisions/0028-managed-runtime-wiring.md), guide 27 DE/EN). `BootstrapService.Run` asks the new `provision.PlannedEnrollment` for a token before the state turns `running` and before the first step, if the plan has a step that takes the token on stdin. `manager.PlannedEnrollment` (wired in `cmd/manager/bootstrap.go`) creates a single-use token (two-hour TTL, digest only stored) limited to the draft's host ID, plus a placeholder host record in the reserved scope `bootstrap` (the PKI keys every identity on a host record). A registered host (enrolled record) gets nothing pre-issued and keeps the old `HostEnrollmentTokens` path. The token is held in memory for the run, delivered on stdin, never persisted; a failover or resume issues a new one and withdraws the old. Cancel, fingerprint mismatch, expiry and completion call `Release` (unused tokens revoked, placeholder without agent identity deleted); a failed release stays pending for the sweeper. No OpenAPI change (no request or response field changed).

Verified (executed): tests written first (`internal/provision/bootstrap_planned_test.go`, `internal/manager/bootstrap_planned_test.go`): token reaches the native agent step only on stdin and is in no command, view, plan, draft document or stored secret; pre-issue failure stops before the host is touched; a registered host keeps the old path; no native agent step means no pre-issue; failover issues a fresh token and persists none; release on cancel, mismatch, expiry, completion and retry after a failed release; the real enrollment server and PKI enroll the planned host once and refuse another host (registered or unknown); a discovered node is refused a placeholder. `gofmt -l .` empty, `go vet ./...` clean, `python3 scripts/check_docs.py` 0 errors. `go test -race -count=1 -p 2 ./...`: 50 packages ok; two failures under host load (load average above 200): `TestDeleteSurvivesLeaderLossWhileVolumeBusy` (`internal/manager`) and `TestThreeProcessesRestartFromDisk` (`cmd/metad`), both unrelated to this change and both passing when rerun alone. Not verified: any run on a VM or real host (the E19 setup was not repeated), the placeholder in the host list and the UI, a source-address check for a host named by DNS, `join-manager` or container agent combined with a planned host ID, a failover between two real manager processes.

## Image updates UI (2026-11-07; merged into main)

New page `/image-updates` behind the `image-update` module switch (navigation entry hidden while the module is off): services in scope with policy summary (mode, track, windows), last check and error, "check now"; plans with state, change (from, to, kind), actions by state and route (approve bound to the plan digest, apply, decline, roll back of a succeeded update) and a detail row loaded from `GET /image-updates/plans/{id}`. Offers from finished image builds (`built`) are labelled "never automatic"; Galera plans (route `planner`) and foreign services (`report-only`, opt-in) show no approve button and are marked. API errors, including the 409 digest mismatch, are shown. German/English texts, mock fixtures (`mock-image-update.ts`), vitest through the mock contract (written first).

Verified (executed in `web/`): `npm run check` 0 errors, `npm run check:i18n` passed, `npm test` 265 tests passed, `npm run build` succeeded; `python3 scripts/check_docs.py` 115 files, 74 requirements, 0 errors. Not verified: rendering in a browser, a run against the real manager API (the client follows `api/openapi.yaml` only; the contract types `service` and `state` of a service view as free-form objects, so the guard relies on the fields the Go `ServiceView` sends), role-dependent hiding of buttons (a forbidden action shows the API error), keyboard and screen-reader behaviour beyond semantic markup. Not included: policy editing (`PUT`/`DELETE .../policy`, administrator only; needs a form for windows and strategy), the offer route `POST /image-updates/offers` (triggered by image builds, no UI trigger), the rollback field and strategy of a plan, live progress of a running apply (the list refreshes after an action only).

## Patch hosts list contract fix (2026-11-07)

`GET /patch/hosts` returns a plain array (OpenAPI and Go handler). The web client, the mock and the `/patch` page expected `{items: [...]}`, which would have failed against the real manager. Client (`listOfArray`), mock, page and test now use the array form. Verified: `npm run check` 0 errors, vitest 275 passed. Not verified: a run against the real manager.

## Patch groups and policy UI (2026-11-07; branch `worktree-agent-a72b83152cb7d71bd`, not merged)

The `/patch` page (module `patch`) now has a "Groups and policy" section (`PatchGroups.svelte`, `PatchPolicyFields.svelte`) following `api/openapi.yaml`: default policy (`GET/PUT /patch/policy`), host groups (`GET /patch/groups`, `PUT/DELETE /patch/groups/{id}`) and per-host group plus optional policy override (`PUT /patch/hosts/{id}`). Policy fields: mode, security only, maintenance windows (days, start, duration, zone), reboot, container-runtime mode, report interval. The container-runtime default "report only" is shown as a hint; "approval required" shows a warning that an approved plan can update and restart the Docker engine. Forms validate like the manager (window start, duration, count, reboot needs a window, report interval, group id and name) with an error summary, `aria-invalid` and focus on the first invalid field; API answers (403, 409 on deleting a group with hosts, 400) are shown through `ErrorNotice`. Deleting a group asks for confirmation. DE/EN texts, mock routes and fixtures (`mock-patch.ts`), vitest through the mock contract. Verified (run in `web/`): `npm run check` 0 errors, `npm run check:i18n` passed, `npm test` 268 tests passed, `npm run build` OK, `python3 scripts/check_docs.py` 0 errors. Not verified: rendering in a browser, a run against the real manager API, role-dependent hiding of buttons. Not included: the effective (resolved) policy per host in the host table, creating host records (only existing hosts are edited), the section is not reachable while no host is registered (the page shows "no hosts" first). Known contract mismatch outside this change: `openapi.yaml` documents `GET /patch/hosts` as a plain array and the Go handler returns one, while the existing client (`patchHosts`) and mock expect `{items: [...]}`; this needs a separate fix before a run against the real API.

## Patch management UI (2026-11-03; branch `ui/patch-view`, not merged)

New page `/patch` behind the `patch` module switch (navigation entry hidden while the module is off): host table sorted by urgency (failed poll, stale report, security updates, reboot, updates, not fully classified), per-host details with pending packages, reboot reasons, warnings, history and a "check now" poll. German/English texts, mock fixtures (`mock-patch.ts`), vitest for the classification, sorting and the client against the mock contract. Plans (2026-11-03): the same page lists patch plans and can propose (security only, with reboot optional), approve (bound to the plan digest), apply and decline them (`PatchPlans.svelte`, client methods, mock routes incl. digest mismatch 409). Verified: 256 vitest tests, `svelte-check` 0 errors. Not verified: rendering in a browser, a run against the real manager API (the client follows `api/openapi.yaml` only), role-dependent hiding of buttons (a forbidden action shows the API error). Not included: groups and policy editing, the simulation and engine-guard details of a plan, acknowledging Swarm tasks for container-runtime plans (the API rejects such a plan without them), live progress of a running apply (list refreshes after an action only).

## Host backups UI (2026-11-03; branch `ui/patch-view`, not merged)

New page `/host-backups` behind the `host-backups` module switch: lists restic host sources (paths, backend, repository with URL credentials hidden, schedule, last run, which agent runtime would execute) and starts a backup (`POST /host-sources/{id}/backups`; 409 `agent_runtime_unavailable` is shown as the API error, the button is disabled when no runtime is reported, external SSH-plan sources have no start button). German/English texts, mock fixtures, vitest through the mock contract. Verified: 258 vitest tests, `svelte-check` 0 errors, `npm run build` OK. Not verified: rendering in a browser, a run against the real manager API. Not included: creating, editing and deleting sources (secrets), snapshot list and restore planning (the API takes a snapshot id; there is no listing endpoint in the contract), following the started operation.

## E19: copy restore, archive schedule, multi-file PITR, gap, bootstrap through the API (2026-11-01; real lab VMs, cleaned up)

Result: [e19-copy-archive-bootstrap.md](../tests/p0/results/e19-copy-archive-bootstrap.md). Three VMs for parts 1 and 2 (two MinIO targets with TLS from a private CA, cluster with binlog), two VMs for part 3; `bin/lab cleanup --apply` after each, unrelated Lima entries intact. Foreign host load was 25-150 all day (rule is below 40); part 3 started at 82 by my mistake.

- **Copy restore (UI) verified:** the copy on the second target restored into an isolated instance with identical row counts and `CHECKSUM TABLE`; the job mounted only the target secret. Without `targetSecrets` the request answers 409 `settings_incomplete` and never uses the main secret; a copy changed through the S3 API answers 409. OpenAPI said 503 for the missing target secret; corrected to 409.
- **Archive schedule verified on VMs:** every 2 minutes, five files, PITR to the middle time over three files identical to the recorded state.
- **Product defect fixed (test first):** a deleted archive stream with its manifest left still counted as covered; the restore failed late with "object not found". `ListBinlogArchives` now leaves such a file out, the proposal names the gap (`sequence 4 is missing after 3`) and the restore is refused with 409. Test `TestListBinlogArchivesLeavesOutDeletedStream`.
- **Bootstrap through the API and the UI wizard on a fresh Debian 12:** works (Docker, user, Swarm join through the wizard; native agent step with the pinned hash over HTTPS and enrollment in a harness-prepared state). **Enrollment-token gap confirmed, not decided:** with a not-yet-enrolled host the native agent step fails after Docker and the user were installed (`enrollment token unavailable`, draft paused); after a Swarm join the bootstrap refuses the host (`host already belongs to a cluster`), so there is no in-product order that installs the native agent on a fresh server. Options are listed in the result file.
- **Not run:** copy to SFTP, restore of a copy into a new cluster, gap by missing manifest, Ubuntu/Rocky/Alpine/Debian 13, lockdown and container agent through the bootstrap, manager failover during a run.

## E17 leftovers: restic source lock, install preflight reasons, module dependents (2026-10-31; Go tests only, no VMs)

- **Failed host backup frees its source.** `runner.Operation.ReleaseLocksOnFailure` releases the locks when the operation ends Failed; the host-source backup sets it (restore does not: its target may be half written). The failed operation stays retryable (`Resume` takes the locks again, `ErrBusy` if another run holds them). Next backup no longer needs a manual abort. Tests: `TestFailedOperationKeepsLocksByDefault`, `TestFailedOperationReleasesLocksWhenRequested`.
- **Install preflight reasons.** The patch install endpoints still answer 409 `conflict`, now with a fixed redacted `reason` (`host_unreachable`, `preflight_output_invalid`, `unsupported_os`, `unsupported_arch`, `systemd_missing`, `privilege_missing`, `disk_space_low`, `agent_present`, `restic_missing`); no host output. OpenAPI updated. Test: `TestPatchInstallPreflightReasons`. The provisioning/bootstrap preflight errors still carry plain `conflict` (not changed).
- **Module registry.** `TestModuleDisableBlockedByDependents`: disabling a module with an enabled dependent answers 409 `module_blocked` and changes nothing.

## E18: agent blips and zero-UUID recovery on real VMs (2026-10-31)

Three lab VMs, real manager and agents, 3-node Galera; VMs removed with `bin/lab cleanup --apply` (unrelated Lima/Colima entries intact). No product code changed.

- **Agent port 7443 blips** ([results](../tests/p0/results/e18-agent-blips.md), `tests/p0/e18-agent-blips.sh`): four backups with a 5 Hz probe of the port, `docker events`, `docker stats`, task history and kernel log on every VM at host load 12-14: no agent restart, no OOM, port never closed, no "became unknown" event during the backups. Both hypotheses of the E16 entry are not confirmed for the backup path; the E16 blips most likely came from freshly deployed agents settling (not proven). No hysteresis added. Archive and inspection not re-measured.
- **Zero-UUID recovery** ([results](../tests/p0/results/e18-zero-uuid.md), `tests/p0/e18-zero-uuid.sh`): default (autoRecover off) passed end to end: no automatic action, both phases approval-gated by digest, new non-zero UUID, sentinels intact, incident and `recovery.*` notifications in the inbox. autoRecover on: the script reported failure because of harness faults (passkey counter rolled back by the power loss so every status call was unauthenticated; the script waited 20 minutes but the policy has a one-hour cooldown after any run). Read afterwards: the policy started phase 1 59 minutes after the manual run, auto-approved both phases (`policy:autoRecover`), succeeded, all nodes Synced, sentinels 1-4 on all nodes. Limits: API only, no webhook/mail channel, unambiguous candidate only, cooldown surprising for a second incident within an hour.
- **Fresh-server bootstrap through the API/wizard**: not run ([record](../tests/p0/results/e18-bootstrap-not-run.md)).

Next: bootstrap through the manager API (join the Swarm before the native-agent step), harden the zero-UUID script (large counter bump, wait for the cooldown), archive and inspection under the samplers.

## E16 follow-ups: dead job, "Paused" flash, agent blips, copy restore (2026-10-31; Go and vitest tests with fakes, no lab VM used)

- **Dead backup/restore job (fixed).** Root cause: the result gates (`backup-complete`, `restore-complete`) only polled. A job that reported a failure, vanished or crashed without a report stayed "unmet" until `MaxRetries` (30 polls, about 13 minutes) and then paused the operation. Now `runner.ErrConditionFatal` lets a checker end a gate: the gate step and the operation fail at once with the cause. `dbbackup.Checker` returns it when the job's status report says failed; `RoutingChecker.jobDead` (`internal/manager/joblive.go`) returns it when the job's Swarm service no longer exists, or has had no running task for `JobIdleGrace` (default 10 min, covers image pull) without any result; before failing it reads the backend once more, so a result written in between wins. The reason names the job and `docker service ps`. Tests: `TestFatalPreconditionFailsGateWithoutPolling`, the extended failed-job gate check in `internal/dbbackup/job_test.go`, `TestResultGateFailsWhenJobIsDead`. Limit: no task states are read (the Docker client has no task listing), so "idle for the grace period" is the signal; a job that is stuck but has a running task is still only ended by the step timeout.
- **"Paused: precondition not met" flash (display bug, fixed).** The runner was not paused. The operation list reports `pending` while the record has no runner view yet (the instant between accepting and the first poll), and the UI mapped every `pending` to "Paused" with the hint "a precondition is not met". `phase()` now shows "Running" for `pending` without reason and progress; a real pause always carries a reason (test in `lifecycle.test.ts`).
- **"node became unknown ... connection refused" (7443) at job start: analysed, not fixed.** Code facts: `HealthCollector` probes every node each 15 s with a 5 s timeout; one failed probe (any transport error) sets the node `unknown`, and `transition()` raises an event on the first change between healthy and not healthy by design (lab E4 required that a 30-40 s outage raises an event). There is no hysteresis. Nothing in the job path touches the agent service (agents are only deployed by an explicit `DeployAgents`; `run-backup` creates secrets and one service through the Docker API). Hypotheses, untested: (1) the agent container is briefly unreachable because the host is loaded by the job start (image pull, volume or secret setup) so the 5 s probe fails or the listener is refused; (2) the agent restarts (OOM kill or the Swarm updating the global service). To decide: during a backup capture `docker service ps dbcm-agent-*` (restart count, task history), the agent's own log and `docker stats` for the agent container. A hysteresis (event only after two consecutive failures) would hide the symptom and delay real outage events, so it was not added without the cause.
- **Restore of a backup copy via the inspection path: implemented afterwards, see the next section.**
- Checks run: `gofmt`, `go vet ./...`, `go test -race -count=1 -p 2 ./...` (all packages pass except `TestMonitoringRunsOnlyOnLeaderAndFollowsFailover`, which failed once under load and passed 3 of 3 alone with `-race`), `npm run check` (0 errors), vitest 248 passed, `scripts/check_docs.py`, `scripts/check_deploy.py` (see end of this entry).
## Restore of a backup copy into an inspection instance (2026-10-31; Go and vitest tests with fakes, NO lab VM, nothing ran on VMs)

- **What now works (code and tests only).** `POST /restores/inspect` accepts `copy` (ID of a succeeded, not deleted copy of the request's cluster). The manager needs the restore permission on the source cluster, refuses `backup`/`pointInTime` together with `copy` (the binary log archive is not copied, so no PITR for copies), refuses without `settings.backup.targetSecrets[<target>]` (`settings_incomplete`, never the primary secret) and runs `VerifyTransfer` with deep verification on the target before planning (a tampered copy answers 409). The restore job mounts the target's secret (part of the allowed objects and of the approved definition, so the digest binds object and secret). The operation record has a new `backend` field with the target name; `RoutingChecker.opBackend` reads job status, manifest and the restore-verified stream status from that target, an unknown name is unmet and never falls back to the primary backend; the dead-job check uses the same backend. The result is a new isolated instance; there is no promotion and no in-place path. `manager.settings.backup.targetSecrets` is validated against `manager.backup.targets` at start-up.
- **Surfaces.** OpenAPI (`copy`), web API client (`backupCopies`, `InspectionInput.copy`), restore wizard option "Copy on a second target" with a select (label, hint, DE/EN; the option is listed but the select is disabled with a hint when the cluster has no succeeded copy), mock server fixtures, guides 05/12/21 (DE+EN), ADR 0021 addendum.
- **Tests.** `TestInspectionOfCopyUsesTargetSecretAndBackend` (permission, missing target secret, unknown/foreign copy, backup and PITR refused, no operation left behind by a refused request, tampered copy, target secret in the restore job, digest, status read only from the target, unknown target unmet), API handler cases for `copy`, config validation of `targetSecrets`, `copies.test.ts` (3 vitest tests, 251 in total).
- **Limits.** Not run on VMs, no real second target or S3/SFTP; the copy is read twice (deep verify at the start, then by the job); inspection instance sizing uses the copy's manifest; copies of a cluster that was deleted cannot be selected in the UI (the wizard needs the cluster); restoring a copy into a new cluster through the API remains proposal-only. Next: a lab run (second target, `targetSecrets`, copy then inspection restore with row comparison), then the existing next actions.
- Checks run: gofmt, go vet ./..., go test -race -count=1 -p 2 ./... (all pass), npm run check (0 errors), vitest 251 passed, scripts/check_docs.py (0 errors), scripts/check_deploy.py (static only).

## E17: fake-only features checked on real VMs (2026-10-31)

Two lab VMs (Debian 12, AlmaLinux 9.8, arm64), a real manager, SSH installation, enrollment and mTLS, MinIO over TLS; VMs removed with `bin/lab cleanup --apply` (unrelated Lima/Colima entries intact). Five result files under `tests/p0/results/e17-*.md` plus raw data in `tests/p0/results/e17/`.

- **(a) Fresh-server bootstrap** ([results](../tests/p0/results/e17-bootstrap.md)): completed on both hosts (ufw/firewalld, Docker from the vendor repository, Swarm init, on AlmaLinux also unattended upgrades and the separately approved lockdown: root refused over SSH, dedicated key works). Three bugs fixed that only a real host shows: preflight memory parsed as 0 under mawk, base-packages step skipped without gpg, and a separate Docker rpm key fingerprint (every dnf bootstrap failed). Driven by a harness (`cmd/bootlab`), not the HTTP API or UI wizard.
- **(b) Image composer** ([results](../tests/p0/results/e17-composer.md)): all 9 base releases audited (every package spec the catalog can emit simulated in the real base image, with negative controls): 3 wrong entries corrected (nginx brotli on Ubuntu 22.04, ImageMagick/msmtp and curl on AlmaLinux/Rocky; new catalog field `without`). Four generated images built and ran on Debian 12 and AlmaLinux 9 (nginx + PHP, database clients). Two generator defects made every nginx image unstartable and every PHP-FPM build check fail; both fixed. Catalog stays `unverified` (version 2026.10.31-1).
- **(c) Patch management** ([results](../tests/p0/results/e17-patch.md)): SSH install, enrollment, mTLS poll, apt and dnf scans (76 dnf updates, 64 with advisory IDs), container-runtime class from a real `docker-ce` update, engine and policy refusals, approved apply on Debian through the apply-mode agent, report-mode agent refuses apply. Not run: reboot after a kernel update, engine apply (the guard has no runtime source), Galera guard.
- **(d) restic** ([results](../tests/p0/results/e17-restic.md)): backup, retention, check, approved restore and verification through the host-source API and the native agent against MinIO over TLS. Two bugs fixed: the apply-mode agent had no writable restic cache (every command failed) and the error was reported as a locked repository.
- **(e) Modules** ([results](../tests/p0/results/e17-modules.md)): `404 module_disabled`, `409 module_blocked`, `404` for an unknown id, data kept across off/on, UI toggles; one bug fixed: `PUT /modules/{id}` without `enabled` switched the module off.
- Checks after the change (all passed): gofmt, `go vet ./...`, `go test -race -count=1 -p 2 ./...`, svelte-check (0 errors), vitest (248 tests), `check_docs.py`.
- Limits: arm64 only; one run each; lab-own credentials and CA; the bootstrap, restic and patch features still have no UI (the module switch has one); nothing of this ran on HA managers.

Next: bootstrap through the manager API with the native agent and cluster-join steps, composer build through the build service, patch reboot on a real kernel update, restic SFTP/rest-server through the manager.

## E16: install walkthrough and PITR through the real manager (2026-10-31; see [e16-install-walkthrough.md](../tests/p0/results/e16-install-walkthrough.md))

Three fresh lab VMs, manager installed from INSTALL.md (single-instance stack, S3 backup target on MinIO over plain HTTP), real Chromium with a virtual passkey: administrator, Swarm, three agents, 3-node Galera with `binlog: true` (23/23 steps), backup, writes, time T, archive, PITR coverage check, approval, restore into an inspection instance. **Result:** the restored table at T equals the cluster at T (2920 rows, sums, `CHECKSUM TABLE` 1109488220), later writes absent. Done in this change:

- 14 documentation gaps fixed (INSTALL.md, guides 1, 2, 3, 5 in EN and DE, `deploy/stack.yaml` comments, `manager init -backup` output now gives one shared backup password).
- German UI checked on 11 pages; real German screenshots replace mock images in the German guides 1, 2, 3, 5, 6. UI fixes: bare relative times for backups/expiry/next run ("beobachtet" prefix removed there), backup-policy column no longer shows the automation policy, the schedule form keeps a `verify` policy set via the API.
- **Archive schedule** in the backup policy (`archive {enabled, schedule, timezone}`, scheduler, UI form, OpenAPI, tests). Fakes and unit tests only, not run on VMs.
- Limits: the walker knew the code (not an independent novice); one archive file and one time T; agents refuse connections for a few seconds when jobs start (not investigated); plain-HTTP S3 only; amd64, HA stack and HTTPS S3 not run here.

Next: run the archive schedule on VMs, investigate the agent blips, restore of a copy into a new cluster, an independent first-time reader.

## Point-in-time recovery (2026-10-31, ADR 0031; real job helper in lab E15, manager path with fakes)

Task W16 follow-up to E14. Done:

- **Binary log as cluster option** (`binlog: true` in the creation request/UI): `--log_bin`, `--log_slave_updates=ON`, 14-day expiry on every node.
- **Archive job** (`dbcm-job backup --tool=binlog-archive`, `POST /clusters/{id}/binlog-archives`, UI button): rotates the log, encrypts closed files from the backup position on, continues the chain, refuses gaps, a replaced source node and truncated files.
- **Restore**: `POST /restores/inspect` with `pointInTime` (UI wizard: UTC time, read-only coverage check via `GET /clusters/{id}/pitr-proposal`, reason when not covered). New isolated instance, replay job (`mariadb-binlog`) behind the usual digest approval, replay account dropped, secret removed, teardown covers leftovers. Never in place. Retention deletes archives with their backup. `PlanPITR`/`ExecutePITRFake` replaced by `ResolvePITR` and the plan steps.
- **E14 follow-ups fixed**: aborting a backup removes its `dbcm-job-*` service (cleanup operation), restore/verify host may be a host name, no empty backup id in the verification event.
- **Evidence**: Go and vitest tests (chain/gap cases, job helper with fake tools, planning accepted by the real agent executor, manager proposal/start/teardown/retention, API permissions); lab **E15 passed**: real `dbcm-job`, MariaDB 11.4 Galera on three VMs, restore to T equals the state at T (2960 rows, identical `CHECKSUM TABLE`), later state differs ([results](../tests/p0/results/e15-pitr.md)). E15 found that MariaDB 11.4 streams `mariadb_backup_binlog_info` in the xbstream; fixed.
- **Not done / limits**: manager, agent and UI path never ran against real Swarm services; no scheduled archiving (recovery point is the last archive run); one source node per backup, no GTID continuation; binary log cannot be enabled on an existing cluster; one archive file and one time point in the lab. DE/EN guide 05, ADR 0031, 0009 pointer.

Update: the PITR path ran through the real manager in E16 (below); the archive schedule was added there.

## Cleanup pass without behaviour change (2026-10-31)

Removed code with no references (checked with `staticcheck` U1000/SA4006 and `deadcode -test`, then by grep): `imagebuild.MemoryPlanStore`, `proxy.CertFunc`, `enroll.HostFromAgentURI`, `metrics.Millis`, `collect.Names`, `dbadmin` `scanner.eof`, `galera` `ResourceAmount.fits`, `agent` `Executor.jobBase`, `imagecompose` field `extraW`, unused test fields and the `mustPlan` helper; two private `contains` helpers replaced by `slices.Contains`. Net: 19 insertions, 118 deletions in 18 files. `internal/dbbackup`, backup routes and backup pages were left alone (parallel work). Not touched: API/OpenAPI contracts, i18n keys, golden files.

## E14: stage 3 on lab VMs (2026-10-30; see [e14-backup-restore.md](../tests/p0/results/e14-backup-restore.md))

Ran on three fresh VMs with the manager installed from INSTALL.md: backup now through the UI to a TLS MinIO target, inspection restore with approval (200,000 + 1,000 rows, identical checksums), scheduled backups with retention, scheduled restore verification, copy to a second target with digest verification (a flipped byte is caught by the restore proposal), wrong credentials, unreachable and full target. Fixed: corrupt copy reported as copied, orphan status objects after retention, login limiter exhausted by successful sign-ins plus a clear 429 message (EN/DE), abort of never-started operations, abort refused while a node is left stopped. **Not run:** PITR (no API/UI route), executing a restore of a copy into a new cluster (ends at the proposal), mid-stream interruption. Open: a dead backup job is invisible to its operation and abort leaves the job service behind (documented in troubleshooting). Real screenshots now replace mock ones for clusters, operations, hosts, wizard, backups and policy (English); German and other screens remain mock. VMs removed with `bin/lab cleanup --apply`.

## Release candidate attempt E13 (2026-10-30; lab ran partly, see [e13-rc-lab.md](../tests/p0/results/e13-rc-lab.md))

Update: later the same day the lab ran: rc-demo up, real-browser setup/login/connect/enroll/create Galera/rolling restart with approval passed after three fixes (wizard limits validation, polled await-stopped, paused operation still blocking planning). Backup/restore/PITR (stage 3) and the manual INSTALL.md walkthrough did not run. VMs removed. The text below describes the earlier non-start.

The planned lab run (fresh-install walkthrough, real-browser end-to-end, backup/restore/PITR with local and MinIO target) **did not start**: the host had 8-10 GiB free disk, swap about 91 % used and load 18-584, so no VM was created ([record](../tests/p0/results/e13-not-run.md)). Executed on the host: `scripts/rc-package.sh 0.1.0-rc1` produced two linux archives, six CycloneDX SBOMs, verified checksums and release notes (bsdtar archives, SBOMs from a throwaway repo with a local tag; no image built; nothing tagged, pushed or published). Written but **never executed**: `tests/p0/rc-demo.sh` (only `bash -n`). [RELEASE-CANDIDATE.md](RELEASE-CANDIDATE.md) lists verified, fake-only and unverified items and an owner quickstart. No UI, backup or restore result was gained in this cycle.
## Optional modules (2026-10-30, ADR 0030; fakes and in-process manager only, no VM used)

Implements the owner requirement that every optional feature is a module that can be enabled and disabled. Done and tested:

- `internal/modules`: catalog of ten modules (patch, host-backups, backup-copies, image-build, image-composer, image-update, vuln, bootstrap, provisioning, kubernetes) with DE/EN texts, dependencies (composer needs image-build) and owned routes; registry with fail-closed `Enabled`, `Set` with precise `BlockedError`. State per module in the replicated metastore (`modules/<id>`: enabled, who, when); the config sections only seed modules never switched.
- API: `GET /modules` (any session), `PUT /modules/{id}` (administrator, audited), `409 module_blocked`; routes of a disabled module answer `404 module_disabled` in the endpoint wrapper. OpenAPI and contract tests updated.
- Runtime: `cmd/manager` builds each optional service whenever its configuration allows and lets the registry gate routes and pollers; no restart. The experimental provisioning/Kubernetes API flags and the per-feature "nil means off" wiring were removed (net code reduction). Bootstrap draft expiry still sweeps while the module is off.
- UI: Settings > Optional modules (DE/EN, switch per card with reasons), navigation hides entries of disabled modules, mock server updated. Guide 28 DE+EN, guides 23/25/26/27 note, ADR 0030.

Limits: running operations are not cancelled on disable; no multi-replica or restart test of switched state; the 360 px layout was not inspected in a browser; behaviour change: routes of a disabled feature now answer 404 instead of 503/401-then-503, and host-backups/backup-copies default to on only when `manager.backup` is configured.

## Guided Galera recovery from the zero cluster UUID (2026-10-30, ADR 0029; fakes only, no VM used)

Implements owner decision 2026-10-30 item 1. **Fakes only: the manual procedure was lab-verified in E12; this automation never ran against a real cluster, `wsrep-recover` container, SST or bootstrap.** Done and tested:

- `galera.DiagnoseFullOutage` recognises the all-zero state and answers `recovery_kind=zero-uuid-recovery` with the highest recovered local seqno as candidate instead of `no_candidate`; `auto_eligible` only with every position readable and a unique top seqno (tie, unreadable or missing position, no majority are never eligible; mixed histories keep the ordinary diagnosis). New plan kinds `zero-uuid-prepare` / `zero-uuid-recovery`; the ordinary recovery plan gained the mandatory snapshot steps and a state check.
- Agent: `snapshot-data` (same-volume copy of `data/` with marker file, idempotent per name, refuses with `insufficient-space`), `mark-safe-to-bootstrap` with `allow_zero_uuid`; runner condition `state-recovered` in `galeraprobe.Checker`; `snapshot-data` registered in `agentrt`.
- Manager: `StartZeroUUIDRecovery` (operate), phase 2 planned by `ZeroUUIDReconciler` from positions read on the stopped nodes (committed atomically with the link, so failover neither loses nor duplicates it), approval through the existing digest flow (administrator, `recover`), `SetAutoRecover` (administrator), status read, notifications before and after (`recovery.planned`, `recovery.needs_approval`, `recovery.ended`), wired in `cmd/manager/managed.go`.
- Policy `autoRecover` (default off): auto-approves phase 1 (stop and snapshot) once a fresh zero-UUID Primary is observed (one-hour cooldown) and phase 2 only when `auto_eligible`; tests prove that tie and unreadable positions stay approval-gated and send no bootstrap command.
- REST: `POST/GET /clusters/{id}/zero-uuid-recovery`, `PUT /clusters/{id}/auto-recover`, `Diagnosis.recovery_kind/auto_eligible`, `Cluster.autoRecover`, 409 `zero_cluster_uuid_primary` with `offer`. Authz tests: viewer reads, operator proposes, administrator approves and sets the policy. `api/openapi.yaml` updated (route/schema contract tests pass). Guides 07 and 10 DE+EN, ADR 0029.

Limits: no row-level data check (state check only); the snapshot is a same-volume copy, not a backup, and costs disk; auto-approval of phase 1 acts before positions are known (see ADR); no UI yet; a failed SST leaves the operation failed with the cluster partly up. Next: lab run of the operation on the E12 setup (VM budget), then a UI view and the `autoRecover` switch.

## Docker engine as patch class container-runtime (2026-10-30, X15/X09, ADR 0023 addendum, ADR 0019 reconciled; fakes only, no VM used)

Implements owner decision 2026-10-30 item 2. Done and verified with fakes (`internal/patch`, `internal/manager`, `internal/api` tests):

- `patch.Classify` marks docker-ce, docker-ce-cli, containerd.io, docker-buildx-plugin, docker-compose-plugin, docker.io and `moby-*` as `container-runtime` (else `os`); set at ingest, exposed as `class` on updates.
- `Policy.containerRuntime` defaults to `report_only`; approval and apply of an engine plan fail with `ErrRuntimeReportOnly` (API 409 `policy_conflict`) until set to `approval_required`. Engine packages are excluded from "all packages" plans, must be named, and cannot be mixed with OS packages. No automatic apply exists.
- Engine guard (`patch.EvaluateEngine`, `EngineProbe`): docker info, node ready, no unacknowledged running tasks (`acknowledgeTasks`, covered by the plan digest; unknown list refuses), manager quorum via the shared `managerQuorumSafe` (ADR 0019 math), live-restore detection, restart note that all containers are affected. Run at proposal (preview) and at apply; a refusal leaves the plan approved and sends nothing to the host. Galera members still pass the unchanged `GaleraGuard`/host-maintenance coordination.
- Post-update verification (docker info, node ready, tasks reconverged, up to 5 probes); failure marks the plan failed and notifies. Versions before and after are on the plan and in the history entry; the journal gets the step `engine-verify`.
- `EngineUpdatePlan` (ADR 0019) reports `executionPath: patch-management` and no longer describes a separate manual execution path; it still executes nothing. OpenAPI: `containerRuntime` policy, `class`, `acknowledgeTasks`, `PatchEngineGuard`, plan engine fields. API tests cover the role matrix (viewer/operator denied, admin approves), default report-only and the guard refusal.
- DE/EN guides 18, 23 and 25 updated (25: images only).

Checks run on this branch: `gofmt -l .` (clean), `go vet ./...`, `go test -race -count=1 -p 4 ./...`, `python3 scripts/check_docs.py` (0 errors), `python3 scripts/check_deploy.py` (static only) all passed. Frontend not rebuilt (only an optional TypeScript field was added).

Limits: the shipping manager has no `EngineRuntimeSource` (docker info, tasks, live-restore, convergence), so `PatchEngineProbe` fails closed and every engine plan is currently refused at apply; no real Docker engine, Swarm or package repository was used. The compatibility matrix of ADR 0019 is not enforced by the patch module. The journal still holds no version text (versions are on the plan and history). No UI for the new fields. No ADR 0029 exists on this branch; the addendum text is in ADR 0023 and ADR 0019.

Next: implement a real `EngineRuntimeSource` (agent command for docker info/tasks) and a lab run on a disposable Swarm node (VM budget).
## Managed runtime wiring of composer, bootstrap and SSH install (2026-10-30, ADR 0028, fakes only; no VM, network or registry used)

[ADR 0028](decisions/0028-managed-runtime-wiring.md). Closes the 503 gaps of the X17, X18 and X15 work. Tests were written before the code.

Implemented:

- `manager.imageComposer` (default off; needs `auth.enabled` and `manager.imageBuild`): `ImageComposerBackend` on the image build service; 503 while off or without a docker builder.
- `manager.serverBootstrap` (default off; the key is not `bootstrap` because that already starts the metastore cluster; needs `auth.enabled`, `manager.agentTransport` and a reviewed `agentRelease`): `provision.BootstrapService` now has a durable store. The draft document holds the plan and the pinned host key but no credential; the credentials are a separate document sealed with the data keyring in the replicated metastore, with a one-hour expiry. They are deleted after the run, on cancel, on a fingerprint mismatch and at expiry (leader sweeper; a failed deletion is retried). `Restore` loads drafts after a restart or failover, deletes expired credentials, marks a run without a recorded end `unknown` and restores succeeded steps into the new journal; running again resumes. Only the leader runs (term 0 refused with `ErrNotLeader`); a run that finishes after the term changed writes nothing. The plan environment (installation, CA fingerprint, manager URL, agent release) is read at plan time.
- Enrollment token source (`manager.HostEnrollmentTokens`: one host, single use, two-hour TTL, plain token not stored) and container-agent deployment (`BootstrapManagerActions`: enrolls the Swarm node, never a revoked one, then the existing `Swarms.DeployAgents` as the manager system subject; dedicated key sealed).
- Patch SSH install routes: `patch.Installer` on a sealed, replicated store (`PatchInstallSealer`), one-hour draft expiry with sweeper, credential deleted after any attempt that reached the host, same token source.
- Backup copies: no missing wiring found. A test starts the real runtime with a `targets` entry and reaches `/backup-copies`, the copy start, the restore proposal and the metastore backup routes (the latter answers 409 `settings_incomplete` until `settings.backup.recipientKey` is set).
- `deploy/manager.example.json` and `manager init` emit `imageComposer` and `serverBootstrap` with `enabled: false`; guides 21, 23, 26 and 27 (EN/DE) updated.

Actual checks (final tree): `gofmt -l .` (no output), `go vet ./...` (no output), `go test -race -count=1 -p 4 ./...` (all packages ok in the last full run except two timing-dependent tests that failed once each under that load and passed when run alone: `TestDeleteSurvivesLeaderLossWhileVolumeBusy` in `internal/manager` (5 repeated runs ok; it also failed once with an unrelated version conflict before any change to it) and `TestManagedModeAgentTransport` in `cmd/manager` (3 repeated runs ok); `go test -race -count=1 ./cmd/manager` alone passed), `python3 scripts/check_docs.py`, `python3 scripts/check_docs.py` (108 Markdown files, 74 requirements, 0 errors), `python3 scripts/check_deploy.py` (passed, static only). Web checks not run (no frontend change).

Limits: fakes only. The sealed round trip ran on a one-replica in-memory Raft cluster and through the real runtime restarted on the same data directory; a failover between two real manager processes was not run. The step journal is in memory; only steps stored as succeeded survive a restart and the step in flight is re-checked on the host. A server that is not yet a Swarm node gets no enrollment token, so the native agent step fails until the node is enrolled (needs a product decision). Everything in the earlier X17 and X18 limits (unverified catalog and scripts, no real build, no real host) still holds.

Next action: run a bootstrap and a composer build once in a budgeted lab VM after the owner's go; decide how a not-yet-enrolled server obtains its first enrollment token.

## Fresh-server bootstrap (2026-10-29, X18, ADR 0027, simulated host only; no VM, network or real host used)

[ADR 0027](decisions/0027-fresh-server-bootstrap.md), guide [27](guides/en/27-fresh-server-bootstrap.md) (EN/DE). Implements part 1 of the owner additions of 2026-10-29 (fresh servers). Tests were written before the code.

Implemented:

- `internal/provision`: support matrix (Debian, Ubuntu, AlmaLinux, Rocky, Alpine), read-only preflight and parser (`BootstrapInspect`), profile validation, plan generator (`BuildBootstrapPlan`: findings with blocking/warning/note, ordered steps each with script, SHA-256 digest, read-only check and cleanup; plan digest and a separate lockdown digest), Docker repository key verified against a pinned fingerprint, firewall opened for SSH before enabling, sshd audit read-only, lockdown with a verified second login and an on-host automatic revert, cleanup plan output without global destructive commands, executor (`ExecuteBootstrap`) over the existing `CommandRunner` with `opjournal` steps under the leader term, check-before-run, resume after failure, stale-term fencing, secrets only via stdin; draft service (`BootstrapService`: draft, host key probe, fingerprint confirmation, approve, approve-lockdown, run, status, cancel, credential wipe and one-hour expiry); `SSHRunner` accepts a password only for the bootstrap login; `SSHHostKeyProbe`. `internal/patch.BootstrapAgentScripts` adapts the reviewed native agent install script.
- Simulation tests with an in-memory host (`bootstrap_sim_test.go`): fresh Debian, fresh AlmaLinux, Alpine limits, partially configured host (satisfied steps not rerun), existing cluster/foreign agent/busy port/low disk blockers, failure mid-run then resume under a newer term, idempotent re-run, tampered and blocked plans refused, wrong fingerprint refused before any command, host key change after confirmation stops the run, lockdown separate approval, revert when the dedicated key fails, root not disabled when sealing the key fails, credentials wiped and expiring, secrets absent from commands, plans and views. All generated scripts pass `sh -n`.
- API: 11 routes under `/bootstrap/*` (administrator only, 503 until `Config.Bootstrap` is set), `api/openapi.yaml`, route-contract and authz tests (operator/viewer 403, anonymous 401, unwired 503, secrets not echoed).
- Web: `/bootstrap` wizard (host and credentials form, profile checkboxes, fingerprint confirmation, plan preview with scripts, approve, progress with polling, separate lockdown approval, credential re-entry), DE/EN strings, navigation entry, development mock server (`mock-bootstrap.ts`), 3 vitest tests (form model, flow incl. wrong fingerprint and separate lockdown approval).

Actual checks (final tree): `gofmt -l .` (no output), `go vet ./...` (no output), `go test -race -count=1 -p 4 ./...` (all packages ok), in `web/`: `npm run check` (0 errors, 0 warnings), `npm run check:i18n` (passed), `npm test` (24 files, 231 tests ok), `npm run build` (ok); `python3 scripts/check_docs.py` (107 Markdown files, 74 requirements, 0 errors), `python3 scripts/check_deploy.py` (passed, static only). The page was not opened in a browser and not checked at 360 px by eye.

Limits: nothing ran against a real host. The scripts were only syntax-checked with `sh -n`; package names, repository URLs, service names (`ssh`/`sshd`), firewall commands, revert timing and the Docker key fingerprint constant are unverified. The simulated host recognizes step markers and applies state transitions; it does not interpret shell. `SSHHostKeyProbe` has no test (it would need a listener). `Config.Bootstrap` is not constructed by the manager; enrollment-token source and container-agent deployment are interfaces without a production implementation; drafts and the journal are in memory (a restart drops them and the credentials); one host per bootstrap; k3s blocked; no screenshots.

Next action: construct `BootstrapService` in the manager (token source from `internal/enroll`, agent release metadata, container-agent deployment through the service flow), then run it once per distribution family (Debian, AlmaLinux, Alpine) in a budgeted lab VM after the owner's go, and replace the unverified assumptions with recorded results.

## Image composer (2026-10-29, X17, ADR 0026, fakes only; no VM, registry or network used)

[ADR 0026](decisions/0026-image-composer.md), guide [26](guides/en/26-image-composer.md) (EN/DE). Implements the owner addition "image composer" on top of the image build service (X08). Tests were written before the code for the catalog, validator, generator and API.

Implemented:

- `internal/imagecompose`: embedded, schema-validated component catalog (`catalog.json`: Alpine 3.20, Debian 12, Ubuntu 24.04, AlmaLinux 9; nginx, PHP-FPM with 16 extensions, Composer, utilities; matrix of component version x release x architecture; 31 typed settings with ranges, enums and mandatory patterns; DE/EN labels), recipe model, validator (all findings with field paths, unknown settings refused, preconditions, PHP size and FPM cross-field rules, single-main-process rule, requirements), recipe digest (normalized recipe + catalog version + generator version), variants per release, deterministic generator (Dockerfile, nginx/php/pool configuration, entrypoint for nginx plus PHP-FPM, package list, warnings and notes). Seven golden-file recipes (four distribution families, ondemand pool, static site, FPM-only) plus rejection, canonicalization, determinism and hardening-invariant tests.
- `internal/imagebuild`: `RenderedRequest`, `PlanFromRendered`/`StartRendered` reuse the existing job store, approval digest and idempotency (shared `begin`); the context hash is re-verified so a tampered context is refused; jobs record `source: composer` and the normalized recipe.
- API: `GET /image-composer/catalog` (viewer), `POST /image-composer/preview` (operator), `POST /image-composer/builds` (administrator, plan then digest-approved start), `api/openapi.yaml` and route-contract/field-list tests, authz tests (viewer denied preview and audited, operator denied build, anonymous 401, unwired 503, changed recipe after review gives 409).
- Web: page `/image-composer` (component picker, versions limited by the matrix, extension checkboxes, settings forms generated from the catalog schema, live debounced preview of Dockerfile and every generated file, variant switcher, plan/approval/build), DE/EN strings, navigation entry, development mock server (`mock-composer.ts`, every generated text says MOCK; a Go test keeps the catalog copy equal to the embedded one), 15 vitest tests (reconcile, recipe building, mock client round trip). `scripts/screenshots/capture.mjs` has the new view; no screenshots were captured (Playwright is not installed here).

Actual checks (final tree): `gofmt -l .` (no output), `go vet ./...` (no output), `go test -race -count=1 -p 4 ./...` (all packages ok), `python3 scripts/check_docs.py` (104 Markdown files, 73 requirements, 0 errors), `python3 scripts/check_deploy.py` (passed, static only), in `web/`: `npm run check` (0 errors, 0 warnings), `npm run check:i18n` (passed), `npm test` (23 files, 228 tests ok, including the 15 composer tests), `npm run build` (ok). The page was not opened in a browser and not checked at 360 px by eye; layout is a single column below the `xl` breakpoint by construction only.

Limits: the catalog is unverified (package names, versions and dnf module streams were never checked against live repositories); no image has been built from a generated recipe, so the Dockerfile, `nginx -t`/`php-fpm -t` lines and the entrypoint have never run in a container. `ImageComposerBackend` is not wired into the manager (endpoints answer 503). The SBOM stays `not_generated` and no scan runs; package patch versions float. No PECL/source builds, no custom nginx snippet, one FPM pool, one site. The UI works against the mock server only.

Next action: wire `ImageComposerBackend` in the manager behind the existing image build configuration, then verify the catalog with a real build per distribution family in a lab VM (needs the lab budget), and connect the SBOM/scan step.

### Image composer catalog extension (2026-10-29, catalog 2026.10.29-2, generator 2; fakes and golden files only)

Owner request: extend the catalog; the engineer chose the content ([ADR 0026](decisions/0026-image-composer.md) addendum, guide [26](guides/en/26-image-composer.md) EN/DE).

- Catalog: bases Alpine 3.20/3.21/3.22, Debian 12/13, Ubuntu 22.04/24.04, AlmaLinux 9, Rocky Linux 9; 14 components with 114 typed settings. New: Apache httpd, Caddy, Node.js 20/22, Python with gunicorn, Java 17/21 JRE, SFTP (single account, no chroot), scheduled job runner (restic/rclone presets), backup and sync tools, database client tools, system settings (time zone, locale, CA certificates, health check). nginx: brotli, rate limit, security header presets, real client address, forwarded proto. PHP 8.1 to 8.4, 39 extensions (apcu, imagick, redis, memcached, ldap, soap, sqlite and more), opcache/JIT/APCu settings, CLI worker mode, FPM ping.
- Code: generator split into `generate.go`, `gen_web.go`, `gen_misc.go`, `cross.go`; catalog `layout` and `multiline` fields; new roles (`worker`, `app`, `sftp`, `jobs`); cross-rules (worker vs web server, PHP only beside a web server, trusted proxy CIDRs, health check preset needs, CA certificates parsed as CA, job tool present). Path patterns now refuse `.`/`..` segments (the older document root pattern accepted `/var/www/../..`). Generator version 2: `HOME=/tmp`, directory handling, new roles, so recipe digests of version 1 differ.
- Tests: 13 new golden recipes (20 in total) and about 40 new rejection cases (shell/argument injection, traversal, bad CIDR, leaf/garbage/private-key PEM, impossible combinations, availability per base), invariants over every new golden recipe (non-root, digest pin, no remote scripts, deterministic), catalog matrix and language checks. Web: `switchComponent` (second main process switched off, PHP and non-web mains exclusive), component grouping by kind, textarea for the PEM field, 5 new vitest tests (233 in total).
- UI: components grouped as servers, runtimes, tools, system; unselected components stay a single description line. The 360 px layout was not checked by eye (single column below `xl`, textarea `w-full min-w-0`).
- Evidence: endoflife.date (third party) on 2026-10-29 confirmed that Debian 13, Rocky/AlmaLinux 9, PHP 8.4 and Node.js 22 exist and that PHP 8.1 is upstream end of life; Alpine data could not be fetched. **No package name, version, module stream, module path or file location was verified**; `evidence` stays `unverified`.
- Deferred with reasons: Go static binary on scratch/distroless (no safe way to bring a binary into the context; proposed `payload` component pinned by digest), vsftpd and chrooted multi-user SFTP (need root/PAM), multiple PHP-FPM pools (one site per image).
- Limits: nothing was built or run; the Apache, Caddy, sshd, locale and CA steps and all new package names are guesses until a lab build per family. Weak spots listed in the ADR addendum.

Actual checks (final tree): `gofmt -l .` (no output), `go vet ./...` (no output), `go test -race -count=1 -p 4 ./...` (all packages ok), `python3 scripts/check_docs.py` (104 Markdown files, 73 requirements, 0 errors), `python3 scripts/check_deploy.py` (passed, static only), in `web/`: `npm run check` (0 errors, 0 warnings), `npm run check:i18n` (passed), `npm test` (23 files, 233 tests ok), `npm run build` (ok). The page was not opened in a browser.

### Image composer: Minecraft server component (2026-10-30, catalog 2026.10.30-1, generator 2)

Owner request ([ADR 0026](decisions/0026-image-composer.md) addendum 2026-10-30, guide [26](guides/en/26-image-composer.md) EN/DE).

- Catalog: component `minecraft` (main process, role `game`): versions 1.21.11 (Java 21), 26.1.2 and 26.3 (Java 25), variants `vanilla` and `paper`, required EULA checkbox (default off, recipe refused without it), `-Xms`/`-Xmx`, motd, max players, difficulty, view distance, online-mode, fixed port 25565, volume `/data`, non-root uid 10001. New catalog concept `artifacts` (URL, SHA-256, SHA-1 for Mojang, size) validated at load: official hosts only, HTTPS, URL hash equals the pinned hash. Build-time download by `ADD --checksum=sha256:...` plus a `sha1sum -c` for vanilla.
- Sources checked on 2026-10-30 with HTTP requests: Mojang version manifest and version JSONs (server URL, SHA-1, size, `javaVersion`), PaperMC Fill API v3 (builds/latest: URL, SHA-256, size; API v2 is sunset), both jar sets downloaded and hashes recomputed (SHA-1 equals Mojang's, SHA-256 equals Paper's), Alpine APKINDEX (3.20 to 3.22: JRE 21 present, JRE 25 absent), packages.debian.org (trixie: JRE 21 and 25) and packages.ubuntu.com (noble: 21 and 25; jammy: 21). Only combinations confirmed there are offered; AlmaLinux/Rocky and Debian 12 are not.
- Code: `gen_game.go`, `Artifact` in `catalog.go`, `artifactIssues` in `recipe.go`, EULA and heap cross rules in `cross.go`, role `game`, advice texts. The catalog copy for the web mock server was updated (drift test) and `composer.test.ts` lists the component.
- Tests: golden recipes `ubuntu2404-minecraft-vanilla`, `alpine322-minecraft-paper` (all golden Dockerfiles changed only in recipe digest and catalog-version label), `TestMinecraft` (EULA absent/false, JRE per version and base, 15 rejection cases including injection in motd and heap, output facts), `TestArtifactCatalogRules` (7 broken-artifact mutations), the no-`ADD` invariant now allows only `ADD --checksum` for Minecraft.
- Lab (executed, one VM `dbcm-lab-m1`, 2 CPU, 4 GiB, 20 GiB, Ubuntu 24.04 arm64, `bin/lab apply --apply`, removed with `bin/lab cleanup --apply`, unrelated Lima/Colima entries intact): both golden contexts were built with real base digests (`docker build`, BuildKit, hash-checked `ADD` worked). Vanilla 26.3 on Ubuntu 24.04 (Java 25) and Paper 1.21.11 on Alpine 3.22 (Java 21) started; Minecraft Server List Ping answered (`26.3`/`Paper 1.21.11`, configured motd and max players), PID 1 is java as uid 10001, managed keys and `eula.txt` as generated, a restart rewrote a tampered motd and kept a custom key, `docker stop` saved the chunks (exit 143). The lab found and fixed two defects: `ADD --chmod=0644` made the new `/opt/minecraft` unreadable (directory now created first), and the entrypoint needs `COPY --chmod=0755`.
- Limits: not covered are the other bases (Alpine 3.20/3.21, Ubuntu 22.04, Debian 13) and versions (1.21.11 vanilla, 26.1.2), a real game client with `online-mode`, a Swarm service with a volume and stop grace period, and the manager's own build path (the lab used `docker build` on the golden context). The build downloads from Mojang/PaperMC hosts, so it needs outbound access and breaks if upstream removes a file. Catalog `evidence` stays `unverified` globally. Web `npm test`/`svelte-check` were not run (no `node_modules` in this worktree); only the Go drift test covers the JSON copy.
- Next action: build the remaining base/version combinations in the next composer lab run, then run one image as a Swarm service through the build service.

Actual checks: `gofmt -l internal/imagecompose` (no output), `go vet ./internal/...` (no output), `go test ./internal/imagecompose/... ./internal/imagebuild/...` (ok), `python3 scripts/check_docs.py` (113 Markdown files, 74 requirements, 0 errors).

### Image composer: Bedrock crossplay option for Minecraft (2026-10-30, catalog 2026.10.30-2)

Owner request ([ADR 0026](decisions/0026-image-composer.md) addendum 2026-10-30 (2), guide [26](guides/en/26-image-composer.md) EN/DE).

- Catalog: boolean `minecraft.crossplay` (default off, DE/EN labels); per version `crossplay` with pinned Geyser-Spigot and Floodgate-Spigot (URL, SHA-256, size) from `download.geysermc.org` (new entry in the artifact host allow-list). Only Minecraft 26.3 carries them (Geyser 2.12.1 b1279, Floodgate 2.2.5 b141); hashes recomputed from the downloaded files and equal to the API values. Web mock catalog copy synced (drift test).
- Code: `validatePlugin` in `catalog.go`, crossplay checks in `artifactIssues` (vanilla refused, unverified version refused), plugin `ADD`, entrypoint copy to `/data/plugins` and `EXPOSE 19132/udp` in `gen_game.go`/`generate.go`, UDP and outbound-access advice.
- Tests: golden `debian13-minecraft-crossplay` (other goldens changed only in the catalog-version label), `TestMinecraftCrossplay` (off adds nothing, Dockerfile, entrypoint, UDP warning), validation cases (vanilla, 1.21.11/26.1.2 unverified, non-bool), four broken-plugin catalog mutations.
- Lab (executed, one VM `dbcm-lab-m1`, 2 CPU, 6 GiB, 20 GiB, Debian 13 arm64, removed with `bin/lab cleanup --apply`, unrelated Lima/Colima entries intact; host disk 57 GiB free): the generated image built (hash-checked `ADD`), Paper 26.3 loaded Floodgate and Geyser, Geyser `Done`, uid 10001, UDP and TCP sockets on 19132 bound, STUN on udp/19132. With Geyser's default `transport: nethernet` a RakNet ping got no answer; with `raknet` it answered (`MCPE;Geyser;2225;26.60`).
- Limits: no real Bedrock client, unknown which transport current Bedrock clients need, no Floodgate linking, no Swarm service, 1.21.11/26.1.2 deliberately refused (Geyser names Java 26.3 only), jars stay in the volume when the option is turned off, Geyser downloads Mojang client files on first start. BDS not implemented (reasons in ADR/guide, not re-verified).
- Next action: test with a real Bedrock client and decide whether the recipe should manage Geyser's `transport`.

Actual checks: see the commit message of this work package.

## Image update service (2026-10-28/29, X16, ADR 0025, fakes only; no VM used)

[ADR 0025](decisions/0025-image-update-service.md), guide [25](guides/en/25-image-updates.md) (EN/DE). Implements the owner decision "Docker updates in the manner of Watchtower" for image/service updates of managed objects; engine upgrades stay reviewed plans (ADR 0019). Tests were written before the code.

Implemented:

- `internal/imageupdate`: reference parsing, tag candidate selection (variant suffix, precision, no pre-releases, databases never major), policy (manual/notify/auto, tracks, windows, Swarm strategy) with validation, plan model with digest, approve/apply/decline/rollback state machine journaled with `opjournal` and fenced by the leader term, digest baseline, automatic-rollback record, interrupted-plan recovery, notifications, error redaction, registry resolver over `registry.External` with credentials from the sealed registry store, offers of finished image builds (`built` plans, never auto).
- Scope: only services with this installation's ownership label; foreign services only with the opt-in label and report-only; Galera plans route to the planner and cannot be approved.
- Manager: `manager.ImageUpdateAdapter` lists managed services and updates through the existing approval-gated `service/update` operation (agent `update-service` with UpdateConfig/RollbackConfig, `await-service`, health gate), maps Swarm's `rollback_completed` to a rolled-back plan and records the executing runtime; `ImageUpdateScheduler` reconciler on the leader; `manager.imageUpdate` config (default off, `manager init` writes `enabled: false`, needs `auth.enabled`).
- API: 11 routes under `/image-updates/*`, authz resource `image_update` (viewer read; operator check; administrator policies, approval, apply, rollback, offers), `api/openapi.yaml`, route-contract, role-matrix and end-to-end tests; 503 when disabled.

Actual checks (final tree): `gofmt -l .` (no output), `go vet ./...` (no output), `go test -race -count=1 -p 4 ./...` (all packages ok), `python3 scripts/check_docs.py` (101 Markdown files, 72 requirements, 0 errors), `python3 scripts/check_deploy.py` (passed, static only). Web checks not run (no frontend change).

Limits: fakes only (no registry, Swarm or VM). Multi-arch manifest lists are compared by the registry's digest header only; the running digest is not read from Swarm (baseline from the first check). Automatic hand-off from a vulnerability build to an offer is not wired (API only). No UI, no registry webhooks. Only the container agent executes updates.

Updated: 2026-10-28.

## Per-runtime agent identities and outage-test stabilization (2026-10-28, ADR 0024 addendum; fakes only, no VM)

The host now has independent `container` and `native` certificate slots. The old URI and `AgentSerial` fields are the container slot for existing hosts; native uses a `/native` URI SAN and its own serial, expiry, renewal and revocation. An enrollment token is usable once per host and runtime. The manager checks both URI and current serial at each new TLS handshake, and disables command-connection reuse so a rotated certificate cannot stay valid through an idle connection. Host unenrollment denies both serials; the new host-update-authorized `POST /hosts/{id}/agents/{runtime}/revoke` revokes one runtime while leaving the other enrolled. The leader tracks deny-list acknowledgements per runtime and retries failures separately. The native patch transport uses its native identity; the routing table retains an unreported legacy container agent when a native report appears. `GET /hosts` exposes each slot's certificate presence and expiry through `agents`; OpenAPI, DE/EN guide 24 and ADR 0024 were updated.

The previously intermittent `TestOutageRecoveryRefusesZeroUUIDPrimaryBeforeAgentRecovery` had two Primary observations. Iteration over the health map could return the ordinary Primary error before the Zero-UUID error. Its fixture now has exactly one Primary (the Zero-UUID node), preserving the intended early-refusal assertion. Before the fix the test failed repeatedly in a 50-count run under a parallel race-test build; after the fix the 50-count run passed under the same style of load. No sleep or timeout was increased.

Actual checks: focused fake tests for PKI pins/rotation, enrollment and renewal runtime isolation, token use, revocation authorization, deny-list retries, legacy routing and the new API route/OpenAPI contract passed under `-race`; `go test -count=50 ./internal/manager -run '^TestOutageRecoveryRefusesZeroUUIDPrimaryBeforeAgentRecovery$'` passed under concurrent `go test -race -count=1 -p 8 ./...` load. That stress suite exited 1: local TCP/Unix bind was denied and one listener-dependent `cmd/agent` test timed out after 10 minutes. The requested `go test -race -count=1 -p 4 ./...` also exited 1 for the same sandbox restrictions (147 bind-denied messages and the listener-dependent timeout); it began before the final API addition, which passed the focused race tests separately. `gofmt -l .` was empty, `go vet ./...` passed, `python3 scripts/check_docs.py` passed (98 files, 71 requirements), and `python3 scripts/check_deploy.py` passed (static text-level checks; PyYAML absent). Frontend `npm run check` could not start because `web/node_modules` is absent (`svelte-kit: command not found`).

Limits: no VM, Swarm or real systemd coexistence run. This sandbox refuses local TCP binds, so listener-backed integration tests cannot pass here. The native agent's secrets directory still needs manager provisioning, and the UI still lacks a per-function runtime view. An old native agent with the legacy container URI must enroll anew with a native certificate.

Git handover: no push. Staging/commit could not run because the shared worktree Git metadata is outside the writable sandbox (`.git/worktrees/cx-ident/index.lock`: operation not permitted). The changes remain unstaged in this worktree.

## E12: zero-UUID incident, recovery, autoFailover, rolling update, renewal (2026-10-28/29, lab VMs)

Results: [`tests/p0/results/e12-recovery-autofailover-rolling.md`](../tests/p0/results/e12-recovery-autofailover-rolling.md) and `.log` (several stages on kept VMs, failed assertions of earlier stages are real events), script `tests/p0/e12-recovery-autofailover-rolling.sh`. Three arm64 Lima VMs, HA stack, `autoFailover: true`; removed by `bin/lab cleanup --apply` (unrelated resources intact).

- **autoFailover works** after one fix: writer VM hard-stopped, both proxies had writer n1 (epoch 4) 10 s later, 0 conflicting-writer samples at 100 ms, 0 interleavings in 22917 rows, no acknowledged write lost, no switch back. Bug (test first): the route matched only generated cluster record IDs, never the configured cluster name, so it could not fire on a real cluster; fixed in `ProxyWriterReconciler`.
- **Zero-UUID Primary incident and 409 reason verified on the real cluster** (critical events for all three nodes; `409 reason zero_cluster_uuid_primary`). All three nodes (not two) re-formed the zero-UUID Primary after a full power loss, three times, also after the staggered B3.
- **The product has no recovery path from that state:** wsrep-recover yields zero-UUID positions, the diagnosis answers `no_candidate`. The manual bootstrap procedure (documented in guide 07) restored three Synced nodes with a new UUID and all data in three runs; the scripted version picked the highest seqno (stale n3 was not chosen). Needs an owner decision whether the product should offer it (approval-gated, new UUID).
- **B3 valid result:** the stale node never joined the zero-UUID component (E9 signature); the highest seqno bootstrapped; data written while it was down survived.
- **HA stack:** redeploy of all three services 47 s, API gap 1.9 s; one replica at a time 166 s, gap 1.2-1.7 s, no quorum loss; peer certificate renewal through new configs renewed all three bundles (serials changed, 400-day validity, quorum fine, gap about 2 s); an invalid configuration was rolled back by Swarm. Not verified: renewal of a running replica without restart.
- Lab-client counter defect and script defects are listed in the results file. Final-tree checks: gofmt empty, go vet clean, `go test -race -count=1 -p 4 ./...` all packages ok, check_docs 98 files / 71 requirements / 0 errors, check_deploy passed.

Next: decide on a product recovery for the zero-UUID state, find out whether a Galera setting avoids it, then the remaining W05 items (resource exhaustion/capacity denial, restart during cleanup, native amd64).

## Agent runtimes and capability routing (2026-10-27, ADR 0024, fakes and loopback only; no VM used)

[ADR 0024](decisions/0024-agent-runtimes.md), guide [24](guides/en/24-agent-runtimes.md) (EN/DE), implements the owner decision "Native agent for further features".

Implemented:

- `internal/agentrt`: runtime (`native`/`container`), capabilities, validation of which runtime may claim which capability, report headers, the explicit step-type to capability to ordered-runtime table and `Select` without silent fallback.
- Agents report runtime and capabilities at enrollment/renewal (mismatch: 400 `runtime-mismatch`, token not consumed) and as headers on every answer; the executor refuses commands outside its own capabilities; native agents have no Docker client; results carry `runtime`.
- Manager: reports stored per host (`AgentReports`, `AgentReportError`); `AgentDirectory.Route/Send` select the runtime from the table and the host's reports, check the answering runtime, refuse a host with an inconsistent report; the patch directory routes only to a native agent; hosts without any report count as a legacy container agent (no restic/patch).
- Recording: runner step view `runtime`, journal timeline text, API `executedBy`, one audit record per executed step, patch `agentRuntime`/`executedBy`, host-source `runtime`/`runtimeNote`; 409 `agent_runtime_unavailable` before any operation starts. OpenAPI updated (hosts `agents`, operations `executedBy`, host sources, patch hosts and plans).
- Restic on the native agent: `agent patch -restic-allow-path ... -restic-secrets-dir ...` serves the existing `restic-*` executor (same allow-list and secret-file rules) at `/v1/commands` next to the patch endpoint; install plan `resticPaths`, unit flags, secrets directory, restic/ssh preflight.
- UI: runtime badge and gap note on the Hosts page (DE/EN), `isHost` validation and test.

Actual checks (final tree): `gofmt -l .` (no output), `go vet ./...` (no output), `go test -race -count=1 -p 4 ./...` (48 packages ok), `python3 scripts/check_docs.py` (98 Markdown files, 71 requirements, 0 errors), `python3 scripts/check_deploy.py` (passed, static only), web `npm run check` (0 errors), `npm test` (213 passed), `npm run build` ok. One unrelated timing-sensitive manager test (`TestOutageRecoveryRefusesZeroUUIDPrimaryBeforeAgentRecovery`) failed once in a loaded non-race run and passed alone and in the final race run.

Limits at the time of this increment: no VM, no real restic on the native agent, no real systemd install of the new flags. The one-identity-slot limit was closed by the 2026-10-28 increment above. The manager does not fill the native agent's secrets directory. `host-maintenance`/`diagnostics` are reserved names only. Report-mode native agents are unprivileged and read only what `dbcm-patch` can read. UI shows a host badge only (per-function/operation view missing). API errors carry only the stable code; the reason is in `runtimeNote` and the log.

## Patch management wiring, revocation, durable replay, RPM ordering (2026-10-27, X15/W12, fakes and loopback only; no VM used)

Closes four of the open items of the E10 increment below. Tests were written before the code.

- **Managed runtime wiring.** `manager.patch` (`enabled`, default off; `agentPort`, default 7445; `pollIntervalSeconds`, default 300, minimum 60) builds `patch.Service` per leadership on the replicated metastore (`vuln.MetastoreKV`), with the leader term as fence (`Term` fails when the leadership is not valid), the monitoring dispatcher for events and `api.PatchBackend` on the API. It needs `auth.enabled` and `manager.agentTransport` and the manager refuses to start otherwise; a missing or disabled section leaves `Config.Patch` nil so every `/patch/*` route answers 503 (test: `cmd/manager/patch_test.go`). `deploy/manager.example.json` (and `manager init`) carry the section with `enabled: false`. A `PatchScheduler` reconciler (leader only) delivers the deny list and runs `PollDue`. `manager.PatchAgentDirectory` reaches the patch agent of an enrolled host over the same CA, manager client certificate and identity pinning as the main agents; a test runs a real patch agent behind a real mTLS listener on loopback (report, fenced deny list, stale term refused, unknown host refused). On a new leadership, plans left `running` are marked failed with an unknown outcome (`Service.RecoverInterrupted`; the `opjournal` apply journal is in memory), nothing is sent to hosts.
- **Real Galera guard.** `manager.PatchGaleraGuard` replaces the fake directory/coordinator: member = any cluster record has a node on the host; the coordination ID must be a `galera/host-maintenance` operation recorded on the host's maintenance record, all operations listed there must have succeeded and every cluster with a node on the host must be covered; otherwise apply and reboot are refused (fail closed). Tests drive the real guided host maintenance with fake agents (enter, ready, leave, uncovered second cluster, running or wrong-kind operation, another host's ID). Entering and leaving maintenance remain explicit operator actions.
- **Revocation and durable replay (patch agent).** New `AgentState` (`patch-state.json`, mode 0600, atomic write with fsync): a mutating step is recorded as started before it runs; replays of finished steps return the stored result also after an agent restart, replays of a started step without result are refused (`step interrupted`, HTTP 422, plan failed on the manager), failed steps may be retried, a failed start record means nothing runs, 1000 steps are kept, a corrupt file stops the agent. The new fenced command `deny-list` stores the revoked serials durably (works on report-only agents; an older revision never replaces a newer list) and `Revoked` is wired into the patch agent's mTLS listener. The leader pushes the list per host until the host confirmed the digest (`Host.denyDigest`). Tests: `internal/patch/agentstate_test.go`, `cmd/agent/patch_state_test.go` (restart over the lab transport), `internal/manager/patchagent_test.go`.
- **RPM ordering.** `vuln.CompareRPM` (epoch, `rpmvercmp` for version and release, `~` and `^`) is used by `CompareIn` for almalinux, rocky linux, red hat, centos, fedora, oracle linux, suse, opensuse and others; `FixedVersions` sorts by ecosystem; OSV is now mapped for AlmaLinux and Rocky Linux. Unit tests cover the cases listed in `internal/vuln/version_rpm_test.go`; the algorithm follows rpm's `rpmvercmp` and was not compared against a real rpm binary.

Limits: nothing of this ran on a VM or against a real Swarm, real cluster or real manager failover; the loopback tests use a fake package manager. The SSH agent-install routes still answer 503 in the managed runtime (no sealed draft store or token source wired). The manager-side deny list delivery needs the patch agent to be reachable; a host that never confirmed a list is protected by renewal only. On a manager host the default patch port 7445 collides with the shipped metastore loopback port; set `agentPort`. Advisory data for RPM distributions depends on configured feeds. No UI.

Actual final-tree checks: `gofmt -l .` (no output), `go vet ./...` (no output), `go test -race -count=1 -p 4 ./...` (48 packages ok, 4 without tests, no failures), `python3 scripts/check_docs.py` (95 Markdown files, 71 requirements, 0 errors), `python3 scripts/check_deploy.py` (passed, static only). Web checks were not run (no frontend change). Next: lab run with the managed runtime and an enrolled patch agent (needs the VM budget), SSH install wiring, UI.

## OS patch management and native agent (2026-10-27, X15, ADR 0023: fakes first, then a two-VM lab run)

[ADR 0023](decisions/0023-os-patch-management.md), owner decision in [ENTSCHEIDUNGEN.md](ENTSCHEIDUNGEN.md), guide [23](guides/en/23-patch-management.md) (EN/DE), lab results [e10-patch.md](../tests/p0/results/e10-patch.md).

Implemented:

- `internal/patch`: adapters for apt, dnf, yum, zypper, apk and pacman behind one interface with a fake runner/FS and parsers; collector and host report; diff and bounded history; policy (report-only default, security-only, windows with zones and overnight, reboot policy never/with_plan/auto_in_window, host > group > default resolution); Galera guard (fails closed, needs planner coordination); plan, digest approval and apply state machine journaled with `opjournal` and term-fenced agent commands; notifications (`patch.security_updates`, `patch.run_failed`, `patch.run_incomplete`, `patch.poll_failed`); vuln inventory bridge for OS packages; SSH install plan (preflight, sealed credential, checksum verified on the host, token on stdin, report/apply unit modes, uninstall script).
- `cmd/agent patch` mode (`-once` read-only report, mTLS transport with the enrollment flow, `-allow-apply` off by default, loopback lab transport).
- Manager side: metastore-backed service (hosts, groups, reports, history, plans, schedules via `PollDue`), `patch` resource in authz (viewer read; operator read/operate; administrator everything), 19 REST routes in `api/openapi.yaml` with route-contract, role-matrix, secrets and end-to-end API tests.
- `bin/lab` gained `-templates` (debian-12, almalinux-9, docker) with tests; `cmd/patchlab` and `tests/p0/e10-patch.sh` drive the lab run.

Actual lab results (E10, 2026-10-27, Debian 12 with apt and AlmaLinux 9.8 with dnf, both arm64, real package managers): reports, security classification (apt: 20 of 20; dnf: 84 of 99 with advisory IDs), real simulation, approval, apply of two packages each with verification and journal, refusal paths (report-only policy, wrong digest, Galera member), reboot-required marker detection and a policy-approved reboot with the agent back after boot (Debian), install from a plan with checksum failure, rerun refusal and removal. Cleanup removed only `dbcm-lab-m1` and `dbcm-lab-m2`; the three unrelated entries stayed.

Findings and limits (details in the E10 results): report mode cannot refresh package indexes (read-only, unprivileged), so reports are as fresh as the host's own timers; the dnf report took about a minute; dnf's simulation is derived from the update list; reboot execution and kernel-update reboot detection were not exercised on AlmaLinux; the SSH transport, enrollment/mTLS of the patch agent, yum, zypper, apk, pacman, the real cluster planner coordination and manager failover were not verified on real hosts. At the time of this run the service was not wired into the managed manager runtime and the patch agent did not consult the certificate deny list (both changed afterwards, see the section above); there is still no UI (gap). Host free disk was 25 GiB after the run.

Checks on this branch: `gofmt -l .` (no output), `go vet ./...` (no output), `go test -race -count=1 -p 4 ./...` (47 packages ok, no failures), `python3 scripts/check_docs.py` (92 files, 70 requirements, 0 errors), `python3 scripts/check_deploy.py` (passed). Web checks were not run.
## X14/W12 restic lab run E11 (2026-10-27, real restic on two Debian 12 arm64 VMs)

[Results](../tests/p0/results/e11-restic.md), log `tests/p0/results/e11-restic.log`, script `tests/p0/e11-restic.sh`, harness `cmd/resticlab`. Final run exit 0 with 128 verified checks: real restic 0.19.1 (SHA-256 verified) through the real agent executor and `internal/restic` against local, SFTP, rest-server (TLS) and S3/MinIO (TLS) repositories: backup, incremental backup, snapshots, exclusions, `forget --prune`, `check --read-data-subset` (25%/100%), stats, approval-gated restore to a new path with byte-identical SHA-256 comparison, refusal of existing targets; wrong password, wrong credentials, an interrupted 1 GiB backup with a real stale lock (reported, never unlocked by the product), 12 refused backup sources and 7 refused restore targets, hostile snapshot arguments, and secret hygiene (no secret in any argv on either VM, password only as file, canary env not inherited, no secret in results or state). An external host (m2, in no cluster) was backed up, pruned, checked and restored through the real `HostSourceSSHClient` over a real OpenSSH session.

Real bugs found and fixed with failing tests first: SSH host-key algorithm negotiation (connect failed against real OpenSSH), the 64 KiB SSH output cap that `io.Copy` bypassed (and a data race), missing `HOME` for remote restic, a remote restore guard that `set -e` did not enforce, an unbounded hang with wrong S3 credentials (new bounded `cat config` probe), and an unhelpful message for a killed command (now interrupted/stale-lock hint).

Gaps closed in code: the product image (`deploy/Dockerfile`) carries a pinned, checksum-verified restic (static check in `scripts/check_deploy.py`); `swarm.AgentMTLS.Restic` adds the allow-list flags, same-path bind mounts, named secrets and cache directory to the agent service, opt-in and validated (unit tests). **Still open:** the image was not built and the opt-in deployment ran only in unit tests (the lab agent was a root process, not a Swarm service); the manager does not create the Swarm secrets from sealed credentials, does not update an existing agent service, does not initialize repositories or provision SFTP keys; the distroless image has no `ssh` client for SFTP; SSH-plan stale-lock/wrong-password cases and amd64 execution were not run; the SSH path has no remote allow-list; UI. Details under "Not verified" in the results.

## X14/W12 native restic host backup increment (2026-10-27, fakes only; see E11 above for the later real run)

The owner added [X14](KONZEPT.md#scope-extension). [ADR 0022](decisions/0022-native-restic-host-backups.md) records the CLI JSON, placement, sealed credential, lock, retention and approval decisions. `internal/restic` has a replaceable runner and backup/snapshots/forget/check/restore/stats wrappers. Its fake tests cover JSON forms, per-command `--json`, credential-free argv, child-only credentials, error classification, no automatic unlock, a fresh restore target and `--overwrite never`. The agent has fenced Restic command kinds with a local path allow-list and protected Docker socket/secret paths. The manager stores source records and separately sealed credentials in the replicated metastore, runs managed-host backups through the existing operation journal, authorizes and audits viewer/operator/admin actions through the REST API, schedules UTC cron runs and routes failed runs through `notify`. External SSH sources use the same operation journal with a sealed private key, pinned host key and secret transfer over SSH stdin; tests use a fake SSH runner. The OpenAPI contract and [English](guides/en/22-restic.md)/[German](guides/de/22-restic.md) guides describe the current paths.

**Limits:** No real restic binary or repository was used. The product agent image does not package restic. The manager does not yet deliver its sealed credential copy as mounted agent secrets, does not update an existing global agent service with source mounts or `-restic-allow-path`, and does not initialize repositories. External-host SSH execution is implemented only against a fake command runner and inherits a 64 KiB output cap; external `agent` transport returns 503 pending independent enrollment. SFTP key/known-host lifecycle, long-output streaming limits, real restore evidence and UI are open. This code must not be treated as end-to-end host backup support. W05/R1 gates are unaffected.

Actual final-tree checks with `GOCACHE=/private/tmp/dbcm-restic-go-cache`: `gofmt` and `git diff --check` passed; `go vet` on the six touched Go packages exited 0. `python3 scripts/check_docs.py` reported 92 Markdown files, 70 requirements and zero errors. The full `go test -race -count=1 -p 4` on those packages exited 1: `internal/restic` passed, but existing listener-backed tests in `internal/agent`, `internal/api`, `internal/manager`, `cmd/agent` and `cmd/manager` failed because this sandbox denies local TCP/Unix binds. A focused race run of the new Restic/host-source tests and OpenAPI route contract across those packages exited 0. A separate test first reproduced an SSH destination redirection through source edits; it passed after the source identity and repository fields became immutable. No infrastructure or real Restic test was run. Next: implement reviewed agent secret/mount delivery and independent external-host enrollment, then run a disposable local/SFTP/S3/rest-server and SSH matrix with restore/check tests before adding UI and claiming support.

Git staging and staged whitespace review succeeded. The local commit `feat: add restic host backup foundation` was created; no push was attempted.

## E9 zero-UUID Primary incident and outage conflict reasons (2026-10-26, fake tests only)

E9 Part C observed a two-node Primary component with the zero Galera cluster state UUID after a full VM power loss, while n3 crash-looped during SST/IST. The cause was diagnosed in the lab, not repaired. This increment classifies a `Primary` observation with `wsrep_cluster_state_uuid = 00000000-0000-0000-0000-000000000000` as unhealthy, with `reason_code = zero_cluster_uuid_primary` and operator guidance. The health collector emits one critical `health.zero_cluster_uuid_primary` incident per affected node on first or changed observation. Such nodes are not donor or quorum evidence. The aggregate cluster remains degraded while a Primary component is reported, and the outage diagnosis/recovery paths refuse to treat it as a full outage or start position recovery. No automatic repair or quorum/recovery bypass was added.

The three outage endpoints now return a machine-readable `reason` alongside `error: conflict` for known 409 cases: `zero_cluster_uuid_primary`, `primary_component_exists`, `no_candidate`, `candidate_mismatch`, `busy`; unclassified conflicts use `conflict`. The OpenAPI contract and DE/EN recovery and known-limit guides describe the behavior. Tests were written before implementation; focused race tests of Galera, API and manager outage/health paths passed. `gofmt`, `go vet` and the documentation checker passed. The full race run of the three touched packages was attempted twice: `internal/galera` passed, while `internal/api` and `internal/manager` stopped at existing tests requiring local TCP listeners (`bind: operation not permitted`). An initial API assertion for the old 409 body failed and was updated; the second run reported only the sandbox listener failures before those packages could finish. No lab VM, real MariaDB or real manager was exercised for this change.

Next: run all three package race suites where loopback listeners are permitted, then reproduce E9 B2 with the updated manager in an owned lab and verify the incident and 409 reason. Investigate and approve an operator recovery procedure separately; rerun B3 only after restoring the cluster. W05/R1 gates remain open.

## Operator CLI increment (2026-10-26, cx-cli, fakes only)

`cmd/cli` now uses the existing REST API for session validation, context selection, cluster list/get/create, stored Galera operation plans, deletion plans and digest approvals, operation list/watch/abort, backup list/run/verification status and inspection-restore initiation, host list, service preview/create, vulnerability finding list/proposal approval and JSON/YAML service plan export. It prints table or JSON, emits bash/zsh/fish completion, and maps API failures to documented exit codes. Request bodies come from JSON files; session tokens enter only through stdin, environment or files and are kept outside the context config. Inspection responses with their one-time password go to a 0600 result file and the console summary omits that password. Redirects are not followed. [ADR 0020](decisions/0020-operator-cli.md) records the API constraints and alternatives. [English](guides/en/20-cli.md) and [German](guides/de/20-cli.md) man-style guides and Pages links are current.

The manager has no general operator Bearer API token endpoint: it authenticates these routes through a passkey-created session cookie. This CLI validates an existing session token through `/auth/session`; it cannot itself perform a passkey ceremony or issue an API token. `clusters create` immediately starts the server's create flow because there is no separate create-preview endpoint. `backups verify CLUSTER` is a read-only check of the last passed restore-verification timestamp; adding `--result-file` starts an approval-gated inspection restore. No real manager, cluster, backup backend or infrastructure was contacted.

Actual final-tree checks (writable temporary `GOCACHE`, `GOMAXPROCS=4` for Go vet and full race test): `gofmt -l .` was empty; `go vet ./...` exited 0 without output; `go test -race -count=1 -p 4 ./...` exited 1 (26 packages passed, 20 failed, three had no tests). This sandbox refuses local TCP and Unix listeners (`bind: operation not permitted`), including the CLI's `httptest.NewTLSServer` test. The complete CLI flow using `httptest.ResponseRecorder` passed with `go test -race -count=1 -run 'TestCLICommandsAgainstAPI|TestCLIWithoutListener' ./cmd/cli`; the listener-backed tests remain unverified. `python3 scripts/check_docs.py` reported 84 Markdown files, 69 requirements, zero errors; `python3 scripts/check_deploy.py` reported static checks passed, no image built. `git diff --check` passed. No frontend code changed, so frontend checks were not run. Next: run the full race suite where local listeners are permitted, then exercise the CLI with a real manager session in a dedicated environment before claiming end-to-end readiness.

## Static web accessibility and UX review (2026-10-26, cx-a11y, fakes/unit only)

Reviewed `web/src` statically for keyboard use, focus, accessible names, light/dark contrast, validation announcements, 360 px layout and DE/EN completeness. The shell now caps and scrolls the mobile navigation drawer, gives it a dialog description, keeps the main target focusable, wraps page actions and stacks definition lists below 400 px. Tables have a labelled, keyboard-focusable horizontal scroll region. The inline abort confirmation is correctly a named group; opening focuses Cancel and closing or completing returns focus to Abort. Loading, empty and error states share `StateView`; major list empties and API failure states use it. The cluster wizard, service form, dashboard editor and notification settings announce validation summaries and move focus to the first invalid control when present. Light/dark ring and border tokens were strengthened; Vitest computes contrast for base and accent tokens. DE/EN labels and technical examples moved into the message catalog. `npm run check:i18n` parses both catalogs and Svelte templates for missing keys, placeholder drift and fixed visible strings; Vitest also runs it. [DESIGN.md](DESIGN.md#static-accessibility-and-narrow-screen-review-2026-10-26), both getting-started guides and the Pages index describe the behavior and limits.

Actual checks: `gofmt -l .` exit 0, no output. Plain `go vet ./...` and `go test -race -count=1 -p 4 ./...` first exited 1 because the default Go cache under `~/Library/Caches/go-build` is sandbox-denied (`operation not permitted`). With `GOCACHE=/private/tmp/dbcm-cx-a11y-go-cache`, `go vet ./...` exited 0 without output. The same full race command with that cache exited 1: existing tests in multiple packages failed to bind local TCP/Unix listeners (`bind: operation not permitted`), including `internal/enroll` and `internal/galera` tests; no full-suite pass is claimed. `python3 scripts/check_deploy.py` passed its static checks (no image built). Web: `npm run check` completed with 0 errors and 0 warnings; `npm run check:i18n` passed; `npm test` passed 22 files / 212 tests; `npm run build` succeeded and `internal/webui/assets/.gitkeep` was touched afterward. `python3 scripts/check_docs.py`: 81 Markdown files, 69 requirements, 0 errors.

Limits: no browser render, 360 px measurement, screen reader, real manager, network or infrastructure test was performed. The i18n checker covers visible Svelte template text and catalogs, not arbitrary strings assembled in TypeScript or API data. Specialized forms outside the four named flows still need a manual keyboard/screen-reader pass. Next: exercise the shell, confirmation, forms, tables and both themes/locales at 360 px and zoom with synthetic data and a screen reader, then rerun the Go race gate where local listeners are permitted. W05/R1 gates remain open.

## Release pipeline increment (2026-10-26, static and unit checks only)

Expanded the tag-triggered release workflow without creating a tag or pushing. An exact stable `vMAJOR.MINOR.PATCH` tag guard runs after the read-only native build/race workflow. The workflow is configured to publish Linux amd64/arm64 archives containing manager, agent and CLI with embedded version/commit and build information, six per-binary CycloneDX JSON SBOMs (also standalone), SHA-256 checksums, and generated release notes from conventional commit subjects. The two multi-platform GHCR images request BuildKit SBOM and maximum-mode provenance attestations and sign the pushed index digest with keyless cosign. Actions reuse only SHAs already pinned in this repository; the two Go tools have fixed versions. The final release job waits for both binary and image jobs. A release policy, notes template, installer and bilingual guide/Pages links describe the intended artifacts and current limits. Static deploy guards and mutation tests cover the new contract.

Actual local checks: `gofmt -l .` exited 0 with no output. `go vet ./...` initially exited 1 because the default Go cache outside the worktree was denied (`operation not permitted`); with a writable temporary `GOCACHE`, it exited 0 without output. `go test -race -count=1 -p 4 ./...` initially failed setup on the same default cache; with that writable `GOCACHE`, it ran and exited 1. Reported package failures include `cmd/agent`, `cmd/manager`, `internal/agent`, `internal/api`, `internal/backup`, `internal/dockerclient`, `internal/proxy`, `internal/registry` and `internal/vuln`, with TCP/Unix listener `bind: operation not permitted` or `httptest` panics. The complete race gate is **not passing in this sandbox**. `python3 scripts/check_docs.py`: `Checked 83 Markdown files and 69 requirements; 0 errors.` `python3 scripts/check_deploy.py`: `deploy checks passed (static only; no image was built)`. `python3 scripts/test_release_notes.py`: 3 tests passed. `python3 scripts/test_check_deploy.py`: 15 tests passed. `actionlint .github/workflows/release.yml` and `git diff --check` exited 0 without output. No frontend source changed, so frontend check/test/build were not run.

Limits: no GitHub Actions release run, tag, push, registry contact, actual image build, downloaded CycloneDX/cosign tool execution, signature or attestation was verified in this package. Binary archives have checksums and SBOMs but no independent signed provenance. Image publication happens before its signing step, so a failed signing job could leave an unsigned GHCR image even though GitHub Release creation is gated. Next: rerun the full race suite where local listeners are allowed, review the workflow on an explicit version-tag trial and verify archive contents, both image indexes, SBOMs, provenance and signatures. The W05/R1 release gates remain open.

Git staging succeeded, but `git commit -m "ci: add verified release pipeline contracts"` failed because this sandbox cannot create the shared worktree `.git` index lock (`Operation not permitted`). All changes are left staged; no commit or push was made.

## UI coverage round 2 (2026-10-26, w06-ui2, mock only)

Compared `api/openapi.yaml` with `web/src/lib/api.ts` and the pages. Backend features without UI were: the Galera operation planner (`/clusters/{id}/operation-plan`: scale-out/in, rolling restart, patch upgrade), data-key rotation, metastore membership change and the proxy writer switch. Added, with DE/EN texts, dev mock handlers and vitest:

- Cluster page card "Galera operations": local slot/image validation, scale-in-below-three warning, stored plan with steps and warnings, then the operation card with the plan digest and an explicit confirmation before approval (`approveOperation` sends the displayed digest).
- Settings, replicas: data-key rotation (preview, digest, confirmation naming the digest, approval) and membership change (preview add/remove, same confirmation). A 409 clears the stale preview.
- Cluster page card "Proxy writer switch": sends the separate writer administrator token once as a Bearer header and clears it afterwards; there is no plan digest because the API has none, so the card requires an explicit confirmation of the write freeze.
- Not added: peer-certificate issuance (needs an offline CSR and key and is a fakes-only backend), proxy `GET`/`ack` (machine endpoints with proxy tokens), and TLS/ACME status, PITR/binlog planning, provisioning wizard and security/audit views, which already had UI or no HTTP route on `integration`.

Mock screenshots (DE/EN, Chromium via a scratch Playwright install, `scripts/screenshots/ops.mjs`) are in `docs/assets/screenshots/*-mock.png`, labelled as mock captures in the README, `docs/index.md` and guides 08 and 11. They are element captures, so the MOCK DATA banner is not inside the image; captions say so. Nothing was run against a real manager, so the panels are unverified against the real API.

Actual checks: `npm run check` 0 errors/0 warnings; `npm test` 21 files / 207 tests passed; `npm run build` succeeded and `internal/webui/assets/.gitkeep` was touched; `go test -race -count=1 -p 4 ./...` exit 0 (45 packages ok); `gofmt -l .` empty; `python3 scripts/check_docs.py` 81 Markdown files, 69 requirements, 0 errors. Limits: the membership and rotation backends are opt-in (default manager 503); screenshots use invented data; screenshots are not optimized (no Pillow installed). Next: exercise these panels against a real manager with the fakes-enabled backends and in a lab.

## Abort view ordering fix (2026-10-25, cx-abortfix)

`TestAbortCreate` intermittently timed out under host load because an abort
request saved an older `running` runner snapshot after the execution goroutine
had saved `aborted`. The persisted operation then had `EndedAt` set but still
reported `running`; the runner and journal had already reached `aborted` and
`unknown` for the in-flight exec-sql step. The manager now discards superseded
views by leader term and runner timeline length, and never replaces a stored
`aborted` or `succeeded` status with another status. The runner reads its
journal and state together so a terminal view cannot carry an earlier
`running` step. Failed operations remain resumable and abortable.
A deterministic test saves the two snapshots in reverse order and checks that
the API remains aborted and the step remains unknown. It failed before the fix
and passed after it.

The suspected regression interval was not a valid monotonic bisect range in
this environment: a detached worktree at `536154d` also timed out once during
`go test -race -count=15 -run TestAbortCreate ./internal/manager` while another
race run loaded the host. The view-saving code responsible for the overwrite
was already present at that commit. The current commit before the fix failed
in a five-count race run; the diagnostic run captured the persisted/runner
disagreement above. No infrastructure was used.

After the fix, three separate `go test -race -count=30 -run TestAbortCreate
./internal/manager` runs passed (90 repetitions of each matching test overall).
`gofmt -l .` was empty, `go vet ./...` passed, and
`python3 scripts/check_docs.py` reported 73 Markdown files, 69 requirements,
zero errors. `go test -race -count=1 -p 4 ./...` was executed but exited 1:
existing tests across packages could not bind local TCP/Unix listeners in this
sandbox (`operation not permitted`); `internal/manager` aborted at an
`httptest` listener before its full test set ran. The full race gate therefore
remains unverified. Next: rerun that gate where local listeners are permitted.

## W10 SSH cluster provisioning increment (2026-10-25, fakes only)

Implemented on `cx-provision`: `internal/provision` creates deterministic Swarm host plans and flag-gated k3s script previews. Read-only SSH preflight checks Linux, requested ports, time synchronization, at least 10 GiB free disk and existing Swarm/k3s membership. The SSH `CommandRunner` uses a private key and pinned OpenSSH `known_hosts`; unit tests use a fake runner and contact no hosts. Per-host scripts are exportable, carry no key or join token and check a per-plan marker before treating existing membership as their own. `internal/manager` seals drafts and SSH credentials in the replicated store, compares the plan digest on execute, then uses the existing term-fenced operation runner with a second definition-digest approval gate. It records observed Swarm cluster IDs and confirmed hosts in an ownership manifest for later scoped cleanup. A command with uncertain completion pauses for reconciliation. The shipping manager wires this only with `manager.experimentalProvisioning`; `manager.experimentalKubernetesProvisioning` allows k3s preview but not execution. The API (`/provision/plans`, `/provision/plans/{id}/execute`), OpenAPI contract, global settings `operate` authz, DE/EN UI wizard and mock, guides and [ADR 0018](decisions/0018-ssh-cluster-provisioning.md) are current.

Swarm preflight requires an already installed, responding Docker daemon; no engine installation or update is performed.

Actual checks: `gofmt -l .` initially listed `internal/provision/plan.go`; after `gofmt -w`, rerun was empty (exit 0). `go vet ./...` exited 0 without output using writable `GOCACHE`. Focused `go test -race -count=1 -p 4` for provision, API contract and manager ownership passed. Final full `go test -race -count=1 -p 4 ./...` exited 1: 26 packages passed, 19 failed, four had no tests. Existing TCP/Unix listener tests failed with `bind: operation not permitted` in this sandbox. In an earlier full run, `internal/manager/TestAbortCreateWithExecSQLInFlight` also timed out; it passed alone with the race detector and did not fail in the final full run. No all-suite pass is claimed. `python3 scripts/check_docs.py`: 76 Markdown files, 69 requirements, 0 errors. `python3 scripts/check_deploy.py`: static checks passed; no image built. `web`: `npm run check` reported 0 errors and 0 warnings, `npm test` passed 19 files / 198 tests, `npm run build` succeeded and `internal/webui/assets/.gitkeep` was touched afterward. Dependencies were restored with `npm ci --offline --ignore-scripts` because this worktree had no `node_modules`.

Limits: no real SSH, Docker, k3s, host-key handshake, browser render or deployment test; the SSH execution path remains experimental and should not be enabled on production hosts. Preflight does not reserve capacity, install Docker, configure firewalls or NTP. A crash between a successful remote command and manifest write leaves a host for manual reconciliation. No cleanup operation, automatic Swarm registration, Kubernetes execution, key rotation or complete k3s security design exists. The exported k3s scripts have not been run or schema-validated. The R9 gates remain open. Next: review the SSH/token threat model, test deliberate disconnect/restart cases in an owned lab within `docs/TESTING.md` limits, and implement a manifest-scoped cleanup plan before a real host trial.

Git limitation: `git add internal/provision` failed because the sandbox cannot create the shared `.git/worktrees/cx-provision/index.lock` outside this writable worktree (`Operation not permitted`). No commit or push was made; the changes remain in this worktree. Once Git metadata is writable, review and commit the core, API/manager, and UI/docs groups separately.

## Security hardening round 2 (2026-10-25, cx-security2, fakes only)

- Reviewed the nginx snippet deny-list and composer context paths. The
  snippet now rejects file-root, proxy/FastCGI, authentication and write
  directives; `WriteContext` rejects backslashes, control characters and a
  second Dockerfile. Traefik route/health paths reject ambiguous dot segments
  and percent encoding; SFTP homes reject ambiguous separators, encoding and
  control characters. Table and fuzz seed corpora cover injection and
  traversal. A deny-list still is not a complete nginx parser or runtime
  sandbox; no real image or service was run.
- Reviewed the nginx/PHP catalog against what is available offline. No
  upstream documentation snapshot or Alpine package index is in this
  worktree, so **every selectable entry remains `unverified`**, including
  version availability and the PHP 8.2/8.4 exclusions. The exact entries and
  evidence needed to promote one to `verified-by-doc` are in
  [IMAGEBUILD-CATALOG.md](IMAGEBUILD-CATALOG.md). No network request or build
  was made. The browser catalog remains a separate copy.
- Added manually triggered `govulncheck` and `gosec` jobs to `build.yml` with
  the existing SHA-pinned checkout/setup-go actions, read-only permissions
  and fixed Go tool versions. No Actions job or tool download ran; version
  availability, Go compatibility and findings are unknown.
- Reviewed secret-shaped formatting and request-body error paths across
  `internal/`, including API, manager, imagebuild, service and Docker client.
  Authentication failure logs no longer
  include verifier errors that could echo a supplied credential; Docker
  builder errors no longer echo a runner error that could carry a registry
  password. Docker daemon error bodies are discarded because they can echo
  the base64 contents of secret/config requests; typed HTTP status mapping
  remains. Synthetic-secret tests check responses, logs, audit and Docker
  errors. Other
  generic errors and plan exports still need ongoing review as code changes.
- Login begin and finish now have separate per-peer-IP lockout keys, using the
  existing five-attempt/15-minute policy; setup-token guessing already used
  that policy. Tests cover lockout, `Retry-After`, expiry and token secrecy.
  OpenAPI and both security-model guides describe the new `429` responses.
  The limiter is process-local and reset on restart/leader change; it is not
  a distributed anti-abuse control. Setup token is a one-time 256-bit value
  stored only as a digest, but whoever can read the initial manager console
  can use it before setup finishes.
- Added the extension threat model to [ARCHITEKTUR.md](ARCHITEKTUR.md#threat-model-for-extended-features-2026-10-25)
  and updated both image-build guides, both security guides and TESTING. No
  Swarm, Docker daemon,
  registry, CA, AI provider or other infrastructure was contacted.

Actual final-tree checks (Go used `GOCACHE=/private/tmp/dbcm-cx-security2-cache`
and `GOMAXPROCS=4`):

- `gofmt -l .`: exit 0, no output.
- `go vet ./...`: exit 0, no output.
- `go test -race -count=1 -p 4 ./...`: exit 1; 25 packages passed, 19 failed,
  four had no tests. Every reported test failure has immediate TCP/Unix
  `bind: operation not permitted` or `httptest` listener evidence in this
  sandbox. The full suite is **not passing** here.
- Focused `go test -race -count=1 -p 4` for the new security tests and fuzz
  seed corpus in `internal/imagebuild`, `internal/service`, `internal/api`
  and `internal/dockerclient`: all four packages passed (1.159 s, 1.243 s,
  1.281 s, 1.135 s). The complete
  `internal/imagebuild` and `internal/service` package suites also passed
  after the last code edit (1.931 s, 1.413 s); complete `internal/api`
  requires a local listener.
- `internal/dockerclient`'s fake-transport test for daemon error-body
  reflection passed with `-race` (1.260 s). Its full package suite still
  needs local listeners; the new test used none.
- The OpenAPI route/parser contract tests passed in `internal/api` with
  `-race` (1.176 s).
- `python3 scripts/check_docs.py`: `Checked 74 Markdown files and 69 requirements; 0 errors.`
- `python3 scripts/check_deploy.py`: `deploy checks passed (static only; no image was built)`.
- `python3 scripts/test_check_deploy.py`: 12 tests passed, `OK`.
- `git diff --check`: exit 0, no output.
- No frontend code changed; frontend check/test/build were not run.

Small commits were attempted, but `git add` could not create the shared
`.git/worktrees/cx-security2/index.lock` (`Operation not permitted`). No
commit or push was made; the reviewed changes remain in this worktree.

Next: commit the reviewed changes where Git metadata is writable; check
catalog names against exact upstream image and Alpine release
documentation, run the optional CI scans and the complete race suite in an
environment permitting local listeners, then review any findings before
claiming security or release readiness. W05/R1 gates remain open.

## Phase (history: bootstrap, 2026-10)

Concept documented; Claude Code handover prepared. Go and the monorepo are confirmed. The user explicitly authorized Claude to initialize Git and push a public GitHub repository.

W01 done: public repository https://github.com/MagicalWig34653/db-cluster-manager (`main`), license `AGPL-3.0-only` (LICENSE from gnu.org, SHA-256 0d96a4ff…bcb0), workflow actions pinned to commit SHAs, Pages deployed at https://magicalwig34653.github.io/db-cluster-manager/. No application code or test infrastructure exists. No production Swarm access has occurred. Copyright identity is still open.

## Completed

- 56 confirmed requirements, release allocation proposal and local test budget documented.
- Go/monorepo decision recorded in ADR 0002.
- `CLAUDE.md` imports shared `AGENTS.md` instructions.
- Bootstrap handover covers authentication, publication coordinates, licensing detail, initial commit/public push, Pages and subsequent development.
- Workplan W00–W06, `.gitignore`, a dependency-free documentation checker, documentation CI and Pages workflow prepared.

## W02 result

Go module with `cmd/manager`, `cmd/agent`, `cmd/cli`; `internal/api` (`/api/v1/health`, `/api/v1/version`, contract in `api/openapi.yaml`); `internal/webui` (embedded SPA with index fallback); SvelteKit 3 / Svelte 5 / Tailwind 4 / shadcn-svelte (button, card, badge; hand-written `components.json` and zinc theme CSS because `shadcn-svelte init` needs an interactive preset choice) in `web/`, dependencies pinned in `web/package-lock.json`. German/English UI strings with browser-language detection and a language switch (`web/src/lib/i18n.ts`). Executed: `make build`, `make test` (Go and 4 vitest tests), `make check`, and the `Build and test` workflow on GitHub. A built manager served the API and UI over loopback.

Limits: the UI was never rendered in a browser (none installed), so layout, dark mode and the language switch are unverified visually. Frontend imports use Node subpath imports (`#lib/...`, `web/package.json`). Agent and CLI only report their version. `npm` reports pending install-script approvals (`npm approve-scripts`) that have not been reviewed.

## W03 result

ADR 0003 (metadata replication, leader-only operations, term fencing) now has in-process prototype evidence: `internal/fencing` (agent term guard), `internal/opjournal` (operation journal), `internal/metastore` (hashicorp/raft v1.8.0 wrapper, in-memory) and four failure scenarios. `go test -race -count=3 ./...` passed. Library evaluation: [evidence document](decisions/0003-evidence-library-evaluation.md). ADR 0004 proposes pinned per-node Swarm services with a storage-identity marker; it is unverified against Docker.

Known gaps: no persistence, real transport, mTLS/enrollment, secrets, read barrier or snapshot export; MPL-2.0 vs AGPL read from licence text only. The work used subagents (plan: `docs/superpowers/plans/2026-10-19-w03-consensus-and-fencing.md`); a final whole-branch review has not been run.

## W04 result

`bin/lab` (cmd/lab, internal/lab): budget from detected CPUs (14 logical -> 7 allowed), RAM 16 GiB, disk 100 GiB; ownership manifest `.lab/manifest.json`; names restricted to `dbcm-lab-` plus a strict pattern; dry-run by default; cleanup acts only on manifest entries and fails if an unrelated Lima/Colima entry disappears. A real one-VM create/measure/cleanup cycle ran; unrelated resources were unchanged. Not verified: reclaimed disk space (free space was 3.4 GB lower afterwards), Ctrl-C handling, CPU utilisation cap (vCPU count only), Docker contexts and Colima profiles as lab resources (none created yet).

## W05 progress

E1, E2 and E3 ran on Lima VMs (arm64 only). E1/E2: Swarm with pinned Galera services, host loss/return, empty-volume trap (a marker guard is required), minority partition. E3: three `bin/metad` processes over the lab network - leader process kill, leader VM force-stop, partition via iptables, restart of all nodes from disk, majority loss. Observed once each: election 1.6-2.4 s, commit latency p50 1.4 ms / p99 4.3 ms (3 nodes, ~300 commits), old-term writes rejected by the term guard, no committed write from the isolated leader, no term decreased after full restart. Details: `tests/p0/results/`, ADR 0003/0004.

Findings that change the design: under heavy host load (load average ~800) elections and `limactl shell` calls slowed down and a script hit a stale leader, so the product needs tuned timeouts and a controller that re-resolves the leader and retries. Lima forwards guest loopback ports to the host loopback, so unauthenticated lab harness endpoints were reachable on the host. Not tested: Raft snapshot restore on VMs, membership changes, TLS, asymmetric partitions, backup restore, the real `internal/agent` over a network, proxy/VIP, full-cluster outage, AMD64, resource exhaustion. The P0 exit gates are NOT met.

## Building blocks (library level, tested, not yet integrated into the manager)

`go vet ./...` and `go test -race ./...` pass for every package on this branch. None of the packages below is wired into `cmd/manager`, which still serves only health, version and the prototype UI. Everything marked "fake" or "canned" has not run against the real thing.

- `internal/metastore` + `cmd/metad`: disk-backed Raft (raft-boltdb), TCP without TLS, read barrier, bounded snapshot; `bin/metad` is an unauthenticated lab harness.
- `internal/agent`: fenced, idempotent executor, identity-marker guard, ownership allow-list (including referenced networks/secrets), lab HTTP transport (loopback, unauthenticated).
- `internal/dockerclient`: Docker Engine API client (v1.47 field names checked against the reference); tested against canned JSON only. `cmd/agent` runs the agent with it.
- `internal/galera`: service specs, placement with stated precedence, create/replacement plans that never bypass quorum, full-outage diagnosis, health model; `internal/orchestrate`: conversion to agent specs. Only the lab-proven parts come from E1/E2; `--wsrep-recover`, non-default datadir layout and 5-node clusters are untested.
- `internal/routing`: writer selection with hysteresis and drain plans (no proxy/VIP).
- `internal/authz`, `internal/recovery`, `internal/passkey` (go-webauthn v0.18.2, BSD-3-Clause, ADR 0005): permissions, recovery codes/tokens, sessions, passkey ceremonies tested with a software authenticator; no real browser or hardware authenticator; all in memory.
- `internal/backup`: encrypted manager-config backups, local and in-memory backends, retention, restore inspection; SFTP/S3 backends are stubs (ErrNotImplemented).
- `internal/certs`: internal CA, renewal logic, imported-certificate validation, deny list; ACME DNS-01 is only an interface.
- `internal/notify`: event log, rules, UI/webhook (SSRF-protected)/email channels; in memory.

Dependencies added overall: hashicorp/raft and raft-boltdb (MPL-2.0), bbolt (MIT), go-webauthn and transitive modules (BSD/MIT/Apache); no legal review.

## Second batch of building blocks

- `internal/runner`: operation executor with leader checks, barrier, unknown-outcome handling, per-resource locks, conversion of Galera plans; runs a 3-node create plan against real `agent.Executor` instances with a fake Docker and an in-process Raft cluster. Operation definitions and pause state are not replicated; there is no real Galera health checker.
- `internal/agent` gained `create-volume` and `update-service` (and `internal/dockerclient` the matching calls); `start-db` still expects a path-style mount source and would refuse a volume-name mount from the Galera builder.
- `internal/api`: setup, passkey login, sessions, recovery endpoints, CSRF via strict Origin check, deny-by-default authorization with audit, resource endpoints behind interfaces, OpenAPI checked against routes. Mounted by `cmd/manager` only with `-config` enabling auth. State is in memory (lost on restart); no real inventory store; passkeys tested with a software authenticator only.
- `internal/proxy` + `cmd/proxy`: L4 MariaDB proxy with routing, draining, TLS termination (MySQL in-protocol upgrade), hot cert reload. The Galera status probe is a stub, so only `assume-synced` mode works. Never tested against a real MariaDB or client connector.
- `internal/dbadmin`: SQL generation, grants, planning and argv builders for dump/load, tested against a recording fake only.
- Packaging: `deploy/Dockerfile`, `compose.yaml`, `stack.yaml`, `release.yml`, offline bundle script, `docs/INSTALL.md`. The image was never built, the release workflow never run; `scripts/check_deploy.py` is static only.

## Third batch (2026-10-22)

- `internal/manager` + `cmd/manager`: replicated document store (Raft, CAS versions) in the metastore; embedded metastore node (single-instance = one-member group); leader-only loop with barrier and runner takeover; persistent accounts/sessions/passkeys/roles/audit (AES-GCM at rest; key provisioning across replicas unsolved); Swarm connector with a compatibility matrix seeded only with Docker 29.x; idempotent agent deployment as a global service; cluster creation/replacement/diagnosis operations. Only with a `manager` config section; the default prototype mode is unchanged. Everything runs against fakes: no real Docker/Swarm, no health collection from agents, agent endpoints are unauthenticated lab HTTP and unreachable across hosts.
- `internal/galeraprobe` (go-sql-driver/mysql v1.10.1, MPL-2.0): wsrep status prober and runner checker; the proxy's `sync: galera` mode now works against a fake MySQL server only.
- `internal/backup`: real S3 (own SigV4, stdlib) and SFTP (pkg/sftp) backends tested against in-process fakes only.
- `internal/metrics`: own time-series engine (WAL, blocks, rollups, archive interface, permission-filtered queries); no collectors, no HTTP API, single node.
- `web/`: R1 UI (shell, setup/login/recovery with passkeys, swarms/clusters/operations/events pages, German/English). Rendered once in headless Chromium with a virtual authenticator (35 scripted checks); no real authenticator, no Safari/Firefox, no screen reader. The API exposes no cluster node roles or last verified restore, so these show as unknown.
- E3 on VMs (see W05 progress). A full verification on this tree: `go vet`, `gofmt`, `go test -race ./...` (30 packages), `npm run check/test/build`, `check_docs.py`, `check_deploy.py` all pass.

### What R1 still lacks (so no Swarm trial yet)

Update 2026-10-24: data-key rotation, binlog/PITR planning and membership changes now have fake-only groundwork; see "Key rotation, PITR and membership groundwork" below. This does not provide continuous archiving, real PITR or default-runtime membership administration.

- No end-to-end run of the manager creating a Galera cluster on a real Swarm through its own API; the agent is not authenticated and not reachable across hosts; no health collection; no TLS/mTLS between manager, agents and metastore peers.
- Manager-config backup is a library; nothing schedules it, no cluster data backup/restore (physical/logical), no PITR, no verified full restore.
- No ACME, client-facing database TLS is only a proxy feature without certificate issuance wiring; no email/webhook wiring of `internal/notify` into the manager; no metrics collection; no drift handling, maintenance mode, spare-host workflow, update workflow, migration, or phpMyAdmin deployment beyond data structures.
- P0 gates not met: proxy/VIP on VMs, full-cluster outage, AMD64, resource exhaustion, restart during cleanup, real agent on VMs.
- Update 2026-10-23: several items of this list now have code verified with fakes only (agent mTLS, metastore peer mTLS, data-key distribution, deny-list distribution, logical backups, retention, drift detection, host maintenance); see "R1 backend gaps closed" below. None of them has VM evidence yet.

## Fourth batch (2026-10-22/23)

Merged: authenticated agent transport (mTLS 1.3 with CSR enrollment, one-time tokens, CA fingerprint pinning, revocation, renewal; ADR 0010), host-network agent service and address resolution, `collect-health`/`read-grastate` agent commands and a leader-only `HealthCollector`, `start-db` volume-name fix; cluster backup/restore engine `internal/dbbackup` (ADR 0009: mariabackup physical backup plus per-database logical export, new-cluster restore, isolated inspection restore, selective-restore preview, verification record, cron-like schedule, encrypted streaming format; backup jobs as one-shot owned Swarm services); monitoring pipeline (`internal/collect`, `internal/alerts`, dashboards/metrics/notifications API); second UI batch (hosts, cluster wizard, cluster detail, backups, dashboards with SVG charts, notifications, settings). A SFTP retry bug that could upload a truncated object was found and fixed during this work.

Test stability: three tests that flaked under parallel load were root-caused as test defects (shared random source across concurrent probes; Raft timeouts of 100 ms with fsync under the race detector) and fixed in the tests; production defaults unchanged. Evidence: 10 consecutive full-suite rounds under artificial load. Note: that stress run temporarily exceeded the 50% CPU ceiling of AGENTS.md; later stress runs must respect it.

**Still true: nothing has run against a real Swarm with the manager, the real agent over mTLS, real mariabackup or real MariaDB behind the proxy.** All new subsystems were exercised only with fakes and loopback. Open items that block the Swarm trial: E4 (manager + agent create a Galera cluster on lab VMs), health endpoint/monitoring account inside the Galera spec (the collector needs a socket or published port that the spec does not provide yet), data-key distribution across replicas, metastore peer encryption, agent deny-list distribution, API endpoints the UI assumes (clusters create/replace/outage-diagnosis, hosts, backups, notification settings) mostly lack HTTP handlers, `cmd/manager` does not construct the monitoring service, no job image for backup tools, PITR, ACME, update workflow, drift handling, maintenance mode, migration, AMD64 evidence, bilingual user guides.

### E4 result (2026-10-23, lab VMs, arm64)

The real manager and three real mTLS agents built a 3-node Galera cluster on a lab Swarm (1 manager, 2 workers) through the manager API; the last from-scratch run ended with exit 0. Observed: operation `succeeded` in about 80 s; all nodes Synced, cluster size 3, same state UUID; writes on n1/n3 read on all nodes; monitor and backup accounts created and replicated; SST via mariabackup over the relocated socket; node kill detected within 10 s and healthy again after 40 s; physical backup to SFTP (about 15 s); inspection restore with approval digest (wrong digest gave `409 approval_mismatch`) and a readable restored instance. 14 product defects were found and fixed on the way (F1-F13, details in `tests/p0/results/e4-manager-galera.md`). Timings are only conditionally reliable: the host carried foreign load (1-minute load 26-62 in the final run). VMs were removed with `bin/lab cleanup -apply`; unrelated resources were intact.

Still broken or untested after E4: no API to delete or discard a cluster (a failed create keeps name and capacity); restore and inspection jobs on worker hosts would hit F12 (only backup jobs are delegated to a manager-node agent); restore verification is not wired; the Galera position is missing from the backup manifest; backup manifests carry plaintext chunk hashes (open security question for ADR 0009); no event or notification for a node outage; the operations API shows no progress while a step polls; Lima exposes guest listeners (including the unauthenticated metastore harness port) on host loopback. Not run: node replacement, outage diagnosis, backup scheduler, logical backup, restore into a new cluster, certificate renewal/revocation, several manager replicas, the UI, amd64.

### E4 gaps closed (2026-10-23, fakes and unit tests only)

Implemented, each verified **only with fakes** (fake agents, in-memory Docker fake, `httptest`, one in-memory Raft replica, synthetic xbstreams); nothing ran on the lab VMs or against real Docker, mariabackup or MariaDB:

- **Cluster delete/discard**: `DELETE /clusters/{id}` plans a `cluster/delete` operation whose removals wait for a digest-bound approval; starting and approving it need the **delete** permission on the cluster (only the administrator preset; denied by default for operator, database admin and a custom restore role; every decision audited). The agents remove, under the ownership allow-list, each node's database service by name and cluster label (`remove-cluster-service`), jobs of unfinished backups, untorn inspection instances with their init secrets, and node volumes after the identity check (`remove-volume` with `missing_ok`/`allow_unmarked` for failed creates; `volume-in-use` retried through the new `runner.Step.RetryCodes`). Failed operations of the cluster are aborted first; an unfinished one answers 409 busy. On success the record and backup policy are deleted, releasing name and capacity (tested: the same name can be created again). Operator objects, host data directories of local volumes and backend backups are kept.
- **F12 for restores and inspections**: restore jobs, their removal and the inspection instance service run on the Swarm manager node's agent; the job is pinned to the target host (`RunRestoreArgs.NodeID`) after a read-only `check-restore-target` there (identity marker, empty datadir). Also in `ClusterRestorePlan`.
- **Galera position**: when `--extra-lsndir` has no `galera_info` (MariaDB 11.4 in E4), the job reads it from the plaintext xbstream and records it with `source: stream`. Assumption to confirm on the lab: 11.4 puts the file into the stream.
- **Node outage events**: the health collector records an event and calls `Monitoring.Notify` (wired in `cmd/manager`) when a node stops or starts being healthy, once per transition; suppressed while a deletion of the cluster runs.
- **Operation progress**: `GET /operations` carries `progress` (current step, target, attempts, latest unmet precondition or retry reason, poll count), refreshed while a step polls.
- **Restore verification and teardown**: the `restore-verified` gate probes the inspection instance through its host's agent and records an `instance`-level report (stream digests, instance answers, not in a Galera component; table contents not compared); a passed report sets `lastVerifiedRestoreAt`. The init file now leaves the restored `dbcm_monitor@localhost` unlocked for that probe. Teardown removes the init secret (`remove-secret`) after the instance, on the manager node's agent.

Checks run on the branch: `gofmt -l .` (no output), `go vet ./...`, `go test -race -count=1 -p 4 ./...` (35 packages ok), `python3 scripts/check_docs.py`. Remaining limits: none of this ran on VMs; a deletion keeps the host directories of local volumes; an operation that succeeds in a resumed run still skips its `start` callback (create service IDs, replacement desired state; only the deletion moved its completion into `saveView`); verification does not compare tables; the manifest still carries plaintext chunk digests (ADR 0009 question).

### E5 and E6 result (2026-10-23, lab VMs, arm64)

On the E4 lab (real manager, mTLS agents, 3-node MariaDB 11.4 Galera), final run from scratch with exit 0 ([results](../tests/p0/results/e5-e6-proxy-outage.md)). Foreign host load was low (1-minute 5-10).

- **E5, proxy:** `cmd/proxy` as a lab container in front of the real cluster, Galera sync state through a monitoring account. Writer selection, round-robin reads that never hit the writer, hysteresis (no flap back after the old writer returned), planned switch by reload with the 10 s drain, and TLS termination (go-sql-driver and the MariaDB 11.4 CLI with verification; plaintext refused) worked. A killed writer: the proxy switched within 0.2 s, but no write succeeded for 6.2 s (Galera's failure detection); when the returning node took SST the new writer became donor and the proxy switched a second time, closing long-lived connections at the drain deadline. Probes are aborted handshakes on the nodes (about two per second and node, one log line each).
- **E6, full outage:** clean shutdown (all `safe_to_bootstrap: 0`, equal seqno) and crash (all seqno -1). The read-only diagnosis was correct in both cases (tie at equal seqno; no candidate after the crash with "run --wsrep-recover"), and the manager changed nothing for 120 s. New: `POST /clusters/{id}/outage-diagnosis` recovers positions with `mariadbd --wsrep-recover` in one-off agent containers, and `POST /clusters/{id}/outage-recovery` runs the guided plan only after a digest-bound approval. Both recoveries succeeded (40 s and 61 s after approval) with data and cluster state UUID kept.
- Fixed with tests: no executable recovery (F-E6-1), no position recovery (F-E6-2), the `--wsrep-recover` command line (F-E6-3), a crash recovery that silently started a new cluster history from `seqno: -1` (F-E6-4), explicit `skip_name_resolve` (F-E5-2).

Still open after E5/E6 (the first two closed with fakes on 2026-10-23, see below): no event/notification for a full outage; recovery approval uses the restore permission; joiners always take SST; proxy deployment by the manager, node TLS and proxy-to-node TLS; probe log noise; amd64. Redundant proxies/VIP and VM power loss: see E8 below.

### E8 result (2026-10-24/25, lab VMs, arm64): redundant proxies with a VIP, VM power loss

Run with `tests/p0/e8-proxy-redundancy-powerloss.sh` ([results](../tests/p0/results/e8-proxy-redundancy-powerloss.md)). Run 1 completed every phase; run 2 (B1-B3 only) hung after the B2 observation and was killed, so it is partial evidence.

- **Gate A (two proxies on m2/m3, keepalived VIP, client-side failover list):** the VIP moved in 2-3 s; clients lost writes for 2.4-3.9 s when a proxy container was killed and 6.4-7.2 s when the holder VM was hard-stopped (dominated by Galera failure detection, same for VIP and failover-list clients). No acknowledged write was lost; a few writes were committed although the client saw a timeout. **Finding:** with `single-writer-stable` two independent proxies chose different writers (n2 and n3); only a common `prefer-node` gave one writer. The coordinated follow-up below has not been rerun on VMs. `docker kill` does not trigger the Docker restart policy.
- **Gate B (`limactl stop --force`):** one node VM: rejoined 21-60 s after the VM start, sentinels intact, no manager action. All three VMs (also staggered): the manager did nothing in 150 s (no bootstrap, no spec change, no operation); Galera restored the primary component by itself from `gvwstate.dat`, so the guided recovery was **not exercised** after a VM power loss (it is covered for container SIGKILL in E6). Open: in run 1 the third node did not rejoin within 600 s in B2 and B3 (repeated exit-1 task failures, cause not diagnosed), and the later diagnosis answered "no Galera state".
- Resource measurements per gate are in the log and the results file. Limits: arm64 only, coarse VIP sampling (2-3 s), one environment (Lima user-v2).

### E8 coordinated writer follow-up (2026-10-25, fakes only)

[ADR 0017](decisions/0017-coordinated-proxy-writer.md) and the DE/EN configuration guides now describe a replicated manager writer choice. `manager.proxyWriters` configures an initial writer, fixed candidate and member IDs, per-proxy token files and an administrator token file. The manager exposes leader-only choice, ACK and audited switch endpoints. The proxy's optional `coordination` section polls the leader, uses only its published writer, keeps its last choice when the manager is unreachable, and still rejects locally unhealthy nodes. The optional read endpoint is disabled in this mode because it cannot enforce read-only SQL. A switch commits a no-writer freeze, closes existing write connections, waits for every configured proxy's acknowledgement and only then publishes the new writer. An unreachable member blocks the switch; optional `autoFailover` uses fresh majority/Primary/Synced observations to start the same freeze, while the default remains manual. There is no automatic member removal. Independent legacy proxy policies remain unsafe for redundant write endpoints.

Verification in this sandbox: focused `go test -race -count=1 -p 4 ./internal/api ./internal/manager ./internal/proxy ./cmd/manager -run '^Test(RoutesMatchOpenAPI|ProxyWriter|Coordinated|Coordination)'` passed in all four packages. The tests use in-memory three-node Raft, a fake HTTP writer source, scripted backend probes and `net.Pipe`; they cover divergent local latency, health flapping, fresh-health automatic failover, manager partition, freeze across leader change, stale epochs, member/token rejection and existing connection closure. `gofmt -l .` returned no files; `go vet ./...` passed. `python3 scripts/check_docs.py` reported 74 Markdown files, 69 requirements, 0 errors; `python3 scripts/check_deploy.py` passed (static only). The **final** `go test -race -count=1 -p 4 ./...` returned exit 1: 25 packages passed, 4 had no tests and 19 failed because this sandbox forbids TCP and Unix socket listeners (`bind: operation not permitted`). The first run also found an OpenAPI route-table mismatch from this change; it was fixed and the contract test passed in the focused rerun, with no such mismatch in the final full run. No real manager, proxy, Galera, Swarm or network infrastructure was contacted. The protocol needs a socket-permitted full suite and a controlled E8 lab rerun before the P0 gate can close.

### E9 result (2026-10-26, lab VMs, arm64): HA manager stack, coordinated proxy writer, power-loss diagnosis

Run with `tests/p0/e9-ha-proxy-writer.sh` in 11 stages on kept VMs ([results](../tests/p0/results/e9-ha-proxy-writer.md), log and 100 ms samples beside it); not one uninterrupted run. Host under heavy foreign load (load average 40-300).

- **Part A (`deploy/stack-ha.yaml` on a 3-manager Swarm): worked.** Three pinned tasks Running within 30 s, leader election, follower forwarding (reads and a write), peer mTLS handshakes on 7445/7447, refusal of a certificate from a rogue CA with the server log line `certificate signed by unknown authority`, leader container kill (API gap 2.0 s on a follower, Swarm restarted the task) and drain of the leader's node (pinned replica stays down; API gap 2.8 s; all three back 70 s after activation). Limit: the impostor replica produced no log lines, so the refusal is shown by the probe handshakes, not by the impostor's own join attempt.
- **Part B (ADR 0017 on VMs): worked as designed, with costs.** Both proxies always agreed on one writer; three controlled switches under load each froze writes 1.0 s with no overlap of two writers in commit order. A proxy cut off from the managers blocks the switch (writes down 26 s until healed); a stopped proxy blocked it 28 s; with all managers down the running proxies kept their writer and epoch, a restarted proxy had no writer for 25 s. Loss of the writer's VM left the write path without a writer for 62 s (nothing switches without an operator); it came back 14 s after the VM start. No acknowledged write was lost. Not exercised: `autoFailover`. Sampling 100 ms.
- **Part C (B2/B3):** n3 did not rejoin because the Primary component restored from `gvwstate.dat` after a total power loss has the **zero cluster UUID**; the joiner's SST/IST fails with `Failed to parse uuid:seqno pair ':86'` / `IST started with wrong seqno` and exits 1 in a loop. The manager's outage diagnosis answered 409 on the stopped cluster (reason not shown by the API, not investigated). The guided recovery after a VM power loss and a valid B3 were **not** obtained. No product change.
- Script findings: `docker service logs` hangs on failing slots (container-level logs used); stage 5 address bug (fixed).

### R1 backend gaps closed (2026-10-23, fakes and unit tests only)

Implemented on branch `worktree-agent-a1a05632b4394fb3f` (from `integration` a5e3fff). Every item was verified **only with fakes** (in-memory Raft, fake agents, an in-memory Docker/Swarm connector, `httptest`, loopback TLS); nothing ran on VMs, against real Docker, MariaDB, mariabackup or several manager replicas.

- **Outage recovery permission and notification (E6 gaps):** approving a `galera/full-outage-recovery` operation needs the new `recover` action on the cluster (administrator preset only; operate and restore no longer cover it; requesting the plan still needs operate). The health collector records a critical event and sends a `health.cluster_outage` notification when a cluster becomes unavailable (no Primary component), and `health.cluster_outage_ended` when it recovers; nothing is planned automatically.
- **Data-key distribution and recovery ([ADR 0013](decisions/0013-replica-keys-peer-tls-and-revocation.md)):** `manager.keyring` stores the data key only wrapped, per replica identity (`<dataDir>/replica.key`) and for the backup recovery key; an existing key file is adopted. Replicas are registered by an administrator (`GET /settings/replicas`, `PUT /settings/replicas/{id}/data-key-recipient`; voters only, audited); a leader without the key hands leadership over. `RecoverDataKeys` recovers keys with the recovery key alone.
- **Metastore peer mTLS:** `manager.peerTLS` (TLS 1.3, peer CA, `dbcm://<installation>/metastore/<id>` identities, expected replica per address, revocation hook); `manager -issue-peer-certs` creates the peer CA and certificates. Tested with three TLS nodes on loopback and with foreign-CA, foreign-installation and revoked certificates.
- **Deny-list distribution and revocation:** agent command `set-deny-list` (persisted, monotonic revision, used by the agent's mTLS listener); the leader pushes the replicated revocation list to every enrolled agent; manager certificates are recorded per replica and `POST /settings/replicas/{id}/revoke-certificates` denies them. End-to-end test on loopback: enrollment, renewal, distribution, a revoked manager certificate refused by the agent's TLS handshake, the reissued one accepted.
- **Backup manifest format 2 ([ADR 0009 amendment](decisions/0009-cluster-backup-method.md)):** chunk and plaintext digests are HMACs keyed from the per-stream data key; format 1 manifests stay restorable and verified.
- **Host maintenance (A08) and drift:** `GET /hosts/{id}/maintenance-plan`, `POST`/`DELETE /hosts/{id}/maintenance`: graceful one-at-a-time stop after sync checks of the rest of the cluster, refusal without a majority outside the host, replacement paused, readiness reported, identity-checked restart and wait for Synced. The product never reboots or drains a host. `GET /clusters/{id}/drift` and a periodic detector compare cluster records with Swarm services (missing, recreated, foreign labels, placement, stopped, not running, unexpected) and propose manual actions; nothing is changed automatically.
- **Backups:** scheduled and manual logical backups (`method: logical`, databases) and a retention policy (`keepLast/keepDaily/keepWeekly`) applied by the scheduler (newest, newest verified and inspected sets kept; skipped while an operation runs; manifest deleted before stream). End-to-end test over four scheduled days with fake jobs writing to an in-memory backend.

Checks run on this branch: `gofmt -l .` (no output), `go vet ./...`, `go test -race -count=1 -p 4 ./...` (38 packages ok), `python3 scripts/check_docs.py` (0 errors). Frontend checks were not run (no UI change). Not done: PITR; key rotation and re-encryption; metastore membership changes; peer certificate renewal; UI for the new endpoints; bilingual user guides; any VM evidence for these features.

## UI aligned with the lifecycle API (2026-10-23)

`web/` now follows `api/openapi.yaml` for: operation `progress` (step bar, current step, host, waiting reason, attempts) and the phases waiting-for-approval and paused; approval with the digest, preceded by the documented step list for `cluster/delete`, `galera/full-outage-recovery` and inspection restores (other kinds say the API lists no steps); cluster delete (`DELETE /clusters/{id}`) with typed cluster-name confirmation, then the plan and approval in the operation card; node replace with a followed operation and the quorum explanation; full-outage diagnosis (safe_to_bootstrap, highest seqno, optional `POST outage-diagnosis` position recovery), `POST outage-recovery` for the proposed candidate and approval of the returned plan; start backup, backup policy edit (cron shape and time zone checked client-side), restore verification note; notification settings page (`/notifications/settings`: minimum severity, webhook with allow-private, SMTP, write-only secrets, test send); recent events per cluster (node outage events appear there when the manager emits them); severity `error`. Pure logic is in `web/src/lib/lifecycle.ts` with vitest tests (94 tests in total pass); `npm run check`, `npm run build` and `scripts/check_docs.py` pass.

Deviations and gaps: at that time the host table could not show an agent version or last seen because the API had neither; since 2026-10-24 it does (see "UI gaps closed (W06)"). The UI never ran in a browser or against a real manager in this batch, and has never been used with a real authenticator or Firefox/Safari; the dev mock server was not extended for the new endpoints (later extended for outage recovery, deletion and progress; see "Icon, screenshots and landing page"). The plan step texts are static descriptions of the documented behavior, not read from the operation. Approval digest-binding, permission differences (delete versus restore) and `approval_mismatch` handling are only unit-tested at the client level.

## UI gaps closed (W06, 2026-10-24)

Most UI for the R1 backend endpoints already existed (commit `47b5a14`, mock only): services and Traefik plan, image builds, registries, host maintenance, drift report, replica keyring, logical backup policy with retention. This batch checked those against the API and closed the two remaining gaps, verified with unit tests, `svelte-check`, the mock server and mock screenshots only (no real manager, no real browser session against a real backend):

- **Operation `progress.lastError`** is shown in red under the current step on the Operations page (`progressView` carries it; the mock operation has one). DE/EN strings, vitest cases.
- **Host agent version and last answer:** the API had neither, so `api.Host` got `agentVersion` and `agentSeenAt` (OpenAPI, contract test `TestHostSchemaListsEveryField`). Source: every answer of the agent command endpoint carries the header `X-Dbcm-Agent-Version`; `AgentDirectory` records version and time on the host record after any HTTP answer, best effort and at most about once a minute (`TestAgentEnrollmentCommandsRenewalRevocation` covers it over mTLS). This is not a heartbeat: nothing contacts idle agents, so an old value is not proof of an outage. Older agents without the header record an empty version.
- Screenshots `{en,de}-light-hosts.png` and `{en,de}-light-operations.png` re-captured from the mock server (mock data banner visible).

Not done: no health-check polling of agents, no UI test in a real browser beyond the mock captures, the Hosts table needs horizontal scroll at 1440 px width (last columns).

## Icon, screenshots and landing page (2026-10-23)

- **Icon:** product-neutral icon (three connected database cylinders) as an Icon Composer document `assets/icon/AppIcon.icon`, written by hand and rendered headlessly with the `ictool` bundled in Icon Composer (PNG 16–1024 px, light and dark). Derived favicons (SVG, ICO, apple-touch PNG) are used by the web UI (`web/static/`, `app.html`, sidebar brand) and the Pages site. Not opened in the Icon Composer GUI.
- **Screenshots:** 23 PNGs (about 1 MB in total, each below 70 KB) in `docs/assets/screenshots/`, captured with Playwright/Chromium against `npm run dev:mock` only; they carry the MOCK DATA banner and are captioned as mock-server screenshots everywhere. The dev mock now also answers `POST /clusters/{id}/outage-recovery` and `DELETE /clusters/{id}` and reports `progress` for a running backup (development-only; the production build contains no mock code, checked by grepping the build output).
- **Docs:** README with icon, hero screenshot and a feature table with verification levels; `docs/index.md` is a landing page (`_layouts/landing.html`, `assets/css/landing.css`, favicons through `_includes/head-custom.html`, `logo` for the minimal theme); screenshots in the EN/DE user guides 01–07; the Pages workflow also triggers on `README.md`.
- **Checks run:** `npm run check` (0 errors), `npm test` (94 passed), `npm run build`, `go test ./internal/webui/`, `python3 scripts/check_docs.py` (0 errors). **Not run:** a local Jekyll build (no Jekyll on the host); the landing layout is verified only when the Pages workflow runs. The UI has still never run against a real manager.

### E4 re-run (2026-10-23): prepared, not executed

`tests/p0/e4-rerun.sh` covers the following on the E4 lab: the E4 gap work, capacity denial, a full volume filesystem, restart during cleanup (manager SIGKILL and agent kill during a deletion), and three manager replicas on m1..m3 with leader SIGKILL during a create and during a backup. It did **not run**. Foreign load on the host (Xcode, iOS simulator tests, iCloud) stayed at a 1-minute load of 30-970 for about 4.5 h, and the start threshold (finally 30/40) was never reached for the length of a run. No VM was created and the unrelated Lima/Colima resources were unchanged ([record](../tests/p0/results/e4-rerun-not-run.md)). A finding from code reading: replicas need their initial membership in `manager.peers`, and there is no membership change, so a single-instance installation cannot become HA without being reinstalled. Every replica also needs a local Swarm-manager Docker socket. The script promotes m2/m3 and starts a second installation for this reason. amd64: emulation on this arm64 host cannot give native evidence. The native strategy (an owner-provided x86 host or VM, or a GitHub-hosted runner for single-host checks) is undecided.

### E4 re-run, Part A attempt 2 (2026-10-23/24, lab VMs, arm64): failed in `failcreate`

Record: [e4-rerun-A2.md](../tests/p0/results/e4-rerun-A2.md), raw log `e4-rerun-A2.log`. Host load 541-990 during the run; timings are unreliable.

- **Passed:** build, vms, swarm, images, prereqs, rprep, backend, manager, setup, swarmapi, rcluster (`e4db` 23/23 steps; `05-exec-sql-n1` failed on attempts 1-8 before passing), verify, rbackup (Galera position `{"seqno":19,"source":"stream"}` in the manifest), rinspect (inspection restore on worker m2 with approval, query and teardown), capacity (two `no_capacity` 409s and one 400, no services created).
- **Completed without an explicit assertion:** rfailure (node-outage events naming n3: 3; nodes healthy again).
- **Failed:** failcreate. The create with an unpullable image stayed in `05-exec-sql-n1` (exec-sql on worker m2, attempts up to 21, only "idempotent step failed; retry N" visible). `abort` returned 202 but the operation stayed `running` for 300 s; the same-name create was refused correctly (409 `cluster_exists`); the delete was refused (409 `busy`), and the script then exited 1.
- **Not reached:** cleanuprestart, diskfull, sentinels, deleteall; Part B not run. Scoped cleanup removed exactly `dbcm-lab-m1..m3`; the three unrelated resources were intact.

### failcreate findings fixed (2026-10-24, fakes and unit tests only, not re-run on VMs)

- **Abort during retries (root cause from code):** the runner checked an abort request only before a step and while polling preconditions; the retry loop of an idempotent step (exec-sql, up to `operationRetries` = 30 retries with backoff up to 30 s, about 13 minutes) never looked at it. Now the abort is checked before every (re)attempt, interrupts the retry backoff, and cancels an in-flight command of an idempotent kind. The cancelled step stays **Unknown** in the journal and the abort reason names it ("outcome unknown for step(s) ... (inspect live state)"); an observed failure stays Failed; nothing is recorded as succeeded. A destructive command in flight is still awaited (bounded by the step timeout) so its outcome stays observable. After the abort the locks are released and the cluster deletion is accepted. Tests: `internal/runner/abort_test.go` (backoff, in-flight, in-doubt retry; they fail against the previous runner) and `internal/manager/abortretry_test.go` (create, abort while exec-sql retries or is in flight, then delete succeeds and the name is free).
- **Error text:** retry reasons now carry the agent's answer (`idempotent step failed: failed (code): message`), the operation view's `progress.lastError` holds the latest failed or unanswered attempt of the current step, and the manager logs `runner: step retry` (WARN, with op, step, retry number, backoff, reason) and status changes (failed/stopped WARN, paused/aborted/succeeded INFO). Texts pass `runner.Redact` (SQL `IDENTIFIED BY '...'`, `password=`/`token:`-style values, DSN passwords; bounded to 1 KiB) on top of the agent's own secret redaction; the patterns are a best effort. The Operations page now shows `lastError` (mock-verified, see "UI gaps closed (W06)").
- **Why exec-sql kept failing (inferred, not observed):** the e4fail service had no container on any host (`owned_objects` before the abort) because its image cannot be pulled, so the node's database socket never appeared. exec-sql then answered `refused (invalid-path): database socket: lstat ...` on every attempt (the same error class was visible for the wait-synced steps in rcluster). The agent now reports a missing socket as `failed (db-not-running)` with an explicit message, and the runner names the retry "dependency not running: the database on <host> is not running". Not done: reading the Swarm task state and its error (for example "No such image") from the manager or agent, and waiting on it as a precondition instead of retrying exec-sql; neither component can list tasks yet. The next lab run must capture `docker service ps --no-trunc` of the e4fail services, `progress.lastError`, and the manager's `runner: step retry` lines; `op_diag` in the script now records all three.
- **Script:** `tests/p0/e4-rerun.sh` failcreate, cleanuprestart and deleteall assert expected refusals and outcomes (`assert_fail`) instead of leaving them to `set -e` (A2 most likely exited at the refused delete because `delete_cluster` returned 1 under `set -e`); the exit status is 1 when any assertion failed, and the later phases still run. `opline` shows `lastError`. Only `bash -n` and `shellcheck` were run.

### E4 re-run A4 and B2 (2026-10-24, lab VMs, arm64): all steps passed

Records: [e4-rerun-A4.md](../tests/p0/results/e4-rerun-A4.md), [e4-rerun-B2.md](../tests/p0/results/e4-rerun-B2.md) with raw logs. Attempt A3/B (same day, records `e4-rerun-A3.md`, `e4-rerun-B.md`) had failed in `failcreate`, `cleanuprestart` and `hamanager`. Host 1-minute load 124-165 during both runs (foreign); timings are single samples.

- **failcreate (A3: state `failed` after the abort).** Cause: the API mapped `runner.StatusAborted` to `failed`; the fakes tests asserted the runner status, not the API state. Now the API has the state `aborted` (`api/openapi.yaml`, UI status, phase and finished checks). Semantics: an operator abort always ends `aborted`; when it coincides with a step failure, the reason keeps it (`aborted at a safe boundary; a step had failed: ...`); a failure without an abort stays `failed`. Tests: `internal/manager/abortretry_test.go` asserts the API view, `internal/runner/abort_test.go` the abort after a failed step. A4: the create ended `aborted` at once; deletion and re-create of the name succeeded.
- **cleanuprestart (A3: `volume is in use` after the restart).** Cause: the volume step was in its retry backoff (Docker removes the removed service's task containers asynchronously; a stopped container still holds the volume) when the manager was SIGKILLed; the journal only said `failed`, and the retry budget lived in memory, so the new leader failed the deletion. The stored definition did keep the retry codes. Now the journal records a due retry (`FailForRetry`, `Step.Retry`) and the agent step ID of each attempt (`Step.AgentStep`, used to query an Unknown step under the ID that was sent); a new leader retries a due retry under the next agent step ID and counts the earlier attempts against `MaxRetries`; a plain Failed step stays failed. New fields are omitted when unset (journal commands and snapshots encode as before). Tests: `internal/runner/retrydue_test.go`, `internal/manager/deleterestart_test.go` (three replicas, leader closed during the backoff, volume busy three times then free), `internal/opjournal/retry_test.go`, `internal/metastore/retrycmd_test.go`. A4: the same situation (`att=2 ... volume-in-use` at the kill, task containers still on m3) ended `succeeded` after the restart (`adopted=1`). No separate "wait for containers" step was added: the remove-volume retry on Docker's 409 is that wait, and it is now durable.
- **hamanager (B: no replica led within 120 s).** Cause: the script wrote `"nodeId": "manager-$11"` in a remote `sh` snippet, which expands to `manager-<ip>1`; no replica was in its own peer list. The keyring hypothesis (fresh replicas without recipients cannot lead) is refuted: the first leader bootstraps the keyring. Now `manager` refuses a node ID outside `manager.peers`, duplicate peers and an own peer address different from `advertise`, and the metastore refuses such a bootstrap. The script uses the documented variant (`manager.keyring`, `manager.peerTLS` from `-issue-peer-certs`, recipients registered in `hasetup`) and captures every replica's journal before the cleanup on failure. B2: a replica led after 2 s; all three held the current key; leader SIGKILL during a create (new leader after 3 s, create resumed and succeeded, no duplicate) and during writes and a backup (30/30 writes, backup succeeded); deletion through the replicated manager succeeded.
- **Limits:** one run each; the replicas ran as plain processes (`systemd-run`), not as Swarm services; peer mTLS was configured and the quorum formed, but no handshake capture or wrong-certificate test ran on VMs; until the other replicas are registered as recipients, only the first leader can lead.
- **Cleanup:** both runs' exit traps removed exactly `dbcm-lab-m1..m3`; a final `bin/lab cleanup -apply` executed no actions; the unrelated `colima:default`, `lima:thermoctl-e2e-basestation`, `lima:thermoctl-test-vm` were intact.
- **Checks run:** `gofmt -l`, `go vet ./...`, `go test -race -count=1 -p 4 ./...`, `make check` (incl. `svelte-check` 0 errors, `check_docs.py` 0 errors), `npx vitest run` (146 passed), `bash -n` and `shellcheck` of the script.

### E7 stack deploy (2026-10-24, lab VMs, arm64): all checks passed

`deploy/Dockerfile` built an arm64 image inside the lab VM, `manager init` (run from that image) produced the configuration, and `deploy/stack.yaml` ran as a Swarm stack with the manager pinned to m1 ([results](../tests/p0/results/e7-stack-deploy.md), [`tests/p0/e7-stack-deploy.sh`](../tests/p0/e7-stack-deploy.sh)). Verified: Docker 29.9.2 honours `cap_drop`, the interpolated `user`, the external `host` network and the config `uid`/`gid`/`mode`; health, UI and authentication (401 without a session, WebAuthn setup, 200 after); three mTLS agents enrolled (no client certificate refused on 7443); a 3-node Galera cluster created through the API; manager `docker kill` (leading again in 8 s, session and cluster record intact), `service update --force` (stop-first, 14 s) and drain of the pinned node (manager down while drained because the constraint allows no other node, Galera n3 and the agent on that node left too, everything recovered 54 s after the drain began, once the node was `active`). Not possible from the stack: replicas>1 and thus a peer-TLS refusal (one replica by design; the three-replica Swarm-service layout is still not run). No product code changed.

## Managed-mode Swarm packaging (2026-10-23, static checks and Go tests only)

- **Deploy files:** `deploy/stack.yaml` now runs managed mode: one replica pinned to a named Swarm manager node (`DBCM_MANAGER_NODE`), host network, API and healthcheck on `127.0.0.1:${DBCM_PORT}`, configuration as an external Swarm config (`DBCM_CONFIG_NAME`, `/etc/dbcm/manager.json`), local volume at `/var/lib/dbcm`, Docker socket mounted with uid 65532 and the socket group (`DBCM_DOCKER_GID`), read-only, `cap_drop: [ALL]`, stop-first updates, 1 CPU/512 MiB; optional backend secret commented out. `deploy/compose.yaml` is the single-host equivalent. `deploy/Dockerfile` ships `/var/lib/dbcm` owned by 65532. Decision and alternatives: [ADR 0014](decisions/0014-manager-container-docker-access.md). The three-replica variant (three pinned services, keyring, peer TLS) is documented in `docs/INSTALL.md`, not shipped.
- **`manager init`** (`cmd/manager/init.go`): writes a validated configuration skeleton (secret names only; never overwrites; 0600) and prints first-run instructions to stderr; `-peers` produces a replica config with keyring and peer TLS paths, `-backup -recovery-key-out` generates a recovery key into a new 0600 file and embeds only its public half. `deploy/manager.example.json` is its output; `TestShippedExampleConfig` loads it with `loadConfig`, validates it and checks that `init` reproduces it; `TestExampleConfigStartsManagedRuntime` starts the managed runtime from it (data dir and listen addresses moved to loopback/temp).
- **Checks:** `scripts/check_deploy.py` validates the new layout (pinning, socket guard, host network, loopback API, config/volume paths in step with `init.go`, external configs/secrets, example config without secret material). The old rule "no Docker socket" is replaced by the guard.
- **Not done:** nothing was built or deployed; whether the trial engine's `docker stack deploy` honours `cap_drop`, the interpolated `user` group, the external `host` network and config `uid`/`gid`/`mode`, and whether a new volume inherits the image directory's owner, is unverified. No leader-following proxy for HA; no manager-state backup.

## Scope broadened (2026-10-22)

The owner broadened the product to a general self-hosted platform for clusters and services ([ADR 0012](decisions/0012-broadened-scope-platform.md)): Swarm/Kubernetes including provisioning, web servers with detailed composition, storage protocol servers, generic containers, Traefik, image builds with a managed or external registry and Docker engine updates, all through the UI with visible plans. Documented as requirements X01–X13, proposed phases R6–R9 and work packages W07–W10 (all PENDING). Nothing of the extension is implemented. Galera stays priority 1; W05/W06 and the R1 gates are unchanged. A09 is partly superseded by X09; the Docker update boundaries, product name and other choices are open in [ENTSCHEIDUNGEN.md](ENTSCHEIDUNGEN.md#open-decisions-from-the-scope-extension).

## Image build and registry groundwork (2026-10-23, fakes only)

First code for W08 (R7), proposal level. New packages `internal/imagebuild` and `internal/registry`, plus API routes. Everything was tested with fakes only (`FakeBuilder`, in-memory stores, an `httptest` registry); no image was built, no Docker daemon, BuildKit or real registry was contacted, and no Dockerfile produced here was ever built.

- **Composition model and render.** Typed web server spec (nginx version, PHP-FPM version, PHP extensions from an allow-list with per-version availability, `php.ini` keys from an allow-list with value validators, structured nginx options, a custom nginx snippet limited to 8 KiB/200 lines with a directive deny-list and block allow-list, extra packages from an allow-list, platforms). The base image must be pinned by digest. Rendering is deterministic (sorted files and lists, no timestamps); equal intent gives equal spec and context hashes (tests include order independence). The version catalog, per-version extension availability and Alpine package names (`php83-<ext>`) are a proposal written without checking the real repositories; the first real build will show which are wrong.
- **Plan preview.** `NewPlan` returns Dockerfile, context files, ordered steps, warnings (unpinned Alpine packages, no scan or signature, deny-list-only snippet check) and a plain-language explanation. The plan digest covers spec, context, platforms and target; a build starts only with that digest (409 `approval_mismatch` otherwise).
- **Builder and jobs.** `Builder` interface; `DockerBuilder` (`docker buildx build ... --push`, registry credential in a temporary `0600` docker config, never on the command line) is unit-tested through command construction and a fake runner only. Jobs record spec hash, context hash, plan digest, base digests, image digest, SBOM placeholder (`not_generated`), status and a redacted, size-capped log. Redaction masks known secret values (also split across writes and in base64 basic-auth form) and common credential patterns; patterns are a best effort.
- **Registry.** `Registry` interface with an OCI distribution client (push, resolve, tag, delete, list with pagination; basic and bearer token auth). Credentials are `registry.Secret` values (never formatted or logged) stored through a `SecretStore`; configs hold only a reference. The client sends credentials only to the registry host (and `auth.docker.io` for Docker Hub), refuses upload or pagination redirects to other hosts, and puts no URL, token or body text into errors. Plain http only for loopback. The managed registry is a `ManagedSpec` plus `Descriptor()` (standard `registry:2` image pinned by digest, htpasswd or token auth, mandatory TLS, one replica with a local volume pinned to a host); deployment needs the future service framework and is not implemented. `DistributionPolicy` (managed or external, pull secret per Swarm, air-gapped) validates data only.
- **API.** `GET/POST /image-builds` (POST without `approvalDigest` returns the plan, with it starts the build), `GET/POST /registries` (external only), new authz resources `image_build` and `registry` (viewer: read; operator: also create image builds; registering a registry needs create on `registry`, administrator only), audit through the existing authorizer, OpenAPI entries, 503 until a service is wired.

Not done (after the wiring step below): UI against the real manager, a real build, push to GHCR/Docker Hub/`registry:2`, token-auth registry flows beyond the fake, multi-platform builds, SBOM, scanning, signing, image distribution to Swarms, managed registry deployment, garbage collection, the build-tool and registry decisions in ENTSCHEIDUNGEN.md, and a security review of the snippet deny-list (it is not an nginx parser).
### W08 wiring step (fakes only)

`cmd/manager` and `internal/manager` now construct the image build and registry services; `/image-builds` and `/registries` are backed by real objects. New in `internal/manager/imagestore.go`: replicated stores in the metastore for registry configs (`registries`, create-only so a duplicate ID is `ErrExists`), registry credentials (`registry-secrets`, sealed with the data key through `PutSealed`, same path as session digests), build jobs (`image-jobs`) and previewed plans (`image-plans`, new `imagebuild.PlanStore`, 200 kept). `imagebuild.Service` stores each previewed plan and has `RecoverInterrupted` (jobs left `running` by a restart become `failed`, called when a leader builds its API). The new `manager.imageBuild` section (`dockerBinary`, `workDir`, `maxLogBytes`; documented in the configuration reference) enables a `DockerBuilder` with the real `ExecRunner`; without it builds answer 503 and registries still work. `manager init -image-build` writes the section. Builds run asynchronously on the leader. Authz resources `image_build`/`registry` and audit were already enforced by the API and are unchanged.

Checks run: `go test -race -count=1 -p 4 ./...`, `gofmt -l`, `go vet ./...`, `scripts/check_docs.py`, `scripts/check_deploy.py` (results in the work package report). Tests with fakes: replicated stores on a real single-node metastore (restart persistence, password absent from every stored document, plan pruning, interrupted-job recovery, redacted log in the stored job), the manager runtime with a fake docker command (build through the real stores, wrong digest refused, log redaction), config validation, `init -image-build`.

Limits: no real docker, BuildKit or registry was contacted. The shipped manager image has no docker CLI and `deploy/stack.yaml` gives it no BuildKit, so builds do not work in the shipped deployment. The build runs as the manager process on the leader host. A build interrupted by leadership change is only marked failed, not resumed or cancelled. No API to read stored plans, to delete jobs or to change/delete registries; stored registry credentials of a deleted config are not purged (no delete exists). The API-level authz and audit tests still use in-memory stores; the manager-runtime test checks that the routes are mounted and require a session, not the role matrix against the replicated policy.

## W07 first step: service-type framework (2026-10-23, fakes only)

Branch `w07-service-types`. New package `internal/service` (pure domain code, no agent import): a registry with the `Type` interface (Validate, Plan with ordered steps, artifacts, warnings and blockers, Health that distinguishes unknown, DeletePlan), a generic `container` type (pinned image, env with secret-name refusal, Swarm secrets, networks, managed local volumes with identity marker, resources, placement, restart policy) and a `traefik` type (typed entry points, ACME resolvers, routers, backends and middlewares with a deterministic YAML preview of static and dynamic configuration; no field can hold a secret value). `internal/orchestrate.ServiceToAgentSpec` and `internal/runner.FromServicePlan` convert plans into agent specs and operations. `internal/manager.Services` and the routes `GET/POST /services`, `POST /services/plan`, `GET/DELETE /services/{id}`, `GET /services/{id}/delete-plan` (OpenAPI updated, route contract test passes) reuse the operation/approval machinery: every state-changing step waits for a digest-bound approval; approval needs `create` or `delete` on the new `service` authz resource (viewer and operator presets read only; deny by default; audited). Drift tests (`internal/service/agentcompat_test.go`) pin the mirrored constants, step kinds, field mapping and the port gap. Guide stub: [guides/en/13-services.md](guides/en/13-services.md).

Limits: tests use fakes only (fake agents, in-process store, `httptest`); nothing ran on a Swarm, Docker or Traefik, and the rendered Traefik YAML was never loaded by a Traefik. The agent cannot publish ports or deliver configuration files, so plans with published ports or Traefik dynamic configuration carry blockers and are refused at start. No health wiring, update strategy, UI or CLI. Galera is not yet expressed as a service type. (Superseded in part by the second step below and by W09, which added published ports and config mounts to the agent.)

## W07 second step: Galera type, updates, health, expert view (2026-10-24, fakes only)

Branch `w07-galera-type` (from `integration`).

- **Galera as a service type** (`internal/service/galera.go`): type `galera` in the registry. Its spec has the cluster creation fields; every plan is delegated unchanged to `internal/galera` (`PlanCreate`, `PlanReplacement`, `RecoveryPlan`, `MaintenancePlan`) and attached to the described plan (`Plan.Galera`). `runner.FromServicePlan` refuses galera plans, so they run only through `FromGaleraPlan` and the cluster flows. Size changes (`ErrGaleraScale`), the generic update strategy and spec-only deletion are refused. The manager routes `/services` requests of type galera to the unchanged cluster flows: creation shares the extracted `prepareCreateCluster` with `CreateCluster` (no step added or removed, cluster `create` permission, no approval step as on the direct path), deletion is `DeleteCluster` with its approval; clusters are listed as galera services. The API authorizes galera services as cluster resources, so a service-only role cannot read, create or delete them. Tests: identical `galera.Plan` and identical runner operation for the type and the direct path (`internal/service/galera_test.go`), identical stored definitions after ID normalization for `POST /services` and `CreateCluster` (`internal/manager/servicetypes_test.go`), replacement without quorum or with stale observations refused with the same `ErrRequiresGuidedRecovery`, recovery plan requires approval and is refused without an approval ID and by the generic conversion, maintenance identical.
- **Update strategy** (`internal/service/update.go`): `UpdateStrategy` (stop-first/start-first, parallelism, delay, monitor, max failure ratio, onFailure rollback/pause, canary field that only adds a blocker). Container and Traefik update plans: `update-service` (the existing agent command; the spec now optionally carries a Swarm `UpdateConfig`/`RollbackConfig`, nil keeps the previous encoding, digest and update behaviour, so Galera specs are unchanged), `await-service`, and a `check-health` gate (`runner.CondServiceHealthy`, evaluated live by the `RoutingChecker` from Swarm task state; fails closed without a Swarm view). start-first is refused with local volumes; replica, placement and volume changes are blockers (the agent keeps them). A prepared rollback plan is attached; `POST /services/{id}/update` with `rollback` plans back to the previous spec. The stored spec changes only after success.
- **Service health** (`internal/manager/servicehealth.go`): `ServiceHealthCollector` (leader reconciler, wired in `cmd/manager`) lists the owned Swarm service, the type judges running/desired tasks and the update state (`healthy`, `degraded`, `unhealthy`, `unknown`; stale after 2 min is unknown), stores it in the service record, shows it in `ServiceInfo.health` and hands transitions to the monitoring dispatcher (`health.service_unhealthy`/`health.service_recovered`; none during create/update/delete).
- **Preview, export, expert view**: every service plan response carries `agentSteps` (exact operation steps: command, target, args, preconditions; provisional IDs in previews) and `?format=yaml` exports the plan document as YAML (`/services/plan`, `/services/{id}/delete-plan`, `/services/{id}/update-plan`). New routes `POST /services/{id}/update-plan` and `POST /services/{id}/update` (`update` on the service; approval of `service/update` needs `update`). OpenAPI updated; route contract test and a new schema-field test for the service schemas pass.
- Guides: [EN](guides/en/13-services.md), [DE](guides/de/13-services.md).

Checks run 2026-10-24 on this branch: `gofmt -l cmd internal` empty, `go vet ./...` clean, `go test -race -count=1 -p 4 ./...` passed (40 packages ok), `python3 scripts/check_docs.py` 0 errors (68 files, 69 requirements).

Limits: fakes only; no update, rollback, health observation or galera request ran against a real Swarm or Docker. Swarm's automatic rollback on failing tasks (FailureAction rollback with a monitor period) is taken from the Docker API documentation, not observed. No canary executor, no automatic manager-side rollback (the rollback plan must be requested and approved), the health gate pauses instead of rolling back. Galera health on `/services` is the cluster's wsrep state; there is no galera node update or scale planner. No UI or CLI for updates, health, expert view or the galera type. The R6 exit gates (R1 regression suite behind the interface on a lab, container create/update/rollback/remove on a lab Swarm, plan/audit match in the UI, engine updates) are not met.

## Scope broadened (2026-10-22)

The owner broadened the product to a general self-hosted platform for clusters and services ([ADR 0012](decisions/0012-broadened-scope-platform.md)): Swarm/Kubernetes including provisioning, web servers with detailed composition, storage protocol servers, generic containers, Traefik, image builds with a managed or external registry and Docker engine updates, all through the UI with visible plans. Documented as requirements X01–X12, proposed phases R6–R9 and work packages W07–W10 (all PENDING). Only the W07 first step below exists (fakes only); the rest of the extension is not implemented. Galera stays priority 1; W05/W06 and the R1 gates are unchanged. A09 is partly superseded by X09; the Docker update boundaries, product name and other choices are open in [ENTSCHEIDUNGEN.md](ENTSCHEIDUNGEN.md#open-decisions-from-the-scope-extension).

## UI for the service, image-build, maintenance, drift and keyring APIs (2026-10-24, mock only)

`web/` has pages and panels for the endpoints merged in the previous steps: **Services** (`/services`: list, one form for container and Traefik types with client-side checks of the manager's rules, plan preview with steps, generated files, warnings and blockers, request with the approval digest followed in the operation card, deletion plan with an optional data-volume removal), **Image builds** (`/images`: build list with status, web server composer with nginx/PHP version, catalog extensions, `php.ini`, nginx options, custom snippet hints, packages, platforms and push target, rendered Dockerfile and plan before approval, the plan invalidated by any form edit, approval by digest), **Registries** (`/registries`: list without credentials, add an external registry; the password is write-only and cleared from the page after the request), **host maintenance** (panel on `/hosts`: plan preview incl. refusals, start, end), **drift** (card on the cluster detail), **replica keyring** (`/settings/replicas`: replicas, registering a data-key recipient with a format check, revoking certificates after confirmation) and the **backup schedule form** (physical/logical method, databases, retention). New pure logic in `web/src/lib/services.ts`, `images.ts`, `platform.ts` and `lifecycle.ts` with vitest tests; typed client methods and runtime guards in `api.ts`. The dev mock server (`mock.ts`, development only, not in the production build) answers the new endpoints with invented data. 19 new bilingual screenshot sets in `docs/assets/screenshots/` (captioned as mock-server captures) are in the guides and the README gallery.

Checks run: `npm run check` (0 errors), `npm test` (146 passed), `npm run build` (mock data absent from the build output), `scripts/check_docs.py`.

Limits: everything was exercised only against the mock server in headless Chromium, not against the real manager (the backend handlers themselves are fakes-only, several not wired into `cmd/manager`). The catalog of nginx/PHP versions, extensions and packages in `images.ts` is a copy of the backend's unverified proposal catalog and can drift from it. Snippet and `php.ini` checks in the browser are early hints; the manager decides. Service plan steps are shown as the API returns them; the operation card still says that the API lists no steps for `service/create` operations. The UI uses no live data, so refresh behavior, permissions (read-only presets) and error codes such as `approval_mismatch` are tested at the client level only. No keyboard-only or screen-reader pass was done on the new pages.

## W11 wiring and UI (2026-10-24, fakes, `httptest` and mock server only)

Branch `w11-wiring` (from `integration`). The groundwork above is now wired into `cmd/manager` and has a web UI. **Still nothing real was contacted: no advisory feed, no AI provider or CLI login, no registry, no docker build; the UI was never opened against a real manager.**

- **Manager wiring.** New config section `manager.vuln` (`pollIntervalSeconds` minimum 300, `feeds` with explicit URLs or an offline OSV file, `defaultMode`, `providers`; validated at start, needs `auth.enabled`; `manager init` skeleton unchanged). Without the section nothing runs and the routes answer 503. An empty section gives `notify_only`, no feed, no provider, no network access. `manager.VulnScheduler` (a leader-only reconciler, first poll 30 s after leadership starts) calls `Poll`; `manager.VulnInventory` builds the inventory from service, cluster and image build job records (grouped by image, kind guessed from type and image name, build record and registry target linked for rebuild plans, coverage `reference` or `unknown`; no SBOM exists); `manager.VulnNotifier` sends findings and expiring mitigations as `vuln.*` events through the monitoring dispatcher; redaction names come from Swarm, host and cluster names and registry hosts; provider keys use `SealedSecretStore`; feed and provider HTTP follow no redirects. A new leadership builds a fresh service (`Budget.Reload`, `ResetSeq`).
- **Persistence.** `ai.Budget` got an optional `BudgetBacking` (`vuln.BudgetStore` in the metastore, one document per provider and UTC day, fail-closed when a count cannot be saved). The audit sequence continues after the highest stored sequence (`Service.nextSeq`), no longer a process-wide counter.
- **Web UI.** Menu entry Vulnerabilities (`/vulnerabilities`: findings with filters, feed state, check now; `/vulnerabilities/[id]`: detail, own VEX decision, proposals with plan, rating, validator errors, model remarks as information, digest-acknowledged approval, reject, per-finding audit; `/vulnerabilities/settings`: policy modes with the auto_for_policy warning, allow-list and acknowledgement, kill switch, provider and model, provider list with data-egress column, add provider, consent step with the exact statement). German and English texts, typed client and guards for all 15 routes (null lists from the Go API tolerated), dev mock server data in `mock-vuln.ts` with the documented refusals (notify_only, digest mismatch, stale policy version, consent statement).
- **Screenshots.** 8 PNGs (`{en,de}-light-vulnerabilit*.png`, 636 KB) captured with Playwright against `npm run dev:mock`; they carry the MOCK DATA banner and are labeled as mock captures in the guides and the README.

Checks run on this branch: `gofmt -l` (clean), `go vet ./...`, `go test -race -count=1 -p 4 ./...` (all packages ok), `npm run check` (0 errors, 0 warnings), `npm test` (163 tests), `npm run build`, `python3 scripts/check_docs.py` (0 errors), `python3 scripts/check_deploy.py`. New tests: `cmd/manager/vuln_test.go` (real managed runtime with an offline feed file, inventory, poll, seeded defaults, sealed key, config validation, auth requirement), `internal/manager/vulninventory_test.go`, `vulnruntime_test.go`, `internal/vuln/persist_test.go` (memory and metastore KV), `web/src/lib/vuln.test.ts`.

Limits: the `/vuln/*` approval flow was exercised end to end only through the API fakes and the mock server, never through a real browser session on a real manager, and the Svelte pages were only screenshot-checked on the mock. Inventory coverage is by image name and tag; the kind guess (database, proxy, registry) is by name. Leader loss during a poll is only guarded by the leader check, not by a lease. The scheduler does not poll on demand after a restart sooner than 30 s. No dedicated permission checks in the UI (it shows the manager's 403). Still not done: real feed and AI runs, SBOM at build time, rescan, rollout, canary and rollback, mitigation removal, prompt retention, and all R10 exit gates.

## W11 groundwork: vulnerability response (2026-10-24, fakes only)

Branch `w11-vulnresponse`. First code for W11 (R10, X13, [ADR 0015](decisions/0015-ai-assisted-vulnerability-response.md), proposal). Everything was tested with fakes and `httptest` fixtures only: **no real advisory feed was contacted, no real AI provider or CLI login was called, nothing was built, pushed or rolled out**, and the package was not wired into `cmd/manager` at that time (see "W11 wiring and UI" above).

- **`internal/vuln` (deterministic part).** Advisory model with canonical CVE IDs, dedup and merge across feeds, size caps on untrusted text. Feed adapters behind an `HTTPDoer`: OSV (`/v1/query` per inventory component), GitHub global advisories (cursor, ETag, `Link` pagination restricted to the configured host, optional token), NVD CVE API 2.0 (120-day window, CPE matches, `cisaExploitAdd` as KEV, rejected CVEs withdrawn, optional API key), CISA KEV catalog (ETag) and an offline OSV mirror file. No default URLs. Bodies capped, 429/503 Retry-After backoff, exponential backoff, coarse error classes, stale after 24 h. SBOM-style inventory with coverage labels (`sbom`, `reference`, `unknown`; unknown entries reported as not covered). Deterministic matcher (ecosystem/package/version ranges; Debian version algorithm with semver and Alpine pre-release handling) and findings with severity, CVSS, KEV, EPSS, a deterministic priority score (P1-P4 with basis) and VEX-like status (auto-resolve when no longer matched, rollback re-opens, `not_affected` needs a justification and holds per component version). Persistence through a small `KV` interface with `MetastoreKV` (tested against a real single-node in-memory Raft metastore) and `MemoryKV`.
- **Remediation proposals.** Kinds `patched_rebuild`, `mitigation` (allow-listed `php.ini` setting, time-limited, re-alerts 7 days before expiry), `no_op`. Every proposal has a deterministic benefit/risk rating and a plan with a digest; rebuilds and mitigations of manager-built images produce an `imagebuild` plan with a new tag, other images get a manual plan. The validator checks component, target version (newer, outside every affected range, and for AI answers one of the stated fixed versions) and settings (same validators as manual image builds). Approval recomputes the plan from the current inventory and refuses a changed digest. The only executor (`ImageBuildExecutor`) starts an image build through `imagebuild.Service` (fakes only); rollout is not implemented.
- **Policy modes.** `notify_only` (default; approval refused), `approval_required`, `auto_for_policy` (explicit, recorded opt-in; severities, named services, kinds and a daily limit of 1-20 required). Never automatic: database/Galera, proxy, registry, major upgrades, manual plans, no-op, invalid proposals; kill switch.
- **`internal/ai`.** Providers `claude_api` (Messages API), `openai_api` and `openai_compatible` (Chat Completions; plain http only to loopback/private addresses), `claude_code_cli` and `codex_cli` (experimental acknowledgement required) behind one interface; model allow-list per provider, selected per policy. Consent to the egress statement required before use. API keys as `ai.Secret` via `SecretStore`; `manager.SealedSecretStore` seals them with the data keyring (tested on a one-node manager store). No redirects followed, error bodies discarded, responses capped. CLI calls through a restricted `CommandRunner` (absolute path, no shell, explicit environment, empty temp directory, timeout, output caps); `ExecRunner` was exercised only with `/bin/cat`, `/bin/echo`, `/usr/bin/env` and `/bin/sleep`. Claude Code and Codex flags were read from the local `--help` output, never run with a login. Redaction corpus (keys, tokens, connection strings, credentials, e-mail/IP addresses, environment names), delimited prompts with a random boundary, strict JSON proposal schema (no unknown or duplicate members, enums, single-line values). Per-provider daily request/token budget (in memory).
- **Audit.** Every step is an append-only record in the metastore: polls, findings, analyses (provider, model, prompt and response SHA-256), proposals and validator results, approvals (manual/automatic), declines, executions, policy and provider changes; no prompts or secrets.
- **API.** 15 routes under `/vuln/*` (OpenAPI updated, route contract test passes), new authz resource `vuln` held by no preset except the administrator (deny by default), `VulnBackend` adapter, 503 until wired. Guide: [guides/en/15-vulnerability-response.md](guides/en/15-vulnerability-response.md) ([DE](guides/de/15-vulnerability-response.md)); settings in the configuration reference. The image build `php.ini` allow-list gained `session.upload_progress.enabled`, `file_uploads`, `allow_url_fopen` and `allow_url_include` (Off only).

Checks run: `go test -race -count=1 -p 4 ./...`, `gofmt -l`, `go vet ./...`, `python3 scripts/check_docs.py`.

Limits of the groundwork batch (several closed by the wiring batch above: inventory, scheduler, notifications, UI, persistent budget and audit sequence): no real feed, no real AI call, no measured model quality, no matcher precision/recall corpus of past advisories, no real inventory source (static fake), no scheduler, no notification adapter (in-memory notifier), no UI, no rescan, rollout, canary or rollback, no mitigation removal after a patch, prompt retention not implemented, usage budget and audit sequence are per replica in memory, version comparison does not implement PEP 440/Maven/RPM rules, NVD `versionStartExcluding` is treated as inclusive (possible false positives), redaction is pattern based. None of the R10 exit gates is met.

## W09 groundwork: storage protocol servers (2026-10-24, fakes only)

Branch `w09-storage`. New service types in `internal/service`: `sftp`, `ftp` (FTPS explicit/implicit or plain with `allowPlaintext`, passive range published one to one, at most 100 ports, passive address required), `s3` (single-drive, MinIO conventions as a proposal, root credentials as Swarm secrets, typed Traefik routes as `traefik.*` labels plus a file-provider snippet) and `nfs` (always blocked: needs CAP_SYS_ADMIN and nfsd, the agent has no capability field). Each has typed strict validation, a pinned image rule (`requireDigest` or a tag-only warning), a managed local data volume pinned to a host with one replica, secrets by name only, a published-ports artifact, warnings and blockers, delete plans and health. Agent side: `create-service` and `update-service` accept `ports` and `configs` (new omitempty fields; `TestServiceSpecEncodingStable` unchanged and passing), referenced configs go through the ownership guard and are pinned to the checked ID; `dockerclient` maps them to `EndpointSpec.Ports` and `ContainerSpec.Configs`; the port refusal in `orchestrate` is gone. Traefik plans carry `traefik-management.json`. OpenAPI type enum and DE/EN guide 13 updated.

Limits: fakes and unit tests only; no storage image, Swarm or Traefik was run, so every R8 exit gate is open. Config creation/removal and these delivery gaps are superseded by the cx-configs step below. No UI form, CLI or storage backup. Image names are proposals.

## W07/W09 config delivery (2026-10-24, fakes only)

Branch `cx-configs`. Added fenced `create-config` and `remove-config` agent commands, `DockerAPI` methods and Engine client requests (base64 Data, returned ID, non-forced deletion). Configs carry ADR 0004 installation/cluster/node ownership labels and creating operation/step labels; the executor records the returned ID on its persistent allow-list. Step replay survives restart; an existing name requires allow-list ownership and a matching content digest and identity. Changed content is refused, missing deletion targets succeed, in-use configs return `config-in-use` for runner retries, and unknown mutation outcomes retain the existing reconciliation requirement. Secret-flagged config data/artifacts are refused; config errors retain no daemon text or file contents.

Traefik dynamic YAML, SFTP users JSON (unless `usersConfig` references an external config) and FTP users JSON now produce `create-config` before `create-service`, with a config mount and matching service-spec review artifact. Delete plans remove managed configs after the service, independently of volume deletion. External configs are preserved and resolved into the agent allow-list by the manager; newly planned configs are excluded from pre-create reference resolution. Plan conversion sends config commands to the bound Swarm manager agent. No HTTP routes changed; OpenAPI documents the optional artifact sensitivity flag. DE/EN guide 13 updated. Traefik config changes during updates remain blocked until immutable-config rotation exists; S3 snippets remain review artifacts for a separate Traefik instance, and NFS remains blocked.

Verified with fakes only: planner → runner conversion → real executor create/mount/delete for Traefik, SFTP and FTP; durable replay, ownership refusal, changed-content refusal, missing/in-use deletion, error redaction and unknown outcomes; Engine requests through an in-memory HTTP transport; service/galera compatibility and `TestServiceSpecEncodingStable`. Targeted race tests passed in agent, dockerclient, service, galera, runner and manager. No Docker daemon, Swarm, storage server or Traefik was contacted.

Targeted command (exit 0 in all six packages): `go test -race -count=1 -p 4 ./internal/dockerclient ./internal/service ./internal/galera ./internal/runner ./internal/agent ./internal/manager -run 'TestConfig|TestServiceConfig|TestServiceRefs|TestServiceSpecEncodingStable|Test.*[Cc]ompat|Test.*Storage|TestSFTP|TestFTP|TestTraefik'`. Config JSON decode errors are also tested to never echo malformed sensitive values.

Executed checks in this sandbox (Go uses a dedicated `GOCACHE` under `/tmp`; detected 14 CPUs, `GOMAXPROCS=4` for tests):

- `gofmt -l .`: exit 0, no output.
- `go vet ./...`: exit 0, no output.
- `go test -race -count=1 -p 4 ./...`: exit 1. The sandbox refuses TCP and Unix socket listeners (`bind: operation not permitted`); the final run also timed out in manager `TestAbortCreateWithExecSQLInFlight`. That test passed on an isolated race rerun (`ok .../internal/manager 1.366s`). Host load at inspection was 206.39/162.09/107.86; causation of the timeout is unverified. The full service, galera and runner packages passed in the full run (`1.216s`, `4.291s`, `2.286s`). This is not a passing full-suite result. Targeted socket-free race tests above passed.
- `python3 scripts/check_docs.py`: `Checked 68 Markdown files and 69 requirements; 0 errors.`
- `python3 scripts/check_deploy.py`: `deploy checks passed (static only; no image was built)`; PyYAML is unavailable, so only text-level structural checks ran for compose, stack and release workflow.

Commits: `5521645` (agent/client and fake adapters), `2ace890` (service plans, conversion, reference resolution, tests, OpenAPI and guides). Initial compound-shell commit attempts were denied on `index.lock`; direct Git invocations succeeded. Nothing was pushed. Next: rerun the full race suite in an environment permitting local test listeners and investigate any recurring abort timeout, then validate config create/mount/delete in the dedicated lab before claiming Swarm support.

## Key rotation, PITR and membership groundwork (2026-10-24, fakes only)

Branch `codex-keys-pitr`, based on `integration`. The worktree Git directory was
outside the sandbox write roots, so the requested initial checkout failed with
`index.lock: Operation not permitted`; commits were created in an isolated local
clone. No push or real Docker/Lima/Colima/MariaDB/S3/SFTP action occurred.

- **Rotation:** administrator-only `POST /settings/data-key/rotate` previews and
  accepts a revision-bound approval digest. Versioned random data keys, replica
  and configured recovery envelopes, old-key retention, atomic per-document
  reseal/progress, guarded stale-key writes, status and start/completion events.
  The existing leader reconciler resumes bounded batches after failover. Scans
  cover every top-level sealed document, including registry/AI/backup credentials,
  PKI, sessions and passkeys. Corruption leaves progress incomplete and old keys
  available. Historical backups keep their old envelopes after completion.
- **PITR:** `binlog` manifest kind with encrypted streams and HMAC summaries;
  authenticated metadata binds the full-backup position/time, file range, source
  history and sequence. Physical jobs optionally parse binlog_info. Archive
  retention follows the physical base, including pin protection and dependent
  deletion order. Time/position planning refuses gaps and reuses the isolated
  inspection plan with an explicit agent `check-restore-target` step. Only the
  fake executor can replay, after exact digest approval and stream verification;
  there is no promotion step.
- **Membership:** injected CSR peer-certificate and membership services, API
  routes/OpenAPI, strict administrator checks and audit. Leader-only serialized
  `AddNonvoter` -> caught-up readiness -> `AddVoter`, or quorum-checked
  `RemoveServer`, use a nonzero durable configuration index. The pinned Raft
  library returns zero from GetConfiguration.Index, so the wrapper reads the
  matching log/snapshot configuration. Durable approved intents survive leader
  loss; removal denies recorded certificates, tombstones the identity and removes
  key envelopes. Managed peer TLS consults replicated deny state on new handshakes.
  The default runtime returns 503 for membership administration: peer-CA access
  and authenticated remote readiness still need implementation.

Verification actually executed: `gofmt -l .` returned no files; `go vet ./...`
returned exit 0; full `go test -race -count=1 -p 4 ./...` **failed** because the
sandbox denies socket binding (`bind: operation not permitted`, including
loopback and Unix sockets in existing tests). No tests were skipped or rewritten
to hide that restriction. Full `internal/dbbackup` and `internal/authz` race suites
passed; focused race tests passed for rotation/leader loss, keyring, four-replica
admission/removal/leader loss, quorum and stale-index refusal, snapshot index
fallback, TLS tombstone verification, HTTP authorization and OpenAPI routes.
`python3 scripts/check_docs.py` and `python3 scripts/check_deploy.py` passed;
initial clone deploy checks were text-level because PyYAML was absent; the
synchronized workspace check also passed with PyYAML 6.0.3 available. No image was
built. Go uses a
writable temporary build cache; detected host capacity was 14 logical CPUs, and
the full race command used GOMAXPROCS=1 with four package workers.

Limits: no real rotation or membership change, disk fault/restart during rotation,
continuous archiver, event parser or transaction/event-boundary/time-stop
validation, GTID/source failover, HTTP/UI PITR integration or real replay.
Retention coupling is library-only until the manager discovers binlog sets. No
key retirement/log erasure, peer renewal/cancellation or automatic closure of
existing TLS streams. A removed replica cannot be made to forget cached data/CA
keys. Explicit joint-consensus log entries are not exposed by this Raft library;
we use its single-server configuration transitions and quorum checks. See the
amendments to [ADR 0009](decisions/0009-cluster-backup-method.md) and
[ADR 0013](decisions/0013-replica-keys-peer-tls-and-revocation.md).

Next action for this package: run the complete unchanged verification loop where
local sockets are permitted; then design authenticated peer readiness and offline
CA provisioning, and a real closed-binlog/event parser before lab PITR work.

## Next action (history, 2026-10-26)

E9 (2026-10-26) ran the HA manager stack and the coordinated writer on lab VMs (see above). Continue W05: make the outage diagnosis explain its 409 and recognize a Primary component with a zero cluster UUID, repair that state in the lab (operator bootstrap from the highest seqno) and rerun B3 and the guided recovery after a VM power loss; exercise `autoFailover`; resource exhaustion/capacity denial, restart during cleanup, native amd64 evidence.

## Verification and limits

`python3 scripts/check_docs.py` checks local Markdown file links and the mapping of 56 requirements to releases. It does not validate external URLs, anchors or rendered website links.

No application tests, VM tests or native architecture checks have run. The docs check, Jekyll build and Pages deployment succeeded on GitHub Actions. The Claude CLI itself has not been launched or configured globally.

## Service UI extension (2026-10-24)

Implemented in `web/`: DE/EN forms for Galera and SFTP/FTP/S3/NFS, typed numeric/spec conversion and secret-name references; protocol users/exports; warnings/blockers in previews; freshness-aware health badges (including Galera `unavailable`), refreshed every 15 seconds; image update and previous-spec rollback for container/Traefik with rolling strategy/canary preview fields, prepared rollback plans and the existing operation approval flow; local JSON/YAML 1.2 downloads and agent-step expert views. Editing inputs invalidates previews, including changes made while a preview request is in flight. The development mock now includes health states, storage blockers and updates whose stored spec changes only after approval. Guide 13 (DE/EN), the README capture table and a dedicated mock capture script were updated. No backend implementation or infrastructure changed.

Executed checks: `npm run check` (0 errors, 0 warnings), `npm test` (15 files, 185 tests passed), `npm run build` (static assets emitted; `.gitkeep` restored with `touch` after each build), `gofmt -l .` (no output), `python3 scripts/check_docs.py` (68 Markdown files, 69 requirements, 0 errors), `node --check scripts/screenshots/services.mjs`. The full `go test -race -count=1 -p 4 ./...` was attempted with a writable temporary `GOCACHE`: 22 packages passed, 18 failed, 5 had no tests. Failures include denied socket binds (`operation not permitted`) in local HTTP/TCP test servers; the suite did **not** pass. The first attempt also failed because the default Go cache was outside the writable sandbox.

Limits: no real-manager/Swarm run of these UI additions; optional S3 routing and advanced Galera placement are not exposed; updates currently edit the image while preserving other spec fields. NFS and canary execution remain blocked by the backend. Backend diagnostics remain verbatim English. Playwright and cached Chromium exist, but starting the mock server failed with `listen EPERM`, and launching Chromium failed with `MachPortRendezvous ... Permission denied`; no new screenshots or browser assertions completed. Existing screenshots are labelled as earlier mock captures. The new capture script is syntax-checked only.

Git limitation: the requested `git checkout -B codex-ui-services integration` failed because this worktree's shared Git metadata is outside the writable sandbox. A separate local metadata clone under `/tmp` tracks the same source directory on `codex-ui-services`, based on `integration`, for small commits. The original worktree metadata and branch remain unchanged. No push was made.

Next: rerun the full Go suite and the DE/EN capture script in an environment that permits local sockets and Chromium, inspect the rendered forms/downloads, add the resulting mock-labelled screenshots to guide 13 and the README, then validate against a real manager before any Swarm trial.

## W10 Kubernetes groundwork

2026-10-24, branch `cx-k8s`, **proposal, fakes only**. Added
`service.Orchestrator` with Swarm artifact preservation and an opt-in
`internal/service/k8s` renderer using the existing service definitions. Typed
previews cover Deployment/StatefulSet, Service, local PV/PVC with node affinity
and Retain policy, Secret refs, ConfigMap and Traefik IngressRoute. Export is a
deterministic JSON-style YAML document stream; the common digest binds source,
platform, artifacts and blockers. Galera preview identities are deterministic
and generated manifests remove bootstrap flags. Quorum, `safe_to_bootstrap`,
identity-marker/host-return rules and differing Swarm semantics remain blockers.

`internal/kube`: opt-in KubeAPI, concurrency-safe fake and minimal REST adapter
without client-go. Explicit scope/name/UID inventory plus installation labels
guard apply/list/delete; apply uses atomic create before SSA for absent names,
`force=false` and resourceVersion/UID preconditions; delete uses UID/version
preconditions. Tests use `httptest.ResponseRecorder` with an in-memory HTTP
transport, not a network listener or real API server. TLS handshakes and actual
Kubernetes schema/SSA behavior are unverified.

Registration model and manager adapter store token or opaque kubeconfig in an
AES-GCM sealed metastore document through the existing secret path, with CAS
create and collection/key binding. Only credential-free metadata leaves the
backend. Added GET/POST `/kubernetes-clusters` contract, default-off
`api.Config.ExperimentalKubernetes`, global `kubernetes_cluster` authz resource,
OpenAPI schemas and contract/security tests. The shipping manager does not
construct this backend or any Kubernetes client. No cluster contact,
provisioning, kubeconfig execution, UI/CLI or deployment/recovery route exists.
[ADR 0016](decisions/0016-kubernetes-groundwork.md) records the proposal and
alternatives; [EN](guides/en/16-kubernetes.md) and
[DE](guides/de/16-kubernetes.md) explain the limits. Kubernetes timing and initial
distribution remain owner decisions. No R9 gate is met; R1 priority is unchanged.

Actual verification on this worktree:

- `gofmt -l .`: exit 0, no output.
- `go vet ./...`: exit 0, no output, with a writable task-specific `GOCACHE`.
- `go test -race -count=1 -p 4 ./...`: **exit 1**, 24 packages passed,
  18 packages failed, 5 had no tests. Existing TCP/Unix-socket tests cannot bind
  listeners in this sandbox (`bind: operation not permitted`; some `httptest`
  tests panic for that reason). No all-suite pass is claimed. The new `kube`
  and `service/k8s` packages passed in this full run.
- Focused W10 tests with `-race -count=1 -p 4` passed in `service/k8s`, `kube`,
  `api`, `manager` and `authz`, including registration contract/schema checks,
  authz/default-off behavior, sealed round-trip/AAD, concurrent CAS,
  deterministic Galera previews and ownership guards. These tests need no
  listeners. Existing service tests also passed in the full run.
- `python3 scripts/check_docs.py`: `Checked 71 Markdown files and 69 requirements; 0 errors.`
- `python3 scripts/check_deploy.py`: `deploy checks passed (static only; no image was built)`.

The default Go build cache was initially denied by the sandbox; subsequent Go
commands used `GOCACHE=/tmp/dbcm-cx-k8s-cache`. Detected 14 logical CPUs via
`os.cpu_count()` (`sysctl` was denied); test runs used `GOMAXPROCS=4`, later
focused checks use `GOMAXPROCS=1`. No VM, cluster, production credentials or
infrastructure resources were used.

Commit creation is blocked by this session's filesystem sandbox: `git add` and
`git commit` could not create `.git/worktrees/cx-k8s/index.lock` in the shared
repository directory outside the writable worktree. No commit or push was made.
Changes remain in the worktree. Next: commit the reviewed renderer, API/storage
and documentation as small commits in a session with Git metadata write access;
rerun the complete race suite where local listeners are permitted. Any real
Kubernetes work still needs the timing/distribution decision, durable ownership
inventory, fencing/RBAC/credential review and a scoped, budgeted lab plan.

## Kubernetes and security UI follow-up (2026-10-24)

Scope: frontend only on `cx-ui-k8s`, with existing HTTP contracts, invented mock
responses and unit tests. No infrastructure, Kubernetes API, Docker daemon,
advisory feed or AI provider was contacted.

- Added `/kubernetes` to the existing navigation: metadata list and registration
  form for the GET/POST `/kubernetes-clusters` contract. Validation mirrors DNS
  name, HTTPS-origin and credential byte limits. Exactly one token or opaque
  kubeconfig is sent. Credentials are cleared after each request attempt and on
  type changes; neither credentials nor kubeconfig enter browser storage or
  mock fixture state. Runtime response guards reject credential-bearing views.
  The page explicitly distinguishes saved metadata from verified connectivity.
  The shipping manager still leaves this experimental backend unwired (503).
- Existing vulnerability findings, detail, policy and provider pages were already
  present. Added `/vulnerabilities/audit` for the missing global history: polls,
  policy changes and provider consent without a finding reference, sequence
  ordering, search, finding links and explicit loading/error/retry/empty states.
  Backend event codes and results remain verbatim; no HTML is rendered from them.
- Service plan config sections show owned config names, artifacts and dependency
  steps. The existing expert view continues to list `create-config` and
  `remove-config` agent commands. Mock SFTP/FTP/Traefik plans now demonstrate
  config creation before service creation and cleanup after service removal;
  external SFTP config references do not become owned create/remove steps.
  JSON/YAML exports preserve config metadata. No executor or API changed.
- Added DE/EN UI text and updated guides 13, 15 and 16. Imports added in `web/`
  are relative; existing Svelte 5 and shadcn components are reused.
- Examined `integration` API routes and OpenAPI: replica key registration and
  certificate revocation exist and already have UI; data-key rotation and
  metastore membership mutation have no HTTP contract. No controls or invented
  endpoints for those conditional tasks were added.

Actual checks (14 logical CPUs detected with `os.cpu_count()`; Go commands use
`GOCACHE=/tmp/dbcm-cx-ui-k8s-cache` and `GOMAXPROCS=4`):

- `gofmt -l .`: exit 0, no output.
- `go vet ./...`: exit 0, no output.
- `go test -race -count=1 -p 4 ./...`: exit 1; 24 packages passed, 18 failed,
  5 had no tests. TCP and Unix test listeners are denied by the sandbox
  (`bind: operation not permitted`, including `httptest` panics). This is not a
  passing full-suite result. No backend files changed.
- `python3 scripts/check_docs.py`: `Checked 71 Markdown files and 69 requirements; 0 errors.`
- `python3 scripts/check_deploy.py`: `deploy checks passed (static only; no image was built)`.
- `cd web && npm run check`: 0 errors, 0 warnings.
- `cd web && npm test`: 18 files, 196 tests passed (11 new tests covering
  registration validation/contracts, global audit ordering/search and config
  artifact/dependency/export behavior).
- `cd web && npm run build`: exit 0; static adapter wrote
  `../internal/webui/assets`. Ran `touch internal/webui/assets/.gitkeep` afterward.

Frontend dependencies were initially absent (`svelte-kit: command not found`);
`npm ci --offline --ignore-scripts` installed 100 packages from the local cache
and reported 0 vulnerabilities. An initial frontend check found a test helper
using `string` instead of the service-type union; corrected before the passing
checks above. No dependency files changed.

Limits: no browser rendering, screenshot or real-manager UI integration evidence.
Mock config content/names are illustrative; the real manager supplies authoritative
plans. Kubernetes provisioning, connectivity tests, deployment/recovery and
production wiring remain absent. No release gate or Kubernetes timing/distribution
decision changes. Local implementation commits: `0f66e5f` (Kubernetes),
`93a34ff` (global audit), `78ec0e2` (Swarm configs). Nothing was pushed.

Next: rerun the complete Go race suite with local listeners permitted; render and
inspect both locales with synthetic data, then validate these pages against an
authorized fake-backed manager. Do not infer Kubernetes support from registration.

## Manager listener ACME/TLS (2026-10-24, fakes only)

Implemented the requested W06 manager-listener increment in `cx-acme`:

- `internal/managertls`: RFC 8555 client interface and adapter using the already
  required `golang.org/x/crypto/acme` (no new dependencies). HTTP-01 and
  TLS-ALPN-01 proofs, DNS allow-list, TLS 1.2+ listener, isolated/expiring
  challenges, staging CA default, explicit contact/domains/CA configuration.
  The lifecycle layer uses the lower-level client rather than `autocert.Manager`
  because autocert has no public Stop/Close for leadership-scoped renewal timers;
  rationale and alternatives are in the [ADR 0014 amendment](decisions/0014-manager-container-docker-access.md#amendment-2026-10-24-native-manager-https-fakes-only).
- `internal/manager/acme.go`: account keys, issued keypairs and active challenges
  AES-GCM sealed through the existing key provider/keyring, replicated in
  `manager-acme`. Followers read certificates/challenges; writes and cleanup are
  fenced to one leadership. Three-node in-memory Raft test covers ciphertext,
  collection/key binding, follower refusal and reuse after leader loss.
- `cmd/manager`: `manager.tls.acme`, optional static PEM TLS, verified HTTPS
  healthcheck, separate challenge-only HTTP listener. Only the leader starts a
  cancellable worker: immediate/hourly check, renewal within 30 days, five-minute
  failure retry. Handshakes do not contact the CA. Existing certificates survive
  failed renewal; first HTTPS fails until initial issuance succeeds.
- Unconfigured plain HTTP outside numeric loopback is refused before runtime
  startup. `manager.tls.allowPlainHttp` is the explicit proxy-network opt-in and
  excludes TLS settings. The Dockerfile prototype default now binds loopback;
  shipped compose/stack keep their existing loopback/proxy layout. Added
  [EN](guides/en/17-manager-tls.md)/[DE](guides/de/17-manager-tls.md) guides,
  configuration/security reference updates and installation notes.

Actual verification (Go commands used `GOCACHE=/tmp/dbcm-cx-acme-cache`,
`GOMAXPROCS=4` (final vet rerun: `1`), `GOPROXY=off`; no dependency
downloads). `os.cpu_count()` detected 14 logical CPUs; no VM resources were
allocated:

- `gofmt -l .`: exit 0, no output.
- `go vet ./...`: exit 0, no output.
- `go test -race -count=1 -p 4 ./...`: exit 1; **25 packages passed,
  18 failed, five had no tests**. Existing network-backed tests fail/panic on
  sandbox-denied TCP/Unix listeners (`bind: operation not permitted`), including
  the pre-existing manager health test. No whole-suite pass is claimed.
- Focused ACME/manager storage/listener tests with the race detector passed.
  Actual RFC 8555 requests run against a fake CA through
  `httptest.ResponseRecorder`/an in-memory HTTP transport. Both HTTP key proof
  and RFC 8737's critical digest are checked. Tests cover renewal, CA rejection
  preserving the existing certificate, persisted account reuse on a fresh
  worker, cancellation, SNI/host/path/method scope, ALPN isolation and expiry,
  plus a verified TLS handshake through `net.Pipe`. Two socket-backed fake-CA
  subtests were **skipped** on explicit sandbox listener denial.
- `python3 scripts/check_docs.py`: `Checked 73 Markdown files and 69 requirements; 0 errors.`
- `python3 scripts/check_deploy.py`: `deploy checks passed (static only; no image was built)`.
- No web code changed, so frontend checks/build were not run for this increment.

Limits: no public CA, real DNS, infrastructure, VM, container or browser was
contacted. Native manager TLS and public challenge routing have no deployment
or HA load-balancer evidence. All replicas need identical ACME settings and
available data keys; local follower lag may temporarily fail validation. No
DNS-01 wiring, wildcard/IP issuance, external account binding, revocation,
account-key rollover, cross-term order resumption or dynamic TLS config reload.
Ports 80/443, unprivileged local forwarding, CA trust (especially staging) and
healthcheck startup grace remain operator configuration. The earlier historical
"No ACME" statements above are superseded for the manager listener only;
database certificate issuance remains unwired. No R1 release gate is asserted.

Local implementation commits: `2d28eb3` (ACME core and sealed storage),
`a7791c8` (listener/config/healthcheck/container defaults). An initial commit
inside a combined shell command was denied on `index.lock`; retrying the same
commit as a standalone command worked. Documentation is a separate local
commit. No push was made. Next: rerun the full race suite and socket-backed fake
CA where local listeners are allowed. A real CA/deployment test requires
separately authorized work and is outside this fakes-only task.

## amd64 build and CI support (2026-10-24)

Branch `cx-amd64`; build configuration and fakes/unit tests only. No real
infrastructure, Docker daemon or registry was contacted. The native CI matrix
now uses `ubuntu-24.04` (amd64) and `ubuntu-24.04-arm` (arm64), checks the host
architecture, builds Go/web, runs vet/format/docs/deploy checks, Go race tests
and frontend tests, then builds both manager/agent and backup/restore job
images for the runner's native platform. Buildx writes temporary OCI archives
with SBOM/provenance and no login/push. Release calls that same workflow before
publication; both images are built for `linux/amd64,linux/arm64` on version-tag
pushes only. Only the image job has `packages: write`; other jobs retain their
specific read/release permissions. Existing SHA pins were reused, not refreshed
or independently verified. Tag builds use QEMU for foreign-platform steps.

`scripts/check_deploy.py` guards both workflows (native matrix, both images,
read-only checks, tag-only publication, validation dependency, SHA pins and
SBOM/provenance); 12 mutation regression tests are in
`scripts/test_check_deploy.py`. Both the PyYAML parse path and stdlib fallback
were exercised. These checks are static and do not replace an Actions run.
`deploy/README.md`, `docs/INSTALL.md` and `docs/TESTING.md` describe the artifact
contract and native amd64 P0 plan. An owner-provided amd64 host versus cloud VM
remains an open owner decision; no P0 gate is closed by these changes.

Actual local verification:

- `gofmt -l .`: exit 0, no output.
- `go vet ./...`: exit 0, no output.
- `go test -race -count=1 -p 4 ./...`: exit 1; 24 packages passed,
  18 failed, 5 had no tests. Existing fake servers cannot bind local TCP/Unix
  listeners in this sandbox (`bind: operation not permitted`, including
  `httptest` panics). Additionally `TestAbortCreateRetryingExecSQLThenDelete`
  timed out waiting for operation aborted. Its isolated race rerun with
  `GOMAXPROCS=1` passed (`internal/manager`, 1.351 s); no full-suite pass claimed.
- Go commands used writable `GOCACHE=/tmp/dbcm-cx-amd64-cache` and
  `GOMAXPROCS=4` (14 logical CPUs detected by `os.cpu_count()`).
- `python3 scripts/check_docs.py`: `Checked 71 Markdown files and 69 requirements; 0 errors.`
- `python3 scripts/check_deploy.py`: `deploy checks passed (static only; no image was built)`.
- `python3 scripts/test_check_deploy.py`: 12 tests, `OK`; also passed with
  `python3 -S` to exercise the no-PyYAML path. The deployment checker itself
  also passed with `-S`, explicitly reporting text-only YAML checks.
- `cd web && npm run check && npm test && npm run build`: exit 0;
  840 files, 0 errors/0 warnings; 15 test files/185 tests passed; adapter-static
  wrote `internal/webui/assets`. Restored `.gitkeep` with `touch` afterwards.
  Initial check failed because dependencies were absent; an empty temporary
  npm cache lacked packages (`ENOTCACHED`). `npm ci --offline` using the existing
  cache installed 100 packages successfully. npm reported pending `fsevents`
  script approval; build emitted only the existing NO_COLOR/FORCE_COLOR warning.
- `git diff --check`: exit 0.

No image build, workflow execution, native amd64 runtime or P0 result is
claimed. Commit creation was attempted but the sandbox denied
`.git/worktrees/cx-amd64/index.lock` in shared Git metadata outside the writable
worktree. No commit or push was made; changes remain in this worktree.
Next: commit the reviewed CI/checker and deployment/docs as small commits in a
session with Git metadata write access, run the native CI on GitHub, inspect
both image indexes and attestations on an explicitly triggered version tag,
and obtain the owner environment decision before any native amd64 P0 work.

## Galera operation plans (2026-10-24, cx-galera-ops, fakes only)

Implemented approval-gated single-node scale-out/in, rolling restart/maintenance
and same-series MariaDB patch upgrades in `internal/galera/operations.go`, using
the existing runner, orchestrate conversion and agent commands. Planning refuses
stale/unknown/degraded or inconsistent Primary evidence, maintenance hosts,
missing capacity, duplicate identities/slots and removal below three nodes.
Every stop checks the component live; stops await zero running tasks, preserve
volume identity, update specs at zero replicas and start explicitly. Each node
must rejoin Synced before the next stop. Scale changes converge survivor seed
addresses; removed volumes are retained. No bootstrap, quorum override, automatic
downgrade, host reboot or infrastructure contact was added.

`POST /api/v1/clusters/{id}/operation-plan` persists a reviewable plan, exact
runner definition digest and expert agent steps. Cluster `operate` is required
both for planning and existing `/operations/{id}/approve`; all commands wait for
approval, including referenced-resource allow-list steps. Concurrent plan requests
use the cluster document CAS. Resulting state and completion commit atomically;
takeover re-queries missing create results with their original agent step IDs.
Startup also finalizes fully successful journals left before the state commit.
OpenAPI, route/schema/authz contracts, ADR 0011 and DE/EN runbooks/limits updated.

Version scope: source and target require explicit immutable `x.y.z` images;
only increasing patch releases in the same MariaDB series/repository are
implemented. Major **and series** changes are refused with
`major_upgrade_requires_product_approval`; a curated cross-series upgrade path
remains unimplemented. Ordinary operation approval cannot override this. No UI
was changed and no frontend checks/build were required.

Actual verification (Go commands used writable temporary `GOCACHE` and
`GOMAXPROCS=4`, without changing production defaults):

- `gofmt -l .`: exit 0, no output.
- `go vet ./...`: exit 0, no output.
- `go test -race -count=1 -p 4 ./...`: exit 1; **24 packages passed, 18 failed,
  5 had no tests**. The final run's failures are denied sandbox TCP/Unix
  listeners (`bind: operation not permitted`, including `httptest` panics).
  It is not a passing full suite. An earlier full run also timed out in the
  existing `TestAbortCreateWithExecSQLInFlight`; that test passed in the final
  focused rerun. No unrelated production fix was made for that timeout.
- Focused race run across `internal/galera`, `internal/runner`,
  `internal/manager`, `internal/api`, selecting `TestOperationsSequence`,
  `TestOperationsRefuse*`, `TestUpgradeRefusals`, `TestGaleraOperations*`,
  `TestClusterOperation*`, route/schema contracts and the abort test: exit 0,
  all four packages passed (1.150 s / 21.346 s / 13.001 s / 1.339 s).
  This includes the actual agent executor with an in-memory Docker, all four
  operation kinds resuming after in-process Raft leader changes, digest mismatch,
  no-command-before-approval and completed-journal reconciliation. A new HA test
  initially encountered election churn with the shared 50 ms prototype test
  timeout; its own Raft timing was raised to 300 ms (production unchanged).
- `python3 scripts/check_docs.py`: `Checked 71 Markdown files and 69 requirements; 0 errors.`
- `python3 scripts/check_deploy.py`: `deploy checks passed (static only; no image was built)`.
- `git diff --check`: exit 0. `git add` failed creating the shared worktree
  `index.lock` (`Operation not permitted`); no commits or push were made.

Limits: all new evidence is from fakes and local files. No real MariaDB,
Swarm, image registry, upgrade/SST, proxy-drain timing or infrastructure was
contacted. Failed/aborted operations can leave partial changes and retained
volumes; abort is not rollback. These planners do not settle the product's
supported-version/channel matrix or satisfy the R1 lab gates.

Next action: commit the reviewed changes in small commits when shared Git
metadata is writable, rerun the complete race suite with local listeners
permitted, then obtain owned-lab evidence for these operation paths within the
existing W05/R1 priorities. Do not run real infrastructure from this work package.

## Review fixes (2026-10-25, cx-review-fixes, fakes only)

Eight review findings have regression tests and local fixes. Generic container
specs refuse credential-looking values in ordinary environment variables and
command arguments before a plan or stored service record is built. CLI-login AI
providers require explicit `manager.vuln.allowCLIProviders: true` (default false)
at configuration validation, registration, runtime selection and direct provider
opening; guide 15 and
ADR 0015 warn about manager process rights and the stock stack's Docker socket.
Concurrent registry attempts use separate random sealed-secret references, so a
losing attempt removes only its own credential. Vulnerability approval writes a
unique execution intent before the image build; the build job atomically claims
that ID and retries read the same job without a second build or push. A running
job left by a process crash remains visible as running and needs operator
reconciliation; this work does not claim automatic completion after that crash.

The agent can adopt a config created before its inventory write only when the
installation, operation, step, cluster, node and content digest labels match.
AI usage rejects negative or implausible counters, estimates missing counters
at one token per byte with a per-part cap, and fails closed on budget-store
errors. Every structured prompt string needing redaction is rejected; free-text
fields are redacted. Key rotation refuses to commit if a previously configured
recovery recipient is missing or invalid, and checks the new envelope's key and
recipient metadata before the keyring CAS. Only the externally held private
recovery key can verify decryption; a fake-key regression test does so.

Actual verification on this worktree (Go used a writable `GOCACHE` under
`/private/tmp`): the 13 focused regression/configuration tests passed under
`go test -race -count=1 -p 4` across eight packages. `go vet ./...`
passed. `gofmt -l .` passed with no output after formatting two container files.
`python3 scripts/check_docs.py` reported 73 Markdown files and 69
requirements, 0 errors. `python3 scripts/check_deploy.py` passed its static
checks; no image was built. The first formatting check listed two container
files; they were formatted and the final check is clean. The full
`go test -race -count=1 -p 4 ./...` **failed on three runs, including the final tree**: 18 packages failed on sandbox
denial of TCP/Unix listeners, including existing `httptest` tests; 25 packages
passed and five had no tests. This is not a passing full suite.

No Swarm, Docker daemon, registry, AI provider or other infrastructure was
contacted. W05/R1 and later release gates remain open. Next action: repeat the
full race suite where local listeners work, then review the execution-intent
reconciliation and recovery-path behavior before any infrastructure trial.

## X09 Docker Engine update plans (2026-10-25, fakes and mock only)

W07/X09 now has a read-only per-host planner in `internal/manager/engine_updates.go`.
The planner reads Swarm's recorded engine version, checks an injected
`EngineVersionSource` for the installed and available exact releases, rejects
inventory/source disagreement, and uses the embedded Docker compatibility
matrix. Export is restricted to the exact lab-evidenced recommended release;
unknown/untested and cross-major targets are blocked. It requires a fresh
active/ready host observation, a manager majority outside a manager target,
no other host in maintenance in that Swarm and the existing Galera maintenance
preview. The host must enter guided maintenance and reach `ready` before a
runbook can be exported. Every Swarm manager is treated as potentially pinned
until exact manager placement is available.

`GET /hosts/{id}/engine-update-plan` and
`POST /hosts/{id}/engine-update-runbook` have OpenAPI schemas, route/schema and
permission/audit tests. The separate `engine_update` resource defaults to the
administrator preset only. Runbook export checks a freshly recomputed digest
and requires explicit manager-host confirmation. The downloadable shell script
prints operator instructions; no manager/agent Docker upgrade, drain, restart
or package execution path exists. The DE/EN page `/engine-updates`, development
mock, UI guard/client tests, [ADR 0019](decisions/0019-docker-engine-update-plans.md)
and [EN](guides/en/18-docker-engine-updates.md)/[DE](guides/de/18-docker-engine-updates.md)
guides are included; Pages links were updated.

**Actual verification:** `gofmt -l .` returned no output (exit 0), `go vet
./...` returned no output (exit 0), `python3 scripts/check_docs.py` reported
76 Markdown files / 69 requirements / 0 errors, and
`python3 scripts/check_deploy.py` reported `deploy checks passed (static only;
no image was built)`. Focused `go test -race -count=1 -p 4` for the new planner,
API route/schema and compatibility checks passed in `internal/manager`,
`internal/api` and `internal/manager/swarm`. The required full race suite was
executed on the final Go tree and **failed**: 25 packages passed, 18 failed,
four have no tests. The sandbox denied existing TCP/Unix listener binds,
including `httptest` (`bind: operation not permitted`); this is not a passing
full suite. In `web/`, `npm run check` found 0 errors and 0 warnings;
`npm test` passed 199 tests in 19 files; `npm run build` succeeded and
`internal/webui/assets/.gitkeep` was touched afterwards. The first web check
could not start because `node_modules` was absent; `npm ci --offline` installed
cached dependencies, then the complete web sequence passed. `git diff --check`
passed. No real infrastructure, Docker daemon, package source or browser
session was contacted.

**Limits and next action:** The shipping manager deliberately has no
`EngineVersionSource`, because supported package methods are an open owner
decision. It returns blocked plans and cannot export a real runbook. The
compatibility seed has only one exact lab-evidenced release and no package
rollback evidence. The UI has mock and unit evidence only. Decide supported
installation methods and update/restart boundaries, add a read-only version
source and a reliable manager-placement signal, then rerun the full race suite
where local listeners are allowed before owned-lab validation. W05/R1 gates
remain unchanged; no Swarm-trial readiness is claimed.

## Manager HA operations (2026-10-25, fakes only)

The scoped R1 HA operations increment is implemented in the manager, metastore
TLS configuration and a separate [`deploy/stack-ha.yaml`](../deploy/stack-ha.yaml).
`manager init -peers` now emits peer API forwarding addresses and an mTLS-only
listener on port 7447. Followers forward API calls once to the current Raft
leader, including the authenticated `POST /operations/{id}/approve` route;
uncertain writes return 503 and are not retried. The leader completes a Raft
barrier before a mutating HTTP request, then rechecks its term. A test with
three in-process metastore nodes approved two guided-recovery records through
followers across a leader change. Another test isolated a leader before its
lease settled and confirmed the write barrier refused the request.

Peer certificates can now renew before expiry without restarting: the HA
configuration mounts a sealed peer CA and passphrase as separate online
secrets and keeps each replica's certificate/key in one atomically replaced
local PEM bundle. A fake-clock test crossed the original certificate expiry
and verified the same TLS certificate callback returned and verified the new
identity. This changes the earlier offline-CA assumption; [ADR 0013](decisions/0013-replica-keys-peer-tls-and-revocation.md)
records the risk and alternatives. The leader compacts revocation entries
only after their recorded certificate expiry, advancing a durable deny-list
revision in the same transaction. A three-node in-process test verified the
shorter list and revision after leader change. Legacy entries without a known
expiry remain listed.

The HA stack has three distinct pinned single-replica services, configs and
local volumes; the static deployment checker guards these properties and the
socket restrictions. It has **not** run on Swarm. No Docker, external service,
agent, database or VM was contacted in this increment. No real mTLS HTTP
forwarding handshake or certificate renewal in a running multi-host manager
was executed; the new forwarding test injects an in-process HTTP transport.
The actual approval route, session and authorization stack were exercised in
that test. Already-open Raft streams are not reauthenticated immediately on
certificate renewal or revocation. The default runtime still does not enable
membership-changing endpoints, and a single-instance volume cannot be
converted to this three-member layout by editing its config.

Actual checks on this worktree: `gofmt -l .` produced no output (exit 0),
`go vet ./...` produced no output (exit 0), and the focused race tests for
renewal, forwarding, compaction and an isolated leader passed (three repeats).
`python3 scripts/check_docs.py` reported 73 Markdown files, 69 requirements,
0 errors; `python3 scripts/check_deploy.py` reported `deploy checks passed
(static only; no image was built)`; 13 deployment-checker unit tests passed.
The full `go test -race -count=1 -p 4 ./...` exited 1: 25 packages passed,
4 had no tests and 19 failed because this sandbox denies local TCP/Unix
listeners (`bind: operation not permitted`), including pre-existing test
harnesses. No non-listener failure was seen in the captured output. A web
check was attempted for documentation/Pages consistency, but all three
commands exited 127: `npm run check` (`svelte-kit: command not found`),
`npm test` (`vitest: command not found`) and `npm run build`
(`vite: command not found`). `web/node_modules` is absent;
`internal/webui/assets/.gitkeep` was touched. These
results do not replace the full suite or a Swarm run in an environment that
permits local listeners and has frontend dependencies installed.

## W06 backup gaps: copies, targets, scheduled verification, metastore backup (2026-10-26, fakes only)

Branch `w06-backups`. [ADR 0021](decisions/0021-backup-targets-copies-and-metastore-backup.md), guide [21](guides/en/21-disaster-recovery.md) (EN/DE).

Implemented, verified only with fakes (in-memory backends, `httptest` S3, in-process SFTP server, one in-memory Raft replica, fake agents):

- **Signed documents and encrypted targets:** `backup.Sign` (HMAC-SHA256, HKDF per purpose) and `backup.EncryptedBackend` (chunked AES-GCM with keyring data key, name and final flag bound). Backend configs accept `type: local` and an `encryption` section. The shared backend test suite passes through the wrapper over local, S3 and SFTP; tamper, truncation, swap, wrong key and key rotation are tested. Retention works through the wrapper.
- **Copies and restore proposal:** `dbbackup.CopyBackup`/`VerifyTransfer`, `POST /clusters/{id}/backup-copies`, `GET /backup-copies`, `POST /backup-copies/{id}/restore-proposal` (restore permission, audited). The proposal is read-only and digest-bound (`approvalRequired` true, `autoPromotion` false). Retention of a source set deletes its copies. Failed or interrupted copies notify (`backup.copy_failed`).
- **Scheduled restore verification:** policy field `verify`; isolated inspection run as the system subject with an approval recorded for the policy author (needs restore permission to enable); failures notify (`backup.restore_verification_failed`).
- **Metastore backup:** `POST/GET /settings/metastore-backups`, scheduled via `manager.backup.metastoreBackupHours`, sealed for the recovery key's public half, signed record, retention; offline `manager metastore-import` (empty store only, keyring first, data keys re-wrapped). Config: `manager.backup.targets`, `metastoreTarget`, `metastoreBackupHours`, `metastoreBackupKeep`.
- OpenAPI, route-contract and schema tests, authorization tests (viewer/operator/administrator, audit), EN/DE guides.

Limits: nothing ran on VMs or against real S3/SFTP. Restoring from a copy through the API is not wired (proposal only). Transfer records verify only with the keyring of the writing installation. Scheduled verification is instance-level, compares no tables and needs `verify.host` (disk space not observed). The metastore-import runbook was never run on a real manager; imported state can lag reality. No UI for the new endpoints. Copy targets/keys live in config files, not Swarm secrets.

Checks on this branch: `gofmt -l .` (no output), `go vet ./...` (no output), `go test -race -count=1 -p 4 ./...` (45 packages ok, no failures), `python3 scripts/check_docs.py`, `python3 scripts/check_deploy.py` (passed).

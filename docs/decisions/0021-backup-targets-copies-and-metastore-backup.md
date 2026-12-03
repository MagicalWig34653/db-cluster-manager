# ADR 0021: Backup copies, encrypted targets, scheduled verification and metastore backup

Status: **Proposal implemented with fakes**, 2026-10-26. Extends
[ADR 0007](0007-backup-transports.md) and [ADR 0009](0009-cluster-backup-method.md).
Nothing here ran against a real S3 service, SFTP server, Swarm or MariaDB.

## Confirmed requirements

[KONZEPT.md](../KONZEPT.md) requires backups to local, S3-compatible and SFTP
targets with client-side encryption, retention, verified restores, copies
between clusters and Swarms **without** automatic promotion, and a backup of
the manager's own metadata with a documented recovery path. The rules in
[AGENTS.md](../../AGENTS.md) stay: no hidden promotion of a cross-cluster copy,
full-cluster recovery needs explicit approval.

## Decisions (proposed)

1. **Signed documents.** `backup.Sign`/`Signed.Verify`: HMAC-SHA256 over format,
   purpose, key ID and payload. The MAC key is HKDF-derived from a manager data
   key (the keyring), per purpose, so a transfer record never verifies as a
   metastore record. Alternative considered: Ed25519 signatures with a manager
   signing key. Rejected for now: a second long-lived key to distribute and
   rotate; the HMAC is verifiable by every replica that holds the data key,
   which is also the limit (only keyring holders can verify; documented).
2. **Client-side target encryption.** `backup.EncryptedBackend` wraps any
   `Backend`: 64 KiB AES-256-GCM chunks, per-object salt, key HKDF-derived from
   a keyring data key, key ID in the header (rotation keeps old objects
   readable), name, chunk counter and a final flag in the AAD (swap, reorder,
   truncation and extension fail). Configured in the backend config
   (`encryption`: key ID, base64 key, previous keys). Cluster data streams are
   already sealed for the recovery key; this layer protects manifests, status
   files, transfer and metastore records and gives non-stream objects the same
   confidentiality. Alternative: encrypt only in the manager. Rejected: jobs
   write to the target themselves. Limit: the key sits in the backend config
   secret, as the S3/SFTP credentials do.
3. **Copies.** `dbbackup.CopyBackup` streams stream, manifest and a signed
   transfer record from one `Backend` to another, checks ciphertext digest and
   size against the manifest while copying (a mismatch deletes the copy), writes
   the manifest and then the record last. `VerifyTransfer` checks signature,
   manifest digest and fields, and (deep) the stored object. Retention of the
   source set deletes its copies (record first). The copy is data only.
4. **No automatic promotion.** A restore from a copy starts with
   `ProposeTransferRestore`: deep verification, a digest-bound
   `RestoreProposal` for a NEW cluster (`approval_required=true`,
   `auto_promotion=false`). `Approve` requires the exact digest and a named
   approver; `TransferRestoreRequest` refuses without it and
   `ClusterRestorePlan` still refuses the source identity and still requires
   the approval on every destructive step. Nothing schedules a restore from a
   copy.
5. **Scheduled restore verification.** A policy field `verify` makes the
   leader run the existing isolated inspection restore on a schedule. Enabling
   it needs the *restore* permission and is recorded as the approval of the
   scheduled isolated inspections (never a full restore). Failure, abort,
   overdue or not-started runs record an event and notify
   (`backup.restore_verification_failed`). Alternative: approve each run.
   Rejected: a verification nobody approves at 04:00 never runs.
6. **Metastore backup.** The leader exports the documents that describe the
   installation (not sessions, operations, approvals, events) and seals the
   export for the public half of the backup recovery key with the stream
   format; a signed record is written last. The running manager cannot read
   its own backups. `manager metastore-import` restores offline into an empty
   data directory with the recovery key from a file; the keyring is written
   first and its data keys are re-wrapped for the importing replica. Other
   replicas are re-added through membership. Alternative: Raft snapshot files.
   Rejected as the only mechanism: they are not encrypted for an external
   key and carry sessions and operations.

## Addendum 2026-10-31: restore of a copy into an inspection instance

Context: item 4 only produced a proposal for a new cluster. A copy can now also
be restored into an isolated inspection instance (the same path as any
inspection restore), to prove that the second target is readable.

Decision:

1. `settings.backup.targetSecrets` maps a target name to the Swarm secret with
   that target's backend configuration (checked against `manager.backup.targets`
   at start-up). Without an entry the restore of that copy is refused
   (`settings_incomplete`); the primary `backendSecret` is never substituted.
2. `InspectionInput.copy` names a succeeded, not deleted copy of the request's
   cluster. At the start the manager runs `VerifyTransfer` with `deep` on the
   target (HMAC, manifest digest and fields, stored object digest) and needs the
   restore permission on the source cluster. `backup` and `pointInTime` must be
   empty: the binary log archive is not copied, so PITR for copies is refused.
3. The operation record has a `backend` field (the target name). The routing
   checker reads job status and the restore-verified report input from that
   target; an unknown name is unmet and never falls back to the primary backend.
   The dead-job check of the result gates works unchanged.
4. The job mounts the target secret; the secret is part of the approved
   definition, so the digest binds object and secret. The result is an isolated
   instance that expires; nothing is promoted, routed or started in place.
   Item 4 above (proposal for a NEW cluster) stays the only path to a cluster.

Alternatives: reading the copy through the primary secret (rejected: the secret
points at a different storage); mounting several secrets in one job (rejected:
the job helper takes one backend configuration); copying the object back to the
primary backend first (rejected: writes to the primary storage and hides which
bytes were verified).

Evidence: Go tests with fakes and in-memory backends only; no VM, no real
second target.

## Addendum 2026-12-03: restore of a copy into a new cluster

Context: item 4 ended at the proposal; nothing executed it. `ClusterRestorePlan`
(create plan with the restore job before the first node start) existed in
`internal/dbbackup` but the manager never called it.

Decision:

1. `POST /backup-copies/{id}/restore` takes the proposal digest and a complete
   `CreateClusterRequest`. The manager recomputes the proposal for the
   request's Swarm and name and runs `RestoreProposal.Approve`: a digest that
   does not match (other name, other Swarm, changed copy) is refused with 409.
   The proposal approval is not the operation approval.
2. Permissions: restore on the copy's source cluster (route) and create in the
   target Swarm. The new cluster gets a new ID; name, network and secrets are
   checked like a create (an existing name or another cluster's network is
   refused).
3. The target's Swarm secret from `settings.backup.targetSecrets` is required
   (409 `settings_incomplete` otherwise, never the primary backend secret). The
   start runs `VerifyTransfer` on the target; the restore job reads the copy
   through that secret, and the operation's `backend` is the target name, so
   the restore gate reads the job status from the copy's target (as in the
   inspection addendum).
4. The operation is `dbbackup/restore-cluster` with `requireApproval`: nothing
   runs on a host until a person approves the digest of the full definition
   (object, secrets, expected source and new cluster ID). After the approval
   the restore job runs before the first node starts; then the normal create
   steps follow and the service IDs are recorded as for a create.
5. The source cluster and the primary backend are not touched. Nothing is
   promoted or routed; the new cluster is a separate cluster.

Alternatives: one approval for proposal and operation (rejected: the proposal
digest covers the copy, not the hosts, secrets and steps that will run); start
the nodes and restore into a running cluster (rejected: Galera would need an
SST from a restored node, the plan restores before the first start instead);
reuse the inspection path (rejected: it creates an expiring isolated instance,
not a cluster).

Evidence: `TestRestoreCopyIntoNewCluster` (manager, fake agents and Swarm,
in-memory backends) and `TestRestoreCopyIntoNewClusterRoute` (API). UI view
`/backups/copy-restore` (2026-12-03): browser E2E `web/e2e/copy-restore.spec.ts`
against the development mock server. No VM run. The copy to an SFTP target ran against a real OpenSSH server in lab
E20 (see STATUS).

## Consequences and limits

- Evidence: fakes, `httptest` S3, an in-process SFTP server, in-memory Raft.
  No VM run. Tracked in [STATUS.md](../STATUS.md).
- Transfer verification needs the keyring of the installation that wrote the
  record; another installation cannot verify it. A cross-installation trust
  anchor is a future decision.
- The export includes sealed secrets; it is as sensitive as the store. The
  recovery key must be kept outside the manager.
- Imported state can lag reality (hosts, services, clusters changed since the
  backup). The import brings the manager up in the state of the backup; the
  runbook requires reconciling against live Swarm state before any operation.

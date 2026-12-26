# ADR 0033: Proof of origin for backups

Status: accepted for implementation (2026-12-25); implemented and tested with fakes and in-memory targets only, no VM or Swarm run.

## Context

Backup streams and metadata exports are encrypted for the public half of the recovery key. Encryption protects confidentiality but does not show that this installation wrote an object, so a separate proof is needed. Separately, the metadata import could not read an export from a client-side encrypted target.

## Decision

1. An **origin key** is derived one-way (HKDF-SHA256, label `dbcm-backup-origin-v1`) from the recovery key: `dbcmok1:<public key id>:<base64url>`. It cannot decrypt a backup.
2. Writers (manager and backup jobs) get it as `origin_key` in the backend configuration. `manager backup-origin-key -recovery-key-file F` prints it. It must match `settings.backup.recipientKey`; otherwise no backup is written.
3. Database backups and binary log archives carry an HMAC over the manifest. The metadata export is a signed document inside the encrypted stream.
4. Restores, copies, archive extension and `metastore-import` verify the origin and refuse an object without it. Restores and the import derive the key from the recovery key, so nothing new has to be kept for recovery.
5. Restore checks every chunk against the authenticated manifest before the plaintext is used.
6. A metadata backup counts as verified only if the stored object's size and SHA-256 match its signed record.
7. `metastore-import -backend-config F` reads an export from an encrypted target. The object's file name is part of the encryption and must be kept.

## Alternatives considered

- Require client-side target encryption: protects only targets whose key the writer of an object does not have, and a restore from an unencrypted target stays unprotected. Rejected as the only measure.
- Sign with the data keyring: the keyring is part of the export, so an import could not verify anything independently. Rejected.
- A separate signing key pair: stronger separation (restores would need the public half only), but one more value to keep outside the installation for recovery. Not chosen.

## Consequences and limits

- Backups written before this change carry no proof and are refused. There is no override. Whether one is wanted is an open owner decision.
- After an upgrade, backups fail until `origin_key` is in the manager's backend configuration and in the backend secrets of the backup jobs.
- Anyone who can read a backend configuration or secret holds the origin key and can create accepted backups; protect them like the target credentials.
- The proof covers who wrote a backup, not how recent it is. Job status reports and retention are outside its scope.

## Evidence

`go test -race ./...`: tests in `internal/dbbackup/origin_test.go`, `internal/dbbackup/encrypted_target_test.go`, `internal/manager/origin_test.go`, `cmd/manager/metaimport_origin_test.go`, `cmd/manager/originkey_test.go`.

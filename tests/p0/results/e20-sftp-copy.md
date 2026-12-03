# E20 part b: backup copy to a real OpenSSH SFTP server

Run: 2026-12-03, `tests/p0/e20-sftp-copy.sh`, raw log [`e20-sftp-copy.log`](e20-sftp-copy.log). One fresh Lima VM (`bin/lab apply -vms 1 -cpus 1 -ram 2 -disk 10 -templates debian-13`, arm64 `vz`), Debian 13 with OpenSSH 10.0p2; removed with `bin/lab cleanup --apply` by the exit trap, the unrelated `colima:default`, `lima:thermoctl-e2e-basestation` and `lima:thermoctl-test-vm` untouched. Host load 19 (1 minute) at the start.

Setup by the script (lab-own, not tracked): a key-only user `dbcme20` with a throw-away ed25519 key and the directory `/home/dbcme20/copies` (mode 0700). The test connects through the VM's forwarded SSH port on `127.0.0.1` and pins the VM's ECDSA host key fingerprint, so a connection to any other server would fail.

## What ran

`go test ./internal/dbbackup/ -run TestCopyBackupToSFTPTarget -count=1 -v` with `DBCM_LAB_SFTP_*` set; both subtests passed (`in-process` 0.83 s, `openssh` 0.68 s). Per target:

1. A real physical backup stream (from the job helper's test fixture) is copied by `CopyBackup` to `EncryptedBackend{Inner: SFTPBackend}`, as `BackendConfig.Open` builds an encrypted SFTP copy target (`posix-rename` publication).
2. `VerifyTransfer` with deep verification passes (HMAC, manifest digest, object digest); the stream read back through SFTP is byte-identical to the source.
3. A second copy is idempotent (same `CopiedAt`).
4. `ProposeTransferRestore` gives an approval-required proposal for a new cluster with the source cluster ID.
5. A flipped byte written through the SFTP server is refused by the deep verification.
6. The objects are deleted; the directory listing after the test is empty.

The VM's journal shows one accepted public-key login of `dbcme20` (the test's single connection; Debian 13 does not log the sftp subsystem request at the default level). The first run of the script counted 0 logins because it read only the `ssh` unit; Debian 13 logs logins from the per-connection `sshd-session`. The script was corrected and rerun; the test result was the same in both runs.

## Not covered

- The copy through the manager (`POST /clusters/{id}/backup-copies` with an SFTP target in `manager.backup.targets`) and the restore job reading the copy from SFTP inside the Swarm: the test drives the library from the host.
- Password login, a host key change, a full disk and an interrupted upload against OpenSSH (covered against the in-process server only).

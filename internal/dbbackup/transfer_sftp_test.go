// SPDX-License-Identifier: AGPL-3.0-only

package dbbackup

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/backup"
	"github.com/MagicalWig34653/db-cluster-manager/internal/backup/sftptest"
)

// sftpCopyTargets returns the SFTP servers a copy is tested against: always
// the in-process server, and a real OpenSSH server when the lab sets
// DBCM_LAB_SFTP_ADDR (tests/p0/e20-sftp-copy.sh; also _USER, _KEY (private
// key file), _FP (host key SHA256 fingerprint) and _DIR).
func sftpCopyTargets(t *testing.T) map[string]backup.SFTPConfig {
	s := sftptest.Start(t)
	out := map[string]backup.SFTPConfig{"in-process": {Addr: s.Addr, User: sftptest.User, Password: s.Password,
		Dir: filepath.Join(s.Root, "copies"), HostKeyFingerprint: s.Fingerprint, DialTimeout: 5 * time.Second}}
	if addr := os.Getenv("DBCM_LAB_SFTP_ADDR"); addr != "" {
		key, err := os.ReadFile(os.Getenv("DBCM_LAB_SFTP_KEY"))
		if err != nil {
			t.Fatal(err)
		}
		out["openssh"] = backup.SFTPConfig{Addr: addr, User: os.Getenv("DBCM_LAB_SFTP_USER"), PrivateKeyPEM: key,
			Dir: os.Getenv("DBCM_LAB_SFTP_DIR"), HostKeyFingerprint: os.Getenv("DBCM_LAB_SFTP_FP"), DialTimeout: 10 * time.Second}
	}
	return out
}

// TestCopyBackupToSFTPTarget: a copy to an SFTP target (encrypted at rest,
// as BackendConfig.Open builds a copy target) is byte-identical, verifies
// deeply, is idempotent, gives a restore proposal for a new cluster, and a
// flipped byte written through SFTP is detected (STATUS: "copy to SFTP"
// was never run).
func TestCopyBackupToSFTPTarget(t *testing.T) {
	ctx := context.Background()
	src, _, _ := runPhysicalBackup(t, xferKey)
	for name, cfg := range sftpCopyTargets(t) {
		t.Run(name, func(t *testing.T) {
			keys := transferKeys(t)
			raw, err := backup.NewSFTPBackend(cfg)
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = raw.Close() })
			dst := &backup.EncryptedBackend{Inner: raw, Keys: keys}
			// A target used before by another run (the lab server keeps its
			// directory) must not hold this object.
			for _, n := range []string{xferObject, ManifestName(xferObject), TransferName(xferObject)} {
				_ = dst.Delete(ctx, n)
			}
			rec, err := CopyBackup(ctx, src, dst, copyReq(keys))
			if err != nil {
				t.Fatal(err)
			}
			got, m, err := VerifyTransfer(ctx, dst, xferObject, keys, true)
			if err != nil || got.ManifestSHA256 != rec.ManifestSHA256 || m.ClusterID != testCluster {
				t.Fatalf("verify: %v %+v", err, got)
			}
			a, _ := readAllBackend(t, src, xferObject)
			b, err := readAllBackend(t, dst, xferObject)
			if err != nil || !bytes.Equal(a, b) {
				t.Fatalf("copied stream differs (%v)", err)
			}
			again, err := CopyBackup(ctx, src, dst, copyReq(keys))
			if err != nil || again.CopiedAt != rec.CopiedAt {
				t.Fatalf("second copy: %v %+v", err, again)
			}
			p, err := ProposeTransferRestore(ctx, dst, keys, xferOrigin(), xferObject, "swarm-b", "restored")
			if err != nil || !p.ApprovalRequired || p.SourceClusterID != testCluster {
				t.Fatalf("proposal: %v %+v", err, p)
			}
			// Tamper through the SFTP server itself: the deep verify refuses.
			flipped := append([]byte(nil), b...)
			flipped[len(flipped)/2] ^= 1
			if err := dst.Put(ctx, xferObject, bytes.NewReader(flipped)); err != nil {
				t.Fatal(err)
			}
			if _, _, err := VerifyTransfer(ctx, dst, xferObject, keys, true); err == nil {
				t.Fatal("tampered copy verified")
			}
			for _, n := range []string{xferObject, ManifestName(xferObject), TransferName(xferObject)} {
				if err := dst.Delete(ctx, n); err != nil {
					t.Errorf("delete %s: %v", n, err)
				}
			}
		})
	}
}

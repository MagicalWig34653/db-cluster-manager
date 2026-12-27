// SPDX-License-Identifier: AGPL-3.0-only

package manager

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/api"
	"github.com/MagicalWig34653/db-cluster-manager/internal/backup"
	"github.com/MagicalWig34653/db-cluster-manager/internal/dbbackup"
)

// "verified" speaks about the content of the stored export, not its size.
func TestMetastoreBackupVerifiedChecksContent(t *testing.T) {
	env, _, _, _ := metaEnv(t)
	ctx := context.Background()
	mb, err := env.b.CreateMetastoreBackup(ctx, adminSubject)
	if err != nil {
		t.Fatal(err)
	}
	obj, err := readBackend(env.be, mb.Name)
	if err != nil {
		t.Fatal(err)
	}
	obj[len(obj)-1] ^= 1
	if err := env.be.Put(ctx, mb.Name, bytes.NewReader(obj)); err != nil {
		t.Fatal(err)
	}
	list, err := env.b.MetastoreBackups(ctx)
	if err != nil || len(list) != 1 {
		t.Fatalf("list %v %+v", err, list)
	}
	if list[0].Verified {
		t.Fatal("changed content of the same size is reported as verified")
	}
}

// Export on an encrypted target, then import of the stored file.
func TestMetastoreBackupOnEncryptedTargetImports(t *testing.T) {
	env, recovery, _, _ := metaEnv(t)
	ctx := context.Background()
	dir := t.TempDir()
	cfg, err := dbbackup.ParseBackendConfig([]byte(`{"type":"dir","dir":"` + dir + `","encryption":{"key_id":"t1","key":"AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA="}}`))
	if err != nil {
		t.Fatal(err)
	}
	be, err := cfg.Open()
	if err != nil {
		t.Fatal(err)
	}
	env.b.Backend = be
	mb, err := env.b.CreateMetastoreBackup(ctx, adminSubject)
	if err != nil {
		t.Fatal(err)
	}
	if list, err := env.b.MetastoreBackups(ctx); err != nil || len(list) != 1 || !list[0].Verified {
		t.Fatalf("list on the encrypted target %v %+v", err, list)
	}
	stored, err := os.ReadFile(filepath.Join(dir, mb.Name))
	if err != nil {
		t.Fatal(err)
	}
	plain, err := cfg.DecryptObject(ctx, mb.Name, stored)
	if err != nil {
		t.Fatal(err)
	}
	exp, err := OpenMetaExport(plain, recovery)
	if err != nil {
		t.Fatal(err)
	}
	fresh := newCluster(t, 1, nil).leader()
	replica, _ := backup.GenerateRecoveryKey()
	pub, _ := replica.StreamPublicKey()
	if _, err := ImportMetastore(fresh.Store(), exp, recovery, "new", pub, env.clock.Now()); err != nil {
		t.Fatal(err)
	}
}

// A manifest that this installation did not write is neither restored nor
// copied (a copy would give it a signed transfer record).
func TestPlantedDatabaseBackupIsRefusedByRestorePlanAndCopy(t *testing.T) {
	env, dr, _ := copyEnv(t)
	ctx := context.Background()
	obj := env.completedBackupWithData(t, "b1", env.clock.Now().Add(-time.Hour))
	raw, err := readBackend(env.be, dbbackup.ManifestName(obj))
	if err != nil {
		t.Fatal(err)
	}
	m, err := dbbackup.DecodeManifest(raw)
	if err != nil {
		t.Fatal(err)
	}
	m.Origin = ""
	planted, _ := json.Marshal(m)
	if err := env.be.Put(ctx, dbbackup.ManifestName(obj), bytes.NewReader(planted)); err != nil {
		t.Fatal(err)
	}
	if _, err := env.b.StartInspection(ctx, adminSubject, api.InspectionInput{Cluster: "clu-1", Host: "h4"}); !errors.Is(err, api.ErrConflict) || !errors.Is(err, backup.ErrNoOrigin) {
		t.Fatalf("inspection of a planted backup: %v", err)
	}
	cp, err := env.b.StartBackupCopy(ctx, adminSubject, "clu-1", api.BackupCopyInput{Backup: "b1", Target: "dr"})
	if err != nil {
		t.Fatal(err)
	}
	waitCopy(t, env, cp.ID, CopyFailed)
	if objs, _ := dr.List(ctx, ""); len(objs) != 0 {
		t.Fatalf("target holds %+v", objs)
	}
}

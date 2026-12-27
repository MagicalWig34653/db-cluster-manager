// SPDX-License-Identifier: AGPL-3.0-only

package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/backup"
	"github.com/MagicalWig34653/db-cluster-manager/internal/dbbackup"
	"github.com/MagicalWig34653/db-cluster-manager/internal/manager"
)

func importFiles(t *testing.T, recovery backup.RecoveryKey) (work, cfgPath, keyPath, dataDir string) {
	t.Helper()
	work, dataDir = t.TempDir(), t.TempDir()
	keyPath = filepath.Join(work, "recovery.key")
	addr := freeAddr(t)
	cfg, _ := json.Marshal(map[string]any{"manager": map[string]any{"dataDir": dataDir, "bind": addr, "advertise": addr, "keyring": true}})
	cfgPath = filepath.Join(work, "manager.json")
	for p, content := range map[string][]byte{cfgPath: cfg, keyPath: []byte(recovery.String())} {
		if err := os.WriteFile(p, content, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return work, cfgPath, keyPath, dataDir
}

// An export that anybody can build from the public recovery key must not
// become a manager.
func TestMetastoreImportRefusesPlantedExport(t *testing.T) {
	recovery, err := backup.GenerateRecoveryKey()
	if err != nil {
		t.Fatal(err)
	}
	pub, _ := recovery.StreamPublicKey()
	planted := manager.MetaExport{Format: manager.MetaExportFormat, Created: time.Now().UTC(), Installation: "lab",
		Docs: []manager.MetaDoc{{Collection: "notes", Key: "n1", Value: json.RawMessage(`{"text":"planted"}`)}}}
	doc, _ := json.Marshal(planted)
	// The attacker's best: the right format, signed with a key of their own.
	other, _ := backup.GenerateRecoveryKey()
	otherOrigin, _ := other.OriginKey()
	forged, _ := backup.Sign(otherOrigin, "metastore-export", doc)
	forgedDoc, _ := backup.EncodeSigned(forged)
	var sealed []byte
	for _, plain := range [][]byte{doc, forgedDoc} {
		var buf bytes.Buffer
		w, err := backup.NewSealWriter(&buf, backup.StreamMeta{Kind: "manager-metastore", BackupID: "metastore-lab-planted.dbcms", ClusterID: "lab", Created: planted.Created}, pub)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = w.Write(plain)
		if err := w.Close(); err != nil {
			t.Fatal(err)
		}
		sealed = buf.Bytes()
		_, err = manager.OpenMetaExport(sealed, recovery)
		if !errors.Is(err, backup.ErrOrigin) {
			t.Fatalf("foreign export: %v", err)
		}
		// The unsigned export has the form written before the update.
		if unsigned := bytes.Equal(plain, doc); errors.Is(err, backup.ErrNoOrigin) != unsigned {
			t.Fatalf("unsigned=%v: %v", unsigned, err)
		}
	}
	work, cfgPath, keyPath, dataDir := importFiles(t, recovery)
	// A backup from before the update is not blamed on the recovery key.
	old := filepath.Join(work, "old.dbcms")
	var oldSealed bytes.Buffer
	ow, err := backup.NewSealWriter(&oldSealed, backup.StreamMeta{Kind: "manager-metastore", BackupID: "old.dbcms", ClusterID: "lab", Created: planted.Created}, pub)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = ow.Write(doc)
	if err := ow.Close(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(old, oldSealed.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	var oldOut, oldErr bytes.Buffer
	err = runMetastoreImport([]string{"-config", cfgPath, "-in", old, "-recovery-key-file", keyPath}, &oldOut, &oldErr)
	if !errors.Is(err, backup.ErrNoOrigin) || strings.Contains(err.Error(), "with this recovery key") {
		t.Fatalf("export from before the update: %v", err)
	}
	obj := filepath.Join(work, "metastore-lab-planted.dbcms")
	if err := os.WriteFile(obj, sealed, 0o600); err != nil {
		t.Fatal(err)
	}
	var out, errOut bytes.Buffer
	err = runMetastoreImport([]string{"-config", cfgPath, "-in", obj, "-recovery-key-file", keyPath}, &out, &errOut)
	if err == nil {
		t.Fatalf("planted export imported: %s", out.String())
	}
	if entries, _ := os.ReadDir(filepath.Join(dataDir, "metastore")); len(entries) != 0 {
		t.Fatal("a refused import left data behind")
	}
}

// A manager backup on an encrypted target must import: the object fetched
// from the target carries the target encryption around the sealed export.
func TestMetastoreImportFromEncryptedTarget(t *testing.T) {
	recovery, err := backup.GenerateRecoveryKey()
	if err != nil {
		t.Fatal(err)
	}
	pub, _ := recovery.StreamPublicKey()
	exp := manager.MetaExport{Format: manager.MetaExportFormat, Created: time.Now().UTC(), Installation: "lab",
		Docs: []manager.MetaDoc{{Collection: "notes", Key: "n1", Value: json.RawMessage(`{"text":"restored-ok"}`)}}}
	name := "metastore-lab-enc.dbcms"
	origin, _ := recovery.OriginKey()
	sealed, err := exp.Seal(pub, origin, name)
	if err != nil {
		t.Fatal(err)
	}
	work, cfgPath, keyPath, _ := importFiles(t, recovery)
	// Write it to the target exactly as the manager does.
	targetDir := t.TempDir()
	targetKey := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32))
	backendPath := filepath.Join(work, "backend.json")
	backend := `{"type":"dir","dir":"` + targetDir + `","encryption":{"key_id":"t1","key":"` + targetKey + `"}}`
	if err := os.WriteFile(backendPath, []byte(backend), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg, err := dbbackup.ParseBackendConfig([]byte(backend))
	if err != nil {
		t.Fatal(err)
	}
	be, err := cfg.Open()
	if err != nil {
		t.Fatal(err)
	}
	if err := be.Put(context.Background(), name, bytes.NewReader(sealed)); err != nil {
		t.Fatal(err)
	}
	obj := filepath.Join(targetDir, name)
	var out, errOut bytes.Buffer
	args := []string{"-config", cfgPath, "-in", obj, "-recovery-key-file", keyPath}
	if err := runMetastoreImport(args, &out, &errOut); err == nil || !strings.Contains(err.Error(), "-backend-config") {
		t.Fatalf("encrypted object without the backend config: %v", err)
	}
	if err := runMetastoreImport(append(args, "-backend-config", backendPath), &out, &errOut); err != nil {
		t.Fatalf("import: %v\n%s", err, errOut.String())
	}
	if !strings.Contains(out.String(), "imported 1 documents") {
		t.Fatalf("output %q", out.String())
	}
}

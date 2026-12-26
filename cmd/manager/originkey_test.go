// SPDX-License-Identifier: AGPL-3.0-only

package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/MagicalWig34653/db-cluster-manager/internal/backup"
)

func TestBackupOriginKeyCommand(t *testing.T) {
	recovery, err := backup.GenerateRecoveryKey()
	if err != nil {
		t.Fatal(err)
	}
	keyFile := filepath.Join(t.TempDir(), "recovery.key")
	if err := os.WriteFile(keyFile, []byte(recovery.String()+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	var out, errOut bytes.Buffer
	if err := runBackupOriginKey([]string{"-recovery-key-file", keyFile}, &out, &errOut); err != nil {
		t.Fatal(err)
	}
	got, err := backup.ParseOriginKey(out.String())
	pub, _ := recovery.StreamPublicKey()
	if err != nil || !got.Matches(pub) || strings.Contains(out.String(), recovery.String()) {
		t.Fatalf("output %q %v", out.String(), err)
	}
	if err := runBackupOriginKey(nil, &out, &errOut); err == nil {
		t.Fatal("missing -recovery-key-file accepted")
	}
}

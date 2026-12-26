// SPDX-License-Identifier: AGPL-3.0-only

package dbbackup

import (
	"context"
	"testing"
	"testing/fstest"

	"github.com/MagicalWig34653/db-cluster-manager/internal/backup"
	"github.com/MagicalWig34653/db-cluster-manager/internal/runner"
)

// A backup on a target with client-side encryption is complete and its copy
// verifies: the listed size there is that of the ciphertext.
func TestEncryptedTargetBackupCompletesAndCopyVerifies(t *testing.T) {
	key := testKey(t)
	ctx := context.Background()
	encrypted := func() backup.Backend {
		return &backup.EncryptedBackend{Inner: backup.NewMemBackend(), Keys: backup.StaticKeys{CurrentID: "t1",
			Keys: map[string][]byte{"t1": make([]byte, 32)}}}
	}
	be := encrypted()
	files := fstest.MapFS{}
	tools := newFakeTools(files, payload(t, 1<<20))
	env, _ := jobEnv(t, be, key, tools, files)
	if err := RunJob(ctx, physicalJobArgs(t, key), env); err != nil {
		t.Fatal(err)
	}
	object := "prod-b1.xbs.dbcms"
	ok, why, err := (&Checker{Backend: be}).Check(ctx, "op", runner.Step{}, runner.Condition{Kind: CondBackupComplete, Target: object})
	if !ok || err != nil {
		t.Fatalf("gate: %s %v", why, err)
	}
	dst, keys := encrypted(), transferKeys(t)
	if _, err := CopyBackup(ctx, be, dst, TransferRequest{Object: object, By: "alice", Keys: keys, Origin: originOf(t, key)}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := VerifyTransfer(ctx, dst, object, keys, false); err != nil {
		t.Fatalf("shallow copy check: %v", err)
	}
}

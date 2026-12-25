// SPDX-License-Identifier: AGPL-3.0-only

package manager

import (
	"bytes"
	"context"
	"testing"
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

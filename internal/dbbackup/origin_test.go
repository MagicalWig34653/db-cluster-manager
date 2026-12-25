// SPDX-License-Identifier: AGPL-3.0-only

package dbbackup

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"testing"
	"testing/fstest"

	"github.com/MagicalWig34653/db-cluster-manager/internal/agent"
	"github.com/MagicalWig34653/db-cluster-manager/internal/backup"
)

const foreignSQL = "-- content that did not come from this installation\n"

// plant stores a backup that a writer of the target can build from the
// public recipient key alone: a sealed stream and a matching manifest.
func plant(t *testing.T, be backup.Backend, key backup.RecoveryKey, m Manifest, content []byte) Manifest {
	t.Helper()
	ctx := context.Background()
	pub, err := key.StreamPublicKey()
	if err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	sw, err := backup.NewSealWriter(&buf, backup.StreamMeta{Kind: string(m.Method), BackupID: m.BackupID, ClusterID: m.ClusterID,
		SourceNodeUUID: m.SourceNodeUUID, Database: m.Database, Created: m.Started}, pub)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = sw.Write(content)
	if err := sw.Close(); err != nil {
		t.Fatal(err)
	}
	m.Stream = sw.Summary()
	res, err := backup.PutStream(ctx, be, m.Object, bytes.NewReader(buf.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	m.Stored = res
	raw, _ := json.Marshal(m)
	if err := be.Put(ctx, ManifestName(m.Object), bytes.NewReader(raw)); err != nil {
		t.Fatal(err)
	}
	return m
}

func TestRestoreRefusesPlantedBackup(t *testing.T) {
	key := testKey(t)
	be := backup.NewMemBackend()
	plant(t, be, key, Manifest{Format: ManifestFormat, BackupID: "b1", Method: MethodPhysical, ClusterID: testCluster,
		SourceNodeUUID: uuid2, Object: "prod-b1.xbs.dbcms", Started: t0, Finished: t0, Tool: ToolInfo{Name: "mariabackup", Version: "11.4.3"},
		Checkpoints: &Checkpoints{BackupType: "full-backuped", ToLSN: 1, LastLSN: 1}}, []byte(foreignSQL))
	files := fstest.MapFS{}
	tools := newFakeTools(files, nil)
	env, _ := jobEnv(t, be, key, tools, files)
	if err := RunJob(context.Background(), restoreJobArgs(agent.RestorePhysical, "prod-b1.xbs.dbcms"), env); err == nil {
		t.Fatal("planted backup restored")
	}
	if len(tools.stdin["mbstream"]) != 0 || tools.called("mbstream") {
		t.Fatalf("planted content reached the tool: %v", tools.calls)
	}
}

// Under a genuine manifest, a swapped stream must not feed a single byte to
// the database: a logical restore executes what it reads.
func TestLogicalRestoreFeedsNoByteOfASwappedStream(t *testing.T) {
	key := testKey(t)
	be := backup.NewMemBackend()
	ctx := context.Background()
	files := fstest.MapFS{}
	tools := newFakeTools(files, payload(t, 3<<20))
	env, _ := jobEnv(t, be, key, tools, files)
	a := agent.RunBackupArgs{JobName: "dbcm-job-b1", Tool: agent.ToolMariadbDump, BackupID: "b1", Object: "prod-b1.sql.dbcms", Database: "shop",
		Expected: agent.Identity{InstallationID: testInst, ClusterID: testCluster, NodeUUID: uuid2},
		DBHost:   "dbcm-prod-n2", RecipientKey: pubString(t, key)}
	if err := RunJob(ctx, agent.BackupJobArgs(a, "db-cred", "backend-cfg"), env); err != nil {
		t.Fatal(err)
	}
	m, err := readManifest(ctx, be, a.Object)
	if err != nil {
		t.Fatal(err)
	}
	// Replace only the stream; the manifest stays as the job wrote it.
	other := backup.NewMemBackend()
	plant(t, other, key, m, bytes.Repeat([]byte(foreignSQL), 100_000))
	rc, _ := other.Get(ctx, a.Object)
	raw, _ := io.ReadAll(rc)
	if err := be.Put(ctx, a.Object, bytes.NewReader(raw)); err != nil {
		t.Fatal(err)
	}
	if err := RunJob(ctx, restoreJobArgs(agent.RestoreLogical, a.Object), env); err == nil {
		t.Fatal("swapped stream restored")
	}
	if got := tools.stdin["mariadb"]; bytes.Contains(got, []byte(foreignSQL)) {
		t.Fatalf("%d foreign bytes reached the database client", len(got))
	}
}

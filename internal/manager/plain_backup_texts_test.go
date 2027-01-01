package manager

import (
	"bytes"
	"context"
	"slices"
	"testing"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/api"
	"github.com/MagicalWig34653/db-cluster-manager/internal/collect"
)

// wantEvent fails unless an event reads exactly like this.
func wantEvent(t *testing.T, s *Service, want string) {
	t.Helper()
	var got []string
	// Copy results are recorded by a goroutine.
	for range 200 {
		events, err := List[EventRecord](s.Store(), CollEvents)
		if err != nil {
			t.Fatal(err)
		}
		got = got[:0]
		for _, e := range events {
			got = append(got, e.Value.Message)
		}
		if slices.Contains(got, want) {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Errorf("no event %q in %q", want, got)
}

func wantNotice(t *testing.T, n *notes, want string) {
	t.Helper()
	var got []string
	for range 200 {
		n.mu.Lock()
		got = got[:0]
		for _, e := range n.ev {
			got = append(got, e.Message)
		}
		n.mu.Unlock()
		if slices.Contains(got, want) {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Errorf("no notification %q in %q", want, got)
}

func clusterName(t *testing.T, env *backupEnv) string {
	t.Helper()
	c, ok, err := Get[ClusterRecord](env.svc.Store(), CollClusters, "clu-1")
	if err != nil || !ok || c.Value.Name == "clu-1" {
		t.Fatalf("cluster %v %v %q", ok, err, c.Value.Name)
	}
	return c.Value.Name
}

// Incomplete backup setup: no configuration keys in the events.
func TestScheduledRunsNotStartedReadPlainly(t *testing.T) {
	env := newBackupEnv(t, false)
	ctx := context.Background()
	if _, err := EnsureSystemBinding(env.ops.Authorizer.Policy()); err != nil {
		t.Fatal(err)
	}
	enableBinlog(t, env)
	env.clock.Set(time.Date(2026, 10, 22, 10, 30, 0, 0, time.UTC))
	pol := api.BackupPolicy{Enabled: true, Schedule: "0 2 * * *", Archive: &api.ArchivePolicy{Enabled: true, Schedule: "0 * * * *"}}
	if _, err := env.b.SetBackupPolicy(ctx, adminSubject, "clu-1", pol); err != nil {
		t.Fatal(err)
	}
	env.clock.Set(time.Date(2026, 10, 23, 2, 0, 30, 0, time.UTC))
	env.freshHealth(t)
	env.b.RunSchedules(collect.SystemSubject)
	env.b.RunArchives(ctx, collect.SystemSubject)
	name := clusterName(t, env)
	wantEvent(t, env.svc, "scheduled backup of "+name+" not started: the backup setup is incomplete")
	wantEvent(t, env.svc, "scheduled change-log archive of "+name+" not started: the backup setup is incomplete")
	env.clock.Set(time.Date(2026, 10, 26, 3, 0, 0, 0, time.UTC))
	env.freshHealth(t)
	env.b.RunSchedules(collect.SystemSubject)
	wantEvent(t, env.svc, "3 scheduled backup(s) of "+name+" missed")
}

func TestBackupCopyTextsReadPlainly(t *testing.T) {
	env, _, n := copyEnv(t)
	ctx := context.Background()
	name := clusterName(t, env)
	env.completedBackupWithData(t, "b1", env.clock.Now().Add(-time.Hour))
	if _, err := env.b.StartBackupCopy(ctx, adminSubject, "clu-1", api.BackupCopyInput{Backup: "b1", Target: "dr"}); err != nil {
		t.Fatal(err)
	}
	wantEvent(t, env.svc, "copy of a backup of "+name+" to dr verified")

	obj := env.completedBackupWithData(t, "b2", env.clock.Now().Add(-time.Minute))
	raw, _ := readBackend(env.be, obj)
	raw[7] ^= 0xff
	if err := env.be.Put(ctx, obj, bytes.NewReader(raw)); err != nil {
		t.Fatal(err)
	}
	if _, err := env.b.StartBackupCopy(ctx, adminSubject, "clu-1", api.BackupCopyInput{Backup: "b2", Target: "dr"}); err != nil {
		t.Fatal(err)
	}
	failed := "copy of a backup of " + name + " to dr failed: details are in the manager log"
	wantEvent(t, env.svc, failed)
	wantNotice(t, n, failed)

	rec := BackupCopyRecord{ID: "cp-old", Cluster: "clu-1", Swarm: "sw1", Backup: "b0", Target: "dr", Status: CopyRunning, StartedAt: env.clock.Now()}
	if _, err := Put(env.svc.Store(), CollBackupCopies, rec.ID, rec, nil); err != nil {
		t.Fatal(err)
	}
	env.b.failInterruptedCopies(ctx)
	interrupted := "copy of a backup of " + name + " to dr was interrupted; start it again"
	wantEvent(t, env.svc, interrupted)
	wantNotice(t, n, interrupted)
}

func TestManagerDataBackupFailureReadsPlainly(t *testing.T) {
	env, _, _, n := metaEnv(t)
	env.b.MetaInterval, env.b.MetaKeep = 24*time.Hour, 2
	if _, err := EnsureSystemBinding(env.ops.Authorizer.Policy()); err != nil {
		t.Fatal(err)
	}
	env.b.Backend = nil
	env.b.RunMetastoreBackup(context.Background(), collect.SystemSubject)
	want := "scheduled backup of the manager data failed: details are in the manager log"
	wantEvent(t, env.svc, want)
	wantNotice(t, n, want)
}

func TestRestoreTestFailureReadsPlainly(t *testing.T) {
	for _, tc := range []struct {
		backup bool
		after  time.Duration
		why    string
	}{
		{backup: false, why: "it could not be started"},
		{backup: true, after: 61 * time.Minute, why: "it did not finish in time"},
	} {
		env, n := verifyEnv(t)
		ctx := context.Background()
		if tc.backup {
			env.completedBackup(t, "b1", env.clock.Now().Add(-time.Hour))
		}
		env.clock.Set(time.Date(2026, 10, 22, 4, 1, 0, 0, time.UTC))
		env.freshHealth(t)
		env.b.RunVerifications(ctx, collect.SystemSubject)
		if tc.after > 0 {
			env.clock.Set(env.clock.Now().Add(tc.after))
			env.b.RunVerifications(ctx, collect.SystemSubject)
		}
		want := "scheduled restore test of cluster " + clusterName(t, env) + " failed: " + tc.why
		wantEvent(t, env.svc, want)
		wantNotice(t, n, want)
	}
}

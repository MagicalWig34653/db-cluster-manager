// SPDX-License-Identifier: AGPL-3.0-only

package manager

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/alerts"
	"github.com/MagicalWig34653/db-cluster-manager/internal/api"
	"github.com/MagicalWig34653/db-cluster-manager/internal/authz"
	"github.com/MagicalWig34653/db-cluster-manager/internal/notify"
	"github.com/MagicalWig34653/db-cluster-manager/internal/nut/nuttest"
)

var upsActor = authz.Subject{ID: "alice", Kind: authz.SubjectUser}

type syncBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (s *syncBuffer) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.Write(p)
}

func (s *syncBuffer) String() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.String()
}

func upsKey() StaticKey { return StaticKey{ID: "k", Bytes: bytes.Repeat([]byte{7}, 32)} }

func upsService(t *testing.T) (*UPSService, *Service) {
	t.Helper()
	s := newCluster(t, 1, nil).leader()
	return &UPSService{Svc: s, Keys: upsKey()}, s
}

func reason(t *testing.T, err error, want string) {
	t.Helper()
	if err == nil || !strings.Contains(err.Error(), want) {
		t.Fatalf("err = %v, want %s", err, want)
	}
}

func input(f *nuttest.Server, names ...string) api.UPSServerInput {
	in := api.UPSServerInput{UPSConnection: api.UPSConnection{Host: f.Host, Port: f.Port}}
	for _, n := range names {
		in.UPS = append(in.UPS, api.UPSDevice{Name: n, Label: "Rack " + n, Servers: []string{"node-1"}})
	}
	return in
}

func TestUPSLifecycleAndReadings(t *testing.T) {
	u, _ := upsService(t)
	ctx := context.Background()
	f := nuttest.New(t)
	f.Set("a", "OL", "battery.charge", "100", "battery.runtime", "2520", "ups.load", "31")
	f.Set("b", "OL")

	probe, err := u.Probe(ctx, upsActor, api.UPSProbeInput{UPSConnection: input(f).UPSConnection})
	if err != nil || probe.Problem != "" || probe.Encrypted || len(probe.UPS) != 2 {
		t.Fatalf("probe = %+v, %v", probe, err)
	}
	srv, err := u.Create(ctx, upsActor, input(f, "a", "b"))
	if err != nil {
		t.Fatal(err)
	}
	a := srv.UPS[0].Status
	if a.Problem != "" || a.Power != "line" || *a.Charge != 100 || *a.RuntimeSeconds != 2520 || *a.Load != 31 {
		t.Fatalf("first reading = %+v", a)
	}
	if b := srv.UPS[1].Status; b.Charge != nil || b.RuntimeSeconds != nil || b.Load != nil {
		t.Fatalf("missing values must stay unknown: %+v", b)
	}
	if _, err := u.Create(ctx, upsActor, input(f, "a")); err == nil {
		t.Fatal("the same server twice")
	}

	read := func() []api.UPSView {
		t.Helper()
		u.Poll(ctx, time.Now())
		list, err := u.List(ctx)
		if err != nil || len(list) != 1 {
			t.Fatalf("list %v %v", list, err)
		}
		return list[0].UPS
	}
	f.Set("a", "OB DISCHRG LB", "battery.charge", "12")
	f.Fail("b", "DATA-STALE")
	got := read()
	if got[0].Status.Power != "battery" || !got[0].Status.BatteryLow || got[1].Status.Problem != api.UPSStale {
		t.Fatalf("battery/stale = %+v", got)
	}
	f.Remove("b")
	if got = read(); got[1].Status.Problem != api.UPSMissing {
		t.Fatalf("missing = %+v", got[1].Status)
	}
	f.Close()
	if got = read(); got[0].Status.Problem != api.UPSUnreachable || got[0].Status.Charge != nil || got[0].Status.Power != "unknown" {
		t.Fatalf("unreachable = %+v", got[0].Status)
	}

	in := input(f, "a")
	in.UPS[0].Label = "Cellar"
	if srv, err = u.Update(ctx, upsActor, srv.ID, in); err != nil || len(srv.UPS) != 1 || srv.UPS[0].Label != "Cellar" {
		t.Fatalf("update = %+v %v", srv, err)
	}
	if err := u.Delete(ctx, upsActor, srv.ID); err != nil {
		t.Fatal(err)
	}
	if err := u.Delete(ctx, upsActor, srv.ID); !errors.Is(err, api.ErrNotFound) {
		t.Fatalf("second delete: %v", err)
	}
	if list, _ := u.List(ctx); len(list) != 0 {
		t.Fatalf("list after delete = %+v", list)
	}
	for _, c := range f.Commands() {
		if c != "STARTTLS" && c != "LOGOUT" && !strings.HasPrefix(c, "LIST ") {
			t.Errorf("not a read command: %q", c)
		}
	}
}

func TestUPSPasswordIsSealedAndNeverReturned(t *testing.T) {
	const secret = "hunter2-very-secret"
	logs := &syncBuffer{}
	u, s := upsService(t)
	u.Logger = slog.New(slog.NewTextHandler(logs, &slog.HandlerOptions{Level: slog.LevelDebug}))
	ctx := context.Background()
	f := nuttest.New(t)
	f.Set("a", "OL")
	pw := secret
	in := input(f, "a")
	in.Username, in.Password = "monitor", &pw

	_, err := u.Create(ctx, upsActor, in)
	reason(t, err, api.ReasonUPSPlaintext)
	probe, err := u.Probe(ctx, upsActor, api.UPSProbeInput{UPSConnection: in.UPSConnection})
	if err != nil || probe.Encrypted || len(probe.UPS) != 1 {
		t.Fatalf("probe = %+v %v", probe, err)
	}
	for _, c := range f.Commands() {
		if strings.Contains(c, secret) {
			t.Fatal("password left the manager before the user agreed to plaintext")
		}
	}
	in.AllowPlaintext = true
	srv, err := u.Create(ctx, upsActor, in)
	if err != nil || !srv.PasswordSet {
		t.Fatalf("create = %+v %v", srv, err)
	}
	list, _ := u.List(ctx)
	out, _ := json.Marshal([]any{srv, list, probe})
	if bytes.Contains(out, []byte(secret)) {
		t.Fatalf("password in API answer: %s", out)
	}
	for _, coll := range []string{CollUPSServers, CollUPSSecrets, CollEvents} {
		docs, err := s.store.RawList(coll)
		if err != nil {
			t.Fatal(err)
		}
		for _, d := range docs {
			if bytes.Contains(d.Value, []byte(secret)) {
				t.Fatalf("password stored in clear in %s", coll)
			}
		}
	}

	// Keeping it works for the same server only.
	keep := in
	keep.Password = nil
	if _, err := u.Update(ctx, upsActor, srv.ID, keep); err != nil {
		t.Fatal(err)
	}
	other := nuttest.New(t)
	other.Set("a", "OL")
	moved := keep
	moved.Port = other.Port
	_, err = u.Update(ctx, upsActor, srv.ID, moved)
	reason(t, err, api.ReasonUPSPasswordRequired)
	_, err = u.Probe(ctx, upsActor, api.UPSProbeInput{ID: srv.ID, UPSConnection: moved.UPSConnection})
	reason(t, err, api.ReasonUPSPasswordRequired)
	renamed := keep
	renamed.Username = "root"
	_, err = u.Update(ctx, upsActor, srv.ID, renamed)
	reason(t, err, api.ReasonUPSPasswordRequired)
	if len(other.Commands()) != 0 {
		t.Fatalf("stored password offered to another server: %v", other.Commands())
	}

	f.Fail("a", "ACCESS-DENIED")
	u.Poll(ctx, time.Now())
	if list, _ = u.List(ctx); list[0].UPS[0].Status.Problem != api.UPSAccess {
		t.Fatalf("access = %+v", list[0].UPS[0].Status)
	}

	empty := ""
	clear := keep
	clear.Password = &empty
	if srv, err = u.Update(ctx, upsActor, srv.ID, clear); err != nil || srv.PasswordSet {
		t.Fatalf("remove password = %+v %v", srv, err)
	}
	if docs, _ := s.store.RawList(CollUPSSecrets); len(docs) != 0 {
		t.Fatal("secret document kept")
	}
	if strings.Contains(logs.String(), secret) {
		t.Fatalf("password in log: %s", logs)
	}
}

func TestUPSNewCertificateNeedsConsent(t *testing.T) {
	u, _ := upsService(t)
	ctx := context.Background()
	f := nuttest.New(t)
	f.Set("a", "OL")
	f.NewCertificate(t)
	pw := "first-password"
	in := input(f, "a")
	in.Password = &pw
	srv, err := u.Create(ctx, upsActor, in)
	if err != nil || !srv.Encrypted {
		t.Fatalf("create = %+v %v", srv, err)
	}
	f.NewCertificate(t)
	f.Restrict()
	before := len(f.Commands())

	// A new password does not replace the remembered certificate.
	_, err = u.Update(ctx, upsActor, srv.ID, in)
	reason(t, err, api.UPSCertificate)
	probe, err := u.Probe(ctx, upsActor, api.UPSProbeInput{ID: srv.ID, UPSConnection: in.UPSConnection})
	if err != nil || probe.Problem != api.UPSCertificate {
		t.Fatalf("probe = %+v %v", probe, err)
	}
	for _, c := range f.Commands()[before:] {
		if strings.HasPrefix(c, "PASSWORD") {
			t.Fatal("password offered to another certificate")
		}
	}

	in.TrustNewCertificate = true
	if _, err := u.Update(ctx, upsActor, srv.ID, in); err != nil {
		t.Fatal(err)
	}
	u.Poll(ctx, time.Now())
	if list, _ := u.List(ctx); list[0].UPS[0].Status.Problem != "" {
		t.Fatalf("after accepting = %+v", list[0].UPS[0].Status)
	}
}

func TestUPSRenameKeepsTheRememberedCertificate(t *testing.T) {
	u, _ := upsService(t)
	ctx := context.Background()
	f := nuttest.New(t)
	f.Set("a", "OL")
	f.NewCertificate(t)
	srv, err := u.Create(ctx, upsActor, input(f, "a"))
	if err != nil {
		t.Fatal(err)
	}
	f.NewCertificate(t)
	in := input(f, "a")
	in.UPS[0].Label = "Cellar"
	if _, err := u.Update(ctx, upsActor, srv.ID, in); err != nil {
		t.Fatal(err)
	}
	u.Poll(ctx, time.Now())
	if list, _ := u.List(ctx); list[0].UPS[0].Status.Problem != api.UPSCertificate {
		t.Fatalf("pin was replaced: %+v", list[0].UPS[0].Status)
	}
}

// Accepting another certificate must not hand it the stored password: MCP can
// set the flag but has no password.
func TestUPSNewCertificateNeverGetsTheStoredPassword(t *testing.T) {
	u, _ := upsService(t)
	ctx := context.Background()
	f := nuttest.New(t)
	f.Set("a", "OL")
	f.NewCertificate(t)
	pw := "stored-password"
	in := input(f, "a")
	in.Password = &pw
	srv, err := u.Create(ctx, upsActor, in)
	if err != nil {
		t.Fatal(err)
	}
	f.NewCertificate(t)
	f.Restrict()
	before := len(f.Commands())
	in.Password, in.TrustNewCertificate = nil, true
	_, err = u.Update(ctx, upsActor, srv.ID, in)
	reason(t, err, api.ReasonUPSPasswordRequired)
	_, err = u.Probe(ctx, upsActor, api.UPSProbeInput{ID: srv.ID, UPSConnection: in.UPSConnection})
	reason(t, err, api.ReasonUPSPasswordRequired)
	for _, c := range f.Commands()[before:] {
		if strings.HasPrefix(c, "PASSWORD") {
			t.Fatal("stored password offered to another certificate")
		}
	}
}

// Record and secret are separate documents: the password must not follow a
// record that points elsewhere.
func TestUPSStoredPasswordIsBoundToItsAddress(t *testing.T) {
	u, s := upsService(t)
	ctx := context.Background()
	f, other := nuttest.New(t), nuttest.New(t)
	f.Set("a", "OL")
	other.Set("a", "OL")
	other.Restrict()
	pw := "bound-password"
	in := input(f, "a")
	in.Password, in.AllowPlaintext = &pw, true
	srv, err := u.Create(ctx, upsActor, in)
	if err != nil {
		t.Fatal(err)
	}
	rec, _, err := u.stored(srv.ID)
	if err != nil {
		t.Fatal(err)
	}
	rec.Port = other.Port
	op, err := PutOp(CollUPSServers, rec.ID, *rec, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.store.Txn(op); err != nil {
		t.Fatal(err)
	}
	u.Poll(ctx, time.Now())
	for _, c := range other.Commands() {
		if strings.Contains(c, pw) {
			t.Fatal("password sent to another address")
		}
	}
}

func TestUPSInputIsChecked(t *testing.T) {
	u, _ := upsService(t)
	ctx := context.Background()
	f := nuttest.New(t)
	f.Set("a", "OL")
	for name, mut := range map[string]func(*api.UPSServerInput){
		"host":     func(in *api.UPSServerInput) { in.Host = "http://x/y" },
		"port":     func(in *api.UPSServerInput) { in.Port = 70000 },
		"no ups":   func(in *api.UPSServerInput) { in.UPS = nil },
		"ups name": func(in *api.UPSServerInput) { in.UPS[0].Name = "a b" },
		"twice":    func(in *api.UPSServerInput) { in.UPS = append(in.UPS, in.UPS[0]) },
		"label":    func(in *api.UPSServerInput) { in.UPS[0].Label = strings.Repeat("x", 200) },
		"user":     func(in *api.UPSServerInput) { in.Username = "a\nb" },
	} {
		in := input(f, "a")
		mut(&in)
		if _, err := u.Create(ctx, upsActor, in); !errors.Is(err, api.ErrInvalidInput) {
			t.Errorf("%s: err = %v", name, err)
		}
	}
}

// The default rules, fed by the poller, reach the configured channels.
func TestUPSNotifications(t *testing.T) {
	ctx := context.Background()
	f := nuttest.New(t)
	f.Set("a", "OL")
	ch := &recChannel{name: "test"}
	var u *UPSService
	c, mons := monCluster(t, 1, nil, func(_ string, cfg *MonitoringConfig) {
		u = &UPSService{Keys: upsKey()}
		cfg.UPS, cfg.UPSInterval = u, 20*time.Millisecond
		cfg.Rules = alerts.UPSRules()
		cfg.Channels = []notify.Channel{ch}
	})
	s := c.leader()
	u.Svc = s
	waitFor(t, "monitoring", func() bool { return mons[s.cfg.NodeID].Status().Running })
	srv, err := u.Create(ctx, upsActor, input(f, "a"))
	if err != nil {
		t.Fatal(err)
	}
	messages := func() []string {
		ch.mu.Lock()
		defer ch.mu.Unlock()
		var out []string
		for _, e := range ch.got {
			out = append(out, e.Message)
		}
		return out
	}
	start := time.Now()
	f.Set("a", "OB")
	waitFor(t, "power failure", func() bool { return len(messages()) == 1 })
	if took := time.Since(start); took > 2*time.Second {
		t.Fatalf("outage took %s", took)
	}
	if m := messages()[0]; !strings.Contains(m, "Rack a: Power failure") {
		t.Fatalf("message %q", m)
	}
	for range 5 {
		f.Set("a", "OL")
		time.Sleep(60 * time.Millisecond)
		f.Set("a", "OB")
		time.Sleep(60 * time.Millisecond)
	}
	if got := messages(); len(got) != 1 {
		t.Fatalf("flicker repeated messages: %q", got)
	}
	f.Set("a", "OB LB")
	waitFor(t, "low battery", func() bool { return len(messages()) == 2 })
	if err := u.Delete(ctx, upsActor, srv.ID); err != nil {
		t.Fatal(err)
	}
}

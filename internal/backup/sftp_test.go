// SPDX-License-Identifier: AGPL-3.0-only

package backup

import (
	"context"
	"errors"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/backup/sftptest"
	"golang.org/x/crypto/ssh"
)

type sftpTestServer = sftptest.Server

var (
	startSFTP = sftptest.Start
	newSigner = sftptest.NewSigner
)

func sftpCfg(s *sftpTestServer) SFTPConfig {
	return SFTPConfig{Addr: s.Addr, User: sftptest.User, Password: s.Password, Dir: filepath.Join(s.Root, "bk"),
		HostKeyFingerprint: s.Fingerprint, DialTimeout: 5 * time.Second}
}

func TestSFTPSharedSuite(t *testing.T) {
	s := startSFTP(t)
	b, err := NewSFTPBackend(sftpCfg(s))
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	testBackend(t, b)
	des, _ := os.ReadDir(filepath.Join(s.Root, "bk"))
	for _, d := range des {
		if strings.HasPrefix(d.Name(), ".tmp-") {
			t.Fatalf("leftover temp %s", d.Name())
		}
	}
}

func TestSFTPHostKeyMismatchRejected(t *testing.T) {
	s := startSFTP(t)
	other, _ := newSigner(t)
	c := sftpCfg(s)
	c.HostKeyFingerprint = ssh.FingerprintSHA256(other.PublicKey())
	b, _ := NewSFTPBackend(c)
	err := b.Put(context.Background(), "x", strings.NewReader("v"))
	if err == nil || !strings.Contains(err.Error(), "host key mismatch") {
		t.Fatalf("got %v", err)
	}
	if _, serr := os.Stat(filepath.Join(s.Root, "bk")); serr == nil {
		t.Fatal("remote directory created despite host key mismatch")
	}
}

func TestSFTPKnownHostsFile(t *testing.T) {
	s := startSFTP(t)
	dir := t.TempDir()
	write := func(line string) string {
		p := filepath.Join(dir, "kh")
		if err := os.WriteFile(p, []byte(line+"\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		return p
	}
	c := sftpCfg(s)
	c.HostKeyFingerprint = ""
	c.KnownHostsFile = write(knownHostsLine(s.Addr, s.HostSigner.PublicKey()))
	b, err := NewSFTPBackend(c)
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	if err := b.Put(context.Background(), "x", strings.NewReader("v")); err != nil {
		t.Fatal(err)
	}
	other, _ := newSigner(t)
	c.KnownHostsFile = write(knownHostsLine(s.Addr, other.PublicKey()))
	b2, _ := NewSFTPBackend(c)
	if err := b2.Put(context.Background(), "x", strings.NewReader("v")); err == nil {
		t.Fatal("known_hosts mismatch accepted")
	}
	c.KnownHostsFile = write("# no entry for this host")
	b3, _ := NewSFTPBackend(c)
	if err := b3.Put(context.Background(), "x", strings.NewReader("v")); err == nil {
		t.Fatal("unknown host accepted")
	}
}

func knownHostsLine(addr string, k ssh.PublicKey) string {
	host, port, _ := net.SplitHostPort(addr)
	return "[" + host + "]:" + port + " " + strings.TrimSpace(string(ssh.MarshalAuthorizedKey(k)))
}

func TestSFTPAuth(t *testing.T) {
	s := startSFTP(t)
	c := sftpCfg(s)
	c.Password = "wrong"
	b, _ := NewSFTPBackend(c)
	if err := b.Put(context.Background(), "x", strings.NewReader("v")); err == nil || !strings.Contains(err.Error(), "unable to authenticate") {
		t.Fatalf("wrong password: %v", err)
	}
	// Key auth.
	us, pemb := newSigner(t)
	s.SetUserKey(us.PublicKey())
	c = sftpCfg(s)
	c.Password, c.PrivateKeyPEM = "", pemb
	kb, err := NewSFTPBackend(c)
	if err != nil {
		t.Fatal(err)
	}
	defer kb.Close()
	testBackend(t, kb)
	// Unauthorized key.
	_, other := newSigner(t)
	c.PrivateKeyPEM = other
	ob, _ := NewSFTPBackend(c)
	if err := ob.Put(context.Background(), "x", strings.NewReader("v")); err == nil {
		t.Fatal("unauthorized key accepted")
	}
}

func TestSFTPConfigValidation(t *testing.T) {
	good := SFTPConfig{Addr: "h:22", User: "u", Dir: "/d", Password: "p", HostKeyFingerprint: "SHA256:abc"}
	if _, err := NewSFTPBackend(good); err != nil {
		t.Fatal(err)
	}
	for name, mut := range map[string]func(*SFTPConfig){
		"no host key":   func(c *SFTPConfig) { c.HostKeyFingerprint = "" },
		"both":          func(c *SFTPConfig) { c.KnownHostsFile = "/x" },
		"bad fp":        func(c *SFTPConfig) { c.HostKeyFingerprint = "MD5:aa" },
		"no auth":       func(c *SFTPConfig) { c.Password = "" },
		"bad key":       func(c *SFTPConfig) { c.PrivateKeyPEM = []byte("junk") },
		"no dir":        func(c *SFTPConfig) { c.Dir = "" },
		"missing khost": func(c *SFTPConfig) { c.HostKeyFingerprint = ""; c.KnownHostsFile = "/nonexistent/kh" },
	} {
		c := good
		mut(&c)
		if _, err := NewSFTPBackend(c); err == nil {
			t.Errorf("%s accepted", name)
		}
	}
}

func TestSFTPAtomicPut(t *testing.T) {
	s := startSFTP(t)
	b, _ := NewSFTPBackend(sftpCfg(s))
	defer b.Close()
	ctx := context.Background()
	if err := b.Put(ctx, "x", strings.NewReader("old")); err != nil {
		t.Fatal(err)
	}
	// Failing upload keeps the old object and leaves no temp file.
	r := io.MultiReader(strings.NewReader("partial"), failReader{})
	if err := b.Put(ctx, "x", r); err == nil {
		t.Fatal("expected error")
	}
	got, _ := os.ReadFile(filepath.Join(s.Root, "bk", "x"))
	if string(got) != "old" {
		t.Fatalf("old content lost: %q", got)
	}
	// While an upload is in flight, the target is unchanged and the temp
	// file is hidden from List.
	pr, pw := io.Pipe()
	done := make(chan error, 1)
	go func() { done <- b.Put(ctx, "x", pr) }()
	_, _ = pw.Write([]byte("new-part-1"))
	deadline := time.Now().Add(5 * time.Second)
	for {
		des, _ := os.ReadDir(filepath.Join(s.Root, "bk"))
		if len(des) == 2 || time.Now().After(deadline) {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	if got, _ := os.ReadFile(filepath.Join(s.Root, "bk", "x")); string(got) != "old" {
		t.Fatalf("target changed before rename: %q", got)
	}
	if l, err := b.List(ctx, ""); err != nil || len(l) != 1 || l[0].Name != "x" {
		t.Fatalf("temp visible: %v %+v", err, l)
	}
	_, _ = pw.Write([]byte("-part-2"))
	pw.Close()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	got, _ = os.ReadFile(filepath.Join(s.Root, "bk", "x"))
	if string(got) != "new-part-1-part-2" {
		t.Fatalf("got %q", got)
	}
	des, _ := os.ReadDir(filepath.Join(s.Root, "bk"))
	if len(des) != 1 {
		t.Fatalf("leftovers: %v", des)
	}
}

func TestSFTPPathTraversalRejected(t *testing.T) {
	s := startSFTP(t)
	b, _ := NewSFTPBackend(sftpCfg(s))
	defer b.Close()
	ctx := context.Background()
	if err := os.WriteFile(filepath.Join(s.Root, "secret"), []byte("s"), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, n := range []string{"../secret", "..", ".", "a/../../secret", "/etc/passwd", "..\\secret", ".tmp-x", "a\x00b"} {
		if err := b.Put(ctx, n, strings.NewReader("x")); !errors.Is(err, ErrInvalidName) {
			t.Errorf("put %q: %v", n, err)
		}
		if _, err := b.Get(ctx, n); !errors.Is(err, ErrInvalidName) {
			t.Errorf("get %q: %v", n, err)
		}
		if err := b.Delete(ctx, n); !errors.Is(err, ErrInvalidName) {
			t.Errorf("delete %q: %v", n, err)
		}
	}
	if got, _ := os.ReadFile(filepath.Join(s.Root, "secret")); string(got) != "s" {
		t.Fatal("outside file touched")
	}
}

func TestSFTPReconnectAfterDrop(t *testing.T) {
	s := startSFTP(t)
	b, _ := NewSFTPBackend(sftpCfg(s))
	defer b.Close()
	ctx := context.Background()
	if err := b.Put(ctx, "a", strings.NewReader("1")); err != nil {
		t.Fatal(err)
	}
	s.DropConns()
	time.Sleep(50 * time.Millisecond)
	if err := b.Put(ctx, "b", strings.NewReader("2")); err != nil {
		t.Fatalf("after drop: %v", err)
	}
}

func TestSFTPBoundedConcurrency(t *testing.T) {
	s := startSFTP(t)
	c := sftpCfg(s)
	c.MaxConcurrency = 2
	b, _ := NewSFTPBackend(c)
	defer b.Close()
	ctx := context.Background()
	if err := b.Put(ctx, "o", strings.NewReader("data")); err != nil {
		t.Fatal(err)
	}
	r1, err := b.Get(ctx, "o")
	if err != nil {
		t.Fatal(err)
	}
	r2, err := b.Get(ctx, "o")
	if err != nil {
		t.Fatal(err)
	}
	// Both slots are held by open readers: a third op blocks until ctx ends.
	tctx, cancel := context.WithTimeout(ctx, 100*time.Millisecond)
	defer cancel()
	if _, err := b.Get(tctx, "o"); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("third get: %v", err)
	}
	r1.Close()
	r3, err := b.Get(ctx, "o")
	if err != nil {
		t.Fatal(err)
	}
	r3.Close()
	r2.Close()
}

func TestSFTPContextCancellation(t *testing.T) {
	s := startSFTP(t)
	b, _ := NewSFTPBackend(sftpCfg(s))
	defer b.Close()
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := b.Put(ctx, "c", strings.NewReader("x")); !errors.Is(err, context.Canceled) {
		t.Fatalf("put: %v", err)
	}
	if _, err := b.List(ctx, ""); !errors.Is(err, context.Canceled) {
		t.Fatalf("list: %v", err)
	}
	if err := b.Delete(ctx, "c"); !errors.Is(err, context.Canceled) {
		t.Fatalf("delete: %v", err)
	}
	// Cancel mid-upload: temp file removed, no object.
	ctx2, cancel2 := context.WithCancel(context.Background())
	pr, pw := io.Pipe()
	done := make(chan error, 1)
	go func() { done <- b.Put(ctx2, "mid", pr) }()
	_, _ = pw.Write([]byte("abc"))
	cancel2()
	go func() { _, _ = pw.Write([]byte("def")) }()
	err := <-done
	pr.Close()
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("mid-upload: %v", err)
	}
	des, _ := os.ReadDir(filepath.Join(s.Root, "bk"))
	if len(des) != 0 {
		t.Fatalf("leftovers: %v", des)
	}
	// Cancel during dial/handshake of a server that never answers.
	ln, _ := net.Listen("tcp", "127.0.0.1:0")
	defer ln.Close()
	c := sftpCfg(s)
	c.Addr = ln.Addr().String()
	hb, _ := NewSFTPBackend(c)
	ctx3, cancel3 := context.WithTimeout(context.Background(), 150*time.Millisecond)
	defer cancel3()
	start := time.Now()
	if err := hb.Put(ctx3, "h", strings.NewReader("x")); !errors.Is(err, context.DeadlineExceeded) || time.Since(start) > 3*time.Second {
		t.Fatalf("handshake cancel: %v after %v", err, time.Since(start))
	}
}

// SPDX-License-Identifier: AGPL-3.0-only

package nut

import (
	"bufio"
	"cmp"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"errors"
	"fmt"
	"math/big"
	"net"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// fake is a scripted upsd that records every command it receives.
type fake struct {
	ln      net.Listener
	tls     *tls.Config // nil: STARTTLS is refused
	replies map[string][]string
	// restricted servers list nothing before a password was given.
	restricted bool
	startTLS   string // answer instead of the refusal

	mu       sync.Mutex
	commands []string
	plain    []string // commands received before TLS
}

func newFake(t *testing.T, tlsCfg *tls.Config, replies map[string][]string) *fake {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	f := &fake{ln: ln, tls: tlsCfg, replies: replies}
	t.Cleanup(func() { _ = ln.Close() })
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go f.serve(c)
		}
	}()
	return f
}

func (f *fake) serve(c net.Conn) {
	defer func() { _ = c.Close() }()
	r := bufio.NewReader(c)
	encrypted, signedIn := false, false
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return
		}
		line = strings.TrimRight(line, "\r\n")
		f.mu.Lock()
		f.commands = append(f.commands, line)
		if !encrypted {
			f.plain = append(f.plain, line)
		}
		f.mu.Unlock()
		if line == "STARTTLS" {
			if f.tls == nil {
				fmt.Fprint(c, cmp.Or(f.startTLS, "ERR FEATURE-NOT-CONFIGURED")+"\n")
				continue
			}
			fmt.Fprint(c, "OK STARTTLS\n")
			tc := tls.Server(c, f.tls)
			c, r, encrypted = tc, bufio.NewReader(tc), true
			continue
		}
		signedIn = signedIn || strings.HasPrefix(line, "PASSWORD ")
		if f.restricted && !signedIn && strings.HasPrefix(line, "LIST ") {
			fmt.Fprint(c, "ERR ACCESS-DENIED\n")
			continue
		}
		if rep, ok := f.replies[line]; ok {
			for _, l := range rep {
				fmt.Fprint(c, l+"\n")
			}
			continue
		}
		switch strings.SplitN(line, " ", 2)[0] {
		case "USERNAME", "PASSWORD":
			fmt.Fprint(c, "OK\n")
		case "LOGOUT":
			fmt.Fprint(c, "OK Goodbye\n")
			return
		default:
			fmt.Fprint(c, "ERR UNKNOWN-COMMAND\n")
		}
	}
}

func (f *fake) opts() Options {
	host, port, _ := net.SplitHostPort(f.ln.Addr().String())
	var p int
	fmt.Sscanf(port, "%d", &p)
	return Options{Host: host, Port: p, Timeout: 2 * time.Second}
}

func (f *fake) seen() (all, plain []string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.commands), slices.Clone(f.plain)
}

func list(kind string, rows ...string) []string {
	out := []string{"BEGIN LIST " + kind}
	out = append(out, rows...)
	return append(out, "END LIST "+kind)
}

func replies() map[string][]string {
	return map[string][]string{
		"LIST UPS": list("UPS", `UPS rack "Server rack \"A\""`, `UPS net "Network"`),
		"LIST VAR rack": list("VAR rack",
			`VAR rack ups.status "OB DISCHRG LB RB"`,
			`VAR rack battery.charge "68"`,
			`VAR rack battery.runtime "1560"`,
			`VAR rack ups.load "31.5"`),
		"LIST VAR net": list("VAR net", `VAR net ups.status "OL"`, `VAR net battery.charge "not a number"`),
	}
}

func testCert(t *testing.T) *tls.Config {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tpl := &x509.Certificate{SerialNumber: big.NewInt(time.Now().UnixNano()), Subject: pkix.Name{CommonName: "nut"},
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour)}
	der, err := x509.CreateCertificate(rand.Reader, tpl, tpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	return &tls.Config{Certificates: []tls.Certificate{{Certificate: [][]byte{der}, PrivateKey: key}}}
}

func readCommandsOnly(t *testing.T, cmds []string) {
	t.Helper()
	for _, c := range cmds {
		verb := strings.SplitN(c, " ", 2)[0]
		switch {
		case c == "STARTTLS", c == "LOGOUT", c == "LIST UPS", strings.HasPrefix(c, "LIST VAR "),
			verb == "USERNAME", verb == "PASSWORD":
		default:
			t.Errorf("client sent a command that is not a read command: %q", c)
		}
	}
}

func TestReadListsAndValuesWithReadCommandsOnly(t *testing.T) {
	f := newFake(t, nil, replies())
	c, err := Dial(context.Background(), f.opts())
	if err != nil {
		t.Fatal(err)
	}
	upses, err := c.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(upses) != 2 || upses[0].Name != "rack" || upses[0].Description != `Server rack "A"` {
		t.Fatalf("upses = %+v", upses)
	}
	v, err := c.Vars("rack")
	if err != nil {
		t.Fatal(err)
	}
	r := ReadingOf(v)
	if r.Power != PowerBattery || !r.BatteryLow || !r.BatteryReplace {
		t.Fatalf("reading = %+v", r)
	}
	if *r.Charge != 68 || *r.RuntimeSeconds != 1560 || *r.Load != 31.5 {
		t.Fatalf("values = %v %v %v", *r.Charge, *r.RuntimeSeconds, *r.Load)
	}
	v, err = c.Vars("net")
	if err != nil {
		t.Fatal(err)
	}
	if r := ReadingOf(v); r.Power != PowerLine || r.Charge != nil || r.RuntimeSeconds != nil || r.Load != nil {
		t.Fatalf("missing values must stay unknown: %+v", r)
	}
	_ = c.Close()
	cmds, _ := f.seen()
	readCommandsOnly(t, cmds)
}

func TestReadingWithoutStatusIsUnknown(t *testing.T) {
	for _, s := range []string{"", "WAIT", "ALARM"} {
		if r := ReadingOf(map[string]string{"ups.status": s}); r.Power != PowerUnknown {
			t.Errorf("status %q: power %q", s, r.Power)
		}
	}
}

func TestPasswordNeverSentInPlaintextWithoutConsent(t *testing.T) {
	f := newFake(t, nil, replies())
	f.restricted = true
	o := f.opts()
	o.Username, o.Password = "monitor", "s3cret"
	c, err := Dial(context.Background(), o)
	if err != nil {
		t.Fatal(err)
	}
	if c.Encrypted() {
		t.Fatal("not encrypted")
	}
	if _, err := c.List(); !errors.Is(err, ErrAccess) {
		t.Fatalf("err = %v", err)
	}
	_ = c.Close()
	cmds, _ := f.seen()
	for _, l := range cmds {
		if strings.Contains(l, "s3cret") {
			t.Fatalf("password sent in clear without consent: %v", cmds)
		}
	}

	o.AllowPlaintext = true
	c, err = Dial(context.Background(), o)
	if err != nil {
		t.Fatal(err)
	}
	if upses, err := c.List(); err != nil || len(upses) != 2 {
		t.Fatalf("after signing in: %v %v", upses, err)
	}
	_ = c.Close()
	cmds, _ = f.seen()
	if !slices.Contains(cmds, `PASSWORD "s3cret"`) || !slices.Contains(cmds, `USERNAME "monitor"`) {
		t.Fatalf("credentials not sent: %v", cmds)
	}
	readCommandsOnly(t, cmds)
}

func TestPasswordStaysWithAServerThatDoesNotAskForIt(t *testing.T) {
	f := newFake(t, testCert(t), replies())
	o := f.opts()
	o.Username, o.Password = "monitor", "s3cret"
	c, err := Dial(context.Background(), o)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.List(); err != nil {
		t.Fatal(err)
	}
	_ = c.Close()
	cmds, _ := f.seen()
	for _, l := range cmds {
		if strings.HasPrefix(l, "PASSWORD") || strings.HasPrefix(l, "USERNAME") {
			t.Fatalf("credentials sent unasked: %v", cmds)
		}
	}
}

func TestBrokenStartTLSAnswerIsNotTakenAsNoTLS(t *testing.T) {
	f := newFake(t, nil, map[string][]string{})
	f.tls = nil
	f.startTLS = strings.Repeat("a", 5000)
	if _, err := Dial(context.Background(), f.opts()); !errors.Is(err, ErrProtocol) {
		t.Fatalf("err = %v", err)
	}
}

func TestStartTLSIsUsedAndPinned(t *testing.T) {
	f := newFake(t, testCert(t), replies())
	o := f.opts()
	o.Username, o.Password = "monitor", "s3cret"
	c, err := Dial(context.Background(), o)
	if err != nil {
		t.Fatal(err)
	}
	if !c.Encrypted() || len(c.Fingerprint()) != 64 {
		t.Fatalf("encrypted=%v fingerprint=%q", c.Encrypted(), c.Fingerprint())
	}
	if _, err := c.List(); err != nil {
		t.Fatal(err)
	}
	pin := c.Fingerprint()
	_ = c.Close()
	_, plain := f.seen()
	if len(plain) != 1 || plain[0] != "STARTTLS" {
		t.Fatalf("in clear: %v", plain)
	}

	o.Pin = pin
	c, err = Dial(context.Background(), o)
	if err != nil {
		t.Fatal(err)
	}
	_ = c.Close()

	other := newFake(t, testCert(t), replies())
	oo := other.opts()
	oo.Username, oo.Password, oo.Pin = "monitor", "s3cret", pin
	if _, err := Dial(context.Background(), oo); !errors.Is(err, ErrCertificateChanged) {
		t.Fatalf("err = %v", err)
	}
	cmds, _ := other.seen()
	if len(cmds) != 1 {
		t.Fatalf("nothing may follow a wrong certificate: %v", cmds)
	}

	// A server that was encrypted and no longer offers TLS gets nothing.
	down := newFake(t, nil, replies())
	do := down.opts()
	do.Username, do.Password, do.Pin, do.AllowPlaintext = "monitor", "s3cret", pin, true
	if _, err := Dial(context.Background(), do); !errors.Is(err, ErrTLSRefused) {
		t.Fatalf("err = %v", err)
	}
}

func TestErrors(t *testing.T) {
	for reply, want := range map[string]error{
		"ERR ACCESS-DENIED":        ErrAccess,
		"ERR INVALID-PASSWORD":     ErrAccess,
		"ERR USERNAME-REQUIRED":    ErrAccess,
		"ERR DATA-STALE":           ErrStale,
		"ERR DRIVER-NOT-CONNECTED": ErrStale,
		"ERR UNKNOWN-UPS":          ErrUnknownUPS,
		"HTTP/1.1 400 Bad Request": ErrProtocol,
		"BEGIN LIST VAR rack\nVAR other x \"1\"\nEND LIST VAR rack":             ErrProtocol,
		"BEGIN LIST VAR rack\nVAR rack x \"" + strings.Repeat("a", 5000) + "\"": ErrProtocol,
	} {
		f := newFake(t, nil, map[string][]string{"LIST VAR rack": {reply}})
		c, err := Dial(context.Background(), f.opts())
		if err != nil {
			t.Fatal(err)
		}
		if _, err := c.Vars("rack"); !errors.Is(err, want) {
			t.Errorf("%.40q: err = %v, want %v", reply, err, want)
		}
		_ = c.Close()
	}
}

func TestEndlessAnswersAreCut(t *testing.T) {
	rows := []string{"BEGIN LIST VAR rack"}
	for i := range 3000 {
		rows = append(rows, fmt.Sprintf(`VAR rack v%d "1"`, i))
	}
	f := newFake(t, nil, map[string][]string{"LIST VAR rack": rows, "LIST UPS": {"BEGIN LIST UPS"}})
	o := f.opts()
	o.Timeout = 300 * time.Millisecond
	c, err := Dial(context.Background(), o)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.Vars("rack"); !errors.Is(err, ErrProtocol) {
		t.Fatalf("too many rows: %v", err)
	}
	c, err = Dial(context.Background(), o)
	if err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	if _, err := c.List(); !errors.Is(err, ErrUnreachable) {
		t.Fatalf("silent server: %v", err)
	}
	if time.Since(start) > 2*time.Second {
		t.Fatal("no time limit")
	}
}

func TestForeignTextIsCleanedAndNamesCannotInjectCommands(t *testing.T) {
	f := newFake(t, nil, map[string][]string{"LIST UPS": list("UPS",
		"UPS ok \"a\x1b[31mb\u202ec\"", `UPS bad;name "x"`)})
	c, err := Dial(context.Background(), f.opts())
	if err != nil {
		t.Fatal(err)
	}
	upses, err := c.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(upses) != 1 || upses[0].Description != "a[31mbc" {
		t.Fatalf("upses = %+v", upses)
	}
	if _, err := c.Vars("rack\nSET VAR rack x 1"); !errors.Is(err, ErrUnknownUPS) {
		t.Fatalf("err = %v", err)
	}
	_ = c.Close()
	o := f.opts()
	o.Username, o.AllowPlaintext = "x\nINSTCMD rack load.off", true
	if _, err := Dial(context.Background(), o); !errors.Is(err, ErrAccess) {
		t.Fatalf("err = %v", err)
	}
	cmds, _ := f.seen()
	readCommandsOnly(t, cmds)
}

func TestUnreachable(t *testing.T) {
	ln, _ := net.Listen("tcp", "127.0.0.1:0")
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()
	_, err := Dial(context.Background(), Options{Host: "127.0.0.1", Port: port, Timeout: time.Second})
	if !errors.Is(err, ErrUnreachable) {
		t.Fatalf("err = %v", err)
	}
}

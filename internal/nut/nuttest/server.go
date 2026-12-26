// SPDX-License-Identifier: AGPL-3.0-only

// Package nuttest is a minimal in-process upsd for tests of code that uses
// internal/nut. Tests against a real upsd with the dummy-ups driver are in
// tests/nut.
package nuttest

import (
	"bufio"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"fmt"
	"maps"
	"math/big"
	"net"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// Server answers LIST UPS and LIST VAR and records every command.
type Server struct {
	Host string
	Port int

	ln         net.Listener
	mu         sync.Mutex
	ups        map[string]map[string]string
	errs       map[string]string // UPS name -> ERR code
	commands   []string
	restricted bool
	cert       *tls.Certificate // nil: STARTTLS is refused
}

// New starts a server that is closed with the test.
func New(t testing.TB) *Server {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	s := &Server{Host: "127.0.0.1", Port: ln.Addr().(*net.TCPAddr).Port, ln: ln,
		ups: map[string]map[string]string{}, errs: map[string]string{}}
	t.Cleanup(s.Close)
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go s.serve(c)
		}
	}()
	return s
}

// Close stops listening: the server is unreachable afterwards.
func (s *Server) Close() { _ = s.ln.Close() }

// Set replaces the variables of a UPS; status is ups.status.
func (s *Server) Set(name, status string, kv ...string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	v := map[string]string{"ups.status": status}
	for i := 0; i+1 < len(kv); i += 2 {
		v[kv[i]] = kv[i+1]
	}
	s.ups[name] = v
	delete(s.errs, name)
}

// Fail answers requests for name with "ERR code".
func (s *Server) Fail(name, code string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.errs[name] = code
}

// Remove drops a UPS from the list.
func (s *Server) Remove(name string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.ups, name)
}

// Commands returns everything received.
func (s *Server) Commands() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.commands)
}

// Restrict refuses listing until a password was given.
func (s *Server) Restrict() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.restricted = true
}

// NewCertificate offers STARTTLS with a fresh self-signed certificate.
func (s *Server) NewCertificate(t testing.TB) {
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
	s.mu.Lock()
	defer s.mu.Unlock()
	s.cert = &tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key}
}

func (s *Server) serve(c net.Conn) {
	defer func() { _ = c.Close() }()
	r := bufio.NewReader(c)
	signedIn := false
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return
		}
		line = strings.TrimRight(line, "\r\n")
		s.mu.Lock()
		cert, denied := s.cert, s.restricted && !signedIn && strings.HasPrefix(line, "LIST ")
		s.mu.Unlock()
		signedIn = signedIn || strings.HasPrefix(line, "PASSWORD ")
		reply := s.answer(line)
		switch {
		case line == "STARTTLS" && cert != nil:
			_, _ = fmt.Fprint(c, "OK STARTTLS\n")
			tc := tls.Server(c, &tls.Config{Certificates: []tls.Certificate{*cert}})
			c, r = tc, bufio.NewReader(tc)
			continue
		case denied:
			reply = "ERR ACCESS-DENIED\n"
		}
		_, _ = fmt.Fprint(c, reply)
		if line == "LOGOUT" {
			return
		}
	}
}

func (s *Server) answer(line string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.commands = append(s.commands, line)
	var b strings.Builder
	switch {
	case line == "STARTTLS":
		return "ERR FEATURE-NOT-CONFIGURED\n"
	case line == "LOGOUT":
		return "OK Goodbye\n"
	case strings.HasPrefix(line, "USERNAME "), strings.HasPrefix(line, "PASSWORD "):
		return "OK\n"
	case line == "LIST UPS":
		b.WriteString("BEGIN LIST UPS\n")
		for _, n := range slices.Sorted(maps.Keys(s.ups)) {
			fmt.Fprintf(&b, "UPS %s %s\n", n, strconv.Quote("Test "+n))
		}
		b.WriteString("END LIST UPS\n")
	case strings.HasPrefix(line, "LIST VAR "):
		n := strings.TrimPrefix(line, "LIST VAR ")
		if code := s.errs[n]; code != "" {
			return "ERR " + code + "\n"
		}
		vars, ok := s.ups[n]
		if !ok {
			return "ERR UNKNOWN-UPS\n"
		}
		fmt.Fprintf(&b, "BEGIN LIST VAR %s\n", n)
		for _, k := range slices.Sorted(maps.Keys(vars)) {
			fmt.Fprintf(&b, "VAR %s %s %s\n", n, k, strconv.Quote(vars[k]))
		}
		fmt.Fprintf(&b, "END LIST VAR %s\n", n)
	default:
		return "ERR UNKNOWN-COMMAND\n"
	}
	return b.String()
}

// SPDX-License-Identifier: AGPL-3.0-only

// Package sftptest runs an in-process SFTP server (golang.org/x/crypto/ssh
// and github.com/pkg/sftp) on 127.0.0.1 for tests. It accepts the user
// "backup" with Password or, after SetUserKey, that public key.
package sftptest

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"net"
	"sync"
	"testing"

	"github.com/pkg/sftp"
	"golang.org/x/crypto/ssh"
)

// User is the only accepted login.
const User = "backup"

// Server is a running test server; t.Cleanup stops it.
type Server struct {
	Addr        string
	Root        string // a fresh temporary directory for the test's files
	HostSigner  ssh.Signer
	Fingerprint string // SHA256 fingerprint of the host key
	Password    string

	ln      net.Listener
	wg      sync.WaitGroup
	mu      sync.Mutex
	conns   []net.Conn
	userKey ssh.PublicKey
}

// NewSigner returns a fresh ed25519 signer and its PKCS#8 PEM encoding.
func NewSigner(t testing.TB) (ssh.Signer, []byte) {
	t.Helper()
	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	der, err := x509.MarshalPKCS8PrivateKey(priv)
	if err != nil {
		t.Fatal(err)
	}
	pemb := pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der})
	s, err := ssh.ParsePrivateKey(pemb)
	if err != nil {
		t.Fatal(err)
	}
	return s, pemb
}

// Start starts a server.
func Start(t testing.TB) *Server {
	t.Helper()
	hs, _ := NewSigner(t)
	s := &Server{Root: t.TempDir(), HostSigner: hs, Fingerprint: ssh.FingerprintSHA256(hs.PublicKey()), Password: "pw"}
	cfg := &ssh.ServerConfig{
		PasswordCallback: func(c ssh.ConnMetadata, p []byte) (*ssh.Permissions, error) {
			if c.User() == User && string(p) == s.Password {
				return nil, nil
			}
			return nil, errors.New("denied")
		},
		PublicKeyCallback: func(c ssh.ConnMetadata, k ssh.PublicKey) (*ssh.Permissions, error) {
			s.mu.Lock()
			uk := s.userKey
			s.mu.Unlock()
			if uk != nil && c.User() == User && string(k.Marshal()) == string(uk.Marshal()) {
				return nil, nil
			}
			return nil, errors.New("denied")
		},
	}
	cfg.AddHostKey(hs)
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	s.ln, s.Addr = ln, ln.Addr().String()
	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		for {
			nc, err := ln.Accept()
			if err != nil {
				return
			}
			s.mu.Lock()
			s.conns = append(s.conns, nc)
			s.mu.Unlock()
			s.wg.Add(1)
			go func() { defer s.wg.Done(); s.serve(nc, cfg) }()
		}
	}()
	t.Cleanup(s.Stop)
	return s
}

// SetUserKey accepts key for User.
func (s *Server) SetUserKey(key ssh.PublicKey) {
	s.mu.Lock()
	s.userKey = key
	s.mu.Unlock()
}

// Stop closes the listener and every connection and waits for them.
func (s *Server) Stop() {
	_ = s.ln.Close()
	s.DropConns()
	s.wg.Wait()
}

// DropConns closes every open connection (the listener keeps accepting).
func (s *Server) DropConns() {
	s.mu.Lock()
	for _, c := range s.conns {
		_ = c.Close()
	}
	s.conns = nil
	s.mu.Unlock()
}

func (s *Server) serve(nc net.Conn, cfg *ssh.ServerConfig) {
	sc, chans, reqs, err := ssh.NewServerConn(nc, cfg)
	if err != nil {
		return
	}
	defer sc.Close()
	go ssh.DiscardRequests(reqs)
	for nch := range chans {
		if nch.ChannelType() != "session" {
			_ = nch.Reject(ssh.UnknownChannelType, "no")
			continue
		}
		ch, creqs, err := nch.Accept()
		if err != nil {
			return
		}
		go func() {
			for r := range creqs {
				ok := r.Type == "subsystem" && len(r.Payload) >= 8 && string(r.Payload[4:]) == "sftp"
				_ = r.Reply(ok, nil)
				if ok {
					go func() {
						srv, err := sftp.NewServer(ch)
						if err == nil {
							_ = srv.Serve()
						}
						_ = ch.Close()
					}()
				}
			}
		}()
	}
}

// SPDX-License-Identifier: AGPL-3.0-only

package provision

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/binary"
	"io"
	"net"
	"strconv"
	"strings"
	"testing"
	"time"

	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/knownhosts"
)

// failingSSHServer answers one exec request: it echoes stdin to stderr (so a
// token on stdin would leak into the output), writes the given stderr and
// exits with the given status.
func failingSSHServer(t *testing.T, stderr string, status uint32) (string, int, Credential) {
	t.Helper()
	_, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	signer, err := ssh.NewSignerFromKey(key)
	if err != nil {
		t.Fatal(err)
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = ln.Close() })
	go func() {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		cfg := &ssh.ServerConfig{NoClientAuth: true}
		cfg.AddHostKey(signer)
		sc, channels, requests, err := ssh.NewServerConn(conn, cfg)
		if err != nil {
			return
		}
		defer sc.Close()
		go ssh.DiscardRequests(requests)
		for nc := range channels {
			ch, reqs, err := nc.Accept()
			if err != nil {
				return
			}
			for req := range reqs {
				if req.Type != "exec" {
					_ = req.Reply(false, nil)
					continue
				}
				_ = req.Reply(true, nil)
				in, _ := io.ReadAll(ch)
				_, _ = ch.Stderr().Write(in)
				_, _ = ch.Stderr().Write([]byte(stderr))
				var b [4]byte
				binary.BigEndian.PutUint32(b[:], status)
				_, _ = ch.SendRequest("exit-status", false, b[:])
				_ = ch.Close()
				return
			}
		}
	}()
	host, portText, _ := net.SplitHostPort(ln.Addr().String())
	port, _ := strconv.Atoi(portText)
	return host, port, Credential{Password: "test", KnownHosts: knownhosts.Line([]string{ln.Addr().String()}, signer.PublicKey())}
}

func TestSSHRunnerFailureKeepsExitStatusAndOutputTail(t *testing.T) {
	long := strings.Repeat("noise line\n", 7000) // beyond the 64 KiB output cap
	host, port, cred := failingSSHServer(t, long+"useradd: cannot open /etc/passwd\x1b[0m\nsudoers validation failed\n", 3)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, err := (SSHRunner{Port: port, Timeout: 2 * time.Second}).Run(ctx, Host{Address: host, User: "u"}, cred, "false", "SECRET-TOKEN-123\n")
	if err == nil {
		t.Fatal("failed command succeeded")
	}
	msg := err.Error()
	for _, want := range []string{"remote command failed", "exit 3", "useradd: cannot open /etc/passwd", "sudoers validation failed"} {
		if !strings.Contains(msg, want) {
			t.Fatalf("missing %q in %q", want, msg)
		}
	}
	if strings.Contains(msg, "SECRET-TOKEN-123") || strings.Contains(msg, "\x1b") || strings.Contains(msg, "\n") {
		t.Fatalf("unsafe error text: %q", msg)
	}
	if len(msg) > 600 {
		t.Fatalf("error text not bounded (%d bytes): %q", len(msg), msg)
	}
}

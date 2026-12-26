// SPDX-License-Identifier: AGPL-3.0-only

package main

import (
	"context"
	"crypto/tls"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/agent"
	"github.com/MagicalWig34653/db-cluster-manager/internal/certs"
	"github.com/MagicalWig34653/db-cluster-manager/internal/patch"
)

// The native agent must refuse a revoked manager certificate also over a
// connection that was opened before the revocation.
func TestPatchAgentRevocationAppliesToOpenConnection(t *testing.T) {
	useFakes(t)
	es := newEnrollServer(t)
	dir := t.TempDir()
	tokenFile := filepath.Join(dir, "token")
	if err := os.WriteFile(tokenFile, []byte(es.plain), 0o600); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	addr, done := make(chan string, 1), make(chan error, 1)
	args := []string{"-listen", "127.0.0.1:0", "-state", filepath.Join(dir, "state"), "-installation", "inst-1", "-manager-url", es.url,
		"-ca-fingerprint", certs.Fingerprint(es.ca.Certificate()), "-host-id", "node1", "-enroll-token-file", tokenFile}
	go func() { done <- runPatch(ctx, args, io.Discard, io.Discard, func(a string) { addr <- a }) }()
	var base string
	select {
	case a := <-addr:
		base = "https://" + a
	case err := <-done:
		cancel()
		t.Fatal(err)
	case <-time.After(10 * time.Second):
		cancel()
		t.Fatal("not ready")
	}
	defer func() { cancel(); <-done }()

	iss, err := es.ca.Issue(context.Background(), certs.Request{Kind: certs.KindClient, CommonName: "manager",
		URIs: []*url.URL{certs.ManagerURI("inst-1")}, Validity: time.Hour})
	if err != nil {
		t.Fatal(err)
	}
	kp, _ := iss.TLSCertificate()
	tc, err := agent.ClientTLSConfig(agent.MTLSClientConfig{Certificate: func() (*tls.Certificate, error) { return &kp, nil },
		RootCAs: es.ca.Pool(), AgentIdentity: certs.RuntimeAgentURI("inst-1", "node1", "native")})
	if err != nil {
		t.Fatal(err)
	}
	tr := &http.Transport{TLSClientConfig: tc}
	defer tr.CloseIdleConnections()
	h := patch.HTTPHostAgent{Client: &http.Client{Transport: tr, Timeout: 5 * time.Second}, URL: func(string) (string, bool) { return base, true }}
	if _, err := h.Do(context.Background(), "node1", patch.AgentCommand{Kind: patch.CmdDenyList, Term: 3, DenyRevision: 1,
		DenySerials: []string{kp.Leaf.SerialNumber.Text(16)}}); err != nil {
		t.Fatal(err)
	}
	if _, err := h.Do(context.Background(), "node1", patch.AgentCommand{Kind: patch.CmdDenyList, Term: 3, DenyRevision: 2}); err == nil {
		t.Fatal("command of a revoked certificate accepted over an open connection")
	}
}

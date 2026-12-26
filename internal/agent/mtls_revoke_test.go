// SPDX-License-Identifier: AGPL-3.0-only

package agent

import (
	"context"
	"net/http"
	"net/http/httptrace"
	"sync/atomic"
	"testing"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/certs"
)

// keepAliveClient is a manager client that holds its connection open (the
// production client does not, a hostile holder of the certificate can).
// reused reports whether the last request travelled over an earlier
// connection.
func (e *mtlsEnv) keepAliveClient(t *testing.T) (c *Client, serial string, reused *atomic.Bool) {
	t.Helper()
	mgr := e.ca.issue(t, certs.KindClient, "manager", time.Hour, certs.ManagerURI("inst"))
	tc, err := ClientTLSConfig(MTLSClientConfig{Certificate: static(mgr), RootCAs: e.ca.ca.Pool(), AgentIdentity: certs.AgentURI("inst", "node1")})
	if err != nil {
		t.Fatal(err)
	}
	tr := &http.Transport{TLSClientConfig: tc}
	t.Cleanup(tr.CloseIdleConnections)
	return &Client{BaseURL: "https://" + e.addr, HTTP: &http.Client{Transport: tr, Timeout: 10 * time.Second}}, mgr.Leaf.SerialNumber.Text(16), new(atomic.Bool)
}

func traced(reused *atomic.Bool) context.Context {
	return httptrace.WithClientTrace(context.Background(), &httptrace.ClientTrace{
		GotConn: func(i httptrace.GotConnInfo) { reused.Store(i.Reused) }})
}

func createVolumeCmd(t *testing.T, f *fixture, step, name string) Command {
	return Command{Term: 3, OpID: "op", StepID: step, Kind: KindCreateVolume,
		Args: mustArgs(t, CreateVolumeArgs{Volume: name, VolumeRoot: f.volume(name), Labels: map[string]string{LabelCluster: "c1", LabelNode: "u1"}})}
}

func TestMTLSRevocationAppliesToOpenConnection(t *testing.T) {
	f := newFixture(t)
	env := startMTLS(t, f.exec)
	c, serial, reused := env.keepAliveClient(t)
	if _, err := c.Handle(traced(reused), createVolumeCmd(t, f, "s1", "shop-n1")); err != nil {
		t.Fatal(err)
	}
	env.revoke(serial)
	before := len(f.docker.Calls())
	_, err := c.Handle(traced(reused), createVolumeCmd(t, f, "s2", "shop-n2"))
	if !reused.Load() {
		t.Fatal("test setup: the second command did not reuse the connection")
	}
	if err == nil {
		t.Fatal("command of a revoked certificate accepted over an open connection")
	}
	if after := len(f.docker.Calls()); after != before {
		t.Fatalf("revoked command reached Docker: %v", f.docker.Calls()[before:])
	}
}

// blockingDocker holds CreateVolume of one volume until released.
type blockingDocker struct {
	DockerAPI
	name             string
	entered, release chan struct{}
}

func (b *blockingDocker) CreateVolume(ctx context.Context, spec VolumeSpec) error {
	if spec.Name == b.name {
		close(b.entered)
		<-b.release
	}
	return b.DockerAPI.CreateVolume(ctx, spec)
}

// A command that is still waiting for the executor when the certificate is
// revoked must not run afterwards.
func TestMTLSRevocationAppliesToQueuedCommand(t *testing.T) {
	f := newFixture(t)
	bd := &blockingDocker{DockerAPI: f.docker, name: "shop-n1", entered: make(chan struct{}), release: make(chan struct{})}
	f.exec.docker = bd
	env := startMTLS(t, f.exec)
	c, serial, _ := env.keepAliveClient(t)
	first, second := make(chan error, 1), make(chan error, 1)
	go func() { _, err := c.Handle(context.Background(), createVolumeCmd(t, f, "s1", "shop-n1")); first <- err }()
	select {
	case <-bd.entered:
	case err := <-first:
		t.Fatal("test setup: the first command did not block:", err)
	}
	c2, serial2, _ := env.keepAliveClient(t)
	go func() {
		_, err := c2.Handle(context.Background(), createVolumeCmd(t, f, "s2", "shop-n2"))
		second <- err
	}()
	// Give the second command time to pass the handler and queue.
	time.Sleep(300 * time.Millisecond)
	env.revoke(serial)
	env.revoke(serial2)
	close(bd.release)
	<-first
	if err := <-second; err == nil {
		t.Fatal("queued command of a revoked certificate ran")
	}
	for _, call := range f.docker.Calls() {
		if call == "create-volume shop-n2" {
			t.Fatalf("revoked command reached Docker: %v", f.docker.Calls())
		}
	}
}

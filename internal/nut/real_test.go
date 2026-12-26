// SPDX-License-Identifier: AGPL-3.0-only

package nut_test

import (
	"context"
	"errors"
	"net"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/nut"
)

// The tests in this file talk to a real NUT server with the dummy-ups driver.
// tests/nut/run.sh starts it and sets the variables.

type realServer struct {
	t         *testing.T
	options   nut.Options
	container string
}

func newRealServer(t *testing.T, addrVar, containerVar string) realServer {
	t.Helper()
	addr, container := os.Getenv(addrVar), os.Getenv(containerVar)
	if addr == "" || container == "" {
		t.Skip("no NUT test server (tests/nut/run.sh)")
	}
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		t.Fatal(err)
	}
	p, err := strconv.Atoi(port)
	if err != nil {
		t.Fatal(err)
	}
	return realServer{t: t, options: nut.Options{Host: host, Port: p}, container: container}
}

func (s realServer) docker(script string) {
	s.t.Helper()
	out, err := exec.Command("docker", "exec", s.container, "sh", "-c", script).CombinedOutput()
	if err != nil {
		s.t.Fatalf("docker exec: %v: %s", err, out)
	}
}

// set replaces the values the simulated UPS reports.
func (s realServer) set(ups string, lines ...string) {
	s.t.Helper()
	// The driver rereads the file when its time changes, at second resolution.
	time.Sleep(1100 * time.Millisecond)
	s.docker("printf '%s\\n' '" + strings.Join(lines, "' '") + "' > /etc/nut/" + ups + ".dev")
}

func (s realServer) read(ups string) (nut.Reading, error) {
	c, err := nut.Dial(context.Background(), s.options)
	if err != nil {
		return nut.Reading{}, err
	}
	defer func() { _ = c.Close() }()
	vars, err := c.Vars(ups)
	if err != nil {
		return nut.Reading{}, err
	}
	return nut.ReadingOf(vars), nil
}

// wait reads until ok accepts the answer.
func (s realServer) wait(what, ups string, ok func(nut.Reading, error) bool) nut.Reading {
	s.t.Helper()
	deadline := time.Now().Add(30 * time.Second)
	for {
		r, err := s.read(ups)
		if ok(r, err) {
			return r
		}
		if time.Now().After(deadline) {
			s.t.Fatalf("%s: last answer %+v, %v", what, r, err)
		}
		time.Sleep(300 * time.Millisecond)
	}
}

func is(v *float64, want float64) bool { return v != nil && *v == want }

func TestRealServerStates(t *testing.T) {
	s := newRealServer(t, "NUT_TEST_ADDR", "NUT_TEST_CONTAINER")

	c, err := nut.Dial(context.Background(), s.options)
	if err != nil {
		t.Fatal(err)
	}
	list, err := c.List()
	if err != nil || len(list) != 2 || c.Encrypted() {
		t.Fatalf("list %+v, encrypted %v, %v", list, c.Encrypted(), err)
	}
	_ = c.Close()

	s.wait("mains", "rack", func(r nut.Reading, err error) bool {
		return err == nil && r.Power == nut.PowerLine && !r.BatteryLow && is(r.Charge, 100) && is(r.RuntimeSeconds, 1800) && is(r.Load, 23)
	})
	s.set("rack", "ups.status: OB DISCHRG", "battery.charge: 71", "battery.runtime: 900", "ups.load: 30")
	s.wait("on battery", "rack", func(r nut.Reading, err error) bool {
		return err == nil && r.Power == nut.PowerBattery && !r.BatteryLow && is(r.Charge, 71) && is(r.RuntimeSeconds, 900)
	})
	s.set("rack", "ups.status: OB LB", "battery.charge: 9", "battery.runtime: 60", "ups.load: 30")
	s.wait("battery low", "rack", func(r nut.Reading, err error) bool {
		return err == nil && r.Power == nut.PowerBattery && r.BatteryLow && is(r.Charge, 9)
	})
	s.set("rack", "ups.status: OL CHRG RB", "battery.charge: 30", "battery.runtime: 500", "ups.load: 20")
	s.wait("replace battery", "rack", func(r nut.Reading, err error) bool {
		return err == nil && r.Power == nut.PowerLine && r.BatteryReplace
	})

	r := s.wait("missing values", "office", func(r nut.Reading, err error) bool { return err == nil && r.Power == nut.PowerLine })
	if r.Charge != nil || r.RuntimeSeconds != nil || r.Load != nil {
		t.Fatalf("values the device does not report: %+v", r)
	}

	if _, err := s.read("nosuchups"); !errors.Is(err, nut.ErrUnknownUPS) {
		t.Fatalf("unknown UPS: %v", err)
	}

	pinned := s.options
	pinned.Pin = strings.Repeat("0", 64)
	if _, err := nut.Dial(context.Background(), pinned); !errors.Is(err, nut.ErrTLSRefused) {
		t.Fatalf("pinned server without TLS: %v", err)
	}

	// The UPS is disconnected from the server: its values are not current.
	s.docker("upsdrvctl -u root stop rack")
	s.wait("disconnected", "rack", func(_ nut.Reading, err error) bool { return errors.Is(err, nut.ErrStale) })

	// The server itself is gone.
	if out, err := exec.Command("docker", "stop", "-t", "1", s.container).CombinedOutput(); err != nil {
		t.Fatalf("docker stop: %v: %s", err, out)
	}
	defer func() {
		if out, err := exec.Command("docker", "start", s.container).CombinedOutput(); err != nil {
			t.Errorf("docker start: %v: %s", err, out)
		}
	}()
	if _, err := nut.Dial(context.Background(), s.options); !errors.Is(err, nut.ErrUnreachable) {
		// The port proxy may still accept and then close.
		if _, err := s.read("rack"); !errors.Is(err, nut.ErrUnreachable) {
			t.Fatalf("stopped server: %v", err)
		}
	}
}

func TestRealServerSTARTTLS(t *testing.T) {
	s := newRealServer(t, "NUT_TEST_TLS_ADDR", "NUT_TEST_TLS_CONTAINER")
	// Invented values: upsd has no accounts here and accepts any for reading.
	s.options.Username, s.options.Password = "test", "not-a-real-password"
	c, err := nut.Dial(context.Background(), s.options)
	if err != nil {
		t.Fatal(err)
	}
	if !c.Encrypted() || len(c.Fingerprint()) != 64 {
		t.Fatalf("encrypted %v fingerprint %q", c.Encrypted(), c.Fingerprint())
	}
	if list, err := c.List(); err != nil || len(list) != 2 {
		t.Fatalf("list over TLS: %+v %v", list, err)
	}
	s.options.Pin = c.Fingerprint()
	_ = c.Close()
	s.wait("pinned certificate", "rack", func(r nut.Reading, err error) bool { return err == nil && r.Power == nut.PowerLine })

	s.options.Pin = strings.Repeat("0", 64)
	if _, err := nut.Dial(context.Background(), s.options); !errors.Is(err, nut.ErrCertificateChanged) {
		t.Fatalf("other certificate: %v", err)
	}
}

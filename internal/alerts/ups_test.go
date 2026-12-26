// SPDX-License-Identifier: AGPL-3.0-only

package alerts

import (
	"strings"
	"testing"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/collect"
)

func upsRule(t *testing.T, id string) Rule {
	t.Helper()
	for _, r := range DefaultRules() {
		if r.ID == id {
			return r
		}
	}
	t.Fatalf("no default rule %q", id)
	return Rule{}
}

var rack = []string{"ups", "srv1.rack", "name", "Server rack"}

func TestPowerFailureIsReportedAtOnce(t *testing.T) {
	e := newEnv(t, []Rule{upsRule(t, "ups-on-battery")}, nil)
	e.put(collect.MUPSOnBattery, 1, rack...)
	ev := e.eval()
	if len(ev) != 1 || ev[0].Kind != KindFiring || ev[0].Resource != "ups/srv1.rack" || !strings.Contains(ev[0].Message, "Server rack") {
		t.Fatalf("first outage: %+v", ev)
	}
}

// The exact sentences: the web interface translates them by their wording.
func TestSingleFlickerIsNamedInTheSingular(t *testing.T) {
	e := newEnv(t, []Rule{upsRule(t, "ups-on-battery")}, nil)
	var last string
	for _, s := range []struct {
		v     float64
		after time.Duration
	}{{1, 0}, {0, 5 * time.Second}, {1, 5 * time.Second}, {0, 5 * time.Second}, {0, 70 * time.Second}} {
		e.advance(s.after)
		e.put(collect.MUPSOnBattery, s.v, rack...)
		for _, ev := range e.eval() {
			last = ev.Message
		}
	}
	if !strings.HasSuffix(last, ": Power is back (after 1 more short interruption)") {
		t.Fatalf("message %q", last)
	}
}

func TestFlickerIsSummarised(t *testing.T) {
	e := newEnv(t, []Rule{upsRule(t, "ups-on-battery")}, nil)
	var all []string
	step := func(v float64, after time.Duration) {
		e.advance(after)
		e.put(collect.MUPSOnBattery, v, rack...)
		for _, ev := range e.eval() {
			all = append(all, ev.Kind+" "+ev.Message)
		}
	}
	step(1, 0)
	for range 4 { // four short flickers within a few seconds each
		step(0, 5*time.Second)
		step(1, 5*time.Second)
	}
	if len(all) != 1 {
		t.Fatalf("flicker must not repeat the outage: %q", all)
	}
	step(0, 5*time.Second)
	step(0, 30*time.Second)
	if len(all) != 1 {
		t.Fatalf("power back only after it stayed back: %q", all)
	}
	step(0, 40*time.Second)
	if len(all) != 2 || !strings.HasPrefix(all[1], KindResolved) || !strings.HasSuffix(all[1], ": Power is back (after 4 more short interruptions)") {
		t.Fatalf("summary: %q", all)
	}
	step(1, time.Second)
	if len(all) != 3 {
		t.Fatalf("a new outage after the pause is reported at once: %q", all)
	}
}

func TestNoUPSAndMissingValuesStayQuiet(t *testing.T) {
	var rules []Rule
	for _, id := range []string{"ups-on-battery", "ups-battery-low", "ups-battery-replace", "ups-unreachable"} {
		rules = append(rules, upsRule(t, id))
	}
	e := newEnv(t, rules, nil)
	for range 5 {
		if ev := e.eval(); len(ev) != 0 {
			t.Fatalf("no UPS configured: %+v", ev)
		}
		e.advance(time.Hour)
	}
}

func TestOutageStaysWhileUnreachableAndForgetsRemovedUPS(t *testing.T) {
	e := newEnv(t, []Rule{upsRule(t, "ups-on-battery"), upsRule(t, "ups-unreachable")}, nil)
	e.put(collect.MUPSOnBattery, 1, rack...)
	e.put(collect.MUPSUp, 1, rack...)
	e.eval()
	var got []string
	for range 4 {
		e.advance(20 * time.Second)
		e.put(collect.MUPSUp, 0, rack...)
		for _, ev := range e.eval() {
			got = append(got, ev.Kind+" "+ev.Details["rule"])
		}
	}
	if len(got) != 1 || got[0] != KindFiring+" ups-unreachable" {
		t.Fatalf("unreachable: %q", got)
	}
	if state(t, e, "ups-on-battery") != StateFiring {
		t.Fatalf("outage must not resolve on missing data")
	}
	e.ev.Retain("ups", func(string) bool { return false })
	e.advance(2 * time.Hour)
	if ev := e.eval(); len(ev) != 0 {
		t.Fatalf("removed UPS still reports: %+v", ev)
	}
}

// SPDX-License-Identifier: AGPL-3.0-only

package alerts

import (
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/collect"
	"github.com/MagicalWig34653/db-cluster-manager/internal/notify"
)

// DefaultRules is the proposed starting rule set for Galera clusters. The
// thresholds are starting values, not measured ones; they are configurable by
// replacing or disabling rules in the manager settings.
func DefaultRules() []Rule {
	return append(UPSRules(), []Rule{
		{ID: "galera-cluster-size-low", Summary: "Galera cluster has fewer nodes than expected",
			Selector: collect.MGaleraSizeDeficit, Cmp: Above, Threshold: 0, For: time.Minute, Severity: notify.SeverityError, Cooldown: time.Hour},
		{ID: "galera-not-primary", Summary: "Galera node is not part of the Primary component",
			Selector: collect.MGaleraPrimary, Cmp: Below, Threshold: 1, For: 30 * time.Second, Severity: notify.SeverityCritical, Cooldown: 30 * time.Minute},
		{ID: "galera-flow-control-high", Summary: "Galera flow control is pausing replication",
			Selector: collect.MGaleraFlowControlPaused, Func: "avg", Window: 2 * time.Minute, Cmp: Above, Threshold: 0.1, For: 2 * time.Minute, Severity: notify.SeverityWarning, Cooldown: time.Hour},
		{ID: "disk-almost-full", Summary: "Database volume is almost full",
			Selector: collect.MHostDiskRatio, Cmp: Above, Threshold: 0.9, For: 5 * time.Minute, Severity: notify.SeverityError, Cooldown: 2 * time.Hour},
		{ID: "backup-too-old", Summary: "Newest backup is older than the policy allows",
			Selector: collect.MBackupAgeRatio, Cmp: Above, Threshold: 1, Severity: notify.SeverityError, Cooldown: 6 * time.Hour},
		{ID: "certificate-expiry-soon", Summary: "Certificate expires within 14 days",
			Selector: collect.MCertExpirySeconds, Cmp: Below, Threshold: 14 * 24 * 3600, Severity: notify.SeverityWarning, Cooldown: 24 * time.Hour},
		{ID: "certificate-expiry-imminent", Summary: "Certificate expires within 3 days",
			Selector: collect.MCertExpirySeconds, Cmp: Below, Threshold: 3 * 24 * 3600, Severity: notify.SeverityCritical, Cooldown: 6 * time.Hour},
		{ID: "target-down", Summary: "A monitored target cannot be observed",
			Selector: collect.MTargetUp, Cmp: Equal, Threshold: 0, For: time.Minute, Severity: notify.SeverityWarning, Cooldown: time.Hour},
		{ID: "proxy-no-writer", Summary: "Routing proxy has no writer",
			Selector: collect.MProxyHasWriter, Cmp: Equal, Threshold: 0, For: 30 * time.Second, Severity: notify.SeverityCritical, Cooldown: 30 * time.Minute},
	}...)
}

// UPSRules are the rules over UPS readings. A power failure fires with the
// first reading; short flickers are summarised by Hold. They are part of
// DefaultRules and can be disabled like the others.
func UPSRules() []Rule {
	ups := func(id, summary, resolved, selector string, cmp Comparator, th float64, sev notify.Severity) Rule {
		return Rule{ID: id, Summary: summary, Resolved: resolved, Selector: selector, Cmp: cmp, Threshold: th, Severity: sev,
			Window: 15 * time.Second, Hold: time.Minute, Quiet: true, Cooldown: 6 * time.Hour}
	}
	unreachable := ups("ups-unreachable", "UPS cannot be reached", "UPS can be reached again", collect.MUPSUp, Below, 1, notify.SeverityWarning)
	unreachable.For = 30 * time.Second
	replace := ups("ups-battery-replace", "UPS battery needs to be replaced", "UPS battery no longer reports a defect", collect.MUPSBatteryReplace, Above, 0, notify.SeverityWarning)
	replace.Cooldown = 7 * 24 * time.Hour
	return []Rule{
		ups("ups-on-battery", "Power failure, running on battery", "Power is back", collect.MUPSOnBattery, Above, 0, notify.SeverityError),
		ups("ups-battery-low", "UPS battery is low", "UPS battery is no longer low", collect.MUPSBatteryLow, Above, 0, notify.SeverityCritical),
		replace,
		unreachable,
	}
}

// Without returns rules minus the given IDs (settings: disabled rules).
func Without(rules []Rule, disabled ...string) []Rule {
	skip := map[string]bool{}
	for _, d := range disabled {
		skip[d] = true
	}
	out := make([]Rule, 0, len(rules))
	for _, r := range rules {
		if !skip[r.ID] {
			out = append(out, r)
		}
	}
	return out
}

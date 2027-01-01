package manager

import (
	"regexp"
	"strings"
	"testing"
)

// Events and notifications are read by people: no configuration keys and no
// database internals (card F9FA128A, H-3).
var internalTerms = regexp.MustCompile(`(?i)autoRecover|seqno|state UUID|\bSST\b|zero.?UUID|bootstrap|wsrep|grastate|enabled=|\bterm \d|Primary component|remove=|rollback_|update state|\btasks?\b|deadline|connection refused|flow control|local state`)

// The web UI replaces operation kinds by their names (web/src/lib/names.ts).
var operationKindText = regexp.MustCompile(`galera/[a-z-]+`)

// The raw node reasons of internal/galera and the collector never reach an event.
func TestPlainNodeReason(t *testing.T) {
	for _, raw := range []string{
		"missing wsrep_cluster_status", "unparsable wsrep_cluster_size", `unexpected wsrep_cluster_status "x"`,
		"cluster status non-Primary", "cluster status Disconnected", "not connected", "not ready", "cluster size 0",
		"local state Joining", "flow control paused 0.42", "no status observed",
		"database unreachable: dial tcp: connection refused", "no answer from agent: context deadline exceeded",
	} {
		got := plainNodeReason(raw)
		if got == "" || got == raw || internalTerms.MatchString(got) || strings.ContainsAny(got, "_:0123456789") {
			t.Errorf("%q reads %q", raw, got)
		}
	}
}

func assertPlainTexts(t *testing.T, s *Service, notes *recordedNotes) {
	t.Helper()
	events, err := List[EventRecord](s.Store(), CollEvents)
	if err != nil {
		t.Fatal(err)
	}
	var texts []string
	for _, e := range events {
		texts = append(texts, e.Value.Message)
	}
	notes.mu.Lock()
	for _, e := range notes.ev {
		texts = append(texts, e.Message)
	}
	notes.mu.Unlock()
	if len(texts) == 0 {
		t.Fatal("no texts to check")
	}
	for _, text := range texts {
		if term := internalTerms.FindString(operationKindText.ReplaceAllString(text, "op")); term != "" {
			t.Errorf("internal term %q in: %s", term, text)
		}
	}
}

package manager

import (
	"regexp"
	"testing"
)

// Events and notifications are read by people: no configuration keys and no
// database internals (card F9FA128A, H-3).
var internalTerms = regexp.MustCompile(`(?i)autoRecover|seqno|state UUID|\bSST\b|zero.?UUID|bootstrap|wsrep|grastate|enabled=|\bterm \d`)

// The web UI replaces operation kinds by their names (web/src/lib/names.ts).
var operationKindText = regexp.MustCompile(`galera/[a-z-]+`)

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

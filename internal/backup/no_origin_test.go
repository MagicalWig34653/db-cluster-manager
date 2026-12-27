// SPDX-License-Identifier: AGPL-3.0-only

package backup

import (
	"errors"
	"strings"
	"testing"
)

// A backup without any proof, e.g. one made before the update, is refused with
// that reason and not with "another installation or recovery key".
func TestMissingProofNamesTheReason(t *testing.T) {
	recovery, err := GenerateRecoveryKey()
	if err != nil {
		t.Fatal(err)
	}
	key, err := recovery.OriginKey()
	if err != nil {
		t.Fatal(err)
	}
	err = key.CheckMAC("p", []byte("x"), "")
	if !errors.Is(err, ErrNoOrigin) || !errors.Is(err, ErrOrigin) {
		t.Fatalf("missing proof: %v", err)
	}
	const want = "backup: this backup has no proof of origin and is refused: it was made before the update that introduced the proof, or this installation did not write it"
	if err.Error() != want {
		t.Fatalf("wording: %q", err)
	}
	// A wrong proof keeps the other reason.
	err = key.CheckMAC("p", []byte("x"), "00")
	if errors.Is(err, ErrNoOrigin) || !errors.Is(err, ErrOrigin) || !strings.Contains(err.Error(), "another recovery key") {
		t.Fatalf("wrong proof: %v", err)
	}
}

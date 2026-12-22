// SPDX-License-Identifier: AGPL-3.0-only

package imageupdate

import (
	"errors"
	"testing"

	"github.com/MagicalWig34653/db-cluster-manager/internal/docstore"
)

func TestStoreWriteConflictIsErrConflict(t *testing.T) {
	s := &Service{KV: &docstore.MemoryKV{}}
	mustBeNew := uint64(0)
	if err := s.put(CollPolicies, "s", Policy{}, &mustBeNew); err != nil {
		t.Fatal(err)
	}
	if err := s.put(CollPolicies, "s", Policy{}, &mustBeNew); !errors.Is(err, ErrConflict) {
		t.Fatalf("got %v, want ErrConflict", err)
	}
}

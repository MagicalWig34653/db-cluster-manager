// SPDX-License-Identifier: AGPL-3.0-only

package patch

import (
	"errors"
	"testing"

	"github.com/MagicalWig34653/db-cluster-manager/internal/docstore"
)

func TestStoreWriteConflictIsErrConflict(t *testing.T) {
	s := &Service{KV: &docstore.MemoryKV{}}
	mustBeNew := uint64(0)
	if err := s.put(CollGroups, "g", Group{ID: "g"}, &mustBeNew); err != nil {
		t.Fatal(err)
	}
	if err := s.put(CollGroups, "g", Group{ID: "g"}, &mustBeNew); !errors.Is(err, ErrConflict) {
		t.Fatalf("got %v, want ErrConflict", err)
	}
}

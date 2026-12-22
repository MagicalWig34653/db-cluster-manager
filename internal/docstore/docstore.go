// SPDX-License-Identifier: AGPL-3.0-only

// Package docstore is the services' view of the replicated metastore document
// store. KV is the minimal interface; MetastoreKV adapts a *metastore.Node (or
// anything with the same methods) and MemoryKV is the test fake. Writes that
// belong together go into one transaction (all or nothing).
package docstore

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"sync"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/metastore"
	"github.com/MagicalWig34653/db-cluster-manager/internal/notify"
)

// KVDoc is one stored document.
type KVDoc struct {
	Key     string
	Version uint64
	Value   json.RawMessage
}

// KVPut is one write of a transaction. IfVersion follows metastore.DocOp:
// nil unconditional, 0 must not exist, otherwise must equal.
type KVPut struct {
	Collection string
	Key        string
	Value      json.RawMessage
	Delete     bool
	IfVersion  *uint64
}

// ErrConflict is returned when a conditional write lost a race.
var ErrConflict = errors.New("docstore: version conflict")

// KV is the document store seen by the services.
type KV interface {
	Get(coll, key string) (KVDoc, bool, error)
	List(coll string) ([]KVDoc, error)
	Txn(puts ...KVPut) error
}

// DocNode is the subset of *metastore.Node used by MetastoreKV.
type DocNode interface {
	Doc(collection, key string) (metastore.Document, bool)
	Docs(collection string) []metastore.Document
	ApplyDocs(ops ...metastore.DocOp) ([]metastore.Document, error)
}

// MetastoreKV stores documents in the Raft metastore. Writes go through
// the leader (metastore.ErrNotLeader on a follower); reads are local.
type MetastoreKV struct{ Node DocNode }

// Get implements KV.
func (m MetastoreKV) Get(coll, key string) (KVDoc, bool, error) {
	d, ok := m.Node.Doc(coll, key)
	if !ok {
		return KVDoc{}, false, nil
	}
	return KVDoc{Key: d.Key, Version: d.Version, Value: d.Value}, true, nil
}

// List implements KV.
func (m MetastoreKV) List(coll string) ([]KVDoc, error) {
	ds := m.Node.Docs(coll)
	out := make([]KVDoc, 0, len(ds))
	for _, d := range ds {
		out = append(out, KVDoc{Key: d.Key, Version: d.Version, Value: d.Value})
	}
	return out, nil
}

// Txn implements KV.
func (m MetastoreKV) Txn(puts ...KVPut) error {
	if len(puts) == 0 {
		return nil
	}
	ops := make([]metastore.DocOp, 0, len(puts))
	for _, p := range puts {
		ops = append(ops, metastore.DocOp{Collection: p.Collection, Key: p.Key, Value: p.Value, Delete: p.Delete, IfVersion: p.IfVersion})
	}
	_, err := m.Node.ApplyDocs(ops...)
	if errors.Is(err, metastore.ErrVersionConflict) {
		return fmt.Errorf("%w: %v", ErrConflict, err)
	}
	return err
}

// MemoryKV is an in-memory KV with the same version semantics (a fake).
type MemoryKV struct {
	mu   sync.Mutex
	rev  uint64
	docs map[string]map[string]KVDoc
}

// Get implements KV.
func (m *MemoryKV) Get(coll, key string) (KVDoc, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	d, ok := m.docs[coll][key]
	return d, ok, nil
}

// List implements KV.
func (m *MemoryKV) List(coll string) ([]KVDoc, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]KVDoc, 0, len(m.docs[coll]))
	for _, d := range m.docs[coll] {
		out = append(out, d)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Key < out[j].Key })
	return out, nil
}

// Txn implements KV.
func (m *MemoryKV) Txn(puts ...KVPut) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.docs == nil {
		m.docs = map[string]map[string]KVDoc{}
	}
	for _, p := range puts {
		if p.IfVersion == nil {
			continue
		}
		d, ok := m.docs[p.Collection][p.Key]
		if (*p.IfVersion == 0 && ok) || (*p.IfVersion != 0 && (!ok || d.Version != *p.IfVersion)) {
			return fmt.Errorf("%w: %s/%s", ErrConflict, p.Collection, p.Key)
		}
	}
	m.rev++
	for _, p := range puts {
		if p.Delete {
			delete(m.docs[p.Collection], p.Key)
			continue
		}
		if m.docs[p.Collection] == nil {
			m.docs[p.Collection] = map[string]KVDoc{}
		}
		m.docs[p.Collection][p.Key] = KVDoc{Key: p.Key, Version: m.rev, Value: append(json.RawMessage(nil), p.Value...)}
	}
	return nil
}

// NewID returns a random document ID with the given prefix.
func NewID(prefix string) string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return prefix + "-" + hex.EncodeToString(b)
}

// Emit sends an event through send (nil: dropped).
func Emit(ctx context.Context, send func(context.Context, notify.Event), now time.Time, sev notify.Severity, kind, resource, msg string, details map[string]string) {
	if send == nil {
		return
	}
	send(ctx, notify.Event{ID: NewID("evt"), Time: now, Severity: sev, Kind: kind, Resource: resource, Message: msg, Details: details})
}

// Get decodes one document into out and returns its version.
func Get(kv KV, coll, key string, out any) (uint64, bool, error) {
	d, ok, err := kv.Get(coll, key)
	if err != nil || !ok {
		return 0, false, err
	}
	return d.Version, true, json.Unmarshal(d.Value, out)
}

// Put writes one document as JSON; ifVersion as in KVPut.
func Put(kv KV, coll, key string, v any, ifVersion *uint64) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return kv.Txn(KVPut{Collection: coll, Key: key, Value: b, IfVersion: ifVersion})
}

// List decodes all documents of a collection.
func List[T any](kv KV, coll string) ([]T, error) {
	docs, err := kv.List(coll)
	if err != nil {
		return nil, err
	}
	out := make([]T, 0, len(docs))
	for _, d := range docs {
		var v T
		if err := json.Unmarshal(d.Value, &v); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, nil
}

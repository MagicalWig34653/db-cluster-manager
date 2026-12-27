// SPDX-License-Identifier: AGPL-3.0-only

package backup

import (
	"crypto/hkdf"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
)

// Origin of backups (ADR 0033).
//
// Encryption for the public half of the recovery key does not show who wrote
// a stream. The origin key proves that a backup was written by this
// installation. It is derived one-way from the recovery key: it cannot open
// any backup, and a restore derives it again from the recovery key alone.
// Backup writers (the manager and the backup jobs) get it in their backend
// configuration; it is never written to a target.

const (
	originKeyPrefix = "dbcmok1:"
	originKeyInfo   = "dbcm-backup-origin-v1"
)

// Errors of origin checks.
var (
	// ErrOrigin: the backup carries no valid proof that this installation
	// wrote it.
	ErrOrigin = errors.New("backup: the origin of this backup cannot be verified (not written by this installation, or another recovery key)")
	// ErrNoOrigin: the backup carries no proof at all, as written before the
	// proof existed. errors.Is(err, ErrOrigin) holds as well.
	ErrNoOrigin error = noOriginError{}
	// ErrOriginKeyFormat reports a malformed origin key string.
	ErrOriginKeyFormat = errors.New("backup: malformed origin key")
)

type noOriginError struct{}

func (noOriginError) Error() string {
	return "backup: this backup has no proof of origin and is refused: it was made before the update that introduced the proof, or this installation did not write it"
}

func (noOriginError) Unwrap() error { return ErrOrigin }

// OriginKey authenticates backups. The zero value is "not configured".
type OriginKey struct {
	// id is the ID of the stream public key of the same recovery key.
	id  string
	key [32]byte
}

// OriginKey derives the origin key of k.
func (k RecoveryKey) OriginKey() (OriginKey, error) {
	pub, err := k.StreamPublicKey()
	if err != nil {
		return OriginKey{}, err
	}
	b, err := hkdf.Key(sha256.New, k[:], nil, originKeyInfo, 32)
	if err != nil {
		return OriginKey{}, fmt.Errorf("backup: derive origin key: %w", err)
	}
	o := OriginKey{id: pub.ID()}
	copy(o.key[:], b)
	return o, nil
}

// IsZero reports that no origin key is configured.
func (o OriginKey) IsZero() bool { return o.id == "" }

// Matches reports that o and the recipient key come from one recovery key.
func (o OriginKey) Matches(pub StreamPublicKey) bool { return !o.IsZero() && o.id == pub.ID() }

// String renders the key as "dbcmok1:<key id>:<base64url>". It is a secret.
func (o OriginKey) String() string {
	if o.IsZero() {
		return ""
	}
	return originKeyPrefix + o.id + ":" + base64.RawURLEncoding.EncodeToString(o.key[:])
}

// ParseOriginKey parses the output of OriginKey.String.
func ParseOriginKey(s string) (OriginKey, error) {
	rest, ok := strings.CutPrefix(strings.TrimSpace(s), originKeyPrefix)
	id, enc, ok2 := strings.Cut(rest, ":")
	raw, err := base64.RawURLEncoding.DecodeString(enc)
	if !ok || !ok2 || id == "" || err != nil || len(raw) != 32 {
		return OriginKey{}, ErrOriginKeyFormat
	}
	o := OriginKey{id: id}
	copy(o.key[:], raw)
	return o, nil
}

// Current implements KeySource, so Sign and Signed.Verify work with o.
func (o OriginKey) Current() (string, []byte, error) {
	b, err := o.Key(o.id)
	return o.id, b, err
}

// Key implements KeySource.
func (o OriginKey) Key(id string) ([]byte, error) {
	if o.IsZero() || id != o.id {
		return nil, fmt.Errorf("%w: origin key %q", ErrUnknownKey, id)
	}
	return o.key[:], nil
}

// MAC authenticates payload for purpose.
func (o OriginKey) MAC(purpose string, payload []byte) (string, error) {
	s, err := Sign(o, purpose, payload)
	return s.MAC, err
}

// CheckMAC verifies the result of MAC.
func (o OriginKey) CheckMAC(purpose string, payload []byte, mac string) error {
	if mac == "" {
		return ErrNoOrigin
	}
	if o.IsZero() {
		return ErrOrigin
	}
	if _, err := (Signed{Format: SignedFormat, Purpose: purpose, KeyID: o.id, Payload: payload, MAC: mac}).Verify(o, purpose); err != nil {
		return fmt.Errorf("%w: %w", ErrOrigin, err)
	}
	return nil
}

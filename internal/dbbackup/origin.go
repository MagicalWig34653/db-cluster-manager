// SPDX-License-Identifier: AGPL-3.0-only

package dbbackup

import (
	"encoding/json"
	"fmt"

	"github.com/MagicalWig34653/db-cluster-manager/internal/backup"
)

// originPurpose separates manifest MACs from other uses of the origin key.
const originPurpose = "backup-manifest"

// originBytes is what Manifest.Origin authenticates: every other field, in
// the form it has after one round trip through the stored JSON.
func originBytes(m Manifest) ([]byte, error) {
	raw, err := json.Marshal(m)
	if err != nil {
		return nil, err
	}
	var read Manifest
	if err := json.Unmarshal(raw, &read); err != nil {
		return nil, err
	}
	read.Origin = ""
	return json.Marshal(read)
}

// Attest returns m with its origin proof. The manifest holds the digests of
// the stream, so the proof covers the content of the backup as well.
func (m Manifest) Attest(k backup.OriginKey) (Manifest, error) {
	b, err := originBytes(m)
	if err != nil {
		return m, err
	}
	m.Origin, err = k.MAC(originPurpose, b)
	return m, err
}

// VerifyOrigin refuses a manifest that no holder of k wrote.
func (m Manifest) VerifyOrigin(k backup.OriginKey) error {
	b, err := originBytes(m)
	if err != nil {
		return err
	}
	if err := k.CheckMAC(originPurpose, b, m.Origin); err != nil {
		return fmt.Errorf("manifest of %s: %w", m.Object, err)
	}
	return nil
}

// writerOrigin is the origin key a backup job signs with. It must belong to
// the recipient key, otherwise a restore would refuse the backup.
func (c BackendConfig) writerOrigin(recipient backup.StreamPublicKey) (backup.OriginKey, error) {
	k, err := c.Origin()
	switch {
	case err != nil:
		return k, err
	case k.IsZero():
		return k, fmt.Errorf("%w: the backend config has no origin_key; a backup without it could never be restored (`manager backup-origin-key`)", ErrInvalidRequest)
	case !k.Matches(recipient):
		return k, fmt.Errorf("%w: origin_key and the recipient key come from different recovery keys", ErrInvalidRequest)
	}
	return k, nil
}

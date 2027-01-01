package manager

import (
	"errors"

	"github.com/MagicalWig34653/db-cluster-manager/internal/api"
)

// Events and notifications of backups are read by people: they carry cluster
// names and a plain reason. The raw error goes to the manager log.

const seeLog = ": details are in the manager log"

// notStartedWhy is the plain reason why a run could not be started.
func notStartedWhy(err error) string {
	if errors.Is(err, api.ErrSettingsIncomplete) || errors.Is(err, ErrSettingsIncomplete) {
		return ": the backup setup is incomplete"
	}
	return seeLog
}

// clusterLabel is the name of the cluster, or its ID once the record is gone.
func (b *Backups) clusterLabel(id string) string {
	if c, ok, err := Get[ClusterRecord](b.store(), CollClusters, id); err == nil && ok && c.Value.Name != "" {
		return c.Value.Name
	}
	return id
}

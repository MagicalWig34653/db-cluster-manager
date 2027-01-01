// SPDX-License-Identifier: AGPL-3.0-only

package api

import (
	"context"
	"errors"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/authz"
	"github.com/MagicalWig34653/db-cluster-manager/internal/galera"
)

// Control, Backups and Settings are the command services behind the
// state-changing endpoints. The API authorizes (and, for state changes,
// audits) every call before it reaches a service, so implementations
// receive only permitted requests; they may check again (defence in depth).
// A nil service answers its endpoints with 503.
//
// Implementations report failures with the sentinel errors below; the API
// maps them to coarse codes and never forwards error text.

// Command errors. Each maps to one HTTP status and one coarse code.
var (
	// ErrInvalidInput: the request is well-formed JSON but semantically
	// invalid (400 bad_request).
	ErrInvalidInput = errors.New("api: invalid input")
	// ErrForbidden: the service refused the actor (403 forbidden).
	ErrForbidden = errors.New("api: forbidden")
	// ErrRequiresGuidedRecovery: an automatic replacement is not safe
	// (galera.ErrRequiresGuidedRecovery; 409 requires_guided_recovery).
	ErrRequiresGuidedRecovery = errors.New("api: guided recovery required")
	// ErrNoCapacity: no eligible host fits (409 no_capacity).
	ErrNoCapacity = errors.New("api: no capacity")
	// ErrPolicyConflict: contradictory placement policy (409 policy_conflict).
	ErrPolicyConflict = errors.New("api: policy conflict")
	// ErrSettingsIncomplete: required manager settings are missing (409
	// settings_incomplete).
	ErrSettingsIncomplete = errors.New("api: settings incomplete")
	// ErrClusterExists: the cluster name is used in the Swarm (409
	// cluster_exists).
	ErrClusterExists = errors.New("api: cluster exists")
	// ErrBusy: another operation holds a lock of the resource (409 busy).
	ErrBusy = errors.New("api: busy")
	// ErrApprovalMismatch: the approval digest does not match the
	// operation (409 approval_mismatch).
	ErrApprovalMismatch = errors.New("api: approval does not match the operation")
	// ErrNotLeader: this replica cannot run commands (503 not_leader).
	ErrNotLeader = errors.New("api: not leader")
	// ErrRuntimeUnavailable: the agent runtime the operation requires is not
	// reported by the host (ADR 0024). Nothing was started and nothing falls
	// back to another runtime.
	ErrRuntimeUnavailable = errors.New("api: required agent runtime unavailable")
	// Outage-specific conflicts retain a stable, machine-readable reason.
	ErrZeroUUIDPrimary           = errors.New("api: zero UUID Primary component")
	ErrPrimaryComponent          = errors.New("api: Primary component exists")
	ErrNoRecoveryCandidate       = errors.New("api: no recovery candidate")
	ErrRecoveryCandidateMismatch = errors.New("api: recovery candidate mismatch")
)

// Host is one Swarm node as inventoried by the manager. Its ID in paths is
// the Swarm node ID (NodeID).
type Host struct {
	Swarm         string    `json:"swarm"`
	NodeID        string    `json:"nodeId"`
	Hostname      string    `json:"hostname,omitempty"`
	Role          string    `json:"role,omitempty"`
	Availability  string    `json:"availability,omitempty"`
	State         string    `json:"state,omitempty"`
	EngineVersion string    `json:"engineVersion,omitempty"`
	Enrollment    string    `json:"enrollment"` // discovered, enrolled, revoked
	Spare         bool      `json:"spare,omitempty"`
	NanoCPUs      int64     `json:"nanoCpus,omitempty"`
	MemoryBytes   int64     `json:"memoryBytes,omitempty"`
	ObservedAt    time.Time `json:"observedAt,omitzero"`
	// AgentIdentity reports whether an agent certificate is recorded for
	// the host (it says nothing about the agent being reachable).
	AgentIdentity bool `json:"agentIdentity,omitempty"`
	// AgentVersion is the build version the host's agent reported in its
	// last answer to the manager; AgentSeenAt is when that answer arrived.
	// Both are empty until the manager has talked to the agent.
	AgentVersion string    `json:"agentVersion,omitempty"`
	AgentSeenAt  time.Time `json:"agentSeenAt,omitzero"`
	// Agents lists the runtime reports of the host's agents (ADR 0024):
	// "container" (Docker agent) and/or "native" (systemd agent), each with
	// its capability list. Empty until an agent reported.
	Agents []HostAgentRuntime `json:"agents,omitempty"`
	// AgentReportError is set when an agent sent an inconsistent report.
	AgentReportError string `json:"agentReportError,omitempty"`
	// Maintenance is set while the host is in guided maintenance.
	Maintenance *HostMaintenance `json:"maintenance,omitempty"`
	// Reporting says whether the manager currently hears from the host's
	// agent: none, current, silent or outdated. Empty for a host that is not
	// enrolled. ReportedAt is when it was last heard.
	Reporting  string    `json:"reporting,omitempty"`
	ReportedAt time.Time `json:"reportedAt,omitzero"`
	// Report is the latest host report; with Reporting "silent" it is the
	// last one received before the silence.
	Report *HostReport `json:"report,omitempty"`
}

// HostReport is the load of one host and what runs on it. A missing value
// means unknown, never zero load.
type HostReport struct {
	CPURatio         *float64 `json:"cpuRatio,omitempty"` // 0..1 over all CPUs
	CPUs             int      `json:"cpus,omitempty"`
	MemoryUsedBytes  uint64   `json:"memoryUsedBytes,omitempty"`
	MemoryTotalBytes uint64   `json:"memoryTotalBytes,omitempty"`
	// Disk: the filesystem that holds the database volumes.
	DiskUsedBytes  uint64 `json:"diskUsedBytes,omitempty"`
	DiskTotalBytes uint64 `json:"diskTotalBytes,omitempty"`
	UptimeSeconds  uint64 `json:"uptimeSeconds,omitempty"`
	// Containers is every container of the host; ContainersUnknown: the list
	// could not be read, which is not the same as none.
	Containers        []HostContainer `json:"containers,omitempty"`
	ContainersUnknown bool            `json:"containersUnknown,omitempty"`
	ContainersDropped int             `json:"containersDropped,omitempty"`
	// ServicePorts are ports the Swarm publishes on every node; only manager
	// nodes can tell.
	ServicePorts []HostServicePort `json:"servicePorts,omitempty"`
}

// HostContainer is one container on a host.
type HostContainer struct {
	Name     string     `json:"name"`
	Service  string     `json:"service,omitempty"`
	Stack    string     `json:"stack,omitempty"`
	Image    string     `json:"image,omitempty"`
	State    string     `json:"state"`
	Health   string     `json:"health,omitempty"`
	Ports    []HostPort `json:"ports,omitempty"`
	Networks []string   `json:"networks,omitempty"`
}

// HostPort is a port a container publishes on its host.
type HostPort struct {
	Published uint16 `json:"published"`
	Protocol  string `json:"protocol"`
}

// HostServicePort is a port the Swarm publishes for a service.
type HostServicePort struct {
	Service   string `json:"service"`
	Published uint16 `json:"published"`
	Protocol  string `json:"protocol"`
}

// HostAgentRuntime is one agent's runtime report.
type HostAgentRuntime struct {
	Runtime              string    `json:"runtime"` // native or container
	Capabilities         []string  `json:"capabilities"`
	Identity             bool      `json:"identity"` // a current certificate is recorded for this runtime
	CertificateExpiresAt time.Time `json:"certificateExpiresAt,omitzero"`
}

// Enrollment states of a host.
const (
	EnrollmentDiscovered = "discovered"
	EnrollmentEnrolled   = "enrolled"
	EnrollmentRevoked    = "revoked"
)

// SwarmInput connects a Swarm.
type SwarmInput struct {
	Name       string `json:"name"`
	DockerHost string `json:"dockerHost"`
}

// AgentDeployment is the result of deploying agents to a Swarm.
type AgentDeployment struct {
	ServiceID string   `json:"serviceId,omitempty"`
	Created   bool     `json:"created"`
	Labeled   []string `json:"labeled"`
	Unlabeled []string `json:"unlabeled"`
	Failed    []string `json:"failed"`
}

// CreateClusterRequest mirrors manager.CreateClusterRequest.
type CreateClusterRequest struct {
	Swarm              string                 `json:"swarm"`
	Name               string                 `json:"name"`
	Size               int                    `json:"size"`
	Image              string                 `json:"image"`
	Network            string                 `json:"network"`
	RootPasswordSecret string                 `json:"rootPasswordSecret"`
	GcacheSize         string                 `json:"gcacheSize,omitempty"`
	Binlog             bool                   `json:"binlog,omitempty"`
	Resources          galera.Resources       `json:"resources"`
	Placement          galera.PlacementPolicy `json:"placement"`
	AutoReplace        bool                   `json:"autoReplace,omitempty"`
}

// OperationRef names a started operation.
type OperationRef struct {
	ID   string `json:"id"`
	Kind string `json:"kind,omitempty"`
}

// Diagnosis is the read-only full-outage diagnosis (galera.Diagnosis
// without the plan). RequiresApproval is always true.
type Diagnosis struct {
	Candidate        string                `json:"candidate,omitempty"`
	Positions        []galera.NodePosition `json:"positions"`
	Reasons          []string              `json:"reasons"`
	Risks            []galera.Risk         `json:"risks,omitempty"`
	RequiresApproval bool                  `json:"requires_approval"`
	// RecoveryKind is "zero-uuid-recovery" when every node holds the zero
	// state (ADR 0028); the recovery is offered instead of a missing
	// candidate. Empty for the ordinary full-outage recovery.
	RecoveryKind string `json:"recovery_kind,omitempty"`
	// AutoEligible reports that the autoRecover policy may run the recovery
	// without an approval: every position readable, one unique highest seqno.
	AutoEligible bool `json:"auto_eligible"`
}

// RecoveryInput requests the guided full-outage recovery. Candidate must
// be the slot the diagnosis proposes (the caller confirms what it saw).
type RecoveryInput struct {
	Candidate string `json:"candidate"`
}

// RecoveryStarted is a guided recovery operation waiting for approval.
type RecoveryStarted struct {
	ID        string            `json:"id"`
	Kind      string            `json:"kind"`
	Candidate string            `json:"candidate"`
	Approval  OperationApproval `json:"approval"`
	Diagnosis Diagnosis         `json:"diagnosis"`
}

// OperationApproval describes the approval an operation waits for. Digest
// binds an approval to the exact stored operation definition.
type OperationApproval struct {
	Digest     string    `json:"digest"`
	ApprovedBy string    `json:"approvedBy,omitempty"`
	ApprovedAt time.Time `json:"approvedAt,omitzero"`
}

// OperationKindClusterDelete is the kind of a cluster deletion operation.
const OperationKindClusterDelete = "cluster/delete"

// ClusterDeletion is a started cluster deletion. Its removals wait for
// POST /operations/{id}/approve with Approval.Digest.
type ClusterDeletion struct {
	ID       string            `json:"id"`
	Kind     string            `json:"kind"`
	Approval OperationApproval `json:"approval"`
}

// OperationKindOutageRecovery is the kind of a guided full-outage recovery.
const OperationKindOutageRecovery = "galera/full-outage-recovery"

// ApprovalPermission is the permission an approval of an operation needs:
// create or delete on the service resource for service operations,
// delete on the cluster for a cluster deletion, recover on the cluster for
// a guided full-outage recovery, restore on the cluster's backups for other
// operations, manager settings for unlocated ones.
func ApprovalPermission(kind, swarm, cluster string, hostSource ...string) (authz.Action, authz.Resource) {
	if kind == "restic/restore" && len(hostSource) > 0 && hostSource[0] != "" {
		return authz.ActionRestore, hostSourceResource(HostSource{ID: hostSource[0], Swarm: swarm})
	}
	// Service operations are located at a Swarm, not a cluster: creating a
	// service needs create, deleting one needs delete on the service
	// resource in that Swarm.
	switch kind {
	case "provision/swarm":
		return authz.ActionOperate, settingsResource
	case OperationKindServiceCreate:
		return authz.ActionCreate, authz.Resource{Type: authz.ResourceService, Scope: authz.SwarmScope(swarm)}
	case OperationKindServiceDelete:
		return authz.ActionDelete, authz.Resource{Type: authz.ResourceService, Scope: authz.SwarmScope(swarm)}
	case OperationKindServiceUpdate:
		return authz.ActionUpdate, authz.Resource{Type: authz.ResourceService, Scope: authz.SwarmScope(swarm)}
	}
	if swarm == "" || cluster == "" {
		return authz.ActionRestore, settingsResource
	}
	switch kind {
	case OperationKindClusterDelete:
		return authz.ActionDelete, authz.Resource{Type: authz.ResourceCluster, Scope: authz.ClusterScope(swarm, cluster)}
	case "galera/scale-out", "galera/scale-in", "galera/rolling-restart", "galera/minor-upgrade":
		return authz.ActionOperate, authz.Resource{Type: authz.ResourceCluster, Scope: authz.ClusterScope(swarm, cluster)}
	case OperationKindOutageRecovery, OperationKindZeroUUIDPrepare, OperationKindZeroUUIDRecovery:
		return authz.ActionRecover, authz.Resource{Type: authz.ResourceCluster, Scope: authz.ClusterScope(swarm, cluster)}
	}
	return authz.ActionRestore, backupResource(swarm, cluster)
}

// ApprovalInput approves an operation; Digest must equal the operation's
// OperationApproval.Digest.
type ApprovalInput struct {
	Digest string `json:"digest"`
}

// Control runs Swarm, host, cluster and operation commands.
type Control interface {
	Hosts(ctx context.Context) ([]Host, error)
	ConnectSwarm(ctx context.Context, actor authz.Subject, in SwarmInput) (Swarm, error)
	SyncSwarm(ctx context.Context, actor authz.Subject, swarmID string) error
	DeployAgents(ctx context.Context, actor authz.Subject, swarmID string) (AgentDeployment, error)
	SetEnrollment(ctx context.Context, actor authz.Subject, swarmID, nodeID string, enroll bool) (Host, error)
	RevokeAgent(ctx context.Context, actor authz.Subject, swarmID, nodeID, runtime string) (Host, error)
	CreateCluster(ctx context.Context, actor authz.Subject, req CreateClusterRequest) (OperationRef, error)
	ReplaceNode(ctx context.Context, actor authz.Subject, clusterID, slot string) (OperationRef, error)
	// DeleteCluster starts the deletion of a cluster (also a failed
	// create); its removals wait for an approval of the returned digest.
	DeleteCluster(ctx context.Context, actor authz.Subject, clusterID string) (ClusterDeletion, error)
	OutageDiagnosis(ctx context.Context, actor authz.Subject, clusterID string) (Diagnosis, error)
	// OutageDiagnosisRecover is OutageDiagnosis after recovering the
	// positions of crashed nodes (mariadbd --wsrep-recover).
	OutageDiagnosisRecover(ctx context.Context, actor authz.Subject, clusterID string) (Diagnosis, error)
	// OutageRecovery plans the guided full-outage recovery for the
	// confirmed candidate and starts it waiting for an approval.
	OutageRecovery(ctx context.Context, actor authz.Subject, clusterID, candidate string) (RecoveryStarted, error)
	ResumeOperation(ctx context.Context, actor authz.Subject, opID string) error
	AbortOperation(ctx context.Context, actor authz.Subject, opID string) error
	ApproveOperation(ctx context.Context, actor authz.Subject, opID, digest string) (OperationApproval, error)
}

// BackupPolicy is the schedule of a cluster's backups.
type BackupPolicy struct {
	Enabled bool `json:"enabled"`
	// Schedule is a five-field cron-like spec (dbbackup.ParseSchedule).
	Schedule string `json:"schedule"`
	// Timezone is an IANA zone name; empty means UTC.
	Timezone string `json:"timezone,omitempty"`
	// Missed is "skip" (default) or "run-once".
	Missed string `json:"missed,omitempty"`
	// Method is "physical" (default) or "logical" (one mariadb-dump export
	// per database in Databases).
	Method    string   `json:"method,omitempty"`
	Databases []string `json:"databases,omitempty"`
	// Retention, if set, deletes older complete backup sets of the cluster
	// after each scheduler pass; the newest set, the newest verified set
	// and sets used by an inspection are always kept.
	Retention *BackupRetention `json:"retention,omitempty"`
	// Verify schedules automatic restore verification: an isolated
	// inspection restore of the newest completed physical backup, checked
	// and torn down again. Enabling it needs the restore permission; the
	// person who enables it is recorded as approver of the scheduled
	// inspections (they are isolated and never touch production).
	Verify *RestoreVerifyPolicy `json:"verify,omitempty"`
	// Archive schedules the binary log archive (point-in-time recovery) of
	// a cluster created with binlog. A restore reaches only as far as the
	// last archive run.
	Archive *ArchivePolicy `json:"archive,omitempty"`
}

// ArchivePolicy is the schedule of the binary log archive job (the same
// operation as POST /clusters/{id}/binlog-archives). A run that cannot
// start (no completed backup with a binlog position, another operation
// unfinished) records a warning event and is not retried before the next
// scheduled time.
type ArchivePolicy struct {
	Enabled  bool   `json:"enabled"`
	Schedule string `json:"schedule"`
	Timezone string `json:"timezone,omitempty"`
}

// RestoreVerifyPolicy is the schedule of automatic restore verification.
// A failed, aborted or overdue verification records an event and sends a
// notification (kind backup.restore_verification_failed).
type RestoreVerifyPolicy struct {
	Enabled  bool   `json:"enabled"`
	Schedule string `json:"schedule"`
	Timezone string `json:"timezone,omitempty"`
	// MaxMinutes bounds one verification (default 60, at most 240).
	MaxMinutes int `json:"maxMinutes,omitempty"`
	// Host is an explicitly approved Swarm node for the inspection
	// instance; empty lets the manager select one.
	Host string `json:"host,omitempty"`
}

// BackupRetention keeps the newest KeepLast sets plus the newest set of
// each of the last KeepDaily days and KeepWeekly ISO weeks.
type BackupRetention struct {
	KeepLast   int `json:"keepLast"`
	KeepDaily  int `json:"keepDaily,omitempty"`
	KeepWeekly int `json:"keepWeekly,omitempty"`
}

// BackupStartInput optionally selects the method of a manual backup.
type BackupStartInput struct {
	Method    string   `json:"method,omitempty"`
	Databases []string `json:"databases,omitempty"`
}

// LogicalBackups is implemented by a Backups service that can start a
// logical backup of named databases.
type LogicalBackups interface {
	StartLogicalBackup(ctx context.Context, actor authz.Subject, clusterID string, databases []string) (OperationRef, error)
}

// BackupSummary is the backup state of one cluster. Absent times are
// unknown, never "never".
type BackupSummary struct {
	Cluster string `json:"cluster"`
	Swarm   string `json:"swarm"`
	// Policy is the schedule spec of an enabled policy.
	Policy                string        `json:"policy,omitempty"`
	BackupPolicy          *BackupPolicy `json:"backupPolicy,omitempty"`
	LastBackupAt          time.Time     `json:"lastBackupAt,omitzero"`
	LastBackupID          string        `json:"lastBackupId,omitempty"`
	LastVerifiedRestoreAt time.Time     `json:"lastVerifiedRestoreAt,omitzero"`
	NextRunAt             time.Time     `json:"nextRunAt,omitzero"`
}

// InspectionInput starts an isolated inspection restore.
type InspectionInput struct {
	Cluster string `json:"cluster"`
	// Backup is the backup ID; empty selects the newest completed backup.
	Backup string `json:"backup,omitempty"`
	// Host is an explicitly approved Swarm node for the instance; empty
	// lets the manager select one.
	Host string `json:"host,omitempty"`
	// KeySecret is the Swarm secret with the recovery key for this restore;
	// empty uses the configured default.
	KeySecret string `json:"keySecret,omitempty"`
	// TTLMinutes bounds the instance lifetime (default 240).
	TTLMinutes int `json:"ttlMinutes,omitempty"`
	// PointInTime restores the newest backup that ended before it and
	// replays the archived binary log up to its second (Backup must be empty).
	PointInTime *time.Time `json:"pointInTime,omitempty"`
	// Copy restores a verified backup copy (backup-copies ID of this
	// cluster) from its target into the isolated instance instead of a
	// backup of the primary backend. Backup and PointInTime must be empty.
	Copy string `json:"copy,omitempty"`
}

// InspectionStarted is the result of starting an inspection. The
// operation pauses before its first destructive step until approved with
// Approval.Digest. The inspection password is returned only here.
type InspectionStarted struct {
	ID                 string            `json:"id"`
	Kind               string            `json:"kind"`
	Session            string            `json:"session"`
	Backup             string            `json:"backup"`
	Host               string            `json:"host"`
	Service            string            `json:"service"`
	Port               int               `json:"port"`
	ExpiresAt          time.Time         `json:"expiresAt"`
	Approval           OperationApproval `json:"approval"`
	InspectionAccount  string            `json:"inspectionAccount"`
	InspectionPassword string            `json:"inspectionPassword"`
	PointInTime        *time.Time        `json:"pointInTime,omitempty"`
}

// Backups runs backup commands.
type Backups interface {
	Backups(ctx context.Context) ([]BackupSummary, error)
	SetBackupPolicy(ctx context.Context, actor authz.Subject, clusterID string, p BackupPolicy) (BackupSummary, error)
	StartBackup(ctx context.Context, actor authz.Subject, clusterID string) (OperationRef, error)
	StartInspection(ctx context.Context, actor authz.Subject, in InspectionInput) (InspectionStarted, error)
}

// NotificationSettings is the readable notification configuration.
// Secrets are never returned; SecretSet and PasswordSet report presence.
type NotificationSettings struct {
	MinSeverity string              `json:"minSeverity"`
	Webhook     WebhookSettingsView `json:"webhook"`
	Email       EmailSettingsView   `json:"email"`
}

// WebhookSettingsView is the webhook part of NotificationSettings.
type WebhookSettingsView struct {
	Enabled      bool   `json:"enabled"`
	URL          string `json:"url,omitempty"`
	SecretSet    bool   `json:"secretSet"`
	AllowPrivate bool   `json:"allowPrivate,omitempty"`
}

// EmailSettingsView is the email part of NotificationSettings.
type EmailSettingsView struct {
	Enabled     bool     `json:"enabled"`
	Recipients  []string `json:"recipients"`
	Addr        string   `json:"addr,omitempty"`
	From        string   `json:"from,omitempty"`
	Username    string   `json:"username,omitempty"`
	PasswordSet bool     `json:"passwordSet"`
}

// NotificationSettingsInput replaces the notification configuration.
// Absent optional fields keep their stored values; Secret and Password are
// write-only and only replaced when given.
type NotificationSettingsInput struct {
	MinSeverity string               `json:"minSeverity,omitempty"`
	Webhook     WebhookSettingsInput `json:"webhook"`
	Email       EmailSettingsInput   `json:"email"`
}

// WebhookSettingsInput is the webhook part of NotificationSettingsInput.
type WebhookSettingsInput struct {
	Enabled      bool    `json:"enabled"`
	URL          string  `json:"url"`
	Secret       *string `json:"secret,omitempty"`
	AllowPrivate *bool   `json:"allowPrivate,omitempty"`
}

// EmailSettingsInput is the email part of NotificationSettingsInput.
type EmailSettingsInput struct {
	Enabled    bool     `json:"enabled"`
	Recipients []string `json:"recipients"`
	Addr       *string  `json:"addr,omitempty"`
	From       *string  `json:"from,omitempty"`
	Username   *string  `json:"username,omitempty"`
	Password   *string  `json:"password,omitempty"`
}

// NotificationTest is the outcome of a test delivery. Delivered=false
// carries no error text.
type NotificationTest struct {
	Channel   string `json:"channel"`
	Delivered bool   `json:"delivered"`
}

// Settings reads and writes manager settings.
type Settings interface {
	NotificationSettings(ctx context.Context) (NotificationSettings, error)
	SetNotificationSettings(ctx context.Context, actor authz.Subject, in NotificationSettingsInput) (NotificationSettings, error)
	// TestNotification sends a test event through one configured channel
	// (language of the message: "de", otherwise English)
	// ("webhook" or "email"); ErrSettingsIncomplete if it is not enabled.
	TestNotification(ctx context.Context, actor authz.Subject, channel, language string) (NotificationTest, error)
}

// Methods of Unavailable for the command services.

func (Unavailable) Hosts(context.Context) ([]Host, error) { return nil, ErrUnavailable }
func (Unavailable) ConnectSwarm(context.Context, authz.Subject, SwarmInput) (Swarm, error) {
	return Swarm{}, ErrUnavailable
}
func (Unavailable) SyncSwarm(context.Context, authz.Subject, string) error { return ErrUnavailable }
func (Unavailable) DeployAgents(context.Context, authz.Subject, string) (AgentDeployment, error) {
	return AgentDeployment{}, ErrUnavailable
}
func (Unavailable) SetEnrollment(context.Context, authz.Subject, string, string, bool) (Host, error) {
	return Host{}, ErrUnavailable
}
func (Unavailable) RevokeAgent(context.Context, authz.Subject, string, string, string) (Host, error) {
	return Host{}, ErrUnavailable
}
func (Unavailable) CreateCluster(context.Context, authz.Subject, CreateClusterRequest) (OperationRef, error) {
	return OperationRef{}, ErrUnavailable
}
func (Unavailable) ReplaceNode(context.Context, authz.Subject, string, string) (OperationRef, error) {
	return OperationRef{}, ErrUnavailable
}
func (Unavailable) DeleteCluster(context.Context, authz.Subject, string) (ClusterDeletion, error) {
	return ClusterDeletion{}, ErrUnavailable
}
func (Unavailable) OutageDiagnosis(context.Context, authz.Subject, string) (Diagnosis, error) {
	return Diagnosis{}, ErrUnavailable
}

// OutageDiagnosisRecover implements Control.
func (Unavailable) OutageDiagnosisRecover(context.Context, authz.Subject, string) (Diagnosis, error) {
	return Diagnosis{}, ErrUnavailable
}

// OutageRecovery implements Control.
func (Unavailable) OutageRecovery(context.Context, authz.Subject, string, string) (RecoveryStarted, error) {
	return RecoveryStarted{}, ErrUnavailable
}
func (Unavailable) ResumeOperation(context.Context, authz.Subject, string) error {
	return ErrUnavailable
}
func (Unavailable) AbortOperation(context.Context, authz.Subject, string) error {
	return ErrUnavailable
}
func (Unavailable) ApproveOperation(context.Context, authz.Subject, string, string) (OperationApproval, error) {
	return OperationApproval{}, ErrUnavailable
}
func (Unavailable) Backups(context.Context) ([]BackupSummary, error) { return nil, ErrUnavailable }
func (Unavailable) SetBackupPolicy(context.Context, authz.Subject, string, BackupPolicy) (BackupSummary, error) {
	return BackupSummary{}, ErrUnavailable
}
func (Unavailable) StartBackup(context.Context, authz.Subject, string) (OperationRef, error) {
	return OperationRef{}, ErrUnavailable
}
func (Unavailable) StartInspection(context.Context, authz.Subject, InspectionInput) (InspectionStarted, error) {
	return InspectionStarted{}, ErrUnavailable
}
func (Unavailable) NotificationSettings(context.Context) (NotificationSettings, error) {
	return NotificationSettings{}, ErrUnavailable
}
func (Unavailable) SetNotificationSettings(context.Context, authz.Subject, NotificationSettingsInput) (NotificationSettings, error) {
	return NotificationSettings{}, ErrUnavailable
}
func (Unavailable) TestNotification(context.Context, authz.Subject, string, string) (NotificationTest, error) {
	return NotificationTest{}, ErrUnavailable
}

var (
	_ Control  = Unavailable{}
	_ Backups  = Unavailable{}
	_ Settings = Unavailable{}
)

func (s *server) control() Control {
	if s.cfg.Control != nil {
		return s.cfg.Control
	}
	return Unavailable{}
}

func (s *server) backups() Backups {
	if s.cfg.Backups != nil {
		return s.cfg.Backups
	}
	return Unavailable{}
}

func (s *server) settings() Settings {
	if s.cfg.Settings != nil {
		return s.cfg.Settings
	}
	return Unavailable{}
}

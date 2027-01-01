// Typed client for the manager API (api/openapi.yaml), with small hand-written
// runtime guards. Responses that do not match the contract are rejected as
// `invalid_response` instead of being shown partially.
//
// CSRF protection relies on the browser: same-origin fetch POSTs carry an
// Origin (and Sec-Fetch-Site) header automatically, which the manager checks.
// Server error bodies carry only a coarse code; it is used for classification
// and never rendered verbatim.

import type { CredentialJSON } from './webauthn';
import { isBootstrapOSList, isBootstrapPlan, isBootstrapView, isBootstrapViewList } from './bootstrap';

const BASE = '/api/v1';

// ---------------------------------------------------------------------------
// Types (mirror components/schemas in api/openapi.yaml)

export interface VersionInfo {
	component: string;
	version: string;
	commit: string;
	goVersion: string;
	platform: string;
}

export const states = ['healthy', 'degraded', 'unavailable', 'unknown'] as const;
export type State = (typeof states)[number];
export const operationStates = ['pending', 'running', 'succeeded', 'failed', 'aborted', 'unknown'] as const;
export type OperationState = (typeof operationStates)[number];
export const severities = ['info', 'warning', 'critical', 'unknown'] as const;
export type Severity = (typeof severities)[number];

export interface ProvisionHost { id: string; address: string; user: string; role: 'manager' | 'worker' }
export interface ProvisionPlanInput {
	id: string;
	platform: 'swarm' | 'kubernetes';
	hosts: ProvisionHost[];
	credentials: Record<string, { privateKey: string; knownHosts: string }>;
}
export interface ProvisionPlan {
	id: string;
	platform: 'swarm' | 'kubernetes';
	hosts: ProvisionHost[];
	checks: { hostId: string; os: string; portsAvailable: boolean; timeSynchronized: boolean; diskBytes: number; clusterId?: string }[];
	steps: { id: string; hostId: string; action: string; command: string }[];
	digest: string;
	scripts: Record<string, string>;
}
export const isProvisionPlan = (v: unknown): v is ProvisionPlan =>
	isObj(v) && isStr(v.id) && (v.platform === 'swarm' || v.platform === 'kubernetes') &&
	Array.isArray(v.hosts) && Array.isArray(v.checks) && Array.isArray(v.steps) &&
	isStr(v.digest) && /^[a-f0-9]{64}$/.test(v.digest) && isObj(v.scripts) &&
	Object.values(v.scripts).every(isStr) && !('credentials' in v);

export interface KubernetesRegistration {
 id: string;
 name: string;
 endpoint: string;
 namespace: string;
 credentialKind: 'token' | 'kubeconfig';
 credentialSet: boolean;
}
export interface KubernetesRegistrationInput {
 id: string;
 name: string;
 endpoint: string;
 namespace: string;
 token?: string;
 kubeconfig?: string;
}
export const isKubernetesRegistration = (v: unknown): v is KubernetesRegistration =>
 isObj(v) && isStr(v.id) && isStr(v.name) && isStr(v.endpoint) && isStr(v.namespace) &&
 (v.credentialKind === 'token' || v.credentialKind === 'kubeconfig') && typeof v.credentialSet === 'boolean' &&
 !('token' in v) && !('kubeconfig' in v);

export interface Swarm {
	id: string;
	name: string;
	state: State;
	observedAt?: string;
}

export type NodeRole = 'synced' | 'donor' | 'joining' | 'joined' | 'initialized' | 'unknown';

export interface ClusterNode {
	id: string;
	host?: string;
	state: State;
	/** Galera role from the last fresh observation; unknown when missing or stale (absent from older managers). */
	role?: NodeRole;
	/** Time of the last observation, fresh or not. */
	observedAt?: string;
}

/** Proposed field of Cluster: client endpoint (e.g. proxy VIP or service name). */
export interface Endpoint {
	name?: string;
	host: string;
	port: number;
}

export interface Cluster {
	id: string;
	swarm: string;
	name: string;
	engine?: string;
	state: State;
	nodes: ClusterNode[];
	observedAt?: string;
	/** Proposed optional fields; absent means "not reported", never "none". */
	endpoints?: Endpoint[];
	lastBackupAt?: string;
	lastVerifiedRestoreAt?: string;
	automationPolicy?: string;
}

/** Mirrors api.OperationApproval: digest binds an approval to the stored operation definition. */
export interface OperationApproval {
	digest: string;
	approvedBy?: string;
	approvedAt?: string;
}

export interface Operation {
	id: string;
	kind: string;
	swarm?: string;
	cluster?: string;
	state: OperationState;
	startedAt?: string;
	endedAt?: string;
	/** Present only for operations that wait for an explicit approval. */
	approval?: OperationApproval;
	/** The runner's short status reason (for example the unmet precondition of a pause). */
	reason?: string;
	/** Step progress as last stored by the leader; absent for operations that report none. */
	progress?: OperationProgress;
}

/** Mirrors api.OperationProgress: step is the first step that has not succeeded. */
export interface OperationProgress {
	stepsDone: number;
	stepsTotal: number;
	step?: string;
	/** Agent command kind; empty for a gate. */
	command?: string;
	/** Host that receives the command. */
	target?: string;
	/** Journal state of the step (pending, running, failed, unknown). */
	state?: string;
	attempts?: number;
	/** Latest unmet precondition or retry reason of the step. */
	waiting?: string;
	/** Latest failed or unanswered attempt of the step (redacted). */
	lastError?: string;
	polls?: number;
	since?: string;
	updatedAt?: string;
}

export interface ManagerEvent {
	id: string;
	time: string;
	swarm?: string;
	cluster?: string;
	severity: Severity;
	message: string;
}

export interface SessionInfo {
	accountId: string;
	restricted: boolean;
	pendingPasskeyEnrollment: boolean;
	createdAt: string;
}

export interface Challenge {
	ceremonyId: string;
	options: Record<string, unknown>;
	expiresAt: string;
}

export interface PasskeyInfo {
	id: string;
	accountId: string;
	rpId: string;
	label?: string;
	createdAt: string;
	signCount: number;
	backupEligible: boolean;
	backupState: boolean;
}

export interface SetupResult {
	accountId: string;
	recoveryCodes: string[] | null;
}

// ---------------------------------------------------------------------------
// Errors

/** Coarse classification used by the UI; never contains server text. */
export type ErrorKind =
	| 'unauthenticated'
	| 'forbidden'
	| 'origin_rejected'
	| 'passkey_enrollment_required'
	| 'not_found'
	| 'bad_request'
	| 'conflict'
	| 'rate_limited'
	| 'unavailable'
	| 'server_error'
	| 'invalid_response'
	| 'network';

/**
 * Coarse codes of the (not yet documented) write endpoints that the UI turns
 * into explanations. Anything else is dropped so server text is never kept.
 */
export const knownCodes = [
	'requires_guided_recovery',
	'no_capacity',
	'policy_conflict',
	'settings_incomplete',
	'cluster_exists',
	'busy',
	'approval_mismatch',
	'not_leader',
	// a backup without proof of origin cannot be restored or copied
	'backup_no_origin',
	// refusals of a NUT server change (reason of a 409)
	'plaintext_password',
	'password_required',
	'duplicate_server',
	'unreachable',
	'access',
	'stale',
	'missing',
	'certificate',
	'tls_refused',
	'protocol'
] as const;
export type KnownCode = (typeof knownCodes)[number];
const isKnownCode = (v: unknown): v is KnownCode => isStr(v) && (knownCodes as readonly string[]).includes(v);

const leaderRE = /^[A-Za-z0-9._:[\]-]{1,255}$/;
/** A leader hint is shown only when it looks like host[:port]; anything else is dropped. */
export const leaderHint = (v: unknown): string | undefined => (isStr(v) && leaderRE.test(v) ? v : undefined);

export class ApiError extends Error {
	constructor(
		readonly kind: ErrorKind,
		readonly status: number,
		/** Seconds from Retry-After on 429, if given. */
		readonly retryAfter?: number,
		/** Allowlisted coarse server code (see knownCodes); never arbitrary server text. */
		readonly code?: KnownCode,
		/** Optional leader address of a not_leader answer; only host[:port]-shaped values are kept. */
		readonly leader?: string
	) {
		super(`API error: ${kind} (${status})`);
		this.name = 'ApiError';
	}
}

function classify(status: number, code: string | undefined): ErrorKind {
	if (status === 401) return 'unauthenticated';
	if (status === 403) {
		if (code === 'origin_rejected') return 'origin_rejected';
		if (code === 'passkey_enrollment_required') return 'passkey_enrollment_required';
		return 'forbidden';
	}
	if (status === 404) return 'not_found';
	if (status === 409) return 'conflict';
	if (status === 429) return 'rate_limited';
	if (status === 503) return 'unavailable';
	if (status >= 400 && status < 500) return 'bad_request';
	return 'server_error';
}

export function asApiError(e: unknown): ApiError {
	return e instanceof ApiError ? e : new ApiError('network', 0);
}

// ---------------------------------------------------------------------------
// Guards

type Guard<T> = (v: unknown) => v is T;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const optStr = (v: unknown) => v === undefined || isStr(v);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isDate = (v: unknown) => isStr(v) && !Number.isNaN(Date.parse(v));
const optDate = (v: unknown) => v === undefined || isDate(v);
const oneOf =
	<T extends string>(values: readonly T[]) =>
	(v: unknown): v is T =>
		isStr(v) && (values as readonly string[]).includes(v);

export const isState = oneOf(states);
export const isOperationState = oneOf(operationStates);
export const isSeverity = oneOf(severities);

export const isVersionInfo: Guard<VersionInfo> = (v): v is VersionInfo =>
	isObj(v) && ['component', 'version', 'commit', 'goVersion', 'platform'].every((k) => isStr(v[k]));

export const isSwarm: Guard<Swarm> = (v): v is Swarm =>
	isObj(v) && isStr(v.id) && isStr(v.name) && isState(v.state) && optDate(v.observedAt);

export const isClusterNode: Guard<ClusterNode> = (v): v is ClusterNode =>
	isObj(v) && isStr(v.id) && optStr(v.host) && isState(v.state) && optStr(v.role) && optDate(v.observedAt);

const isEndpoint: Guard<Endpoint> = (v): v is Endpoint =>
	isObj(v) && optStr(v.name) && isStr(v.host) && typeof v.port === 'number';

export const isCluster: Guard<Cluster> = (v): v is Cluster =>
	isObj(v) &&
	isStr(v.id) &&
	isStr(v.swarm) &&
	isStr(v.name) &&
	optStr(v.engine) &&
	isState(v.state) &&
	Array.isArray(v.nodes) &&
	v.nodes.every(isClusterNode) &&
	optDate(v.observedAt) &&
	(v.endpoints === undefined || (Array.isArray(v.endpoints) && v.endpoints.every(isEndpoint))) &&
	optDate(v.lastBackupAt) &&
	optDate(v.lastVerifiedRestoreAt) &&
	optStr(v.automationPolicy);

const digestRE = /^[0-9a-f]{64}$/;
export const isApproval = (v: unknown): v is OperationApproval =>
	isObj(v) && isStr(v.digest) && digestRE.test(v.digest) && optStr(v.approvedBy) && optDate(v.approvedAt);

const nonNegInt = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= 0;
export const isProgress = (v: unknown): v is OperationProgress =>
	isObj(v) &&
	nonNegInt(v.stepsDone) &&
	nonNegInt(v.stepsTotal) &&
	optStr(v.step) &&
	optStr(v.command) &&
	optStr(v.target) &&
	optStr(v.state) &&
	(v.attempts === undefined || nonNegInt(v.attempts)) &&
	optStr(v.waiting) &&
	optStr(v.lastError) &&
	(v.polls === undefined || nonNegInt(v.polls)) &&
	optDate(v.since) &&
	optDate(v.updatedAt);

export const isOperation: Guard<Operation> = (v): v is Operation =>
	isObj(v) &&
	isStr(v.id) &&
	isStr(v.kind) &&
	optStr(v.swarm) &&
	optStr(v.cluster) &&
	isOperationState(v.state) &&
	optDate(v.startedAt) &&
	optDate(v.endedAt) &&
	(v.approval === undefined || isApproval(v.approval)) &&
	optStr(v.reason) &&
	(v.progress === undefined || isProgress(v.progress));

export const isEvent: Guard<ManagerEvent> = (v): v is ManagerEvent =>
	isObj(v) &&
	isStr(v.id) &&
	isDate(v.time) &&
	optStr(v.swarm) &&
	optStr(v.cluster) &&
	isSeverity(v.severity) &&
	isStr(v.message);

export const isSessionInfo: Guard<SessionInfo> = (v): v is SessionInfo =>
	isObj(v) && isStr(v.accountId) && isBool(v.restricted) && isBool(v.pendingPasskeyEnrollment) && isDate(v.createdAt);

export const isChallenge: Guard<Challenge> = (v): v is Challenge =>
	isObj(v) && isStr(v.ceremonyId) && isObj(v.options) && isDate(v.expiresAt);

export const isPasskeyInfo: Guard<PasskeyInfo> = (v): v is PasskeyInfo =>
	isObj(v) &&
	isStr(v.id) &&
	isStr(v.accountId) &&
	isStr(v.rpId) &&
	optStr(v.label) &&
	isDate(v.createdAt) &&
	typeof v.signCount === 'number' &&
	isBool(v.backupEligible) &&
	isBool(v.backupState);

const isSetupResult: Guard<SetupResult> = (v): v is SetupResult =>
	isObj(v) &&
	isStr(v.accountId) &&
	(v.recoveryCodes === null || (Array.isArray(v.recoveryCodes) && v.recoveryCodes.every(isStr)));

const listOf =
	<T>(item: Guard<T>): Guard<{ items: T[] }> =>
	(v): v is { items: T[] } =>
		isObj(v) && Array.isArray(v.items) && v.items.every(item);

export const upsProblems = ['waiting', 'unreachable', 'access', 'stale', 'missing', 'certificate', 'tls_refused', 'protocol'] as const;
export type UPSProblem = (typeof upsProblems)[number];
export const upsPowers = ['line', 'battery', 'unknown'] as const;
export interface UPSDevice { name: string; label: string; servers: string[] }
export interface UPSReading {
	problem?: UPSProblem;
	power: (typeof upsPowers)[number];
	batteryLow?: boolean;
	batteryReplace?: boolean;
	charge?: number;
	runtimeSeconds?: number;
	load?: number;
	observedAt?: string;
}
export type UPSView = UPSDevice & { status: UPSReading };
export interface UPSServer { id: string; host: string; port: number; username?: string; passwordSet: boolean; encrypted: boolean; ups: UPSView[]; canUpdate?: boolean; canDelete?: boolean }
export interface UPSConnection { host: string; port: number; username?: string; password?: string; allowPlaintext?: boolean; trustNewCertificate?: boolean }
export interface UPSServerInput extends UPSConnection { ups: UPSDevice[] }
export interface UPSProbe { problem?: UPSProblem; encrypted: boolean; ups: { name: string; description?: string }[] }

const isUPSView = (v: unknown): v is UPSView =>
	isObj(v) && isStr(v.name) && isStr(v.label) && Array.isArray(v.servers) && v.servers.every(isStr) && isObj(v.status) &&
	oneOf(upsPowers)(v.status.power) && (v.status.problem === undefined || oneOf(upsProblems)(v.status.problem)) &&
	optNum(v.status.charge) && optNum(v.status.runtimeSeconds) && optNum(v.status.load);
export const isUPSServer: Guard<UPSServer> = (v): v is UPSServer =>
	isObj(v) && isStr(v.id) && isStr(v.host) && typeof v.port === 'number' && isBool(v.passwordSet) && isBool(v.encrypted) &&
	Array.isArray(v.ups) && v.ups.every(isUPSView) && !('password' in v);
export interface UPSList { items: UPSServer[]; canCreate?: boolean }
const isUPSList: Guard<UPSList> = (v): v is UPSList => listOf(isUPSServer)(v);
const isUPSProbe: Guard<UPSProbe> = (v): v is UPSProbe =>
	isObj(v) && isBool(v.encrypted) && (v.problem === undefined || oneOf(upsProblems)(v.problem)) &&
	Array.isArray(v.ups) && v.ups.every((u) => isObj(u) && isStr(u.name) && optStr(u.description));

export interface ModuleInfo {
	id: string;
	title: { de: string; en: string };
	description: { de: string; en: string };
	requires: string[];
	enabled: boolean;
	missingConfig: string[];
	missingModules: string[];
	dependents: string[];
	by?: string;
	at?: string;
}
const isStrs = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);
const isText = (v: unknown) => isObj(v) && isStr(v.de) && isStr(v.en);
export const isModuleInfo = (v: unknown): v is ModuleInfo =>
	isObj(v) && isStr(v.id) && isText(v.title) && isText(v.description) && isStrs(v.requires) && typeof v.enabled === 'boolean' &&
	isStrs(v.missingConfig) && isStrs(v.missingModules) && isStrs(v.dependents);

const isAny = (_v: unknown): _v is unknown => true;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const optNum = (v: unknown) => v === undefined || isNum(v);

// ---------------------------------------------------------------------------
// Command and monitoring contract (api/openapi.yaml, internal/api). Field
// names follow internal/api, internal/metrics and internal/galera.

export const enrollments = ['discovered', 'enrolled', 'revoked'] as const;
export type Enrollment = (typeof enrollments)[number];

/** Mirrors api.Host. */
export interface Host {
	swarm: string;
	nodeId: string;
	hostname?: string;
	role?: string;
	availability?: string;
	state?: string;
	engineVersion?: string;
	enrollment: Enrollment;
	spare?: boolean;
	nanoCpus?: number;
	memoryBytes?: number;
	observedAt?: string;
	/** An agent certificate is recorded for the host; says nothing about reachability. */
	agentIdentity?: boolean;
	/** Build version the agent reported in its last answer; absent until the manager contacted it. */
	agentVersion?: string;
	/** When the manager last received an answer from the agent (best effort). */
	agentSeenAt?: string;
	/** Certificate slots and reports of the host's container and native agents (ADR 0024). */
	agents?: HostAgentRuntime[];
	/** Set when an agent sent an inconsistent runtime report. */
	agentReportError?: string;
	/** Set while the host is in guided maintenance. */
	maintenance?: HostMaintenance;
	/** Whether the manager currently hears from the host; absent for a host that is not enrolled. */
	reporting?: (typeof hostReportings)[number];
	/** When the host was last heard. */
	reportedAt?: string;
	/** Latest load and container list; with reporting "silent" the last one received. */
	report?: HostReport;
}

export const hostReportings = ['none', 'current', 'silent', 'outdated'] as const;

/** Mirrors api.HostReport: a missing value means unknown, never zero. */
export interface HostReport {
	cpuRatio?: number;
	cpus?: number;
	memoryUsedBytes?: number;
	memoryTotalBytes?: number;
	diskUsedBytes?: number;
	diskTotalBytes?: number;
	uptimeSeconds?: number;
	containers?: HostContainer[];
	containersUnknown?: boolean;
	containersDropped?: number;
	servicePorts?: HostServicePort[];
}
export interface HostPort { published: number; protocol: string }
export interface HostServicePort extends HostPort { service: string }
export interface HostContainer {
	name: string;
	service?: string;
	stack?: string;
	image?: string;
	state: string;
	health?: string;
	ports?: HostPort[];
	networks?: string[];
}

export const agentRuntimes = ['native', 'container'] as const;
export type AgentRuntime = (typeof agentRuntimes)[number];

/** Mirrors api.HostAgentRuntime. */
export interface HostAgentRuntime {
	runtime: AgentRuntime;
	capabilities: string[];
	identity: boolean;
	certificateExpiresAt?: string;
}

/** Mirrors Host.maintenance: replacement on the host is paused while it is set. */
export interface HostMaintenance {
	since: string;
	by: string;
	reason?: string;
	operations: string[];
	/** Every maintenance operation succeeded; the operator may reboot the host. */
	ready: boolean;
}

/** Mirrors galera.ResourceAmount. */
export interface ResourceAmount {
	milli_cpu?: number;
	memory_bytes?: number;
}

/** Mirrors manager.CreateClusterRequest. */
export interface CreateClusterRequest {
	swarm: string;
	name: string;
	size: number;
	image: string;
	network: string;
	rootPasswordSecret: string;
	gcacheSize?: string;
	/** Binary log on: required for point-in-time recovery. */
	binlog?: boolean;
	resources: { limits: ResourceAmount; reservations: ResourceAmount };
	placement: { allowlist?: string[]; excluded?: string[]; preferred?: string[]; reserve: ResourceAmount };
	autoReplace?: boolean;
}

export interface Risk {
	kind: string;
	slot?: string;
	detail: string;
}

export interface NodePosition {
	slot: string;
	source: string;
	seqno?: number;
	uuid?: string;
	safe_to_bootstrap?: boolean;
	empty?: boolean;
}

/** Mirrors galera.Diagnosis (advice only; requires_approval is always true). */
export interface Diagnosis {
	candidate?: string;
	positions: NodePosition[];
	reasons: string[];
	risks?: Risk[];
	requires_approval: boolean;
}

export const missedPolicies = ['skip', 'run-once'] as const;
export type MissedPolicy = (typeof missedPolicies)[number];

/** Mirrors api.BackupPolicy (PUT /clusters/{id}/backup-policy). */
export const backupMethods = ['physical', 'logical'] as const;
export type BackupMethod = (typeof backupMethods)[number];

export interface RetentionPolicy {
	keepLast: number;
	keepDaily?: number;
	keepWeekly?: number;
}

/** Mirrors api.RestoreVerifyPolicy; the UI form does not edit it but must send it back unchanged. */
export interface RestoreVerifyPolicy {
	enabled: boolean;
	schedule: string;
	timezone?: string;
	maxMinutes?: number;
	host?: string;
}

/** Mirrors api.ArchivePolicy: schedule of the binary log archive (clusters created with binlog). */
export interface ArchivePolicy {
	enabled: boolean;
	schedule: string;
	timezone?: string;
}

export interface BackupPolicy {
	enabled: boolean;
	/** Five-field cron-like spec. */
	schedule: string;
	/** IANA zone; the manager defaults to UTC. */
	timezone?: string;
	missed?: MissedPolicy;
	method?: BackupMethod;
	/** Logical method only (required there): one export per database. */
	databases?: string[];
	retention?: RetentionPolicy;
	verify?: RestoreVerifyPolicy;
	archive?: ArchivePolicy;
}

export interface BackupSummary {
	cluster: string;
	swarm?: string;
	policy?: string;
	backupPolicy?: BackupPolicy;
	lastBackupAt?: string;
	lastBackupId?: string;
	lastVerifiedRestoreAt?: string;
	nextRunAt?: string;
}

/** Mirrors api.InspectionInput. */
export interface InspectionInput {
	cluster: string;
	backup?: string;
	/** Explicitly approved Swarm node; free disk is not observed, so the UI always asks for one. */
	host?: string;
	ttlMinutes?: number;
	/** UTC time (RFC 3339): restore the newest backup before it and replay the archived binary log up to its second. Excludes `backup`. */
	pointInTime?: string;
	/** ID of a succeeded backup copy of the cluster: restore it from its target into the isolated instance. Excludes `backup` and `pointInTime`. */
	copy?: string;
}

/** Mirrors api.BackupCopy: a verified copy of a backup on a named target; data only, never promoted. */
export interface BackupCopy {
	id: string;
	cluster: string;
	swarm: string;
	backup: string;
	target: string;
	status: 'running' | 'succeeded' | 'failed' | string;
	error?: string;
	objects: string[];
	by: string;
	startedAt: string;
	finishedAt?: string;
}

/** Mirrors api.RestoreProposal: read-only, digest-bound proposal to restore a copy into a NEW cluster. */
export interface CopyRestoreProposal {
	copy: string;
	backupId: string;
	sourceCluster: string;
	sourceSwarm?: string;
	manifestSha256: string;
	objectSha256: string;
	copiedBy: string;
	copiedAt: string;
	targetSwarm: string;
	targetCluster: string;
	approvalRequired: boolean;
	autoPromotion: boolean;
	steps: string[];
	digest: string;
}

/** Mirrors api.CopyRestoreStarted: the restore operation and the digest a person approves before anything runs. */
export interface CopyRestoreStarted {
	id: string;
	kind: string;
	cluster: string;
	approval: OperationApproval;
}

/** Mirrors api.PITRCoverage: what the binary log archive of one backup covers. */
export interface PitrCoverage {
	segments: number;
	from: string;
	/** Exclusive end of the covered range. */
	until?: string;
	gap?: string;
}

/** Mirrors api.PointInTimeProposal: whether a time can be restored; read-only, never in place. */
export interface PointInTimeProposal {
	cluster: string;
	at: string;
	covered: boolean;
	reason?: string;
	backup?: string;
	backupFinishedAt?: string;
	segments?: number;
	coverage?: PitrCoverage;
	approvalRequired: boolean;
	inPlace: boolean;
}

/** Mirrors api.InspectionStarted. The password is returned only in this response. */
export interface InspectionStarted {
	id: string;
	kind: string;
	session: string;
	backup: string;
	host: string;
	service: string;
	port: number;
	expiresAt: string;
	approval: OperationApproval;
	inspectionAccount: string;
	inspectionPassword: string;
	pointInTime?: string;
}

/** Mirrors api.AgentDeployment. */
export interface AgentDeployment {
	serviceId?: string;
	created: boolean;
	labeled: string[];
	unlabeled: string[];
	failed: string[];
}

export const panelKinds = ['line', 'stat', 'table'] as const;
export type PanelKind = (typeof panelKinds)[number];
export const metricFuncs = ['last', 'avg', 'min', 'max', 'sum', 'count', 'rate', 'quantile'] as const;
export type MetricFunc = (typeof metricFuncs)[number];

/** Mirrors metrics.Panel; x/y/w/h are grid cells on a 24-column grid. */
export interface Panel {
	id: string;
	title: string;
	kind: PanelKind;
	/** Series selector, for example `name{label="v"}`. */
	selector: string;
	func: string;
	windowSeconds: number;
	stepSeconds: number;
	quantile?: number;
	x: number;
	y: number;
	w: number;
	h: number;
}
/** Mirrors api.DashboardInput. */
export interface DashboardInput {
	title: string;
	shared: boolean;
	panels: Panel[];
}
/** Mirrors metrics.Dashboard. Templates and other users' dashboards are read-only. */
export interface Dashboard extends DashboardInput {
	id: string;
	owner: string;
	template?: boolean;
}

export const dashboardIdRE = /^[A-Za-z0-9._-]{1,64}$/;

/** Mirrors api.QueryRequest; start and end are milliseconds since the epoch. */
export interface MetricsQuery {
	selector: string;
	start: number;
	end: number;
	stepSeconds: number;
	windowSeconds?: number;
	func?: string;
	quantile?: number;
}
export const pointStates = ['ok', 'no_data', 'unavailable'] as const;
export type PointState = (typeof pointStates)[number];
/** One step: v is a number only when state is "ok"; t is in milliseconds. */
export interface MetricPoint {
	t: number;
	v: number | null;
	state: PointState;
}
export interface MetricSeries {
	labels: Record<string, string>;
	points: MetricPoint[];
}
/** An interval that could not be read (milliseconds). */
export interface MetricGap {
	from: number;
	to: number;
	reason: string;
}
export interface MetricsResult {
	start: number;
	end: number;
	stepSeconds: number;
	windowSeconds: number;
	series: MetricSeries[];
	gaps: MetricGap[];
}

/** Notification severities include "error" (api/openapi.yaml Notification). */
export const notificationSeverities = ['info', 'warning', 'error', 'critical', 'unknown'] as const;
export type NotificationSeverity = (typeof notificationSeverities)[number];

export interface AppNotification {
	id: string;
	time: string;
	severity: NotificationSeverity;
	kind?: string;
	message: string;
	cluster?: string;
	read: boolean;
	acknowledged: boolean;
}

export const minSeverities = ['info', 'warning', 'error', 'critical'] as const;
export type MinSeverity = (typeof minSeverities)[number];
export type NotificationChannel = 'webhook' | 'email';

export interface NotificationSettings {
	minSeverity?: MinSeverity;
	webhook: { enabled: boolean; url?: string; secretSet: boolean; allowPrivate?: boolean };
	email: {
		enabled: boolean;
		recipients: string[];
		addr?: string;
		from?: string;
		username?: string;
		passwordSet?: boolean;
	};
}
/** The webhook secret and the SMTP password are write-only: sent only when changed, never returned. */
export interface NotificationSettingsInput {
	minSeverity?: MinSeverity;
	webhook: { enabled: boolean; url: string; secret?: string; allowPrivate?: boolean };
	email: { enabled: boolean; recipients: string[]; addr?: string; from?: string; username?: string; password?: string };
}

/** Mirrors api.ClusterDeletion: nothing is removed until the digest is approved. */
export interface ClusterDeletion {
	id: string;
	kind: string;
	approval: OperationApproval;
}

/** Answer of POST /clusters/{id}/outage-recovery: the plan waits for the approval. */
export interface OutageRecoveryStarted {
	id: string;
	kind: string;
	candidate: string;
	approval: OperationApproval;
	diagnosis: Diagnosis;
}

const strArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);

const isHostPort = (v: unknown) => isObj(v) && typeof v.published === 'number' && isStr(v.protocol);
const isHostContainer = (v: unknown) =>
	isObj(v) && isStr(v.name) && isStr(v.state) && optStr(v.service) && optStr(v.stack) && optStr(v.image) && optStr(v.health) &&
	(v.ports === undefined || (Array.isArray(v.ports) && v.ports.every(isHostPort))) &&
	(v.networks === undefined || strArray(v.networks));
const isHostReport = (v: unknown) =>
	isObj(v) && optNum(v.cpuRatio) && optNum(v.cpus) && optNum(v.memoryUsedBytes) && optNum(v.memoryTotalBytes) &&
	optNum(v.diskUsedBytes) && optNum(v.diskTotalBytes) && optNum(v.uptimeSeconds) &&
	(v.containers === undefined || (Array.isArray(v.containers) && v.containers.every(isHostContainer))) &&
	(v.servicePorts === undefined || (Array.isArray(v.servicePorts) && v.servicePorts.every((p) => isHostPort(p) && isObj(p) && isStr(p.service))));

export const isHost: Guard<Host> = (v): v is Host =>
	isObj(v) &&
	isStr(v.swarm) &&
	isStr(v.nodeId) &&
	optStr(v.hostname) &&
	optStr(v.role) &&
	optStr(v.availability) &&
	optStr(v.state) &&
	optStr(v.engineVersion) &&
	oneOf(enrollments)(v.enrollment) &&
	(v.spare === undefined || isBool(v.spare)) &&
	optNum(v.nanoCpus) &&
	optNum(v.memoryBytes) &&
	optDate(v.observedAt) &&
	(v.agentIdentity === undefined || isBool(v.agentIdentity)) &&
	optStr(v.agentVersion) &&
	optDate(v.agentSeenAt) &&
	(v.agents === undefined ||
		(Array.isArray(v.agents) &&
			v.agents.every((a) => isObj(a) && oneOf(agentRuntimes)(a.runtime) && strArray(a.capabilities) && isBool(a.identity) && optDate(a.certificateExpiresAt)))) &&
	optStr(v.agentReportError) &&
	(v.maintenance === undefined ||
		(isObj(v.maintenance) &&
			isStr(v.maintenance.since) &&
			isStr(v.maintenance.by) &&
			optStr(v.maintenance.reason) &&
			strArray(v.maintenance.operations) &&
			isBool(v.maintenance.ready))) &&
	(v.reporting === undefined || oneOf(hostReportings)(v.reporting)) &&
	optDate(v.reportedAt) &&
	(v.report === undefined || isHostReport(v.report));

export const isOperationRef = (v: unknown): v is { id: string; kind?: string } => isObj(v) && isStr(v.id) && optStr(v.kind);

export const isInspectionStarted = (v: unknown): v is InspectionStarted =>
	isObj(v) &&
	isStr(v.id) &&
	isStr(v.kind) &&
	isStr(v.session) &&
	isStr(v.backup) &&
	isStr(v.host) &&
	isStr(v.service) &&
	isNum(v.port) &&
	isDate(v.expiresAt) &&
	isApproval(v.approval) &&
	isStr(v.inspectionAccount) &&
	isStr(v.inspectionPassword) &&
	(v.pointInTime === undefined || isDate(v.pointInTime));

export const isCopyRestoreProposal = (v: unknown): v is CopyRestoreProposal =>
	isObj(v) &&
	isStr(v.copy) &&
	isStr(v.backupId) &&
	isStr(v.sourceCluster) &&
	optStr(v.sourceSwarm) &&
	isStr(v.manifestSha256) &&
	isStr(v.objectSha256) &&
	isStr(v.copiedBy) &&
	isDate(v.copiedAt) &&
	isStr(v.targetSwarm) &&
	isStr(v.targetCluster) &&
	isBool(v.approvalRequired) &&
	isBool(v.autoPromotion) &&
	strArray(v.steps) &&
	isStr(v.digest);

export const isCopyRestoreStarted = (v: unknown): v is CopyRestoreStarted =>
	isObj(v) && isStr(v.id) && isStr(v.kind) && isStr(v.cluster) && isApproval(v.approval);

export const isBackupCopy: Guard<BackupCopy> = (v): v is BackupCopy =>
	isObj(v) &&
	isStr(v.id) &&
	isStr(v.cluster) &&
	isStr(v.swarm) &&
	isStr(v.backup) &&
	isStr(v.target) &&
	isStr(v.status) &&
	optStr(v.error) &&
	strArray(v.objects) &&
	isStr(v.by) &&
	isDate(v.startedAt) &&
	optDate(v.finishedAt);

export const isPointInTimeProposal = (v: unknown): v is PointInTimeProposal =>
	isObj(v) &&
	isStr(v.cluster) &&
	isDate(v.at) &&
	isBool(v.covered) &&
	optStr(v.reason) &&
	optStr(v.backup) &&
	(v.backupFinishedAt === undefined || isDate(v.backupFinishedAt)) &&
	(v.segments === undefined || isNum(v.segments)) &&
	(v.coverage === undefined ||
		(isObj(v.coverage) && isNum(v.coverage.segments) && isDate(v.coverage.from) && (v.coverage.until === undefined || isDate(v.coverage.until)) && optStr(v.coverage.gap))) &&
	isBool(v.approvalRequired) &&
	isBool(v.inPlace);

export const isAgentDeployment = (v: unknown): v is AgentDeployment =>
	isObj(v) && optStr(v.serviceId) && isBool(v.created) && strArray(v.labeled) && strArray(v.unlabeled) && strArray(v.failed);

export const isDiagnosis: Guard<Diagnosis> = (v): v is Diagnosis =>
	isObj(v) &&
	optStr(v.candidate) &&
	Array.isArray(v.positions) &&
	v.positions.every((p) => isObj(p) && isStr(p.slot) && isStr(p.source) && optNum(p.seqno) && optStr(p.uuid) && (p.safe_to_bootstrap === undefined || isBool(p.safe_to_bootstrap)) && (p.empty === undefined || isBool(p.empty))) &&
	strArray(v.reasons) &&
	(v.risks === undefined ||
		(Array.isArray(v.risks) && v.risks.every((r) => isObj(r) && isStr(r.kind) && optStr(r.slot) && isStr(r.detail)))) &&
	isBool(v.requires_approval);

export const isBackupPolicy = (v: unknown): v is BackupPolicy =>
	isObj(v) &&
	isBool(v.enabled) &&
	isStr(v.schedule) &&
	optStr(v.timezone) &&
	(v.missed === undefined || oneOf(missedPolicies)(v.missed)) &&
	(v.method === undefined || oneOf(backupMethods)(v.method)) &&
	(v.databases === undefined || strArray(v.databases)) &&
	(v.retention === undefined ||
		(isObj(v.retention) && isNum(v.retention.keepLast) && optNum(v.retention.keepDaily) && optNum(v.retention.keepWeekly))) &&
	(v.verify === undefined || (isObj(v.verify) && isBool(v.verify.enabled) && isStr(v.verify.schedule))) &&
	(v.archive === undefined || (isObj(v.archive) && isBool(v.archive.enabled) && isStr(v.archive.schedule) && optStr(v.archive.timezone)));

export const isBackupSummary: Guard<BackupSummary> = (v): v is BackupSummary =>
	isObj(v) &&
	isStr(v.cluster) &&
	optStr(v.swarm) &&
	optStr(v.policy) &&
	(v.backupPolicy === undefined || isBackupPolicy(v.backupPolicy)) &&
	optDate(v.lastBackupAt) &&
	optStr(v.lastBackupId) &&
	optDate(v.lastVerifiedRestoreAt) &&
	optDate(v.nextRunAt);

const isPanel = (v: unknown): v is Panel =>
	isObj(v) &&
	isStr(v.id) &&
	isStr(v.title) &&
	oneOf(panelKinds)(v.kind) &&
	isStr(v.selector) &&
	isStr(v.func) &&
	isNum(v.windowSeconds) &&
	isNum(v.stepSeconds) &&
	optNum(v.quantile) &&
	isNum(v.x) &&
	isNum(v.y) &&
	isNum(v.w) &&
	isNum(v.h);

export const isDashboard: Guard<Dashboard> = (v): v is Dashboard =>
	isObj(v) &&
	isStr(v.id) &&
	isStr(v.title) &&
	isStr(v.owner) &&
	isBool(v.shared) &&
	(v.template === undefined || isBool(v.template)) &&
	Array.isArray(v.panels) &&
	v.panels.every(isPanel);

const isMetricPoint = (p: unknown): p is MetricPoint =>
	isObj(p) &&
	isNum(p.t) &&
	oneOf(pointStates)(p.state) &&
	// A value exists exactly for state "ok"; anything else is an explicit gap.
	(p.state === 'ok' ? isNum(p.v) : p.v === null);

export const isMetricsResult: Guard<MetricsResult> = (v): v is MetricsResult =>
	isObj(v) &&
	isNum(v.start) &&
	isNum(v.end) &&
	isNum(v.stepSeconds) &&
	isNum(v.windowSeconds) &&
	Array.isArray(v.series) &&
	v.series.every(
		(s) =>
			isObj(s) &&
			isObj(s.labels) &&
			Object.values(s.labels).every(isStr) &&
			Array.isArray(s.points) &&
			s.points.every(isMetricPoint)
	) &&
	Array.isArray(v.gaps) &&
	v.gaps.every((g) => isObj(g) && isNum(g.from) && isNum(g.to) && isStr(g.reason));

export const isNotification: Guard<AppNotification> = (v): v is AppNotification =>
	isObj(v) &&
	isStr(v.id) &&
	isDate(v.time) &&
	oneOf(notificationSeverities)(v.severity) &&
	isStr(v.message) &&
	optStr(v.cluster) &&
	isBool(v.read) &&
	isBool(v.acknowledged);

export const isNotificationSettings: Guard<NotificationSettings> = (v): v is NotificationSettings =>
	isObj(v) &&
	isObj(v.webhook) &&
	isBool(v.webhook.enabled) &&
	optStr(v.webhook.url) &&
	isBool(v.webhook.secretSet) &&
	(v.webhook.allowPrivate === undefined || isBool(v.webhook.allowPrivate)) &&
	(v.minSeverity === undefined || oneOf(minSeverities)(v.minSeverity)) &&
	isObj(v.email) &&
	isBool(v.email.enabled) &&
	strArray(v.email.recipients) &&
	optStr(v.email.addr) &&
	optStr(v.email.from) &&
	optStr(v.email.username) &&
	(v.email.passwordSet === undefined || isBool(v.email.passwordSet));

export const isClusterDeletion = (v: unknown): v is ClusterDeletion =>
	isObj(v) && isStr(v.id) && isStr(v.kind) && isApproval(v.approval);

export const isOutageRecoveryStarted = (v: unknown): v is OutageRecoveryStarted =>
	isObj(v) && isStr(v.id) && isStr(v.kind) && isStr(v.candidate) && isApproval(v.approval) && isDiagnosis(v.diagnosis);


// ---------------------------------------------------------------------------
// Services, image builds, registries, maintenance, drift, keyring
// (api/openapi.yaml; all implemented with fakes only on the manager side).

export const serviceTypes = ['container', 'traefik', 'galera', 'sftp', 'ftp', 's3', 'nfs'] as const;
export type ServiceType = (typeof serviceTypes)[number];

/** Request body of POST /services and POST /services/plan. The spec is type specific and holds no secret values. */
export interface ServiceInput {
	swarm: string;
	name: string;
	type: ServiceType;
	spec: Record<string, unknown>;
}

export interface ServiceHealth {
 state: 'healthy' | 'degraded' | 'unhealthy' | 'unavailable' | 'unknown';
 reasons?: string[];
 running: number;
 desired: number;
 updateState?: string;
 observedAt?: string;
}
export interface ServiceUpdateInput {
 spec?: Record<string, unknown>;
 rollback?: boolean;
 strategy: {
  order: 'stop-first' | 'start-first'; parallelism: number; delaySeconds: number;
  monitorSeconds: number; maxFailureRatio: number; onFailure: 'rollback' | 'pause';
  canary?: { replicas: number; holdSeconds: number };
 };
}
export interface AgentStep {
 id: string; command?: string; target?: string; args?: unknown; preconditions: string[] | null; note?: string;
}
export interface ServiceInfo {
	id: string;
	swarm: string;
	name: string;
	type: string;
	spec: Record<string, unknown>;
	createdBy?: string;
	createdAt?: string;
	createOperation?: string;
	deleteOperation?: string;
 updateOperation?: string;
 rollbackable?: boolean;
 health?: ServiceHealth;
}

export interface PlanStep {
 config?: string;
 artifact?: string;
 after?: string[];
	id: string;
	kind: string;
	slot?: string;
	note?: string;
	conditions?: string[];
}

export interface ServiceArtifact {
	name: string;
	mediaType: string;
	content: string;
}

export interface ServicePlan {
 agentSteps?: AgentStep[];
 provisionalIds?: boolean;
 rollback?: ServicePlan;
	kind: 'create' | 'delete' | 'update';
	type: string;
	name: string;
	steps: PlanStep[];
	artifacts: ServiceArtifact[];
	warnings: string[];
	blockers: string[];
	executable: boolean;
	requiresApproval: boolean;
	text: string;
}

export interface ServiceStarted {
	service: string;
	operation: { id: string; kind?: string };
	approval: OperationApproval;
	plan: ServicePlan;
}

/** Mirrors api.ClusterOperationInput (Galera scale, rolling restart, patch upgrade). */
export const clusterOperationKinds = ['scale-out', 'scale-in', 'rolling-restart', 'minor-upgrade'] as const;
export type ClusterOperationKind = (typeof clusterOperationKinds)[number];
export interface ClusterOperationInput {
	kind: ClusterOperationKind;
	slot?: string;
	image?: string;
}
/** The stored plan; no agent command runs before the digest is approved on the operation. */
export interface ClusterOperationPlan {
	id: string;
	kind: string;
	approval: OperationApproval;
	plan: { steps?: PlanStep[]; warnings?: string[]; [k: string]: unknown };
	agentSteps: { id: string; command?: string; target?: string; note?: string }[];
}
export interface KeyRotationResult {
	digest: string;
	currentKey: string;
	started: boolean;
}
export interface MembershipResult {
	digest: string;
	complete: boolean;
}
export interface ProxyWriterChoice {
	epoch: number;
	writer: string;
	pending?: string;
	members: string[];
	candidates: string[];
	acks?: Record<string, boolean>;
}

export interface MaintenanceCluster {
	cluster: string;
	name: string;
	slots: string[];
	steps: PlanStep[];
	warnings?: string[];
	/** Why this cluster cannot lose its nodes on the host now. */
	refused?: string;
}

export interface MaintenancePreview {
	host: string;
	end: boolean;
	/** No affected cluster refuses. */
	safe: boolean;
	clusters: MaintenanceCluster[];
}

export interface MaintenanceStarted {
	host: string;
	operations: { id: string; kind?: string }[];
	plan: MaintenancePreview;
}

export interface EngineUpdatePlan {
	swarm: string; host: string; currentVersion: string; targetVersion?: string;
	availableVersions: string[]; compatibility?: string; maintenance: MaintenancePreview;
	steps: string[]; warnings: string[]; blockers: string[]; rollbackNotes: string[];
	pinnedManager: boolean; approvalRequired: boolean; exportable: boolean; digest: string; executionPath?: string;
}

export interface EngineRunbook { digest: string; script: string }

export const driftKinds = [
	'missing-service',
	'service-replaced-outside',
	'foreign-labels',
	'placement-changed',
	'stopped',
	'not-running',
	'unexpected-service'
] as const;
export type DriftKind = (typeof driftKinds)[number];

export interface DriftFinding {
	kind: DriftKind;
	slot?: string;
	service?: string;
	detail: string;
	/** Proposed manual next step; nothing is changed automatically. */
	action: string;
}

export interface DriftReport {
	cluster: string;
	checkedAt: string;
	inSync: boolean;
	findings: DriftFinding[];
}

export interface ReplicaKeyStatus {
	id: string;
	address?: string;
	leader: boolean;
	/** Fingerprint of the registered public identity. */
	publicKeyId?: string;
	registeredBy?: string;
	registeredAt?: string;
	hasCurrentKey: boolean;
}

export interface KeyringStatus {
	/** ID of the current data key (not the key). */
	currentKey: string;
	/** The current key has a backup recovery key envelope. */
	recoverable: boolean;
	replicas: ReplicaKeyStatus[];
}

export interface ImageBuildSpec {
	name: string;
	nginx: {
		version: string;
		baseDigest: string;
		options?: Record<string, unknown>;
		customSnippet?: string;
	};
	php?: { version?: string; extensions?: string[]; ini?: Record<string, string> };
	extraPackages?: string[];
	platforms?: string[];
}

export interface ImageBuildRequest {
	spec: ImageBuildSpec;
	target: { registry: string; repository: string; tag: string };
	/** Digest of the reviewed plan; starts the build. */
	approvalDigest?: string;
}

export interface ImageBuildPlan {
	specHash: string;
	contextHash: string;
	digest: string;
	baseImage?: string;
	platforms?: string[];
	reference?: string;
	dockerfile: string;
	files?: { path?: string; mode?: number; content?: string }[];
	steps: { order?: number; title?: string; detail?: string }[];
	warnings: string[];
	explanation: string;
}

export const buildStatuses = ['running', 'succeeded', 'failed'] as const;
export type BuildStatus = (typeof buildStatuses)[number];

export interface ImageBuildJob {
	id: string;
	name?: string;
	status: BuildStatus;
	specHash: string;
	contextHash: string;
	planDigest: string;
	reference: string;
	platforms?: string[];
	baseDigests?: string[];
	imageDigest?: string;
	sbom: { status?: string; ref?: string };
	/** Redacted. */
	error?: string;
	requestedBy?: string;
	createdAt?: string;
	finishedAt?: string;
}

export interface ImageBuildResult {
	plan?: ImageBuildPlan;
	job?: ImageBuildJob;
}

// ---------------------------------------------------------------------------
// Image composer (X17, ADR 0026; api/openapi.yaml /image-composer/*)

export interface ComposerText {
	en: string;
	de: string;
}

export interface ComposerField {
	key: string;
	type: 'bool' | 'int' | 'enum' | 'string';
	group?: string;
	label: ComposerText;
	help?: ComposerText;
	default: string | number | boolean;
	min?: number;
	max?: number;
	enum?: { value: string }[];
	pattern?: string;
	maxLength?: number;
	target?: 'ini' | 'pool';
	needs?: string;
	needsFeature?: string;
	/** Multi-line input (PEM text); the value is still validated by the pattern. */
	multiline?: boolean;
}

export interface ComposerComponent {
	id: string;
	name: ComposerText;
	description: ComposerText;
	kind: 'server' | 'runtime' | 'tool' | 'utility';
	process: 'main' | 'companion' | 'none';
	requires?: string[];
	conflicts?: string[];
	versions: { version: string; support: { distro: string; release: string; architectures: string[] }[] }[];
	featureLabel?: ComposerText;
	features?: { id: string; packages: Record<string, string[]> }[];
	settings?: ComposerField[];
}

export interface ComposerCatalog {
	schemaVersion: number;
	version: string;
	evidence: 'unverified';
	distros: { id: string; name: string; family: string; releases: { id: string; name: string; image: string; tag: string; architectures: string[] }[] }[];
	components: ComposerComponent[];
}

export interface ComposerRecipe {
	name: string;
	base: { distro: string; release: string; digest: string };
	platforms?: string[];
	components: { id: string; version: string; features?: string[]; settings?: Record<string, unknown> }[];
}

export interface ComposerIssue {
	path: string;
	message: string;
}

export interface ComposerVariant {
	distro: string;
	release: string;
	name: string;
	compatible: boolean;
	problems?: string[];
	versions?: Record<string, string>;
}

export interface ComposerPreview {
	valid: boolean;
	issues: ComposerIssue[];
	variants: ComposerVariant[];
	recipe?: ComposerRecipe;
	digest?: string;
	role?: 'web' | 'fpm' | 'worker' | 'app' | 'sftp' | 'jobs';
	baseImage?: string;
	contextHash?: string;
	dockerfile?: string;
	files?: { path: string; mode: number; content: string }[];
	packages?: { component: string; name: string; constraint?: string }[];
	modules?: string[];
	warnings?: string[];
	notes?: string[];
}

export interface ComposerBuildRequest {
	recipe: ComposerRecipe;
	target: { registry: string; repository: string; tag: string };
	approvalDigest?: string;
}

// ---------------------------------------------------------------------------
// Vulnerability response (X13, ADR 0015; api/openapi.yaml /vuln/*)

export const vulnSeverities = ['unknown', 'low', 'medium', 'high', 'critical'] as const;
export type VulnSeverity = (typeof vulnSeverities)[number];
export const vulnPriorities = ['P1', 'P2', 'P3', 'P4'] as const;
export type VulnPriority = (typeof vulnPriorities)[number];
export const vulnStatuses = ['affected', 'under_investigation', 'not_affected', 'fixed'] as const;
export type VulnStatus = (typeof vulnStatuses)[number];
export const vulnServiceKinds = ['web', 'generic', 'database', 'galera', 'proxy', 'registry'] as const;
export type VulnServiceKind = (typeof vulnServiceKinds)[number];
export const vulnCoverages = ['sbom', 'reference', 'unknown'] as const;
export type VulnCoverage = (typeof vulnCoverages)[number];
export const vulnProposalKinds = ['patched_rebuild', 'mitigation', 'no_op'] as const;
export type VulnProposalKind = (typeof vulnProposalKinds)[number];
export const vulnProposalStatuses = ['proposed', 'awaiting_approval', 'invalid', 'approved', 'declined', 'failed'] as const;
export type VulnProposalStatus = (typeof vulnProposalStatuses)[number];
export const vulnModes = ['notify_only', 'approval_required', 'auto_for_policy'] as const;
export type VulnMode = (typeof vulnModes)[number];
export const vulnProviderKinds = ['claude_api', 'openai_api', 'openai_compatible', 'claude_code_cli', 'codex_cli'] as const;
export type VulnProviderKind = (typeof vulnProviderKinds)[number];
export const vulnFeedErrors = ['rate_limited', 'too_large', 'malformed', 'http_status', 'timeout', 'transport'] as const;
export type VulnFeedError = (typeof vulnFeedErrors)[number];

export interface VulnComponent {
	ecosystem: string;
	name: string;
	version: string;
	purl?: string;
}

export interface VulnFinding {
	id: string;
	advisoryId: string;
	aliases?: string[];
	entryId: string;
	image: string;
	services: string[];
	serviceKind: VulnServiceKind;
	coverage: VulnCoverage;
	component: VulnComponent;
	fixedVersions?: string[];
	severity: VulnSeverity;
	cvss?: number;
	kev?: boolean;
	epss?: number;
	score: number;
	priority: VulnPriority;
	basis?: string;
	status: VulnStatus;
	justification?: string;
	statusBy?: string;
	firstSeen: string;
	lastSeen: string;
	resolvedAt?: string;
	sources: string[];
}

export interface VulnPlanStep {
	order?: number;
	title?: string;
	detail?: string;
}

export interface VulnPlan {
	/** Approval binds to this digest. */
	digest: string;
	/** No automated step: approval records the decision only. */
	manual: boolean;
	buildPlanDigest?: string;
	steps: VulnPlanStep[];
	warnings: string[];
	majorUpgrade?: boolean;
}

export const vulnLevels = ['none', 'low', 'medium', 'high'] as const;

export interface VulnProposal {
	id: string;
	findingId: string;
	advisoryId: string;
	entryId: string;
	kind: VulnProposalKind;
	origin: 'deterministic' | 'ai';
	provider?: string;
	model?: string;
	promptSha256?: string;
	responseSha256?: string;
	component: VulnComponent;
	targetVersion?: string;
	mitigation?: { setting?: string; value?: string; expiresAt?: string };
	rating: { benefit: (typeof vulnLevels)[number]; risk: 'low' | 'medium' | 'high'; basis: string };
	/** What the model said; display only. */
	aiAssessment?: { affected?: string; benefit?: string; risk?: string };
	/** Display-only text; never executed or interpolated. */
	rationale?: string;
	plan: VulnPlan;
	validation: { ok: boolean; errors?: string[] };
	decision: { mode: VulnMode; action: 'notify' | 'await_approval' | 'auto_approve'; reasons?: string[] };
	status: VulnProposalStatus;
	createdBy: string;
	createdAt: string;
	decidedBy?: string;
	decidedAt?: string;
	execution?: string;
}

export interface VulnFeedState {
	name: string;
	lastAttempt?: string;
	lastSuccess?: string;
	lastError?: VulnFeedError;
	failures?: number;
	nextAttempt?: string;
	stale: boolean;
	advisories?: number;
}

export interface VulnPollReport {
	feeds: VulnFeedState[];
	advisories: number;
	findings: number;
	newFindings: string[];
	resolved: string[];
	/** Inventory entries without known components: not covered, which is not the same as safe. */
	unknown: string[];
}

export interface VulnPolicy {
	mode: VulnMode;
	provider?: string;
	model?: string;
	auto?: { severities?: string[]; services?: string[]; kinds?: string[]; maxPerDay?: number };
	autoOptInBy?: string;
	killSwitch?: boolean;
	mitigationDays?: number;
	retainPrompts?: boolean;
	updatedBy?: string;
	updatedAt?: string;
}

export interface VulnPolicyView {
	policy: VulnPolicy;
	version: number;
}

export interface VulnProviderLimits {
	requestsPerDay?: number;
	tokensPerDay?: number;
}

export interface VulnProvider {
	id: string;
	name: string;
	kind: VulnProviderKind;
	baseUrl?: string;
	models?: string[];
	defaultModel?: string;
	binary?: string;
	home?: string;
	experimental?: boolean;
	consent?: { by?: string; at?: string; statement?: string };
	limits?: VulnProviderLimits;
	credentialSet: boolean;
	/** Data stays inside the host network. */
	local: boolean;
	/** The exact statement the administrator consents to. */
	egressStatement: string;
	usage?: { day?: string; requests?: number; tokens?: number };
}

/** The API key is write-only: sent once, never returned or kept in the UI after the request. */
export interface VulnProviderInput {
	id: string;
	name: string;
	kind: VulnProviderKind;
	baseUrl?: string;
	models?: string[];
	defaultModel?: string;
	binary?: string;
	home?: string;
	experimental?: boolean;
	limits?: VulnProviderLimits;
	apiKey?: string;
}

export interface VulnAuditRecord {
	id: string;
	at: string;
	seq: number;
	actor: string;
	event: string;
	findingId?: string;
	proposalId?: string;
	provider?: string;
	model?: string;
	planDigest?: string;
	result: string;
	detail?: string;
}

export const registryKinds = ['ghcr', 'dockerhub', 'generic', 'managed'] as const;
export type RegistryKind = (typeof registryKinds)[number];

export interface Registry {
	id: string;
	name: string;
	kind: RegistryKind;
	endpoint?: string;
	username?: string;
	/** Only says that a credential is stored; it is never returned. */
	credentialSet: boolean;
	createdBy?: string;
}

/** The password is write-only: sent once, never returned or kept in the UI after the request. */
export interface ExternalRegistryInput {
	id: string;
	name: string;
	kind: Exclude<RegistryKind, 'managed'>;
	endpoint?: string;
	username?: string;
	password?: string;
}

const isPlanStep = (v: unknown): v is PlanStep =>
	isObj(v) && isStr(v.id) && isStr(v.kind) && optStr(v.slot) && optStr(v.note) && optStr(v.config) && optStr(v.artifact) && (v.after === undefined || strArray(v.after)) && (v.conditions === undefined || strArray(v.conditions));

export const isServiceInfo: Guard<ServiceInfo> = (v): v is ServiceInfo =>
	isObj(v) && isStr(v.id) && isStr(v.swarm) && isStr(v.name) && isStr(v.type) && isObj(v.spec) && optStr(v.createdBy) && optDate(v.createdAt) && optStr(v.createOperation) && optStr(v.deleteOperation) && optStr(v.updateOperation) && (v.rollbackable === undefined || isBool(v.rollbackable)) &&
 (v.health === undefined || (isObj(v.health) && oneOf(['healthy', 'degraded', 'unhealthy', 'unavailable', 'unknown'] as const)(v.health.state) && isNum(v.health.running) && isNum(v.health.desired) && optDate(v.health.observedAt) && optStr(v.health.updateState) && (v.health.reasons === undefined || strArray(v.health.reasons))));

export const isServicePlan = (v: unknown): v is ServicePlan =>
	isObj(v) &&
	(v.kind === 'create' || v.kind === 'delete' || v.kind === 'update') &&
	isStr(v.type) &&
	isStr(v.name) &&
	Array.isArray(v.steps) &&
	v.steps.every(isPlanStep) &&
	Array.isArray(v.artifacts) &&
	v.artifacts.every((a) => isObj(a) && isStr(a.name) && isStr(a.mediaType) && isStr(a.content)) &&
	strArray(v.warnings) &&
	strArray(v.blockers) &&
	isBool(v.executable) &&
	isBool(v.requiresApproval) &&
	isStr(v.text) &&
 (v.provisionalIds === undefined || isBool(v.provisionalIds)) &&
 (v.agentSteps === undefined || (Array.isArray(v.agentSteps) && v.agentSteps.every((s) => isObj(s) && isStr(s.id) && optStr(s.command) && optStr(s.target) && optStr(s.note) && (s.preconditions === null || strArray(s.preconditions))))) &&
 (v.rollback === undefined || isServicePlan(v.rollback));

export const isServiceStarted = (v: unknown): v is ServiceStarted =>
	isObj(v) && isStr(v.service) && isOperationRef(v.operation) && isApproval(v.approval) && isServicePlan(v.plan);

const isMaintenanceCluster = (v: unknown): v is MaintenanceCluster =>
	isObj(v) &&
	isStr(v.cluster) &&
	isStr(v.name) &&
	strArray(v.slots) &&
	Array.isArray(v.steps) &&
	v.steps.every(isPlanStep) &&
	(v.warnings === undefined || strArray(v.warnings)) &&
	optStr(v.refused);

export const isMaintenancePreview = (v: unknown): v is MaintenancePreview =>
	isObj(v) && isStr(v.host) && isBool(v.end) && isBool(v.safe) && Array.isArray(v.clusters) && v.clusters.every(isMaintenanceCluster);

export const isMaintenanceStarted = (v: unknown): v is MaintenanceStarted =>
	isObj(v) && isStr(v.host) && Array.isArray(v.operations) && v.operations.every(isOperationRef) && isMaintenancePreview(v.plan);

export const isEngineUpdatePlan = (v: unknown): v is EngineUpdatePlan =>
	isObj(v) && isStr(v.swarm) && isStr(v.host) && isStr(v.currentVersion) && optStr(v.targetVersion) &&
	strArray(v.availableVersions) && optStr(v.compatibility) && isMaintenancePreview(v.maintenance) &&
	strArray(v.steps) && strArray(v.warnings) && strArray(v.blockers) && strArray(v.rollbackNotes) &&
	isBool(v.pinnedManager) && isBool(v.approvalRequired) && isBool(v.exportable) && isStr(v.digest);

export const isEngineRunbook = (v: unknown): v is EngineRunbook =>
	isObj(v) && isStr(v.digest) && isStr(v.script);

export const isDriftReport = (v: unknown): v is DriftReport =>
	isObj(v) &&
	isStr(v.cluster) &&
	isDate(v.checkedAt) &&
	isBool(v.inSync) &&
	Array.isArray(v.findings) &&
	v.findings.every((f) => isObj(f) && oneOf(driftKinds)(f.kind) && optStr(f.slot) && optStr(f.service) && isStr(f.detail) && isStr(f.action));

const isReplica = (r: unknown): r is ReplicaKeyStatus =>
	isObj(r) && isStr(r.id) && optStr(r.address) && isBool(r.leader) && optStr(r.publicKeyId) && optStr(r.registeredBy) && optDate(r.registeredAt) && isBool(r.hasCurrentKey);

export const isClusterOperationPlan = (v: unknown): v is ClusterOperationPlan =>
	isObj(v) && isStr(v.id) && isStr(v.kind) && isApproval(v.approval) && isObj(v.plan) && Array.isArray(v.agentSteps);

export const isKeyRotationPreview = (v: unknown): v is KeyRotationResult => isObj(v) && isStr(v.digest) && isStr(v.currentKey) && isBool(v.started);

export const isMembershipResult = (v: unknown): v is MembershipResult => isObj(v) && isStr(v.digest) && isBool(v.complete);

export const isProxyWriterChoice = (v: unknown): v is ProxyWriterChoice =>
	isObj(v) &&
	isNum(v.epoch) &&
	isStr(v.writer) &&
	optStr(v.pending) &&
	Array.isArray(v.members) &&
	v.members.every(isStr) &&
	Array.isArray(v.candidates) &&
	v.candidates.every(isStr) &&
	(v.acks === undefined || (isObj(v.acks) && Object.values(v.acks).every(isBool)));

export const isKeyringStatus = (v: unknown): v is KeyringStatus =>
	isObj(v) && isStr(v.currentKey) && isBool(v.recoverable) && Array.isArray(v.replicas) && v.replicas.every(isReplica);

export const isReplicaKeyStatus = isReplica;

const isImageBuildPlan = (v: unknown): v is ImageBuildPlan =>
	isObj(v) &&
	isStr(v.specHash) &&
	isStr(v.contextHash) &&
	isStr(v.digest) &&
	optStr(v.baseImage) &&
	optStr(v.reference) &&
	isStr(v.dockerfile) &&
	(v.files === undefined || (Array.isArray(v.files) && v.files.every((f) => isObj(f) && optStr(f.path) && optStr(f.content)))) &&
	Array.isArray(v.steps) &&
	v.steps.every((s) => isObj(s) && optStr(s.title) && optStr(s.detail)) &&
	strArray(v.warnings) &&
	isStr(v.explanation);

export const isImageBuildJob: Guard<ImageBuildJob> = (v): v is ImageBuildJob =>
	isObj(v) &&
	isStr(v.id) &&
	optStr(v.name) &&
	oneOf(buildStatuses)(v.status) &&
	isStr(v.specHash) &&
	isStr(v.contextHash) &&
	isStr(v.planDigest) &&
	isStr(v.reference) &&
	(v.platforms === undefined || strArray(v.platforms)) &&
	(v.baseDigests === undefined || strArray(v.baseDigests)) &&
	optStr(v.imageDigest) &&
	isObj(v.sbom) &&
	optStr(v.error) &&
	optStr(v.requestedBy) &&
	optDate(v.createdAt) &&
	optDate(v.finishedAt);

export const isImageBuildResult = (v: unknown): v is ImageBuildResult =>
	isObj(v) && (v.plan === undefined || isImageBuildPlan(v.plan)) && (v.job === undefined || isImageBuildJob(v.job));

const isComposerText = (v: unknown): v is ComposerText => isObj(v) && isStr(v.en) && isStr(v.de);

export const isComposerCatalog = (v: unknown): v is ComposerCatalog =>
	isObj(v) &&
	isNum(v.schemaVersion) &&
	isStr(v.version) &&
	Array.isArray(v.distros) &&
	v.distros.every((d) => isObj(d) && isStr(d.id) && isStr(d.name) && isStr(d.family) && Array.isArray(d.releases) && d.releases.every((r) => isObj(r) && isStr(r.id) && isStr(r.name) && strArray(r.architectures))) &&
	Array.isArray(v.components) &&
	v.components.every(
		(c) =>
			isObj(c) &&
			isStr(c.id) &&
			isComposerText(c.name) &&
			isComposerText(c.description) &&
			Array.isArray(c.versions) &&
			c.versions.every((x) => isObj(x) && isStr(x.version) && Array.isArray(x.support)) &&
			(c.settings === undefined || (Array.isArray(c.settings) && c.settings.every((f) => isObj(f) && isStr(f.key) && isStr(f.type) && isComposerText(f.label))))
	);

export const isComposerPreview = (v: unknown): v is ComposerPreview =>
	isObj(v) &&
	isBool(v.valid) &&
	Array.isArray(v.issues) &&
	v.issues.every((i) => isObj(i) && isStr(i.path) && isStr(i.message)) &&
	Array.isArray(v.variants) &&
	optStr(v.digest) &&
	optStr(v.dockerfile) &&
	(v.files === undefined || (Array.isArray(v.files) && v.files.every((f) => isObj(f) && isStr(f.path) && isStr(f.content)))) &&
	(v.warnings === undefined || strArray(v.warnings)) &&
	(v.notes === undefined || strArray(v.notes));

export const isRegistry: Guard<Registry> = (v): v is Registry =>
	isObj(v) && isStr(v.id) && isStr(v.name) && oneOf(registryKinds)(v.kind) && optStr(v.endpoint) && optStr(v.username) && isBool(v.credentialSet) && optStr(v.createdBy);

const optBool = (v: unknown) => v === undefined || isBool(v);
const optStrArray = (v: unknown) => v === undefined || strArray(v);

const isVulnComponent: Guard<VulnComponent> = (v): v is VulnComponent =>
	isObj(v) && isStr(v.ecosystem) && isStr(v.name) && isStr(v.version) && optStr(v.purl);

export const isVulnFinding: Guard<VulnFinding> = (v): v is VulnFinding =>
	isObj(v) &&
	isStr(v.id) &&
	isStr(v.advisoryId) &&
	optStrArray(v.aliases) &&
	isStr(v.entryId) &&
	isStr(v.image) &&
	(v.services === null || strArray(v.services)) &&
	oneOf(vulnServiceKinds)(v.serviceKind) &&
	oneOf(vulnCoverages)(v.coverage) &&
	isVulnComponent(v.component) &&
	optStrArray(v.fixedVersions) &&
	oneOf(vulnSeverities)(v.severity) &&
	optNum(v.cvss) &&
	optBool(v.kev) &&
	optNum(v.epss) &&
	isNum(v.score) &&
	oneOf(vulnPriorities)(v.priority) &&
	optStr(v.basis) &&
	oneOf(vulnStatuses)(v.status) &&
	optStr(v.justification) &&
	optStr(v.statusBy) &&
	isDate(v.firstSeen) &&
	isDate(v.lastSeen) &&
	optDate(v.resolvedAt) &&
	(v.sources === null || strArray(v.sources));

const isVulnPlan: Guard<VulnPlan> = (v): v is VulnPlan =>
	isObj(v) &&
	isStr(v.digest) &&
	isBool(v.manual) &&
	optStr(v.buildPlanDigest) &&
	(v.steps === null || (Array.isArray(v.steps) && v.steps.every((x) => isObj(x) && optStr(x.title) && optStr(x.detail) && optNum(x.order)))) &&
	(v.warnings === null || strArray(v.warnings)) &&
	optBool(v.majorUpgrade);

export const isVulnProposal: Guard<VulnProposal> = (v): v is VulnProposal =>
	isObj(v) &&
	isStr(v.id) &&
	isStr(v.findingId) &&
	isStr(v.advisoryId) &&
	isStr(v.entryId) &&
	oneOf(vulnProposalKinds)(v.kind) &&
	oneOf(['deterministic', 'ai'] as const)(v.origin) &&
	optStr(v.provider) &&
	optStr(v.model) &&
	isVulnComponent(v.component) &&
	optStr(v.targetVersion) &&
	(v.mitigation === undefined || (isObj(v.mitigation) && optStr(v.mitigation.setting) && optStr(v.mitigation.value) && optDate(v.mitigation.expiresAt))) &&
	isObj(v.rating) &&
	oneOf(vulnLevels)(v.rating.benefit) &&
	oneOf(['low', 'medium', 'high'] as const)(v.rating.risk) &&
	isStr(v.rating.basis) &&
	(v.aiAssessment === undefined || (isObj(v.aiAssessment) && optStr(v.aiAssessment.affected) && optStr(v.aiAssessment.benefit) && optStr(v.aiAssessment.risk))) &&
	optStr(v.rationale) &&
	isVulnPlan(v.plan) &&
	isObj(v.validation) &&
	isBool(v.validation.ok) &&
	optStrArray(v.validation.errors) &&
	isObj(v.decision) &&
	oneOf(vulnModes)(v.decision.mode) &&
	oneOf(['notify', 'await_approval', 'auto_approve'] as const)(v.decision.action) &&
	optStrArray(v.decision.reasons) &&
	oneOf(vulnProposalStatuses)(v.status) &&
	isStr(v.createdBy) &&
	isDate(v.createdAt) &&
	optStr(v.decidedBy) &&
	optDate(v.decidedAt) &&
	optStr(v.execution);

export const isVulnFeedState: Guard<VulnFeedState> = (v): v is VulnFeedState =>
	isObj(v) &&
	isStr(v.name) &&
	optDate(v.lastAttempt) &&
	optDate(v.lastSuccess) &&
	(v.lastError === undefined || v.lastError === '' || oneOf(vulnFeedErrors)(v.lastError)) &&
	optNum(v.failures) &&
	optDate(v.nextAttempt) &&
	isBool(v.stale) &&
	optNum(v.advisories);

export const isVulnPollReport: Guard<VulnPollReport> = (v): v is VulnPollReport =>
	isObj(v) &&
	Array.isArray(v.feeds) &&
	v.feeds.every(isVulnFeedState) &&
	isNum(v.advisories) &&
	isNum(v.findings) &&
	strArray(v.newFindings) &&
	strArray(v.resolved) &&
	strArray(v.unknown);

const isVulnPolicy: Guard<VulnPolicy> = (v): v is VulnPolicy =>
	isObj(v) &&
	oneOf(vulnModes)(v.mode) &&
	optStr(v.provider) &&
	optStr(v.model) &&
	(v.auto === undefined || (isObj(v.auto) && optStrArray(v.auto.severities) && optStrArray(v.auto.services) && optStrArray(v.auto.kinds) && optNum(v.auto.maxPerDay))) &&
	optStr(v.autoOptInBy) &&
	optBool(v.killSwitch) &&
	optNum(v.mitigationDays) &&
	optBool(v.retainPrompts) &&
	optStr(v.updatedBy) &&
	optDate(v.updatedAt);

export const isVulnPolicyView: Guard<VulnPolicyView> = (v): v is VulnPolicyView => isObj(v) && isVulnPolicy(v.policy) && isNum(v.version);
export const isVulnPolicyOnly: Guard<VulnPolicy> = isVulnPolicy;

export const isVulnProvider: Guard<VulnProvider> = (v): v is VulnProvider =>
	isObj(v) &&
	isStr(v.id) &&
	isStr(v.name) &&
	oneOf(vulnProviderKinds)(v.kind) &&
	optStr(v.baseUrl) &&
	optStrArray(v.models) &&
	optStr(v.defaultModel) &&
	optStr(v.binary) &&
	optStr(v.home) &&
	optBool(v.experimental) &&
	(v.consent === undefined || (isObj(v.consent) && optStr(v.consent.by) && optDate(v.consent.at) && optStr(v.consent.statement))) &&
	(v.limits === undefined || (isObj(v.limits) && optNum(v.limits.requestsPerDay) && optNum(v.limits.tokensPerDay))) &&
	isBool(v.credentialSet) &&
	isBool(v.local) &&
	isStr(v.egressStatement) &&
	(v.usage === undefined || (isObj(v.usage) && optStr(v.usage.day) && optNum(v.usage.requests) && optNum(v.usage.tokens)));

export const isVulnAuditRecord: Guard<VulnAuditRecord> = (v): v is VulnAuditRecord =>
	isObj(v) &&
	isStr(v.id) &&
	isDate(v.at) &&
	isNum(v.seq) &&
	isStr(v.actor) &&
	isStr(v.event) &&
	optStr(v.findingId) &&
	optStr(v.proposalId) &&
	optStr(v.provider) &&
	optStr(v.model) &&
	optStr(v.planDigest) &&
	isStr(v.result) &&
	optStr(v.detail);

/** The Go API can send null for an empty list in invalid proposals; the UI always sees arrays. */
const fixFinding = (f: VulnFinding): VulnFinding => ({ ...f, services: f.services ?? [], sources: f.sources ?? [] });
const fixProposal = (p: VulnProposal): VulnProposal => ({ ...p, plan: { ...p.plan, steps: p.plan.steps ?? [], warnings: p.plan.warnings ?? [] } });

const listOfArray =
	<T>(item: (v: unknown) => v is T) =>
	(v: unknown): v is T[] =>
		Array.isArray(v) && v.every(item);

// ---------------------------------------------------------------------------
// OS patch management (X15; api/openapi.yaml /patch/*)

export interface PatchHost { id: string; name: string; group?: string; policy?: PatchPolicy; lastPollAt?: string; lastPollError?: string; agentRuntime?: string }
export interface PatchUpdate { name: string; installed?: string; available: string; arch?: string; source?: string; security?: boolean; class?: 'os' | 'container-runtime'; advisories?: string[] }
export interface PatchHostSummary {
	host: PatchHost;
	os?: Record<string, unknown>;
	manager?: string;
	collectedAt?: string;
	stale: boolean;
	updatesPending: number;
	securityPending: number;
	rebootRequired: 'yes' | 'no' | 'unknown';
	securityKnown: boolean;
}
export interface PatchHostView { summary: PatchHostSummary; updates: PatchUpdate[]; rebootReasons: string[]; warnings: string[] }
export interface PatchHistoryEntry { hostId: string; at: string; kind: 'report' | 'apply' | 'reboot'; planId?: string; result?: string; updatesPending?: number; securityPending?: number; rebootRequired?: string }

export type PatchPlanState = 'proposed' | 'approved' | 'running' | 'succeeded' | 'failed' | 'declined';
export interface PatchPlan {
	id: string; hostId: string; packages: string[]; securityOnly?: boolean; reboot?: boolean; digest: string; state: PatchPlanState;
	createdBy?: string; createdAt?: string; approvedBy?: string; finishedAt?: string; error?: string; remaining?: string[]; containerRuntime?: boolean;
	acknowledgeTasks?: string[]; engineGuard?: PatchEngineGuard; engineVersionBefore?: string; engineVersionAfter?: string; executedBy?: string;
}
export const patchEngineChecks = ['probe', 'docker-info', 'node-ready', 'tasks', 'manager-quorum', 'live-restore'] as const;
/** Mirrors PatchEngineGuard: the preconditions of a Docker engine restart, evaluated by the manager. */
export interface PatchEngineGuard { allowed: boolean; version?: string; restartNote: string; checks: { name: string; ok: boolean; detail?: string }[] }
export const patchModes = ['report_only', 'approval_required'] as const;
export const patchReboots = ['never', 'with_plan', 'auto_in_window'] as const;
export const patchDays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export interface PatchWindow { days?: (typeof patchDays)[number][]; start: string; durationMinutes: number; zone?: string }
/** Empty mode and containerRuntime mean report_only; empty reboot means never. */
export interface PatchPolicy {
	mode?: (typeof patchModes)[number]; securityOnly?: boolean; windows?: PatchWindow[]; reboot?: (typeof patchReboots)[number];
	containerRuntime?: (typeof patchModes)[number]; reportEveryMinutes?: number;
}
export interface PatchGroup { id: string; name: string; policy?: PatchPolicy }
export interface PatchGroupInput { name: string; policy?: PatchPolicy }
export interface PatchHostInput { name?: string; group?: string; policy?: PatchPolicy }
export interface PatchProposeInput { packages?: string[]; securityOnly?: boolean; reboot?: boolean }

// The Go API can send null for an empty list; absent lists become arrays.
const isPatchPlan = (v: unknown): v is PatchPlan => {
	if (!isObj(v) || !isStr(v.id) || !isStr(v.hostId) || !isStr(v.digest) || !isStr(v.state)) return false;
	v.packages ??= [];
	if (v.engineGuard !== undefined) {
		const g = v.engineGuard;
		if (!isObj(g) || typeof g.allowed !== 'boolean' || !isStr(g.restartNote)) return false;
		g.checks ??= [];
		if (!Array.isArray(g.checks) || !g.checks.every((c) => isObj(c) && isStr(c.name) && typeof c.ok === 'boolean')) return false;
	}
	if (v.acknowledgeTasks === null) v.acknowledgeTasks = [];
	return isStrs(v.packages) && (v.acknowledgeTasks === undefined || isStrs(v.acknowledgeTasks));
};
const isPatchPolicy = (v: unknown): v is PatchPolicy => {
	if (!isObj(v)) return false;
	v.windows ??= [];
	return Array.isArray(v.windows) && v.windows.every((w) => isObj(w) && isStr(w.start) && typeof w.durationMinutes === 'number') &&
		[v.mode, v.containerRuntime].every((m) => m === undefined || oneOf(patchModes)(m)) && (v.reboot === undefined || oneOf(patchReboots)(v.reboot));
};
const isPatchGroup = (v: unknown): v is PatchGroup => isObj(v) && isStr(v.id) && isStr(v.name) && (v.policy === undefined || isPatchPolicy(v.policy));
const isPatchHost = (v: unknown): v is PatchHost => isObj(v) && isStr(v.id) && isStr(v.name) && (v.policy === undefined || isPatchPolicy(v.policy));
const isPatchHostSummary = (v: unknown): v is PatchHostSummary =>
	isObj(v) && isObj(v.host) && isStr(v.host.id) && isStr(v.host.name) && typeof v.stale === 'boolean' &&
	typeof v.updatesPending === 'number' && typeof v.securityPending === 'number' && isStr(v.rebootRequired) && typeof v.securityKnown === 'boolean';
const isPatchHostView = (v: unknown): v is PatchHostView => {
	if (!isObj(v) || !isPatchHostSummary(v.summary)) return false;
	v.updates ??= []; v.rebootReasons ??= []; v.warnings ??= [];
	return Array.isArray(v.updates) && v.updates.every((u) => isObj(u) && isStr(u.name) && isStr(u.available)) && isStrs(v.rebootReasons) && isStrs(v.warnings);
};
const isPatchHistoryEntry = (v: unknown): v is PatchHistoryEntry => isObj(v) && isStr(v.hostId) && isStr(v.at) && isStr(v.kind);

// ---------------------------------------------------------------------------
// Image updates (X16, ADR 0025; api/openapi.yaml /image-updates/*). Policy editing, offers and policy removal have no client method yet.

export interface ImageUpdateWindow { days?: string[]; start: string; durationMinutes: number; zone?: string }
export interface ImageUpdatePolicy { serviceId?: string; mode?: string; track?: string; windows?: ImageUpdateWindow[] }
export interface ImageUpdateImage { ref?: string; tag?: string; digest?: string }
export type ImageUpdatePlanState = 'proposed' | 'approved' | 'running' | 'succeeded' | 'failed' | 'rolled_back' | 'declined' | 'superseded';
export interface ImageUpdatePlan {
	id: string; serviceId: string; serviceName?: string; swarm?: string; serviceType?: string;
	kind?: 'digest' | 'patch' | 'minor' | 'major' | 'built' | 'rollback'; source?: 'registry' | 'imagebuild' | 'rollback';
	from?: ImageUpdateImage; to?: ImageUpdateImage; database?: boolean; route?: 'service-update' | 'planner' | 'report-only';
	digest: string; state: ImageUpdatePlanState; auto?: boolean; createdBy?: string; createdAt?: string; approvedBy?: string; finishedAt?: string;
	operationId?: string; executedBy?: 'native' | 'container'; error?: string;
}
/** `service` is a free-form object in the contract; the manager sends id, name, swarm, type, image and foreign. */
export interface ImageUpdateServiceView {
	service: { id: string; name: string; swarm?: string; type?: string; image?: string; foreign?: boolean };
	scope: 'owned' | 'opt-in'; database?: boolean; policy?: ImageUpdatePolicy; state?: { lastCheckAt?: string; lastError?: string }; openPlan?: string;
}
export interface ImageUpdateCheckResult { plan?: ImageUpdatePlan; message?: string }

const isImageUpdatePlan = (v: unknown): v is ImageUpdatePlan => isObj(v) && isStr(v.id) && isStr(v.serviceId) && isStr(v.digest) && isStr(v.state);
const isImageUpdateServiceView = (v: unknown): v is ImageUpdateServiceView =>
	isObj(v) && isObj(v.service) && isStr(v.service.id) && isStr(v.service.name) && isStr(v.scope);
const isImageUpdateCheckResult = (v: unknown): v is ImageUpdateCheckResult => isObj(v) && (v.plan === undefined || isImageUpdatePlan(v.plan));

// ---------------------------------------------------------------------------
// Restic host backup sources, read side and start (api/openapi.yaml /host-sources)

export interface HostSource {
	id: string; name: string; kind: 'managed-host' | 'external-host'; transport: 'agent' | 'ssh-plan'; hostId: string; paths: string[]; excludes?: string[];
	backend: 'local' | 'sftp' | 's3' | 'rest-server'; repository: string; schedule?: string; checkSubset?: string; lastRunAt?: string; lastRunStatus?: string;
	runtime?: 'native' | 'container'; runtimeNote?: string;
	retention?: Record<string, unknown>; sshAddress?: string; sshUser?: string; passwordSecret?: string; credentialSecret?: string;
}
/** Update body: the stored fields plus write-only secrets; empty secrets keep the stored ones. */
export interface HostSourceInput extends HostSource { password?: string }
const isHostSource = (v: unknown): v is HostSource => {
	if (!isObj(v) || !isStr(v.id) || !isStr(v.name) || !isStr(v.kind) || !isStr(v.transport) || !isStr(v.hostId) || !isStr(v.backend) || !isStr(v.repository)) return false;
	v.paths ??= [];
	return isStrs(v.paths);
};

// ---------------------------------------------------------------------------
// Client

export type FetchFn = typeof fetch;

/** A fresh ID for a new dashboard; always matches dashboardIdRE. */
export function newDashboardId(): string {
	return `d-${crypto.randomUUID()}`;
}

export function createClient(fetchFn: FetchFn) {
	async function call<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, guard: Guard<T>, body?: unknown, extraHeaders?: Record<string, string>): Promise<T> {
		const init: RequestInit = {
			method,
			credentials: 'same-origin',
			headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders },
			body: body !== undefined ? JSON.stringify(body) : undefined
		};
		let res: Response;
		try {
			res = await fetchFn(BASE + path, init);
		} catch {
			throw new ApiError('network', 0);
		}
		if (!res.ok) {
			let code: string | undefined;
			let leader: string | undefined;
			try {
				const b: unknown = await res.json();
				if (isObj(b) && isStr(b.error)) code = b.error;
				// a conflict names its cause in "reason"
				if (isObj(b) && isKnownCode(b.reason)) code = b.reason;
				if (isObj(b)) leader = leaderHint(b.leader);
			} catch {
				// non-JSON error body: classify by status only
			}
			const ra = Number(res.headers.get('Retry-After'));
			throw new ApiError(
				classify(res.status, code),
				res.status,
				Number.isFinite(ra) && ra > 0 ? ra : undefined,
				isKnownCode(code) ? code : undefined,
				code === 'not_leader' ? leader : undefined
			);
		}
		if (res.status === 204) {
			if (guard(undefined)) return undefined as T;
			throw new ApiError('invalid_response', res.status);
		}
		let data: unknown;
		try {
			data = await res.json();
		} catch {
			throw new ApiError('invalid_response', res.status);
		}
		if (!guard(data)) throw new ApiError('invalid_response', res.status);
		return data;
	}

	const items = async <T>(p: Promise<{ items: T[] }>) => (await p).items;

	return {
		health: () => call('GET', '/health', (v): v is { status: string } => isObj(v) && isStr(v.status)),
		version: () => call('GET', '/version', isVersionInfo),

		setupStatus: () =>
			call('GET', '/setup/status', (v): v is { setupRequired: boolean } => isObj(v) && isBool(v.setupRequired)),
		beginSetup: (req: { setupToken: string; accountId: string; displayName?: string; passkeyLabel?: string }) =>
			call('POST', '/setup/begin', isChallenge, req),
		finishSetup: (req: { setupToken: string; ceremonyId: string; credential: CredentialJSON }) =>
			call('POST', '/setup/finish', isSetupResult, req),

		beginLogin: () => call('POST', '/auth/login/begin', isChallenge, {}),
		finishLogin: (req: { ceremonyId: string; credential: CredentialJSON }) =>
			call('POST', '/auth/login/finish', (v): v is { accountId: string } => isObj(v) && isStr(v.accountId), req),
		logout: () => call('POST', '/auth/logout', isAny),
		session: () => call('GET', '/auth/session', isSessionInfo),

		beginPasskey: (label?: string) => call('POST', '/auth/passkeys/begin', isChallenge, label ? { label } : {}),
		finishPasskey: (req: { ceremonyId: string; credential: CredentialJSON }) =>
			call(
				'POST',
				'/auth/passkeys/finish',
				(v): v is { passkey: PasskeyInfo } => isObj(v) && isPasskeyInfo(v.passkey),
				req
			),

		redeemRecoveryCode: (accountId: string, code: string) =>
			call('POST', '/auth/recovery/code', isRecoveryStarted, { accountId, code }),
		redeemRecoveryToken: (accountId: string, token: string) =>
			call('POST', '/auth/recovery/token', isRecoveryStarted, { accountId, token }),

		swarms: () => items(call('GET', '/swarms', listOf(isSwarm))),
		clusters: () => items(call('GET', '/clusters', listOf(isCluster))),
		cluster: (id: string) => call('GET', `/clusters/${encodeURIComponent(id)}`, isCluster),
		operations: () => items(call('GET', '/operations', listOf(isOperation))),
		events: () => items(call('GET', '/events', listOf(isEvent))),

		// --- Command and monitoring endpoints (api/openapi.yaml). 404/503
		// without a coarse code are shown as "API not available".
		hosts: () => items(call('GET', '/hosts', listOf(isHost))),
		// The server pages also need to know whether servers are only hidden.
		hostList: () => call('GET', '/hosts', (v): v is { items: Host[]; withheld?: boolean } => listOf(isHost)(v) && ((v as { withheld?: unknown }).withheld === undefined || isBool((v as { withheld?: unknown }).withheld))),
		upsList: () => call('GET', '/ups', isUPSList),
		probeUPS: (input: UPSConnection & { id?: string }) => call('POST', '/ups/probe', isUPSProbe, input),
		createUPS: (input: UPSServerInput) => call('POST', '/ups', isUPSServer, input),
		updateUPS: (id: string, input: UPSServerInput) => call('PUT', `/ups/${encodeURIComponent(id)}`, isUPSServer, input),
		deleteUPS: (id: string) => call('DELETE', `/ups/${encodeURIComponent(id)}`, (v): v is undefined => v === undefined),
		createCluster: (req: CreateClusterRequest) => call('POST', '/clusters', isOperationRef, req),
		replaceNode: (cluster: string, slot: string) =>
			call(
				'POST',
				`/clusters/${encodeURIComponent(cluster)}/nodes/${encodeURIComponent(slot)}/replace`,
				isOperationRef,
				{}
			),
		outageDiagnosis: (cluster: string) =>
			call('GET', `/clusters/${encodeURIComponent(cluster)}/outage-diagnosis`, isDiagnosis),
		/** Plans a deletion; nothing is removed before approveOperation with the returned digest. */
		deleteCluster: (id: string) => call('DELETE', `/clusters/${encodeURIComponent(id)}`, isClusterDeletion),
		/** Also runs wsrep-recover on nodes without a saved seqno (operate permission); starts no service. */
		recoverOutagePositions: (cluster: string) =>
			call('POST', `/clusters/${encodeURIComponent(cluster)}/outage-diagnosis`, isDiagnosis, {}),
		requestOutageRecovery: (cluster: string, candidate: string) =>
			call('POST', `/clusters/${encodeURIComponent(cluster)}/outage-recovery`, isOutageRecoveryStarted, { candidate }),
		startBackup: (cluster: string, opts: { method?: BackupMethod; databases?: string[] } = {}) =>
			call('POST', `/clusters/${encodeURIComponent(cluster)}/backups`, isOperationRef, opts),
		setBackupPolicy: (cluster: string, p: BackupPolicy) =>
			call('PUT', `/clusters/${encodeURIComponent(cluster)}/backup-policy`, isBackupSummary, p),
		testNotification: (channel: NotificationChannel, language?: 'de' | 'en') =>
			call(
				'POST',
				'/settings/notifications/test',
				(v): v is { channel: string; delivered: boolean } => isObj(v) && isStr(v.channel) && isBool(v.delivered),
				{ channel, language }
			),
		backups: () => items(call('GET', '/backups', listOf(isBackupSummary))),
		backupCopies: () => items(call('GET', '/backup-copies', listOf(isBackupCopy))),
		inspectRestore: (req: InspectionInput) => call('POST', '/restores/inspect', isInspectionStarted, req),
		/** Read-only proposal to restore a verified copy into a new cluster; changes nothing. */
		copyRestoreProposal: (copy: string, targetSwarm: string, targetCluster: string) =>
			call('POST', `/backup-copies/${encodeURIComponent(copy)}/restore-proposal`, isCopyRestoreProposal, { targetSwarm, targetCluster }),
		/** Starts the restore of a copy into a NEW cluster; the operation waits for the approval of its definition. */
		restoreCopy: (copy: string, digest: string, cluster: CreateClusterRequest) =>
			call('POST', `/backup-copies/${encodeURIComponent(copy)}/restore`, isCopyRestoreStarted, { digest, cluster }),
		/** Read-only: can the cluster be restored to this UTC time (RFC 3339), and from which backup? */
		pitrProposal: (cluster: string, at: string) =>
			call('GET', `/clusters/${encodeURIComponent(cluster)}/pitr-proposal?at=${encodeURIComponent(at)}`, isPointInTimeProposal),
		/** Archives the closed binary log files of the newest backup with a binlog position. */
		startBinlogArchive: (cluster: string) => call('POST', `/clusters/${encodeURIComponent(cluster)}/binlog-archives`, isOperationRef, {}),
		dashboards: () => items(call('GET', '/dashboards', listOf(isDashboard))),
		/** Updates with PUT /dashboards/{id}; without an id creates with POST /dashboards/{newId} (client-chosen ID). */
		saveDashboard: (d: DashboardInput, id?: string) =>
			id
				? call('PUT', `/dashboards/${encodeURIComponent(id)}`, isDashboard, d)
				: call('POST', `/dashboards/${encodeURIComponent(newDashboardId())}`, isDashboard, d),
		deleteDashboard: (id: string) => call('DELETE', `/dashboards/${encodeURIComponent(id)}`, isAny),
		queryMetrics: (req: MetricsQuery) => call('POST', '/metrics/query', isMetricsResult, req),
		notifications: () => items(call('GET', '/notifications', listOf(isNotification))),
		markNotification: (id: string, action: 'read' | 'ack') =>
			call('POST', `/notifications/${encodeURIComponent(id)}/${action}`, isAny, {}),
		connectSwarm: (req: { name: string; dockerHost: string }) => call('POST', '/swarms', isSwarm, req),
		syncSwarm: (id: string) => call('POST', `/swarms/${encodeURIComponent(id)}/sync`, isAny, {}),
		deployAgents: (id: string) =>
			call('POST', `/swarms/${encodeURIComponent(id)}/agents/deploy`, isAgentDeployment, {}),
		/** Enroll or revoke the agent of a host (the path takes the Swarm node ID). */
		setEnrollment: (nodeId: string, action: 'enroll' | 'revoke') =>
			call('POST', `/hosts/${encodeURIComponent(nodeId)}/${action}`, isHost, {}),
		resumeOperation: (id: string) => call('POST', `/operations/${encodeURIComponent(id)}/resume`, isOperationRef, {}),
		abortOperation: (id: string) => call('POST', `/operations/${encodeURIComponent(id)}/abort`, isOperationRef, {}),
		/** The digest is the one of the displayed approval; the manager refuses a mismatch. */
		approveOperation: (id: string, digest: string) =>
			call('POST', `/operations/${encodeURIComponent(id)}/approve`, isApproval, { digest }),
		// --- Services, image builds, registries, maintenance, drift, keyring.
		services: () => items(call('GET', '/services', listOf(isServiceInfo))),
		previewService: (input: ServiceInput) => call('POST', '/services/plan', isServicePlan, input),
  previewServiceUpdate: (id: string, input: ServiceUpdateInput) => call('POST', `/services/${encodeURIComponent(id)}/update-plan`, isServicePlan, input),
  updateService: (id: string, input: ServiceUpdateInput) => call('POST', `/services/${encodeURIComponent(id)}/update`, isServiceStarted, input),
		createService: (input: ServiceInput) => call('POST', '/services', isServiceStarted, input),
		previewServiceDelete: (id: string, removeVolumes: boolean) =>
			call('GET', `/services/${encodeURIComponent(id)}/delete-plan${removeVolumes ? '?removeVolumes=true' : ''}`, isServicePlan),
		deleteService: (id: string, removeVolumes: boolean) =>
			call('DELETE', `/services/${encodeURIComponent(id)}`, isServiceStarted, removeVolumes ? { removeVolumes: true } : undefined),
		imageBuilds: () => call('GET', '/image-builds', listOfArray(isImageBuildJob)),
		/** Without approvalDigest the answer carries the plan only; nothing is built. */
		planImageBuild: (req: ImageBuildRequest) => call('POST', '/image-builds', isImageBuildResult, req),
		startImageBuild: (req: ImageBuildRequest, approvalDigest: string) =>
			call('POST', '/image-builds', isImageBuildResult, { ...req, approvalDigest }),
		composerCatalog: () => call('GET', '/image-composer/catalog', isComposerCatalog),
		/** Invalid recipes answer valid=false with issues; nothing is built. */
		composerPreview: (recipe: ComposerRecipe) => call('POST', '/image-composer/preview', isComposerPreview, { recipe }),
		/** Without approvalDigest the answer carries the build plan only. */
		composerPlan: (req: ComposerBuildRequest) => call('POST', '/image-composer/builds', isImageBuildResult, req),
		composerBuild: (req: ComposerBuildRequest, approvalDigest: string) => call('POST', '/image-composer/builds', isImageBuildResult, { ...req, approvalDigest }),
		registries: () => call('GET', '/registries', listOfArray(isRegistry)),
		createRegistry: (input: ExternalRegistryInput) => call('POST', '/registries', isRegistry, input),
		maintenancePlan: (nodeId: string, end: boolean) =>
			call('GET', `/hosts/${encodeURIComponent(nodeId)}/maintenance-plan${end ? '?end=true' : ''}`, isMaintenancePreview),
		engineUpdatePlan: (nodeId: string, targetVersion?: string) =>
			call('GET', `/hosts/${encodeURIComponent(nodeId)}/engine-update-plan${targetVersion ? `?targetVersion=${encodeURIComponent(targetVersion)}` : ''}`, isEngineUpdatePlan),
		exportEngineRunbook: (nodeId: string, input: { targetVersion: string; digest: string; confirmPinnedManager: boolean }) =>
			call('POST', `/hosts/${encodeURIComponent(nodeId)}/engine-update-runbook`, isEngineRunbook, input),
		enterMaintenance: (nodeId: string, reason?: string) =>
			call('POST', `/hosts/${encodeURIComponent(nodeId)}/maintenance`, isMaintenanceStarted, reason ? { reason } : {}),
		leaveMaintenance: (nodeId: string) => call('DELETE', `/hosts/${encodeURIComponent(nodeId)}/maintenance`, isMaintenanceStarted),
		clusterDrift: (id: string) => call('GET', `/clusters/${encodeURIComponent(id)}/drift`, isDriftReport),
		modules: () => call('GET', '/modules', listOf(isModuleInfo)),
		setModule: (id: string, enabled: boolean) => call('PUT', `/modules/${encodeURIComponent(id)}`, isModuleInfo, { enabled }),
		kubernetesRegistrations: () => call('GET', '/kubernetes-clusters', listOfArray(isKubernetesRegistration)),
		planProvision: (input: ProvisionPlanInput) => call('POST', '/provision/plans', isProvisionPlan, input),
		bootstrapSupport: () => call('GET', '/bootstrap/support', isBootstrapOSList),
		bootstrapList: () => call('GET', '/bootstrap/drafts', isBootstrapViewList),
		bootstrapDraft: (body: unknown) => call('POST', '/bootstrap/drafts', isBootstrapView, body),
		bootstrapGet: (id: string) => call('GET', `/bootstrap/drafts/${encodeURIComponent(id)}`, isBootstrapView),
		bootstrapPlan: (id: string) => call('GET', `/bootstrap/drafts/${encodeURIComponent(id)}/plan`, isBootstrapPlan),
		bootstrapFingerprint: (id: string, fingerprint: string) => call('POST', `/bootstrap/drafts/${encodeURIComponent(id)}/fingerprint`, isBootstrapView, { fingerprint }),
		bootstrapApprove: (id: string, digest: string) => call('POST', `/bootstrap/drafts/${encodeURIComponent(id)}/approve`, isBootstrapView, { digest }),
		bootstrapApproveLockdown: (id: string, digest: string) => call('POST', `/bootstrap/drafts/${encodeURIComponent(id)}/approve-lockdown`, isBootstrapView, { digest }),
		bootstrapCredentials: (id: string, credential: { password?: string; privateKey?: string }) => call('POST', `/bootstrap/drafts/${encodeURIComponent(id)}/credentials`, isBootstrapView, credential),
		bootstrapRun: (id: string) => call('POST', `/bootstrap/drafts/${encodeURIComponent(id)}/run`, isBootstrapView),
		bootstrapCancel: (id: string) => call('POST', `/bootstrap/drafts/${encodeURIComponent(id)}/cancel`, isBootstrapView),
		startProvision: (id: string, digest: string) => call('POST', `/provision/plans/${encodeURIComponent(id)}/execute`, isOperationRef, { digest }),
		registerKubernetes: (input: KubernetesRegistrationInput) => call('POST', '/kubernetes-clusters', isKubernetesRegistration, input),
		/** Plans only; the returned operation waits for approveOperation with the displayed digest. */
		planClusterOperation: (cluster: string, input: ClusterOperationInput) =>
			call('POST', `/clusters/${encodeURIComponent(cluster)}/operation-plan`, isClusterOperationPlan, input),
		/** Empty digest previews; the same call with the previewed digest starts the rotation. */
		rotateDataKey: (digest?: string) => call('POST', '/settings/data-key/rotate', isKeyRotationPreview, digest ? { digest } : {}),
		/** Empty digest previews one Raft member change; resubmit the digest to apply it. */
		changeMembership: (replica: string, remove: boolean, digest?: string) =>
			call('POST', `/settings/replicas/${encodeURIComponent(replica)}/membership`, isMembershipResult, { remove, ...(digest ? { digest } : {}) }),
		/** Needs the separate writer-admin token, which is sent once and never stored. */
		switchProxyWriter: (cluster: string, writer: string, adminToken: string) =>
			call('POST', `/proxy-writers/${encodeURIComponent(cluster)}/switch`, isProxyWriterChoice, { writer }, { Authorization: `Bearer ${adminToken}` }),
		keyring: () => call('GET', '/settings/replicas', isKeyringStatus),
		registerReplicaKey: (replica: string, publicKey: string) =>
			call('PUT', `/settings/replicas/${encodeURIComponent(replica)}/data-key-recipient`, isReplicaKeyStatus, { publicKey }),
		revokeReplicaCertificates: (replica: string) =>
			call(
				'POST',
				`/settings/replicas/${encodeURIComponent(replica)}/revoke-certificates`,
				(v): v is { replica: string; revoked: number } => isObj(v) && isStr(v.replica) && isNum(v.revoked),
				{}
			),
		// --- Vulnerability response (X13, ADR 0015). Administrator-only; 503 until manager.vuln is configured.
		vulnFindings: async () => (await call('GET', '/vuln/findings', listOfArray(isVulnFinding))).map(fixFinding),
		vulnFinding: async (id: string) => fixFinding(await call('GET', `/vuln/findings/${encodeURIComponent(id)}`, isVulnFinding)),
		setVulnFindingStatus: async (id: string, status: VulnStatus, justification?: string) =>
			fixFinding(await call('PUT', `/vuln/findings/${encodeURIComponent(id)}/status`, isVulnFinding, { status, ...(justification ? { justification } : {}) })),
		/** Without useAi the deterministic proposer runs; nothing is changed either way. */
		proposeVulnRemediation: async (id: string, useAi: boolean) =>
			fixProposal(await call('POST', `/vuln/findings/${encodeURIComponent(id)}/proposals`, isVulnProposal, { useAi })),
		vulnProposals: async () => (await call('GET', '/vuln/proposals', listOfArray(isVulnProposal))).map(fixProposal),
		/** The digest is the one of the displayed plan; the manager refuses a mismatch. */
		approveVulnProposal: async (id: string, digest: string) =>
			fixProposal(await call('POST', `/vuln/proposals/${encodeURIComponent(id)}/approve`, isVulnProposal, { digest })),
		declineVulnProposal: async (id: string, reason?: string) =>
			fixProposal(await call('POST', `/vuln/proposals/${encodeURIComponent(id)}/decline`, isVulnProposal, reason ? { reason } : {})),
		vulnFeeds: () => call('GET', '/vuln/feeds', listOfArray(isVulnFeedState)),
		pollVuln: () => call('POST', '/vuln/poll', isVulnPollReport, {}),
		vulnPolicy: () => call('GET', '/vuln/policy', isVulnPolicyView),
		saveVulnPolicy: (policy: VulnPolicy, version: number) => call('PUT', '/vuln/policy', isVulnPolicyOnly, { policy, version }),
		vulnProviders: () => call('GET', '/vuln/providers', listOfArray(isVulnProvider)),
		createVulnProvider: (input: VulnProviderInput) => call('POST', '/vuln/providers', isVulnProvider, input),
		/** Granting needs the provider's current egress statement verbatim. */
		setVulnProviderConsent: (id: string, grant: boolean, statement?: string) =>
			call('PUT', `/vuln/providers/${encodeURIComponent(id)}/consent`, isVulnProvider, { grant, ...(statement !== undefined ? { statement } : {}) }),
		vulnAudit: () => call('GET', '/vuln/audit', listOfArray(isVulnAuditRecord)),
		patchHosts: () => call('GET', '/patch/hosts', listOfArray(isPatchHostSummary)),
		patchHost: (id: string) => call('GET', `/patch/hosts/${encodeURIComponent(id)}`, isPatchHostView),
		/** Asks the host's patch agent for a fresh report (read-only on the host). */
		pollPatchHost: (id: string) => call('POST', `/patch/hosts/${encodeURIComponent(id)}/poll`, isPatchHostView, {}),
		patchHistory: (id: string) => call('GET', `/patch/hosts/${encodeURIComponent(id)}/history`, listOfArray(isPatchHistoryEntry)),
		patchPolicy: () => call('GET', '/patch/policy', isPatchPolicy),
		savePatchPolicy: (policy: PatchPolicy) => call('PUT', '/patch/policy', isPatchPolicy, policy),
		patchGroups: () => call('GET', '/patch/groups', listOfArray(isPatchGroup)),
		savePatchGroup: (id: string, input: PatchGroupInput) => call('PUT', `/patch/groups/${encodeURIComponent(id)}`, isPatchGroup, input),
		/** 409 while hosts still belong to the group. */
		deletePatchGroup: (id: string) => call('DELETE', `/patch/groups/${encodeURIComponent(id)}`, isAny),
		savePatchHost: (id: string, input: PatchHostInput) => call('PUT', `/patch/hosts/${encodeURIComponent(id)}`, isPatchHost, input),
		patchPlans: () => call('GET', '/patch/plans', listOfArray(isPatchPlan)),
		/** Read-only on the host: the package manager only simulates; nothing is installed until approve and apply. */
		proposePatchPlan: (hostId: string, input: PatchProposeInput) => call('POST', `/patch/hosts/${encodeURIComponent(hostId)}/plans`, isPatchPlan, input),
		/** The digest binds the approval to exactly the plan the operator saw; a changed plan answers 409 approval_mismatch. */
		approvePatchPlan: (id: string, digest: string) => call('POST', `/patch/plans/${encodeURIComponent(id)}/approve`, isPatchPlan, { digest }),
		declinePatchPlan: (id: string) => call('POST', `/patch/plans/${encodeURIComponent(id)}/decline`, isPatchPlan, {}),
		applyPatchPlan: (id: string) => call('POST', `/patch/plans/${encodeURIComponent(id)}/apply`, isPatchPlan, {}),
		imageUpdateServices: () => call('GET', '/image-updates/services', listOfArray(isImageUpdateServiceView)),
		/** Reads the registry only and creates or reuses a plan; never touches the service. */
		checkImageUpdate: (serviceId: string) => call('POST', `/image-updates/services/${encodeURIComponent(serviceId)}/check`, isImageUpdateCheckResult, {}),
		imageUpdatePlans: () => call('GET', '/image-updates/plans', listOfArray(isImageUpdatePlan)),
		imageUpdatePlan: (id: string) => call('GET', `/image-updates/plans/${encodeURIComponent(id)}`, isImageUpdatePlan),
		/** The digest binds the approval to the plan the operator saw; 409 approval_mismatch or policy_conflict (Galera, foreign). */
		approveImageUpdatePlan: (id: string, digest: string) => call('POST', `/image-updates/plans/${encodeURIComponent(id)}/approve`, isImageUpdatePlan, { digest }),
		declineImageUpdatePlan: (id: string) => call('POST', `/image-updates/plans/${encodeURIComponent(id)}/decline`, isImageUpdatePlan, {}),
		applyImageUpdatePlan: (id: string) => call('POST', `/image-updates/plans/${encodeURIComponent(id)}/apply`, isImageUpdatePlan, {}),
		/** Creates a plan back to the previous image; it needs its own approval. */
		rollbackImageUpdatePlan: (id: string) => call('POST', `/image-updates/plans/${encodeURIComponent(id)}/rollback`, isImageUpdatePlan, {}),
		hostSources: () => call('GET', '/host-sources', listOf(isHostSource)),
		/** Starts a backup with retention and subset check; 409 agent_runtime_unavailable when no agent of the host offers restic. */
		/** Kind, host and id cannot change; secrets are write-only and an empty secret keeps the stored one. */
		updateHostSource: (input: HostSourceInput) => call('PUT', `/host-sources/${encodeURIComponent(input.id)}`, isHostSource, input),
		/** Plans a restore into a new path; the operation waits for its own approval (digest) before anything runs. */
		planHostRestore: (id: string, snapshot: string, target: string) => call('POST', `/host-sources/${encodeURIComponent(id)}/restore`, isOperationRef, { snapshot, target }),
		/** Revokes one agent certificate (the other runtime stays usable); the agent must enroll again. */
		revokeAgentRuntime: (nodeId: string, runtime: AgentRuntime) => call('POST', `/hosts/${encodeURIComponent(nodeId)}/agents/${runtime}/revoke`, isHost, {}),
		startHostBackup: (id: string) => call('POST', `/host-sources/${encodeURIComponent(id)}/backups`, isOperationRef, {}),
		notificationSettings: () => call('GET', '/settings/notifications', isNotificationSettings),
		saveNotificationSettings: (s: NotificationSettingsInput) =>
			call('PUT', '/settings/notifications', isNotificationSettings, s)
	};
}

const isRecoveryStarted = (v: unknown): v is { pendingPasskeyEnrollment: true } =>
	isObj(v) && v.pendingPasskeyEnrollment === true;

export type Client = ReturnType<typeof createClient>;

// In development only, VITE_MOCK=1 swaps fetch for an in-memory fixture
// server. The branch is statically false in production builds, so neither the
// mock module nor its fixtures are bundled.
let selectedFetch: FetchFn = (...args) => fetch(...args);
export let mockActive = false;
if (import.meta.env.DEV && import.meta.env.VITE_MOCK === '1') {
	const { mockFetch } = await import('./mock');
	selectedFetch = mockFetch;
	mockActive = true;
}

export const api = createClient(selectedFetch);

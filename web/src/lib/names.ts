// Everyday names for what the manager reports as operation and step kinds, and
// the description of each operation shown before it is approved. The manager
// exposes no per-step plan in an operation view, so the description comes from
// the planners (internal/galera, internal/runner, internal/dbbackup,
// internal/patch). names.test.ts fails when the manager gains a kind that is
// missing here.

import type { MessageKey } from './i18n';

const operations = {
	'galera/create-cluster': ['opCreateCluster', ['planCreate1', 'planCreate2', 'planCreate3']],
	'galera/scale-out': ['opScaleOut', ['planScaleOut1', 'planScaleOut2', 'planScaleOut3']],
	'galera/scale-in': ['opScaleIn', ['planScaleIn1', 'planScaleIn2', 'planScaleIn3']],
	'galera/rolling-restart': ['opRollingRestart', ['planRolling1', 'planRolling2', 'planRolling3']],
	'galera/minor-upgrade': ['opMinorUpgrade', ['planUpgrade1', 'planUpgrade2', 'planUpgrade3']],
	'galera/host-maintenance': ['opMaintenance', ['planMaint1', 'planMaint2', 'planMaint3']],
	'galera/host-maintenance-end': ['opMaintenanceEnd', ['planMaintEnd1', 'planMaintEnd2']],
	'galera/replace-node': ['opReplaceNode', ['planReplace1', 'planReplace2', 'planReplace3']],
	'galera/full-outage-recovery': ['opOutage', ['planOutage1', 'planOutage2', 'planOutage3', 'planOutage4', 'planOutage5', 'planOutage6', 'planOutage7']],
	'galera/zero-uuid-prepare': ['opZeroPrepare', ['planZeroPrepare1', 'planZeroPrepare2']],
	'galera/zero-uuid-recovery': ['opZeroRecovery', ['planZeroRecovery1', 'planZeroRecovery2', 'planZeroRecovery3']],
	'cluster/delete': ['opClusterDelete', ['planDelete1', 'planDelete2', 'planDelete3', 'planDelete4', 'planDelete5']],
	'service/create': ['opServiceCreate', ['planSvcCreate1', 'planSvcCreate2']],
	'service/delete': ['opServiceDelete', ['planSvcDelete1', 'planSvcDelete2']],
	'service/update': ['opServiceUpdate', ['planSvcUpdate1', 'planSvcUpdate2']],
	'dbbackup/backup': ['opBackup', ['planBackup1', 'planBackup2']],
	'dbbackup/restore-cluster': ['opKindCopyRestore', ['copyRestorePlan2', 'copyRestorePlan3', 'copyRestorePlan4']],
	'dbbackup/inspection': ['opInspection', ['planInspect1', 'planInspect2', 'planInspect3', 'planInspect4']],
	'dbbackup/inspection-teardown': ['opTeardown', ['planTeardown1']],
	'dbbackup/selective-restore': ['opSelective', ['planSelective1', 'planSelective2']],
	'dbbackup/binlog-archive': ['opBinlog', ['planBinlog1']],
	'dbbackup/job-cleanup': ['opCleanup', ['planCleanup1']],
	'patch/apply': ['opPatch', ['planPatch1', 'planPatch2']],
	'patch/engine-apply': ['opEnginePatch', ['planEngine1', 'planEngine2']],
	'patch/reboot': ['opReboot', ['planReboot1']],
	'imageupdate/apply': ['opImageUpdate', ['planSvcUpdate1', 'planSvcUpdate2']],
	'restic/backup': ['opHostBackup', ['planHostBackup1']],
	'restic/restore': ['opHostRestore', ['planHostRestore1']],
	bootstrap: ['opBootstrap', ['planBootstrap1', 'planBootstrap2']],
	'provision/swarm': ['opProvision', ['planProvision1', 'planProvision2']]
} satisfies Record<string, [MessageKey, MessageKey[]]>;

const steps: Record<string, MessageKey> = {
	'create-volume': 'stCreateVolume',
	'init-identity': 'stInitIdentity',
	'init-volume-dirs': 'stInitDirs',
	'create-service': 'stCreateService',
	'create-canary': 'stCreateCanary',
	'update-service': 'stUpdateService',
	'wait-synced': 'stWaitSynced',
	synced: 'stWaitSynced',
	'gate-synced': 'stVerifyDonor',
	'verify-donor': 'stVerifyDonor',
	'remove-service': 'stRemoveService',
	'remove-cluster-service': 'stRemoveService',
	'remove-canary': 'stRemoveCanary',
	'retain-volume': 'stRetainVolume',
	'stop-all': 'stStop',
	'stop-node': 'stStop',
	stop: 'stStop',
	'await-stopped': 'stAwaitStopped',
	stopped: 'stAwaitStopped',
	'verify-identity': 'stVerifyIdentity',
	'check-volume-marker': 'stVerifyIdentity',
	'mark-safe-to-bootstrap': 'stMarkStart',
	'exec-sql': 'stExecSql',
	'await-update': 'stAwaitUpdate',
	'await-service': 'stAwaitUpdate',
	'start-node': 'stStartNode',
	start: 'stStartNode',
	'restart-node': 'stRestartNode',
	'add-node': 'stAddNode',
	'remove-node': 'stRemoveNode',
	'upgrade-node': 'stUpgradeNode',
	'snapshot-data': 'stSnapshot',
	'check-recovered-state': 'stCheckState',
	'create-config': 'stCreateConfig',
	'remove-config': 'stRemoveConfig',
	'deliver-config': 'stDeliverConfig',
	'remove-volume': 'stRemoveVolume',
	'check-health': 'stCheckHealth',
	'hold-healthy': 'stHoldHealthy',
	approved: 'stApproval',
	'approval-gate': 'stApproval',
	'allow-objects': 'stAllowObjects',
	'check-restore-target': 'stPrecheck',
	'check-source': 'stPrecheck',
	check: 'stCheck',
	verify: 'stCheck',
	'create-instance': 'stCreateInstance',
	'remove-instance': 'stRemoveInstance',
	restore: 'stRestore',
	replay: 'stReplay',
	'wait-restore': 'stWaitRestore',
	'wait-replay': 'stWaitRestore',
	'wait-backup': 'stWaitBackup',
	'wait-archive': 'stWaitBackup',
	'run-backup': 'stRunBackup',
	backup: 'stRunBackup',
	'run-archive': 'stRunArchive',
	retention: 'stRetention',
	'remove-job': 'stCleanup',
	'remove-replay-job': 'stCleanup',
	'remove-restore-job': 'stCleanup',
	'remove-init-secret': 'stCleanup',
	'remove-replay-secret': 'stCleanup',
	apply: 'stApply',
	'engine-verify': 'stEngineVerify',
	reboot: 'stReboot',
	update: 'stUpdateService'
};

/** Kinds with a name of their own; everything else is shown as "other operation". */
export const knownOperationKinds = Object.keys(operations);

const operation = (kind: string) =>
	Object.hasOwn(operations, kind) ? operations[kind as keyof typeof operations] : undefined;

/** Everyday name of an operation kind. */
export const kindLabel = (kind: string): MessageKey => (operation(kind)?.[0] ?? 'opOther') as MessageKey;

/** What happens after approval; undefined only for a kind the UI does not know. */
export const planSteps = (kind: string): MessageKey[] | undefined => operation(kind)?.[1] as MessageKey[] | undefined;

/**
 * Everyday name of a step, from its kind or its ID. IDs carry a running number
 * and often the node ("03-wait-synced-node-1", "synced-node-1").
 */
export function stepLabel(step: string): MessageKey {
	const name = step.replace(/^(s?\d+-)+/, '');
	let best = '';
	for (const key of Object.keys(steps)) {
		if (key.length > best.length && (name === key || name.startsWith(key + '-'))) best = key;
	}
	return best ? steps[best] : 'stOther';
}

export const hasStepName = (step: string): boolean => stepLabel(step) !== 'stOther';

/**
 * Replaces operation kinds inside a manager message ("operation op-1
 * (galera/rolling-restart) succeeded") by their everyday names.
 */
export function plainKinds(message: string, name: (key: MessageKey) => string): string {
	return message.replace(/\b(?:galera|cluster|service|dbbackup|patch|imageupdate|restic|provision)\/[a-z-]+/g, (kind) =>
		operation(kind) ? name(kindLabel(kind)) : kind
	);
}

const updateStates: Record<string, MessageKey> = {
	updating: 'svcUpdRunning',
	paused: 'svcUpdPaused',
	completed: 'svcUpdDone',
	rollback_started: 'svcUpdRollingBack',
	rollback_paused: 'svcUpdRollbackPaused',
	rollback_completed: 'svcUpdRolledBack'
};

/** Everyday name of the Swarm update state of a service. */
export const updateStateLabel = (state: string): MessageKey => updateStates[state] ?? 'svcUpdUnknown';

const runStates: Record<string, MessageKey> = { started: 'opRunning', succeeded: 'opSucceeded', failed: 'opFailed' };

/** Everyday name of the last run of a host backup. */
export const runStatusLabel = (state: string): MessageKey => runStates[state] ?? 'stateUnknown';

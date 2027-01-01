import { describe, expect, it } from 'vitest';
import { managerText } from './manager-text';
import { translate, type MessageKey, type Params } from './i18n';

const de = (k: MessageKey, p?: Params) => translate('de', k, p);
const en = (k: MessageKey, p?: Params) => translate('en', k, p);

// Sentences as the manager writes them (internal/manager/drift.go,
// internal/vuln/remediation.go, internal/imagecompose, internal/patch/engine.go).
const sentences = [
	'no service of this node exists in the Swarm',
	'find out why the service disappeared; replace the node on the cluster page only after checking its storage',
	'service ID abc, recorded def',
	'the service was recreated outside the manager; inspect it, and replace the node through the manager instead of editing services by hand',
	'the service is not marked as belonging to this installation',
	'the agents refuse such services; restore the marking or replace the node',
	'the service is no longer pinned to its server',
	'restore the pinned placement; a node must not move away from its local volume',
	'scaled to 0 replicas outside maintenance or an operation',
	'if this was not intended, start the node again by a maintenance end on its host or check the last operation',
	'no running task',
	"check the node's health and task errors; replace it if it failed",
	"service carries this cluster's label but is not one of its nodes",
	'review it; the manager neither adopts nor removes it',
	'cluster Shop no longer matches what was set up (services: n1); open the cluster page for details, nothing is changed automatically',
	'cluster Shop matches its Swarm services again',
	'The advisory states 3.1.5 as fixed version of traefik.',
	'The advisory states no fixed version newer than the installed one. Review mitigations manually or request an AI analysis.',
	'Update the image',
	'The manager did not build traefik:v3.1.2; update it to a release containing traefik v3.1.5 (manual).',
	'Verify',
	'The finding closes when the inventory no longer matches the advisory.',
	'Verify the fix',
	'Rescan the built image; the finding closes when openssl is at 3.0.1 or newer. Rollout is not automated yet.',
	'Record the decision',
	'No change is made. The finding stays open and is re-evaluated on every poll.',
	'Major version upgrade: never applied automatically.',
	'The rebuild takes package versions from the distribution repository at build time; whether it reaches the fixed version is verified only by rescanning, which is not implemented yet.',
	'If the vulnerable component comes from the base image, a new base image digest is needed; plan that build manually.',
	'Mitigation expires at 2027-01-01T00:00:00Z and re-alerts before then; it is proposed for removal when a patch lands.',
	"must be 1-63 characters of letters, digits, space, '.', '_' or '-'",
	'distribution "debian" release "9" is not in the catalog',
	'the base image must be pinned by digest (sha256:<64 hex>); floating tags are not built',
	'unknown component',
	'selected more than once',
	'version "9" is not in the catalog (available: 1, 2)',
	'nginx 1.2 is not available on Debian 13; versions available there: 1.3',
	'"x" is not an allowed option of nginx',
	'"x" is not available on Debian 13',
	'"x" is not available for nginx 1.2 on Debian 13',
	'setting is not in the allow-list of nginx',
	'only applies when php is selected',
	'select at least one component',
	'php requires nginx',
	'nginx cannot be combined with apache',
	'single-process rule: only one main process per image (nginx, apache selected)',
	'select a main process: a web server, an application runtime, SFTP, the job runner or PHP',
	'PHP can only accompany a web server (nginx, apache or caddy), not node',
	'"linux/x" is not supported (linux/amd64 or linux/arm64)',
	'linux/arm64 is not offered by the Debian 13 base image',
	'nginx 1.2 is not available for linux/arm64 on Debian 13',
	'must not be smaller than upload_max_filesize',
	'must not be smaller than post_max_size',
	'must not exceed pm.max_spare_servers',
	'must lie between pm.min_spare_servers and pm.max_spare_servers',
	'must not exceed pm.max_children',
	'must be between 1 and 5',
	'must be at most 80 characters',
	'A daemon restart affects all containers on this host.',
	'A daemon restart affects the engine on this host; live-restore is enabled, so running containers should keep running, which is not guaranteed for every change.',
	'A daemon restart affects all containers on this host: they stop and restart (live-restore is false).'
];

// Events and alerts shown on the events and notifications pages
// (internal/manager, internal/alerts).
const activity = [
	'manager manager-1 is now in charge; 0 unfinished operation(s) taken over',
	'admin deployed agents: service abc123, 3 enrolled, 0 revoked, 0 failed',
	'admin changed the notification settings',
	'admin put host node2 into maintenance (2 operation(s)); replacement on it is paused',
	'admin ended maintenance of host node2 (2 operation(s) start its nodes)',
	'operation op-1 (galera/rolling-restart) succeeded',
	'operation op-1 (galera/rolling-restart) failed',
	'operation op-1 (galera/rolling-restart) aborted',
	'admin requested cluster orders (3 nodes), operation op-1',
	'admin requested replacement of orders/n1, operation op-1',
	'admin aborted operation op-1',
	...[
		'Galera cluster has fewer nodes than expected',
		'Galera node is not part of the Primary component',
		'Galera flow control is pausing replication',
		'Database volume is almost full',
		'Newest backup is older than the policy allows',
		'Certificate expires within 14 days',
		'Certificate expires within 3 days',
		'A monitored target cannot be observed',
		'Routing proxy has no writer'
	].flatMap((summary) => [
		`${summary}: no usable data; state unknown`,
		`${summary}: condition met (value 1)`,
		`${summary}: still firing (value 0.95)`,
		`${summary}: condition cleared (value 0)`
	])
];

describe('events and alerts in German', () => {
	it.each(activity)('%s', (s) => {
		expect(managerText(s, de)).not.toBe(s);
		expect(managerText(s, en)).toBeTruthy();
	});
	it('keeps names and values', () => {
		expect(managerText('Database volume is almost full: condition met (value 0.95)', de)).toBe('Datenbank-Volume fast voll: Bedingung erfüllt (Wert 0.95)');
	});
});

describe('manager sentences in the reader\'s language', () => {
	it.each(sentences)('%s', (s) => {
		expect(managerText(s, de)).not.toBe(s);
		expect(managerText(s, en)).toBeTruthy();
	});
	it('keeps names and values', () => {
		expect(managerText('php requires nginx', de)).toBe('php braucht nginx.');
	});
	it('never hides a sentence it does not know', () => {
		expect(managerText('something new', de)).toBe('something new');
	});
});

// internal/manager/health.go, host_sources.go: outages, recovery and failed
// host backups. The reasons are those of internal/galera/health.go.
const reasons = [
	'cluster status non-Primary',
	'cluster status Disconnected',
	'not connected',
	'not ready',
	'cluster size 0',
	'local state Joining',
	'local state Joined',
	'flow control paused 0.25',
	'unparsable wsrep_flow_control_paused',
	'no status observed',
	'missing wsrep_ready',
	'unparsable wsrep_cluster_size',
	'unparsable wsrep_ready or wsrep_connected',
	'unexpected wsrep_cluster_status "x"',
	'database unreachable: dial tcp: refused',
	'no answer from agent: context deadline exceeded'
];
const outages = [
	...reasons.map((r) => `node n1 of cluster orders became unhealthy: ${r}`),
	'node n1 of cluster orders became unhealthy',
	'node n1 of cluster orders became degraded: local state Joined',
	'node n1 of cluster orders became unknown: no status observed',
	'node n1 of cluster orders reports zero_cluster_uuid_primary: Primary component reports the zero cluster UUID; preserve all node data and logs, inspect Galera state and state-transfer failures, and use an operator-led recovery plan only after the Primary component is gone; do not bootstrap or replace automatically',
	'node n1 of cluster orders is healthy again',
	'cluster orders has no Primary component (full outage); run the outage diagnosis, recovery needs an approved plan',
	'cluster orders has a Primary component again',
	'host backup source web-data failed',
	'host backup source web-data did not start',
	'Host backup failed',
	'Scheduled host backup did not start'
];

describe('outages and failed host backups in German', () => {
	const english = /became|unhealthy|degraded|unknown|cluster status|connected|not ready|cluster size|local state|flow control|unparsable|observed|missing|unexpected|unreachable|no answer|healthy again|Primary component|outage|host backup|did not start|failed|zero_cluster/i;
	// The technical message of the agent or the database stays as it is.
	const detail = /(dial tcp: refused|context deadline exceeded)/;
	it.each(outages)('%s', (s) => {
		const out = managerText(s, de);
		expect(out).not.toBe(s);
		expect(out.replace(detail, '')).not.toMatch(english);
		expect(managerText(s, en)).toBeTruthy();
	});
	it('keeps names and the reason', () => {
		expect(managerText('node n1 of cluster orders became unhealthy: not ready', de)).toBe('Knoten n1 des Clusters orders ist ausgefallen. Der Knoten ist nicht bereit.');
	});
});

// Card F9FA128A: what the manager writes today and what it stored before.
const backupMessages = [
	'scheduled backup of shop not started: the backup setup is incomplete',
	'scheduled backup of clu-1 not started: manager: settings incomplete (installationId and volumeBase required): backup jobImage, backendSecret, dbCredentialSecret and recipientKey required',
	'scheduled backup of shop not started: details are in the manager log',
	'scheduled change-log archive of shop not started: the backup setup is incomplete',
	'scheduled binary log archive of shop not started: manager: conflict: dial tcp: refused',
	'3 scheduled backup(s) of shop missed',
	'3 scheduled backup run(s) of clu-1 missed',
	'scheduled backup of the manager data failed: details are in the manager log',
	'scheduled backup of the manager metastore failed: backup: dial tcp: refused',
	'copy of a backup of shop to dr verified',
	'copy cp-1 of backup b1 of shop to target dr verified',
	'copy of a backup of shop to dr failed: details are in the manager log',
	'copy cp-1 of backup b1 of shop to target dr failed: stream does not match the manifest',
	'copy of a backup of shop to dr was interrupted; start it again',
	'copy cp-1 of backup b1 to target dr was interrupted',
	'old backups of shop deleted: 2',
	'retention deleted 2 backup set(s) of shop: [b1 b2]',
	'the test instance for a backup of shop could not be removed: details are in the manager log',
	'inspection s1 not torn down: swarm: dial tcp: refused',
	'the test instance for a backup of shop expired and is being removed (operation op-1)',
	'inspection s1 expired; teardown operation op-1',
	'scheduled restore test of cluster shop passed',
	'scheduled restore verification of backup b1 of cluster shop passed',
	'scheduled restore test of cluster shop failed: the restored data failed the checks',
	'scheduled restore verification of backup b1 of cluster shop failed: the restored instance failed the checks',
	'scheduled restore test of cluster shop failed: it did not finish in time',
	'scheduled restore verification of a backup of cluster shop failed: not started: manager: settings incomplete',
	'scheduled restore verification of backup b1 of cluster shop failed: operation op-1 ended failed',
	'scheduled restore test of cluster shop failed: details are in the manager log',
	'restore test of a backup of cluster shop failed',
	'restore verification of backup b1 in inspection s1 failed (level instance)',
];

const disturbances = [
	'node n1 of cluster orders reports a damaged cluster state; keep all data and logs and do not restart or replace anything before the outage diagnosis',
	'cluster orders has no working majority (full outage); run the outage diagnosis, recovery needs an approved plan',
	'cluster orders has a working majority again',
	...[
		'the database reports incomplete status values', 'it does not belong to the majority of the cluster', 'it is disconnected from the cluster',
		'it has no connection to the cluster', 'it is not ready', 'it sees no cluster member', 'it is not fully synchronised',
		'replication pauses at times', 'no status has been read yet', 'the database cannot be reached', 'the agent on the server does not answer',
		'missing wsrep_cluster_status', 'local state Joining', 'flow control paused 0.42', 'database unreachable: dial tcp: refused',
		'no answer from agent: context deadline exceeded'
	].map((r) => `node n1 of cluster orders became unhealthy: ${r}`),
	'service shop became degraded (1 of 2 instances run)',
	'service shop became unhealthy (0 of 2 instances run): the last update failed and the previous version was restored',
	'service shop became unknown (0 of 0 instances run): the service was not found on the servers',
	'service shop became degraded (1 of 1 tasks run): Swarm update state rollback_completed',
	'service shop is healthy again',
	'update of service shop did not succeed (operation op-7); the stored spec is unchanged, Swarm may have rolled back or paused the update; check the service health and use the rollback plan if needed',
	'admin turned automatic recovery of orders on',
	'admin turned automatic recovery of orders off',
	'admin added manager m4 to the manager group',
	'admin removed manager m4 from the manager group',
	'admin completed membership change for m4 (remove=true)',
	'admin completed membership change for m4 (remove=false)',
	'1 of 2 instances run',
	'0 of 2 instances run: the last update failed and is paused',
	'the service has not been checked yet',
	'the last check is out of date',
	'the servers reported no status of the service',
	'the service cannot be checked right now',
	'the last update failed and the previous version is being restored',
	'the last update failed and restoring the previous version is paused',
	'only the instances are counted here; the health of the database is shown on the cluster page'
];

describe('backup messages without configuration keys and raw errors', () => {
	const raw = /jobImage|volumeBase|backendSecret|recipientKey|manager:|settings incomplete|dial tcp|manifest|metastore|\[b1|\bb1\b|cp-1|\bs1\b|Inspection|binary log|run\(s\)/;
	it.each(backupMessages)('%s', (s) => {
		expect(managerText(s, de)).not.toBe(s);
		expect(managerText(s, de)).not.toMatch(raw);
		expect(managerText(s, en)).not.toMatch(raw);
	});
});

describe('disturbances without internal names and raw values', () => {
	const raw = /wsrep|_|remove=|\(operation|Swarm|\bspec\b|\btasks?\b|instances run|local state|Joining|0\.42|dial tcp|deadline|became|unhealthy|degraded|Primary|Galera-Status|Galera state/i;
	it.each(disturbances)('%s', (s) => {
		for (const t of [de, en]) {
			const out = managerText(s, t);
			expect(out).not.toMatch(t === de ? raw : /wsrep|_|remove=|\btasks?\b|Joining|0\.42|dial tcp|deadline|Galera state/i);
		}
		expect(managerText(s, de)).not.toBe(s);
	});
});

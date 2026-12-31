// The manager writes some sentences in English only. This is the list of the
// ones people read; an unknown sentence is shown as it is, never swallowed.
import type { MessageKey, Params } from './i18n';

type Translate = (key: MessageKey, params?: Params) => string;

const rules: [RegExp, MessageKey][] = [
	// internal/manager: events
	[/^manager (?<node>\S+) is now in charge; (?<count>\d+) unfinished operation\(s\) taken over$/, 'mtLeader'],
	[/^(?<actor>\S+) deployed agents: service (?<service>\S*), (?<enrolled>\d+) enrolled, (?<revoked>\d+) revoked, (?<failed>\d+) failed$/, 'mtAgentsDeployed'],
	[/^(?<actor>\S+) changed the notification settings$/, 'mtNotifyChanged'],
	[/^(?<actor>\S+) put host (?<host>\S+) into maintenance \((?<count>\d+) operation\(s\)\); replacement on it is paused$/, 'mtMaintOn'],
	[/^(?<actor>\S+) ended maintenance of host (?<host>\S+) \((?<count>\d+) operation\(s\) start its nodes\)$/, 'mtMaintOff'],
	[/^operation (?<id>\S+) \((?<kind>[^)]+)\) succeeded$/, 'mtOpOk'],
	[/^operation (?<id>\S+) \((?<kind>[^)]+)\) failed$/, 'mtOpFailed'],
	[/^operation (?<id>\S+) \((?<kind>[^)]+)\) aborted$/, 'mtOpAborted'],
	[/^(?<actor>\S+) requested cluster (?<name>.+) \((?<count>\d+) nodes\), operation (?<id>\S+)$/, 'mtClusterRequested'],
	[/^(?<actor>\S+) requested replacement of (?<name>.+), operation (?<id>\S+)$/, 'mtReplaceRequested'],
	[/^(?<actor>\S+) aborted operation (?<id>\S+)$/, 'mtAbortedBy'],
	// internal/alerts/defaults.go, internal/manager/ups.go
	[/^(?<name>.+): Power failure, running on battery$/, 'mtUpsOutage'],
	[/^(?<name>.+): Power is back$/, 'mtUpsBack'],
	[/^(?<name>.+): UPS battery is low$/, 'mtUpsLow'],
	[/^(?<name>.+): UPS battery is no longer low$/, 'mtUpsLowOk'],
	[/^(?<name>.+): UPS battery needs to be replaced$/, 'mtUpsReplace'],
	[/^(?<name>.+): UPS battery no longer reports a defect$/, 'mtUpsReplaceOk'],
	[/^(?<name>.+): UPS cannot be reached$/, 'mtUpsGone'],
	[/^(?<name>.+): UPS can be reached again$/, 'mtUpsGoneOk'],
	[/^(?<actor>\S+) added the NUT server (?<host>\S+)$/, 'mtUpsAdded'],
	[/^(?<actor>\S+) changed the NUT server (?<host>\S+)$/, 'mtUpsChanged'],
	[/^(?<actor>\S+) removed the NUT server (?<host>\S+)$/, 'mtUpsRemoved'],
	// internal/manager/health.go
	[/^node (?<node>\S+) of cluster (?<cluster>.+) reports zero_cluster_uuid_primary: /, 'mtNodeZeroUuid'],
	[/^node (?<node>\S+) of cluster (?<cluster>.+) is healthy again$/, 'mtNodeBack'],
	[/^cluster (?<cluster>.+) has no Primary component \(full outage\);/, 'mtClusterDown'],
	[/^cluster (?<cluster>.+) has a Primary component again$/, 'mtClusterBack'],
	// internal/manager/host_sources.go
	[/^host backup source (?<source>.+) failed$/, 'mtHostSourceFailed'],
	[/^host backup source (?<source>.+) did not start$/, 'mtHostSourceNotStarted'],
	[/^Host backup failed$/, 'mtHostBackupFailed'],
	[/^Scheduled host backup did not start$/, 'mtHostBackupNotStarted'],
	// internal/manager/drift.go
	[/^no service of this node exists in the Swarm$/, 'mtDriftMissing'],
	[/^find out why the service disappeared;/, 'mtDriftMissingDo'],
	[/^service ID (?<got>\S+), recorded (?<want>\S+)$/, 'mtDriftReplaced'],
	[/^the service was recreated outside the manager;/, 'mtDriftReplacedDo'],
	[/^the service is not marked as belonging to this installation$/, 'mtDriftLabels'],
	[/^the agents refuse such services;/, 'mtDriftLabelsDo'],
	[/^the service is no longer pinned to its server$/, 'mtDriftPlacement'],
	[/^restore the pinned placement;/, 'mtDriftPlacementDo'],
	[/^scaled to 0 replicas outside maintenance or an operation$/, 'mtDriftStopped'],
	[/^if this was not intended, start the node again/, 'mtDriftStoppedDo'],
	[/^no running task$/, 'mtDriftNoTask'],
	[/^check the node's health and task errors;/, 'mtDriftNoTaskDo'],
	[/^service carries this cluster's label but is not one of its nodes$/, 'mtDriftExtra'],
	[/^review it; the manager neither adopts nor removes it$/, 'mtDriftExtraDo'],
	[/^cluster (?<name>.+) no longer matches what was set up \(services: (?<services>[^)]*)\);/, 'mtDriftEvent'],
	[/^cluster (?<name>.+) matches its Swarm services again$/, 'mtDriftEventOk'],
	// internal/vuln/remediation.go
	[/^Update the image$/, 'mtStepUpdate'],
	[/^The manager did not build (?<image>\S+); update it to a release containing (?<component>\S+) (?<version>\S+) \(manual\)\.$/, 'mtStepUpdateDetail'],
	[/^Verify$/, 'mtStepVerify'],
	[/^The finding closes when the inventory no longer matches the advisory\.$/, 'mtStepVerifyDetail'],
	[/^Verify the fix$/, 'mtStepVerifyFix'],
	[/^Rescan the built image; the finding closes when (?<component>\S+) is at (?<version>\S+) or newer\./, 'mtStepRescan'],
	[/^Record the decision$/, 'mtStepRecord'],
	[/^No change is made\./, 'mtStepRecordDetail'],
	[/^Major version upgrade: never applied automatically\.$/, 'mtWarnMajor'],
	[/^The rebuild takes package versions from the distribution repository/, 'mtWarnRebuild'],
	[/^If the vulnerable component comes from the base image,/, 'mtWarnBase'],
	[/^Mitigation expires at (?<at>\S+) and re-alerts before then;/, 'mtWarnExpires'],
	[/^The advisory states (?<version>\S+) as fixed version of (?<component>.+)\.$/, 'mtWhyFixed'],
	[/^The advisory states no fixed version newer than the installed one\./, 'mtWhyNoFix'],
	// internal/imagecompose
	[/^must be 1-63 characters of letters/, 'mtCmpName'],
	[/^distribution "(?<distro>.*)" release "(?<release>.*)" is not in the catalog$/, 'mtCmpBase'],
	[/^the base image must be pinned by digest/, 'mtCmpDigest'],
	[/^unknown component$/, 'mtCmpUnknown'],
	[/^selected more than once$/, 'mtCmpTwice'],
	[/^version "(?<version>.*)" is not in the catalog \(available: (?<available>.*)\)$/, 'mtCmpVersion'],
	[/^(?<component>\S+) (?<version>\S+) is not available on (?<release>.+); versions available there: (?<available>.*)$/, 'mtCmpVersionThere'],
	[/^"(?<option>.*)" is not an allowed option of (?<component>\S+)$/, 'mtCmpOption'],
	[/^"(?<option>.*)" is not available for (?<component>\S+) (?<version>\S+) on (?<release>.+)$/, 'mtCmpOptionFor'],
	[/^"(?<platform>.*)" is not supported \(linux/, 'mtCmpPlatform'],
	[/^"(?<option>.*)" is not available on (?<release>.+)$/, 'mtCmpOptionOn'],
	[/^setting is not in the allow-list of (?<component>\S+)$/, 'mtCmpSetting'],
	[/^only applies when (?<component>.+) is selected$/, 'mtCmpOnlyWith'],
	[/^select at least one component$/, 'mtCmpOne'],
	[/^(?<a>\S+) requires (?<b>\S+)$/, 'mtCmpRequires'],
	[/^(?<a>\S+) cannot be combined with (?<b>\S+)$/, 'mtCmpConflict'],
	[/^single-process rule: only one main process per image \((?<selected>.*) selected\)$/, 'mtCmpOneMain'],
	[/^select a main process:/, 'mtCmpNeedMain'],
	[/^PHP can only accompany a web server .*, not (?<selected>.*)$/, 'mtCmpPhp'],
	[/^(?<platform>\S+) is not offered by the (?<release>.+) base image$/, 'mtCmpPlatformBase'],
	[/^(?<component>\S+) (?<version>\S+) is not available for (?<platform>\S+) on (?<release>.+)$/, 'mtCmpPlatformVersion'],
	[/^must not be smaller than (?<other>\S+)$/, 'mtCmpNotSmaller'],
	[/^must not exceed (?<other>\S+)$/, 'mtCmpNotMore'],
	[/^must lie between (?<low>\S+) and (?<high>\S+)$/, 'mtCmpBetween'],
	[/^must be between (?<low>-?\d+) and (?<high>-?\d+)$/, 'mtCmpBetween'],
	[/^must be at most (?<count>\d+) characters$/, 'mtCmpTooLong'],
	// internal/patch/engine.go
	[/^A daemon restart affects all containers on this host\.$/, 'mtRestartAll'],
	[/^A daemon restart affects the engine on this host; live-restore is enabled/, 'mtRestartLive'],
	[/^A daemon restart affects all containers on this host: they stop and restart/, 'mtRestartStops']
];

// internal/galera/health.go, internal/manager/health.go: why a node is not
// healthy. What the agent or the database says itself is kept as it is.
const reasons: [RegExp, MessageKey][] = [
	[/^cluster status non-Primary$/, 'mtWhyNonPrimary'],
	[/^cluster status Disconnected$/, 'mtWhyDisconnected'],
	[/^not connected$/, 'mtWhyNotConnected'],
	[/^not ready$/, 'mtWhyNotReady'],
	[/^cluster size 0$/, 'mtWhySizeZero'],
	[/^local state (?<state>.+)$/, 'mtWhyLocalState'],
	[/^flow control paused (?<value>\S+)$/, 'mtWhyFlow'],
	[/^no status observed$/, 'mtWhyNoStatus'],
	[/^(?:missing|unparsable|unexpected) wsrep_/, 'mtWhyBadStatus'],
	[/^database unreachable: (?<detail>.+)$/s, 'mtWhyUnreachable'],
	[/^no answer from agent: (?<detail>.+)$/s, 'mtWhyNoAgent']
];
const nodeStates: Record<string, MessageKey> = { unhealthy: 'mtNodeDown', degraded: 'mtNodeDegraded', unknown: 'mtNodeUnknown' };

// internal/alerts/defaults.go: an alert reads "<summary>: <what> (value <v>)".
const summaries: Record<string, MessageKey> = {
	'Galera cluster has fewer nodes than expected': 'mtSumSize',
	'Galera node is not part of the Primary component': 'mtSumPrimary',
	'Galera flow control is pausing replication': 'mtSumFlow',
	'Database volume is almost full': 'mtSumDisk',
	'Newest backup is older than the policy allows': 'mtSumBackup',
	'Certificate expires within 14 days': 'mtSumCert14',
	'Certificate expires within 3 days': 'mtSumCert3',
	'A monitored target cannot be observed': 'mtSumTarget',
	'Routing proxy has no writer': 'mtSumProxy'
};
const happened: Record<string, MessageKey> = {
	'no usable data; state unknown': 'mtAlertUnknown',
	'condition met': 'mtAlertMet',
	'still firing': 'mtAlertStill',
	'condition cleared': 'mtAlertCleared'
};

export function managerText(text: string, t: Translate): string {
	const down = /^node (?<node>\S+) of cluster (?<cluster>.+?) became (?<state>unhealthy|degraded|unknown)(?:: (?<reason>.+))?$/s.exec(text)?.groups;
	if (down) {
		const sentence = t(nodeStates[down.state], down);
		if (down.reason === undefined) return sentence;
		for (const [pattern, key] of reasons) {
			const match = pattern.exec(down.reason);
			if (match) return `${sentence} ${t(key, match.groups)}`;
		}
		return `${sentence} ${down.reason}`;
	}
	const alert = /^(?<summary>[^:]+): (?<what>[^(]+?)(?: \(value (?<value>[^)]+)\))?$/.exec(text)?.groups;
	if (alert && Object.hasOwn(summaries, alert.summary) && Object.hasOwn(happened, alert.what)) {
		const parts = { summary: t(summaries[alert.summary]), what: t(happened[alert.what]) };
		return alert.value === undefined ? t('mtAlert', parts) : t('mtAlertValue', { ...parts, value: alert.value });
	}
	// internal/alerts/eval.go counts short interruptions behind the sentence.
	const again = /^(?<text>.+) \(after (?<count>\d+) more short interruptions?\)$/.exec(text)?.groups;
	if (again) return t(again.count === '1' ? 'mtUpsAfterOne' : 'mtUpsAfterMany', { text: managerText(again.text, t), count: again.count });
	for (const [pattern, key] of rules) {
		const match = pattern.exec(text);
		if (match) return t(key, match.groups);
	}
	return text;
}

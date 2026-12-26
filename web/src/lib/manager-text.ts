// The manager writes some sentences in English only. This is the list of the
// ones people read; an unknown sentence is shown as it is, never swallowed.
import type { MessageKey, Params } from './i18n';

type Translate = (key: MessageKey, params?: Params) => string;

const rules: [RegExp, MessageKey][] = [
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

export function managerText(text: string, t: Translate): string {
	// internal/alerts/eval.go counts short interruptions behind the sentence.
	const again = /^(?<text>.+) \(after (?<count>\d+) more short interruptions?\)$/.exec(text)?.groups;
	if (again) return t(again.count === '1' ? 'mtUpsAfterOne' : 'mtUpsAfterMany', { text: managerText(again.text, t), count: again.count });
	for (const [pattern, key] of rules) {
		const match = pattern.exec(text);
		if (match) return t(key, match.groups);
	}
	return text;
}

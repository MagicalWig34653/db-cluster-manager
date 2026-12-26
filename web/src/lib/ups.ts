// What the UPS view shows, derived from GET /ups.
import type { MessageKey } from './i18n';
import type { UPSDevice, UPSProblem, UPSServer, UPSView } from './api';

export type Tone = 'ok' | 'warn' | 'bad' | 'neutral';
export interface UPSState {
	tone: Tone;
	label: MessageKey;
	/** What is wrong and what to do; absent while everything works. */
	explain?: MessageKey;
}

export const problemText: Record<UPSProblem, { label: MessageKey; explain: MessageKey; tone: Tone }> = {
	waiting: { label: 'upsWaiting', explain: 'upsWaitingDo', tone: 'neutral' },
	unreachable: { label: 'upsUnreachable', explain: 'upsUnreachableDo', tone: 'bad' },
	access: { label: 'upsAccess', explain: 'upsAccessDo', tone: 'bad' },
	stale: { label: 'upsStale', explain: 'upsStaleDo', tone: 'warn' },
	missing: { label: 'upsMissing', explain: 'upsMissingDo', tone: 'warn' },
	certificate: { label: 'upsCertificate', explain: 'upsCertificateDo', tone: 'bad' },
	tls_refused: { label: 'upsTlsRefused', explain: 'upsTlsRefusedDo', tone: 'bad' },
	protocol: { label: 'upsProtocol', explain: 'upsProtocolDo', tone: 'bad' }
};

/** The one state a UPS card names first. */
export function upsState(status: UPSView['status']): UPSState {
	if (status.problem) return problemText[status.problem];
	if (status.batteryLow && status.power === 'battery') return { tone: 'bad', label: 'upsBatteryLow', explain: 'upsBatteryLowDo' };
	if (status.power === 'battery') return { tone: 'warn', label: 'upsOnBattery' };
	if (status.batteryLow) return { tone: 'warn', label: 'upsBatteryLow' };
	if (status.power === 'line') return { tone: 'ok', label: 'upsOnMains' };
	return { tone: 'neutral', label: 'upsUnknown', explain: 'upsUnknownDo' };
}

/** Runtime in whole minutes, rounded down so it never promises too much. */
export function runtimeText(seconds: number): string {
	const minutes = Math.floor(seconds / 60);
	if (minutes < 1) return '< 1 min';
	return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** The sentence above the cards; a power failure comes before everything else. */
export function upsSummary(servers: UPSServer[]): { key: MessageKey; params?: Record<string, string> } | undefined {
	const all = servers.flatMap((s) => s.ups);
	if (all.length === 0) return undefined;
	const onBattery = all.filter((u) => !u.status.problem && u.status.power === 'battery');
	if (onBattery.length > 0) {
		const left = onBattery.flatMap((u) => (u.status.runtimeSeconds === undefined ? [] : [u.status.runtimeSeconds]));
		return left.length > 0 ? { key: 'upsSumOutageLeft', params: { time: runtimeText(Math.min(...left)) } } : { key: 'upsSumOutage' };
	}
	if (all.some((u) => u.status.problem && u.status.problem !== 'waiting')) return { key: 'upsSumProblem' };
	if (all.every((u) => !u.status.problem && u.status.power === 'line')) return { key: 'upsSumOk' };
	return { key: 'upsSumUnknown' };
}

/** Free text "Router, Switch" plus ticked hosts, without doubles. */
export function poweredList(hosts: string[], other: string): string[] {
	return [...new Set([...hosts, ...other.split(',').map((s) => s.trim())].filter(Boolean))];
}

export interface DeviceChoice {
	name: string;
	description: string;
	chosen: boolean;
	label: string;
	hosts: string[];
	other: string;
}

/** The rows of the selection step: configured devices first, then newly found ones. */
export function deviceChoices(configured: UPSDevice[], found: { name: string; description?: string }[], known: string[]): DeviceChoice[] {
	const rows = configured.map((d) => ({
		name: d.name,
		description: found.find((f) => f.name === d.name)?.description ?? '',
		chosen: true,
		label: d.label,
		hosts: d.servers.filter((s) => known.includes(s)),
		other: d.servers.filter((s) => !known.includes(s)).join(', ')
	}));
	const fresh = found
		.filter((f) => !configured.some((d) => d.name === f.name))
		.map((f) => ({ name: f.name, description: f.description ?? '', chosen: configured.length === 0, label: f.description || f.name, hosts: [], other: '' }));
	return [...rows, ...fresh];
}

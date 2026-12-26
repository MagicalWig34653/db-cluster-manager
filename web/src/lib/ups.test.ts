import { describe, expect, it } from 'vitest';
import type { UPSServer, UPSView } from './api';
import { translate } from './i18n';
import { managerText } from './manager-text';
import { deviceChoices, poweredList, runtimeText, upsState, upsAffected, upsSummary } from './ups';

const view = (status: Partial<UPSView['status']>): UPSView => ({ name: 'a', label: 'A', servers: [], status: { power: 'unknown', ...status } });
const server = (...ups: UPSView[]): UPSServer => ({ id: 'n', host: 'h', port: 3493, passwordSet: false, encrypted: false, ups });

describe('UPS view', () => {
	it('never calls a UPS fine when nothing is known', () => {
		expect(upsState({ power: 'unknown' }).label).toBe('upsUnknown');
		expect(upsState({ power: 'line', problem: 'stale' }).label).toBe('upsStale');
		expect(upsState({ power: 'battery', batteryLow: true }).label).toBe('upsBatteryLow');
		expect(upsState({ power: 'line' }).label).toBe('upsOnMains');
	});
	it('rounds the runtime down', () => {
		expect([runtimeText(30), runtimeText(2579), runtimeText(5400)]).toEqual(['< 1 min', '42 min', '1 h 30 min']);
	});
	it('puts a power failure before everything else', () => {
		const s = server(view({ problem: 'unreachable' }), view({ power: 'battery', runtimeSeconds: 600 }), view({ power: 'battery', runtimeSeconds: 120 }));
		expect(upsSummary([s])).toEqual({ key: 'upsSumOutageLeft', params: { time: '2 min' } });
		expect(upsSummary([server(view({ power: 'line' }))])?.key).toBe('upsSumOk');
		expect(upsSummary([])).toBeUndefined();
	});
	it('names the battery level on mains and what is affected by an outage', () => {
		const line = (charge?: number) => view({ power: 'line', charge });
		expect(upsSummary([server(line(100), line(97))])).toEqual({ key: 'upsSumOkFull' });
		expect(upsSummary([server(line(100), line(30))])).toEqual({ key: 'upsSumOkCharge', params: { charge: '30' } });
		expect(upsSummary([server(line(100), line())])).toEqual({ key: 'upsSumOk' });
		// One UPS has a level, not a minimum.
		expect(upsSummary([server(line(30))])).toEqual({ key: 'upsSumOkLevel', params: { charge: '30' } });
		const on = (servers: string[]) => ({ ...view({ power: 'battery', runtimeSeconds: 600 }), servers });
		expect(upsAffected([server(on(['db1', 'Router']), on(['db1']), { ...line(100), servers: ['db2'] })])).toEqual(['db1', 'Router']);
	});
	it('keeps what a UPS powers when its server is searched again', () => {
		expect(poweredList(['db1'], ' Router, ,db1')).toEqual(['db1', 'Router']);
		const rows = deviceChoices([{ name: 'a', label: 'Rack', servers: ['db1', 'Router'] }], [{ name: 'a' }, { name: 'b', description: 'Office' }], ['db1']);
		expect(rows).toEqual([
			{ name: 'a', description: '', chosen: true, label: 'Rack', hosts: ['db1'], other: 'Router' },
			{ name: 'b', description: 'Office', chosen: false, label: 'Office', hosts: [], other: '' }
		]);
	});
	it('translates what the manager writes about UPSes', () => {
		const de = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => translate('de', key, params);
		expect(managerText('Rack: Power failure, running on battery', de)).toBe('Rack: Stromausfall, die USV läuft auf Akku');
		// Exactly what internal/alerts writes (see ups_test.go there).
		expect(managerText('Rack: Power is back (after 2 more short interruptions)', de)).toBe('Rack: Der Strom ist wieder da (nach 2 weiteren kurzen Unterbrechungen)');
		expect(managerText('Rack: Power is back (after 1 more short interruption)', de)).toBe('Rack: Der Strom ist wieder da (nach einer weiteren kurzen Unterbrechung)');
		expect(managerText('Rack: UPS battery is no longer low (after 3 more short interruptions)', de)).toBe('Rack: Akku der USV nicht mehr fast leer (nach 3 weiteren kurzen Unterbrechungen)');
		expect(managerText('mock-admin added the NUT server nut.example', de)).toBe('mock-admin hat den NUT-Server nut.example eingebunden');
	});
});

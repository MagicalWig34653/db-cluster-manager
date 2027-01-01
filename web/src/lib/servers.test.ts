import { describe, expect, it } from 'vitest';
import type { Cluster, Host, HostReport } from './api';
import { byName, chartRange, connectionGroups, connectionsOf, hourlyLoad, percent, problemsOf, routeLinks, serverName, servicesOf, upsOf } from './servers';

const report = (over: Partial<HostReport> = {}): HostReport => ({ cpus: 2, memoryUsedBytes: 4, memoryTotalBytes: 10, diskUsedBytes: 1, diskTotalBytes: 10, ...over });
const host = (id: string, over: Partial<Host> = {}): Host => ({ swarm: 's1', nodeId: id, hostname: id, enrollment: 'enrolled', state: 'ready', reporting: 'current', report: report(), ...over });
const container = (service: string | undefined, over = {}) => ({ name: (service ?? 'tool') + '.1', service, state: 'running', ...over });

describe('byName', () => {
	it('orders servers by name, numbers by value, and leaves the list as it was', () => {
		const list = [host('a', { hostname: 'node10' }), host('b', { hostname: 'node2' }), host('c', { hostname: 'Mole' })];
		expect(byName(list).map(serverName)).toEqual(['Mole', 'node2', 'node10']);
		expect(list.map(serverName)).toEqual(['node10', 'node2', 'Mole']);
	});
});

describe('connectionsOf: order', () => {
	it('follows the order of the servers, not of their IDs', () => {
		const on = (id: string, hostname: string) => host(id, { hostname, report: report({ containers: [container('web', { networks: ['shopnet'] })] }) });
		const { between } = connectionsOf([on('z', 'hafen'), on('y', 'mole'), on('x', 'werft')], []);
		expect(between.map((l) => [l.a, l.b])).toEqual([['z', 'y'], ['z', 'x'], ['y', 'x']]);
	});
});

describe('connectionGroups', () => {
	const clusters: Cluster[] = [{ id: 'c1', swarm: 's1', name: 'shop', state: 'healthy', nodes: [{ id: 'node-1', host: 'a', state: 'healthy' }, { id: 'node-2', host: 'b', state: 'healthy' }] }];
	const on = (id: string, networks: string[], over: Partial<Host> = {}) => host(id, { report: report({ containers: [container('w', { networks })] }), ...over });
	it('names each set of connected servers once, databases first', () => {
		const hosts = [on('a', ['dbcm-shop', 'front', 'all']), on('b', ['dbcm-shop', 'front', 'all']), on('c', ['all']), on('d', ['all'], { reporting: 'silent' }), on('e', ['all'], { swarm: 's2' })];
		expect(connectionGroups(hosts, clusters)).toEqual([
			// The database's own network is the database link; what has the same servers shares a line.
			{ databases: ['shop'], networks: ['front'], hosts: ['a', 'b'] },
			{ databases: [], networks: ['all'], hosts: ['a', 'b', 'c'] }
		]);
	});
	it('claims nothing without a connection', () => {
		expect(connectionGroups([on('a', ['own']), on('b', ['other'])], [])).toEqual([]);
	});
});

describe('chartRange', () => {
	// The store puts each point on a full step and counts only what came before it.
	it('ends on the next full step, so that the newest data is in the chart', () => {
		const now = Date.parse('2026-12-29T06:07:30Z');
		expect(chartRange(now, 86400, 900)).toEqual({ start: Date.parse('2026-12-28T06:15:00Z'), end: Date.parse('2026-12-29T06:15:00Z') });
		expect(chartRange(Date.parse('2026-12-29T06:15:00Z'), 3600, 60).end).toBe(Date.parse('2026-12-29T06:15:00Z'));
	});
});

describe('problemsOf', () => {
	it('is empty for a healthy server and for one that is not set up', () => {
		expect(problemsOf(host('a'))).toEqual([]);
		expect(problemsOf(host('a', { enrollment: 'discovered', reporting: undefined, report: undefined }))).toEqual([]);
	});
	it('names a silent server and nothing that is only known from before', () => {
		const h = host('a', { reporting: 'silent', reportedAt: '2026-12-29T06:00:00Z', report: report({ diskUsedBytes: 10 }) });
		expect(problemsOf(h)).toEqual([{ kind: 'silent', since: '2026-12-29T06:00:00Z' }]);
	});
	it('names what is wrong on a current server', () => {
		const h = host('a', {
			report: report({ memoryUsedBytes: 95, memoryTotalBytes: 100, diskUsedBytes: 92, diskTotalBytes: 100, containers: [container('web', { health: 'unhealthy' }), container('job', { state: 'exited' })] })
		});
		expect(problemsOf(h, { securityPending: 2, rebootRequired: 'yes' })).toEqual([
			{ kind: 'unhealthy', services: ['web'] },
			{ kind: 'disk', percent: 92 },
			{ kind: 'memory', percent: 95 },
			{ kind: 'security', count: 2 },
			{ kind: 'reboot' }
		]);
	});
	it('reports a server that is off and an agent that is too old', () => {
		expect(problemsOf(host('a', { state: 'down', reporting: 'silent' }))).toEqual([{ kind: 'down' }]);
		expect(problemsOf(host('a', { reporting: 'outdated', report: undefined }))).toEqual([{ kind: 'outdated' }]);
	});
});

describe('servicesOf: ports Swarm publishes for a service', () => {
	// Only a manager node can list services, so a worker's ports come from there.
	const published = [{ service: 'shop_web', published: 8088, protocol: 'tcp' }];
	const worker = host('a', { report: report({ containers: [container('shop_web')] }) });
	const manager = host('b', { report: report({ servicePorts: published }) });
	it('shows them on the service, wherever it runs', () => {
		expect(servicesOf(worker, [], [worker, manager])[0].ports).toEqual([{ published: 8088, protocol: 'tcp' }]);
	});
	it('takes nothing from another Swarm or from a server that stopped reporting', () => {
		expect(servicesOf(worker, [], [worker, { ...manager, swarm: 's2' }])[0].ports).toEqual([]);
		expect(servicesOf(worker, [], [worker, { ...manager, reporting: 'silent' }])[0].ports).toEqual([]);
	});
});

describe('servicesOf', () => {
	const clusters: Cluster[] = [{ id: 'c1', swarm: 's1', name: 'shop', state: 'healthy', nodes: [{ id: 'node-1', host: 'a', state: 'healthy' }] }];
	it('groups containers into services with readable kinds', () => {
		const h = host('a', {
			report: report({
				containers: [
					container('shop_web', { stack: 'shop', image: 'nginx:1.27', ports: [{ published: 80, protocol: 'tcp' }] }),
					container('shop_web', { name: 'shop_web.2', state: 'restarting' }),
					container('dbcm-shop-node-1'),
					container('dbcm-agent-inst1'),
					container(undefined, { name: 'old-job', state: 'exited' })
				]
			})
		});
		expect(servicesOf(h, clusters).map((s) => [s.label, s.kind, s.running, s.total, s.state])).toEqual([
			['shop_web', 'service', 1, 2, 'problem'],
			['shop', 'database', 1, 1, 'ok'],
			['', 'manager', 1, 1, 'ok'],
			['old-job', 'container', 0, 1, 'stopped']
		]);
		expect(servicesOf(h, clusters)[0].ports).toEqual([{ published: 80, protocol: 'tcp' }]);
	});
});

describe('connectionsOf', () => {
	const clusters: Cluster[] = [{ id: 'c1', swarm: 's1', name: 'shop', state: 'healthy', nodes: [{ id: 'node-1', host: 'a', state: 'healthy' }, { id: 'node-2', host: 'b', state: 'healthy' }] }];
	it('links servers by database, shared network and published ports', () => {
		const hosts = [
			host('a', { report: report({ containers: [container('dbcm-shop-node-1', { networks: ['dbcm-shop'] }), container('web', { networks: ['front'], ports: [{ published: 8443, protocol: 'tcp' }] })], servicePorts: [{ service: 'web', published: 443, protocol: 'tcp' }] }) }),
			host('b', { report: report({ containers: [container('dbcm-shop-node-2', { networks: ['dbcm-shop'] }), container('api', { networks: ['front'] })] }) }),
			host('c', { swarm: 's2', report: report({ containers: [container('x', { networks: ['front'] })] }) })
		];
		const { between, outside } = connectionsOf(hosts, clusters);
		// The database's own network is the database link; another Swarm shares nothing.
		expect(between).toEqual([{ a: 'a', b: 'b', databases: ['shop'], networks: ['front'] }]);
		// A port of the Swarm answers on every server of that Swarm.
		expect(outside).toEqual([
			{ host: 'a', ports: [443, 8443] },
			{ host: 'b', ports: [443] }
		]);
	});
	it('claims no connection from a silent server report', () => {
		const hosts = [host('a', { report: report({ containers: [container('w', { networks: ['n'] })] }) }), host('b', { reporting: 'silent', report: report({ containers: [container('w', { networks: ['n'] })] }) })];
		expect(connectionsOf(hosts, []).between).toEqual([]);
	});
});

describe('upsOf', () => {
	it('matches the server names entered for a UPS', () => {
		const servers = [{ id: 'u1', host: 'nut', port: 3493, passwordSet: false, encrypted: true, ups: [{ name: 'ups1', label: 'Rack', servers: ['A'], status: { power: 'line' as const } }] }];
		expect(upsOf(host('a'), servers)).toEqual(['Rack']);
		expect(upsOf(host('b'), servers)).toEqual([]);
	});
});

describe('load history', () => {
	it('lays metric points into 24 hours and keeps unknown hours unknown', () => {
		const end = Date.parse('2026-12-29T12:00:00Z');
		const at = (hoursAgo: number) => end - hoursAgo * 3600_000;
		const got = hourlyLoad([{ t: at(23), v: 0.1, state: 'ok' }, { t: at(0), v: 0.8, state: 'ok' }, { t: at(1), v: null, state: 'no_data' }], end);
		expect(got.values).toHaveLength(24);
		expect([got.values[0], got.values[22], got.values[23]]).toEqual([0.1, null, 0.8]);
		expect(got.peak).toEqual({ value: 0.8, time: end });
		expect(hourlyLoad([], end).peak).toBeUndefined();
	});
	it('rounds a share to percent and leaves unknown unknown', () => {
		expect(percent(1, 3)).toBe(33);
		expect(percent(undefined, 3)).toBeUndefined();
		expect(percent(1, 0)).toBeUndefined();
	});
});

describe('line routing', () => {
	it('gives every line of a full triangle its own point on each card', () => {
		const got = routeLinks([[0, 1], [0, 2], [1, 2]]);
		// Neighbours share the inner lane, the long line runs outside of them.
		expect(got.map((r) => r.lane)).toEqual([0, 1, 0]);
		// Card 0: the long line leaves before the short one.
		expect([got[1].from, got[0].from]).toEqual([1 / 3, 2 / 3]);
		// Card 1: the line coming from before sits before the one going on.
		expect([got[0].to, got[2].from]).toEqual([1 / 3, 2 / 3]);
		// Card 2: the short line arrives before the long one.
		expect([got[2].to, got[1].to]).toEqual([1 / 3, 2 / 3]);
	});
	it('keeps lines that would run over each other in different lanes', () => {
		const got = routeLinks([[0, 2], [1, 3]]);
		expect(new Set(got.map((r) => r.lane)).size).toBe(2);
	});
});

// What the server pages show, derived from the host list, the database
// clusters and the UPS settings. Nothing here invents a value: what is not
// reported stays unknown, and an old report is not the present.

import type { Cluster, Host, HostContainer, HostPort, MetricPoint, UPSServer } from './api';

/** Above this share a disk or the memory counts as nearly full (the disk alert uses the same). */
const nearlyFull = 0.9;
// Service names the manager gives its own services (internal/galera, internal/manager/swarm).
const agentService = 'dbcm-agent-';
const databaseService = (cluster: string, slot: string) => `dbcm-${cluster}-${slot}`;

export function percent(used: number | undefined, total: number | undefined): number | undefined {
	return used === undefined || !total ? undefined : Math.round((used / total) * 100);
}

export const serverName = (h: Host) => h.hostname || h.nodeId;

/** Servers in the order a person looks them up; the API lists them by node ID. */
export const byName = (hosts: Host[]) => [...hosts].sort((a, b) => serverName(a).localeCompare(serverName(b), undefined, { numeric: true, sensitivity: 'base' }));

export type Problem =
	| { kind: 'down' }
	| { kind: 'silent'; since?: string }
	| { kind: 'outdated' }
	| { kind: 'unhealthy'; services: string[] }
	| { kind: 'disk' | 'memory'; percent: number }
	| { kind: 'security'; count: number }
	| { kind: 'reboot' };

export interface UpdateState {
	securityPending: number;
	rebootRequired: 'yes' | 'no' | 'unknown';
}

const broken = (c: HostContainer) => c.health === 'unhealthy' || c.state === 'restarting' || c.state === 'dead';

/** Why a server needs attention, most urgent first; empty when nothing is known to be wrong. */
export function problemsOf(h: Host, updates?: UpdateState): Problem[] {
	// Off or silent: everything else is only known from before.
	if (h.state === 'down') return [{ kind: 'down' }];
	if (h.reporting === 'silent') return [{ kind: 'silent', since: h.reportedAt }];
	const out: Problem[] = [];
	if (h.reporting === 'outdated') out.push({ kind: 'outdated' });
	const report = h.reporting === 'current' ? h.report : undefined;
	const unhealthy = [...new Set((report?.containers ?? []).filter(broken).map((c) => c.service ?? c.name))];
	if (unhealthy.length > 0) out.push({ kind: 'unhealthy', services: unhealthy });
	const disk = report?.diskTotalBytes ? (report.diskUsedBytes ?? 0) / report.diskTotalBytes : 0;
	if (disk > nearlyFull) out.push({ kind: 'disk', percent: Math.round(disk * 100) });
	const memory = report?.memoryTotalBytes ? (report.memoryUsedBytes ?? 0) / report.memoryTotalBytes : 0;
	if (memory > nearlyFull) out.push({ kind: 'memory', percent: Math.round(memory * 100) });
	if (updates && updates.securityPending > 0) out.push({ kind: 'security', count: updates.securityPending });
	if (updates?.rebootRequired === 'yes') out.push({ kind: 'reboot' });
	return out;
}

export interface ServiceRow {
	key: string;
	/** Name to show; empty for the manager's own service, which has a fixed wording. */
	label: string;
	kind: 'service' | 'database' | 'manager' | 'container';
	stack?: string;
	image?: string;
	running: number;
	total: number;
	state: 'ok' | 'problem' | 'stopped';
	ports: HostPort[];
}

function addPort(ports: HostPort[], p: HostPort) {
	if (!ports.some((x) => x.published === p.published && x.protocol === p.protocol)) ports.push(p);
}

/** The containers of a host grouped by what a person would call one service. */
export function servicesOf(h: Host, clusters: Cluster[], hosts: Host[] = []): ServiceRow[] {
	const databases = new Map<string, string>();
	for (const c of clusters) {
		if (c.swarm === h.swarm) for (const n of c.nodes) databases.set(databaseService(c.name, n.id), c.name);
	}
	const rows = new Map<string, ServiceRow & { broken: boolean }>();
	for (const c of h.report?.containers ?? []) {
		const key = c.service ?? c.name;
		let row = rows.get(key);
		if (!row) {
			const database = databases.get(key);
			const kind = database ? 'database' : key.startsWith(agentService) ? 'manager' : c.service ? 'service' : 'container';
			const label = database ?? (kind === 'manager' ? '' : key);
			row = { key, label, kind, stack: c.stack, image: c.image, running: 0, total: 0, state: 'ok', ports: [], broken: false };
			rows.set(key, row);
		}
		row.total++;
		if (c.state === 'running') row.running++;
		row.broken ||= broken(c);
		for (const p of c.ports ?? []) addPort(row.ports, p);
	}
	// Swarm publishes a service's port on the service, not on its containers, and
	// only a manager node can list it: take it from any server of this Swarm.
	for (const other of hosts) {
		if (other.swarm !== h.swarm || other.reporting !== 'current') continue;
		for (const { service, ...port } of other.report?.servicePorts ?? []) {
			const row = rows.get(service);
			if (row) addPort(row.ports, port);
		}
	}
	return [...rows.values()].map(({ broken, ...row }) => ({ ...row, state: broken ? 'problem' : row.running === 0 ? 'stopped' : 'ok' }));
}

export interface Link {
	a: string;
	b: string;
	/** Database clusters whose nodes on both servers keep each other in step. */
	databases: string[];
	/** Container networks that span both servers. */
	networks: string[];
}

export interface Outside {
	host: string;
	ports: number[];
}

/** Node IDs on which each database cluster has a node. */
function databaseMembers(hosts: Host[], clusters: Cluster[]) {
	const known = new Set(hosts.map((h) => h.nodeId));
	return clusters.map((c) => ({ database: c.name, on: [...new Set(c.nodes.flatMap((n) => (n.host && known.has(n.host) ? [n.host] : [])))] }));
}

/** Node IDs running a container on each network. Only current reports count. */
function networkMembers(hosts: Host[]) {
	const networks = new Map<string, { network: string; on: Set<string> }>();
	for (const h of hosts) {
		if (h.reporting !== 'current') continue;
		for (const c of h.report?.containers ?? []) {
			if (c.state !== 'running') continue;
			for (const network of c.networks ?? []) {
				const key = h.swarm + ' ' + network;
				const n = networks.get(key) ?? { network, on: new Set<string>() };
				n.on.add(h.nodeId);
				networks.set(key, n);
			}
		}
	}
	return [...networks.values()];
}

// The manager's own networks only carry a database link that is already named.
const managerNetwork = (network: string) => network.startsWith('dbcm-');

/** Which servers talk to each other, and which answer on a port. Only current reports count. */
export function connectionsOf(hosts: Host[], clusters: Cluster[]): { between: Link[]; outside: Outside[] } {
	const links = new Map<string, Link>();
	// Pairs and their list follow the order the servers are shown in.
	const position = new Map(hosts.map((h, i) => [h.nodeId, i]));
	const at = (id: string) => position.get(id) ?? 0;
	const link = (x: string, y: string) => {
		const [a, b] = at(x) < at(y) ? [x, y] : [y, x];
		let l = links.get(a + ' ' + b);
		if (!l) links.set(a + ' ' + b, (l = { a, b, databases: [], networks: [] }));
		return l;
	};
	const pairs = <T>(items: T[]) => items.flatMap((x, i) => items.slice(i + 1).map((y) => [x, y] as const));
	const add = (list: string[], v: string) => {
		if (!list.includes(v)) list.push(v);
	};
	for (const { database, on } of databaseMembers(hosts, clusters)) {
		for (const [x, y] of pairs(on)) add(link(x, y).databases, database);
	}
	for (const { network, on } of networkMembers(hosts)) {
		for (const [x, y] of pairs([...on])) {
			const l = link(x, y);
			if (!(managerNetwork(network) && l.databases.length > 0)) add(l.networks, network);
		}
	}

	const current = hosts.filter((h) => h.reporting === 'current');
	const swarmPorts = new Map<string, number[]>();
	for (const h of current) {
		swarmPorts.set(h.swarm, [...(swarmPorts.get(h.swarm) ?? []), ...(h.report?.servicePorts ?? []).map((p) => p.published)]);
	}
	const outside = current.flatMap((h) => {
		const ports = [...new Set([...(swarmPorts.get(h.swarm) ?? []), ...(h.report?.containers ?? []).flatMap((c) => (c.ports ?? []).map((p) => p.published))])];
		return ports.length > 0 ? [{ host: h.nodeId, ports: ports.sort((a, b) => a - b) }] : [];
	});
	return { between: [...links.values()].sort((x, y) => at(x.a) - at(y.a) || at(x.b) - at(y.b)), outside };
}

export interface Group {
	databases: string[];
	networks: string[];
	/** Node IDs in the order the servers are shown in. */
	hosts: string[];
}

/** The same connections as connectionsOf, one entry per set of connected
 * servers, databases first: with many servers a line per pair cannot be followed. */
export function connectionGroups(hosts: Host[], clusters: Cluster[]): Group[] {
	const position = new Map(hosts.map((h, i) => [h.nodeId, i]));
	const groups = new Map<string, Group>();
	const group = (on: Iterable<string>) => {
		const members = [...on].sort((a, b) => position.get(a)! - position.get(b)!);
		const key = members.join(' ');
		let g = groups.get(key);
		if (!g) groups.set(key, (g = { databases: [], networks: [], hosts: members }));
		return g;
	};
	for (const { database, on } of databaseMembers(hosts, clusters)) {
		if (on.length > 1) group(on).databases.push(database);
	}
	for (const { network, on } of networkMembers(hosts)) {
		if (on.size < 2) continue;
		if (managerNetwork(network) && [...groups.values()].some((g) => g.databases.length > 0 && [...on].every((id) => g.hosts.includes(id)))) continue;
		const g = group(on);
		if (!g.networks.includes(network)) g.networks.push(network);
	}
	return [...groups.values()];
}

/** Names of the UPS that power a server, by the server names entered for them. */
export function upsOf(h: Host, servers: UPSServer[]): string[] {
	const name = serverName(h).toLowerCase();
	return servers.flatMap((s) => s.ups.filter((u) => u.servers.some((x) => x.toLowerCase() === name)).map((u) => u.label || u.name));
}

export interface HourlyLoad {
	/** 24 values, oldest first; null where nothing is known. */
	values: (number | null)[];
	peak?: { value: number; time: number };
}

/** Lays one-hour metric points into the 24 hours that end at end (milliseconds). */
export function hourlyLoad(points: MetricPoint[], end: number): HourlyLoad {
	const values: (number | null)[] = Array(24).fill(null);
	let peak: HourlyLoad['peak'];
	for (const p of points) {
		const i = 23 - Math.round((end - p.t) / 3600_000);
		if (i < 0 || i > 23 || p.state !== 'ok' || p.v === null) continue;
		values[i] = p.v;
		if (!peak || p.v > peak.value) peak = { value: p.v, time: p.t };
	}
	return { values, peak };
}

/** The range a load chart asks for. The store counts each point's data up to a
 * full step, so the range ends on the next one and holds the newest values. */
export function chartRange(now: number, spanSeconds: number, stepSeconds: number) {
	const end = Math.ceil(now / (stepSeconds * 1000)) * stepSeconds * 1000;
	return { start: end - spanSeconds * 1000, end };
}

/** Where one connection line runs: its lane beside the cards and, on both
 * cards, the point it starts at as a share of the card's side. */
export type Route = { lane: number; from: number; to: number };

/** Lays out the lines between cards given by their position, lower one first,
 * so that no two of them run over each other. */
export function routeLinks(links: [number, number][]): Route[] {
	const span = (i: number) => links[i][1] - links[i][0];
	const routes = links.map(() => ({ lane: 0, from: 0.5, to: 0.5 }));
	const lanes: [number, number][][] = [];
	const byLength = links.map((_, i) => i).sort((a, b) => span(a) - span(b) || links[a][0] - links[b][0]);
	for (const i of byLength) {
		const [start, end] = links[i];
		let lane = lanes.findIndex((taken) => taken.every(([s, e]) => end <= s || start >= e));
		if (lane < 0) lane = lanes.push([]) - 1;
		lanes[lane].push(links[i]);
		routes[i].lane = lane;
	}
	// On each card: first the lines to earlier cards (shortest first), then
	// those to later cards (longest first). That order avoids crossings.
	for (const card of new Set(links.flat())) {
		const before = links.map((_, i) => i).filter((i) => links[i][1] === card).sort((a, b) => span(a) - span(b));
		const after = links.map((_, i) => i).filter((i) => links[i][0] === card).sort((a, b) => span(b) - span(a));
		const count = before.length + after.length;
		before.forEach((i, k) => (routes[i].to = (k + 1) / (count + 1)));
		after.forEach((i, k) => (routes[i].from = (before.length + k + 1) / (count + 1)));
	}
	return routes;
}

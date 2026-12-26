// Development fixtures of /ups (invented data).
import type { UPSDevice, UPSServer } from './api';

const servers: UPSServer[] = [];
const readings: Record<string, object> = {
	rack: { power: 'line', charge: 100, runtimeSeconds: 2520, load: 31 },
	network: { power: 'line', charge: 100, runtimeSeconds: 5100, load: 12 }
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export function upsMock(method: string, path: string, body: any): Response | undefined {
	const m = path.match(/^\/api\/v1\/ups(?:\/([^/]+))?$/);
	if (!m) return undefined;
	if (method === 'GET') return json(200, { canCreate: true, items: servers });
	if (m[1] === 'probe') return json(200, { encrypted: false, ups: [{ name: 'rack' }, { name: 'network' }] });
	const at = servers.findIndex((s) => s.id === m[1]);
	if (method === 'DELETE') {
		if (at < 0) return json(404, { error: 'not_found' });
		servers.splice(at, 1);
		return new Response(null, { status: 204 });
	}
	if (body.password && !body.allowPlaintext) return json(409, { error: 'conflict', reason: 'plaintext_password' });
	const server: UPSServer = {
		id: at < 0 ? `nut-${servers.length + 1}` : servers[at].id,
		host: body.host,
		port: body.port,
		username: body.username,
		passwordSet: body.password ? true : at >= 0 && body.password !== '' && servers[at].passwordSet,
		encrypted: false,
		canUpdate: true,
		canDelete: true,
		ups: (body.ups as UPSDevice[]).map((d) => ({ ...d, status: { power: 'unknown', observedAt: new Date().toISOString(), ...readings[d.name] } as UPSServer['ups'][number]['status'] }))
	};
	if (at < 0) servers.push(server);
	else servers[at] = server;
	return json(at < 0 ? 201 : 200, server);
}

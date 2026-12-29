// The server pages against the development mock backend: the map, the load
// view and one server, in every state, light and dark, phone and desktop
// (screenshots in e2e-results/shots/servers), tablet included.
import { expect, test, type Page } from '@playwright/test';

const themes = ['light', 'dark'] as const;
const sizes = { desktop: { width: 1280, height: 900 }, tablet: { width: 820, height: 1180 }, phone: { width: 390, height: 844 } };
type Override = { status: number; body: unknown; hold?: boolean };

const GiB = 2 ** 30;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const running = (service: string, over: Record<string, unknown> = {}) => ({ name: `${service}.1`, service, state: 'running', ...over });

const server = (name: string, over: Record<string, unknown> = {}, report: Record<string, unknown> = {}) => ({
	swarm: 'produktion', nodeId: `n-${name}`, hostname: name, role: 'manager', state: 'ready', availability: 'active',
	enrollment: 'enrolled', engineVersion: '29.8.0', agentVersion: '0.9.0', agentIdentity: true, agentSeenAt: ago(0), observedAt: ago(0),
	agents: [{ runtime: 'container', capabilities: ['docker-objects', 'galera-steps', 'host-report'], identity: true }],
	reporting: 'current', reportedAt: ago(0),
	report: { cpuRatio: 0.18, cpus: 4, memoryUsedBytes: 4.9 * GiB, memoryTotalBytes: 8 * GiB, diskUsedBytes: 61 * GiB, diskTotalBytes: 160 * GiB, uptimeSeconds: 12 * 86400, ...report },
	...over
});

const agent = (over: Record<string, unknown> = {}) => running('dbcm-agent-inst', over);
const hafen = server('hafen', {}, {
	containers: [
		running('shop_web', { stack: 'shop', image: 'nginx:1.27', health: 'unhealthy', ports: [{ published: 80, protocol: 'tcp' }, { published: 443, protocol: 'tcp' }], networks: ['shop_front'] }),
		running('dbcm-shop-node-1', { image: 'mariadb:11.4', networks: ['dbcm-shop'] }),
		agent()
	]
});
const mole = server('mole', {}, {
	cpuRatio: 0.37, memoryUsedBytes: 3 * GiB,
	containers: [running('shop_api', { stack: 'shop', image: 'ghcr.io/acme/api:2.3', networks: ['shop_front'] }), running('dbcm-shop-node-2', { image: 'mariadb:11.4', networks: ['dbcm-shop'] }), agent()]
});
const werft = server('werft', { role: 'worker' }, {
	memoryUsedBytes: 5.8 * GiB, diskUsedBytes: 149 * GiB,
	containers: [running('dbcm-shop-node-3', { image: 'mariadb:11.4', networks: ['dbcm-shop'] }), agent()]
});
const kran = { swarm: 'produktion', nodeId: 'n-kran', hostname: 'kran', enrollment: 'discovered', state: 'ready', availability: 'active' };
// Built inside the test: an age fixed when this file loads is older by the time a late test reads it.
const silentWerft = () => ({ ...werft, reporting: 'silent', reportedAt: ago(7) });

const summary = (id: string, over: Record<string, unknown>) => ({
	host: { id, name: id }, collectedAt: ago(30), stale: false, updatesPending: 0, securityPending: 0, rebootRequired: 'no', securityKnown: true, ...over
});
const hafenUpdates = summary('n-hafen', { updatesPending: 3, securityPending: 2 });

/** 24 hourly points per server with a different daily rhythm. */
function load(start: number, step: number, count: number) {
	const series = ['hafen', 'mole', 'werft'].map((name, host) => ({
		labels: { name: 'dcm_host_cpu_ratio', swarm: 'produktion', host: `n-${name}` },
		points: Array.from({ length: count }, (_, i) => ({ t: start + i * step, v: Math.min(0.95, 0.08 + 0.5 * Math.max(0, Math.sin((i / count) * Math.PI * 2 + host * 2)) + (host === 0 && i % 11 === 0 ? 0.25 : 0)), state: 'ok' }))
	}));
	return { start, end: start + (count - 1) * step, stepSeconds: step / 1000, windowSeconds: step / 1000, series, gaps: [] };
}
const hour = 3600_000;
const end = Math.ceil(Date.now() / hour) * hour;

const ok = (body: unknown): Override => ({ status: 200, body });

/** Eight servers on one shared network, three of them also with a database and a second network. */
const eight = ['anker', 'boje', 'hafen', 'kai', 'leuchtturm', 'mole', 'pier', 'werft'].map((name) => {
	const shop = ['hafen', 'mole', 'werft'].includes(name);
	return server(name, {}, {
		servicePorts: [{ service: 'shop_web', published: 8080, protocol: 'tcp' }],
		containers: [
			running('shop_web', { stack: 'shop', image: 'nginx:1.27', networks: shop ? ['shopnet', 'shop_front'] : ['shopnet'] }),
			...(shop ? [running(`dbcm-shop-node-${['hafen', 'mole', 'werft'].indexOf(name) + 1}`, { image: 'mariadb:11.4', networks: ['dbcm-shop'] })] : []),
			agent()
		]
	});
});
const world = (hosts: unknown[] = [hafen, mole, werft, kran], extra: Record<string, Override> = {}): Record<string, Override> => ({
	'GET /api/v1/hosts': ok({ items: hosts }),
	'GET /api/v1/clusters': ok({ items: [{ id: 'shop', swarm: 'produktion', name: 'shop', state: 'healthy', nodes: [1, 2, 3].map((i) => ({ id: `node-${i}`, host: ['n-hafen', 'n-mole', 'n-werft'][i - 1], state: 'healthy' })) }] }),
	'GET /api/v1/ups': ok({ canCreate: true, items: [{ id: 'nut-1', host: 'nut.example', port: 3493, passwordSet: false, encrypted: true, ups: [{ name: 'rack', label: 'USV Serverschrank', servers: ['hafen', 'mole'], status: { power: 'line' } }] }] }),
	'GET /api/v1/patch/hosts': ok([hafenUpdates, summary('n-mole', {}), summary('n-werft', {})]),
	'GET /api/v1/patch/hosts/n-hafen': ok({ summary: hafenUpdates, updates: [{ name: 'openssl', available: '3.0.15-1', security: true }, { name: 'libc6', available: '2.36-9+deb12u9', security: true }, { name: 'curl', available: '7.88.1-10+deb12u8' }], rebootReasons: [], warnings: [] }),
	'GET /api/v1/patch/hosts/n-werft': ok({ summary: summary('n-werft', {}), updates: [], rebootReasons: [], warnings: [] }),
	'POST /api/v1/metrics/query': ok(load(end - 23 * hour, hour, 24)),
	...extra
});

/** One server's curves as the manager would answer them: a different shape per value, over the range asked for. */
async function serverHistory(page: Page) {
	await page.addInitScript(() => {
		const g = globalThis as any;
		Object.defineProperty((g.__mockOverrides ??= {}), 'POST /api/v1/metrics/query', {
			get() {
				const { selector, start, end, stepSeconds } = g.__mockCalls.at(-1).body;
				const [now, swing] = selector.includes('cpu') ? [0.18, 0.14] : selector.includes('memory') ? [0.61, 0.08] : [0.38, 0.03];
				const points = [];
				for (let t = start; t <= end; t += stepSeconds * 1000) {
					const age = (end - t) / 3_600_000;
					const wave = Math.sin((age / 24) * Math.PI * 4) + 0.4 * Math.sin(age * 9);
					points.push({ t, v: selector.includes('disk') ? now - swing * (age / 24) : Math.max(0.01, now + swing * wave), state: 'ok' });
				}
				return { status: 200, body: { start, end, stepSeconds, windowSeconds: stepSeconds, series: [{ labels: {}, points }], gaps: [] } };
			}
		});
	});
}

async function open(page: Page, path: string, theme: string, overrides: Record<string, Override>, locale = 'de') {
	await page.addInitScript(
		([th, loc, over]) => {
			localStorage.setItem('theme', th);
			localStorage.setItem('locale', loc);
			(globalThis as any).__mockOverrides = JSON.parse(over);
		},
		[theme, locale, JSON.stringify(overrides)] as const
	);
	await page.goto(path);
}
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
const main = (page: Page) => page.locator('main');

test.describe('servers (touch)', () => {
	test.use({ viewport: sizes.phone, hasTouch: true });

	test('at 320 px hours stay tappable and nothing scrolls sideways', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 700 });
		const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		await open(page, '/hosts', 'light', world(eight));
		await expect(page.locator('[data-bus]')).toHaveCount(3);
		expect(await wide()).toBeLessThanOrEqual(0);
		expect((await page.getByRole('link', { name: /anker/ }).first().boundingBox())!.width).toBeGreaterThanOrEqual(180);
		await page.getByRole('button', { name: 'Auslastung' }).tap();
		const box = (await main(page).getByRole('group', { name: 'mole' }).getByRole('button').first().boundingBox())!;
		expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(28);
		expect(await wide()).toBeLessThanOrEqual(0);
	});

	for (const theme of ['light', 'dark'] as const) test(`an hour can be tapped on a phone (${theme})`, async ({ page }) => {
		await open(page, '/hosts', theme, world([hafen, mole, werft]));
		await page.getByRole('button', { name: 'Auslastung' }).tap();
		const hours = main(page).getByRole('group', { name: 'mole' }).getByRole('button');
		const box = (await hours.first().boundingBox())!;
		expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(28);
		// A quiet hour is still recognisable as something to tap (WCAG 1.4.11: 3 : 1).
		expect(
			await hours.nth(2).evaluate((cell) => {
				const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
				const paint = (colour: string) => {
					ctx.fillStyle = colour;
					ctx.fillRect(0, 0, 1, 1);
					const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data, (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
					return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
				};
				const page = paint(getComputedStyle(document.body).backgroundColor);
				const edge = paint(getComputedStyle(cell).borderTopColor);
				return Math.max(page, edge) / Math.min(page, edge);
			})
		).toBeGreaterThanOrEqual(3);
		await hours.nth(17).tap();
		await expect(main(page)).toContainText(/mole, \d\d:\d\d bis \d\d:\d\d Uhr: \d+ %/);
		await page.screenshot({ path: `e2e-results/shots/servers/load-tapped-phone-${theme}.png`, fullPage: true });
	});

	test('everything that can be tapped is at least 28 px high (HIG H21)', async ({ page }) => {
		const small = () =>
			page.locator('main').evaluate((m) =>
				[...m.querySelectorAll<HTMLElement>('a, button, summary')]
					.map((el) => ({ text: (el.textContent ?? '').trim().slice(0, 40), h: el.getBoundingClientRect().height }))
					.filter((t) => t.h > 0 && t.h < 28)
			);
		await open(page, '/hosts', 'light', world());
		await expect(page.getByRole('link', { name: /hafen/ }).first()).toBeVisible();
		expect(await small()).toEqual([]);
		await page.getByRole('button', { name: 'Auslastung' }).click();
		await expect(page.getByRole('heading', { name: 'Wann haben die Server zu tun?' })).toBeVisible();
		expect(await small()).toEqual([]);
		await page.getByRole('link', { name: 'hafen' }).click();
		await expect(page.getByRole('region', { name: 'Auslastung im Verlauf' }).getByRole('img')).toHaveCount(3);
		expect(await small()).toEqual([]);
	});
});

for (const theme of themes) {
	for (const [size, viewport] of Object.entries(sizes)) {
		const shot = async (page: Page, name: string) => {
			await noSideScroll(page);
			// The animated dots would make every picture differ.
			await page.emulateMedia({ reducedMotion: 'reduce' });
			await page.evaluate(() => window.scrollTo(0, 0));
			await page.screenshot({ path: `e2e-results/shots/servers/${name}-${size}-${theme}.png`, fullPage: true, animations: 'disabled' });
		};
		test.describe(`servers (${size}-${theme})`, () => {
			test.use({ viewport });

			test('the map shows servers, services, connections and who needs attention', async ({ page }) => {
				await open(page, '/hosts', theme, world());
				await expect(page.getByRole('heading', { name: 'Server', level: 1 })).toBeVisible();
				await expect(page.getByRole('heading', { name: '4 Server, 2 brauchen dich' })).toBeVisible();
				const card = page.getByRole('link', { name: /hafen/ }).first();
				await expect(card).toContainText('Dienst gestört: shop_web');
				await expect(card).toContainText('2 Sicherheitsupdates offen');
				await expect(card).toContainText('3 Dienste, 61 % Arbeitsspeicher');
				await expect(card).toContainText('Strom von: USV Serverschrank');
				await expect(page.getByRole('link', { name: /werft/ }).first()).toContainText('Festplatte zu 93 % voll');
				await expect(page.getByRole('link', { name: /kran/ })).toContainText('noch nicht eingerichtet');
				await expect(main(page)).toContainText('hafen ↔ mole: Datenbank shop gleicht sich ab · gemeinsames Netz shop_front');
				await expect(main(page)).toContainText('Netzwerk → hafen: erreichbar auf Port 80, 443');
				await expect(main(page)).toContainText('Ein Kästchen je Dienst');
				// The map replaced the host table; there is no second list of the same servers.
				await expect(page.getByRole('table')).toHaveCount(0);
				await expect(page.locator('path[data-link="database"]')).toHaveCount(3);
				await expect(page.locator('path[data-link="outside"]')).toHaveCount(1);
				await shot(page, 'map');
			});

			test('a silent server is named on the map and on its page', async ({ page }) => {
				await open(page, '/hosts', theme, world([hafen, mole, silentWerft()]));
				const card = page.getByRole('link', { name: /werft/ }).first();
				await expect(card).toContainText('meldet sich nicht (zuletzt vor 7 Minuten)');
				await expect(card).not.toContainText('Speicher');
				await shot(page, 'map-silent');
				await card.click();
				await expect(page.getByRole('heading', { name: 'werft', level: 1 })).toBeVisible();
				await expect(main(page)).toContainText('Die Angaben unten sind der Stand vom');
				await expect(page.getByRole('region', { name: 'Auslastung im Verlauf' }).getByRole('img')).toHaveCount(3);
				await expect(page.getByRole('region', { name: 'Offene Updates' })).toContainText('Alles aktuell.');
				await shot(page, 'server-silent');
			});

			test('one server: condition, services, updates, load over time and administration', async ({ page }) => {
				await open(page, '/hosts/n-hafen', theme, world());
				await serverHistory(page);
				await page.reload();
				await expect(page.getByRole('heading', { name: 'hafen', level: 1 })).toBeVisible();
				const state = page.getByRole('region', { name: 'Zustand' });
				await expect(state).toContainText('18 %');
				await expect(state).toContainText('4,9 GB von 8 GB');
				await expect(state).toContainText('Läuft seit 12 Tagen');
				const runs = page.getByRole('region', { name: 'Was darauf läuft' });
				await expect(runs.getByRole('listitem').filter({ hasText: 'shop_web' })).toContainText('gestört');
				await expect(runs.getByRole('listitem').filter({ hasText: 'mariadb' })).toContainText('Datenbank');
				await expect(runs).toContainText('Cluster-Manager (Verwaltung)');
				await expect(page.getByRole('region', { name: 'Offene Updates' })).toContainText('3 Updates offen, davon 2 für die Sicherheit');
				const history = page.getByRole('region', { name: 'Auslastung im Verlauf' });
				await expect(history.getByRole('img')).toHaveCount(3);
				const admin = page.getByRole('region', { name: 'Verwaltung' });
				await admin.getByRole('button', { name: 'Server trennen', exact: true }).click();
				await expect(admin.getByRole('alert')).toContainText('hafen trennen? Danach meldet der Server nichts mehr');
				await expect(admin.getByRole('alert')).toContainText('Was auf dem Server läuft, läuft weiter.');
				await expect(admin.getByRole('button', { name: 'Ja, trennen' })).toBeVisible();
				await shot(page, 'server-disconnect');
				await admin.getByRole('button', { name: 'Abbrechen' }).click();
				await admin.getByText('Technische Angaben').click();
				await expect(admin).toContainText('Datenbanken betreuen');
				await admin.getByRole('button', { name: 'Agent anzeigen', exact: true }).click();
				await expect(page.getByRole('region', { name: 'Agent auf hafen' })).toBeVisible();
				await expect(main(page)).not.toContainText(/Laufzeit|Widerrufen|docker-objects|galera-steps|host-report|Quorum/);
				await admin.getByRole('button', { name: 'Agent anzeigen', exact: true }).click();
				await admin.getByRole('button', { name: 'Wartung', exact: true }).click();
				await expect(page.getByRole('region', { name: 'Wartung von hafen' })).toBeVisible();
				await expect(main(page)).not.toContainText(/Quorum|\bHosts?\b/);
				await admin.getByRole('button', { name: 'Wartung', exact: true }).click();
				await admin.getByText('Technische Angaben').click();
				// The charts load again after the range changed. The picture shows the default, a full day.
				await history.getByRole('button', { name: '1 Stunde' }).click();
				await expect(history.getByRole('button', { name: '1 Stunde' })).toHaveAttribute('aria-pressed', 'true');
				await history.getByRole('button', { name: '24 Stunden' }).click();
				await expect(history.getByRole('img')).toHaveCount(3);
				await shot(page, 'server');
			});

			for (const [what, held] of [['the module list', 'GET /api/v1/modules'], ['the update state', 'GET /api/v1/patch/hosts']] as const)
				test(`the update box waits for ${what} instead of claiming something`, async ({ page }) => {
					await open(page, '/hosts/n-hafen', theme, world(undefined, { [held]: { status: 200, body: {}, hold: true } }));
					const box = page.getByRole('region', { name: 'Offene Updates' });
					await expect(page.getByRole('region', { name: 'Zustand' })).toContainText('Prozessor');
					await expect(box.getByRole('status')).toBeVisible();
					await expect(box).not.toContainText('nicht eingerichtet');
					await expect(box).not.toContainText('ausgeschaltet');
				});

			test('a fresh server, its disturbed agent and the percent charts read plainly', async ({ page }) => {
				const fresh = server('mole', {}, { uptimeSeconds: 90, containers: [agent({ state: 'restarting' })] });
				const one = summary('n-mole', { updatesPending: 1 });
				const sample = { ...load(end, hour, 1), series: [{ labels: {}, points: [{ t: end, v: 0.011, state: 'ok' }] }] };
				await open(page, '/hosts', theme, world([fresh], {
					'GET /api/v1/patch/hosts': ok([one]),
					'GET /api/v1/patch/hosts/n-mole': ok({ summary: one, updates: [{ name: 'curl', available: '8' }], rebootReasons: [], warnings: [] }),
					'POST /api/v1/metrics/query': ok(sample)
				}));
				await expect(page.getByRole('link', { name: /mole/ }).first()).toContainText('Dienst gestört: Cluster-Manager (Verwaltung)');
				await page.getByRole('link', { name: /mole/ }).first().click();
				await expect(main(page)).toContainText('Dienst gestört: Cluster-Manager (Verwaltung)');
				await expect(page.getByRole('region', { name: 'Zustand' }).getByText('Läuft seit 1 Minute', { exact: true })).toBeVisible();
				const history = page.getByRole('region', { name: 'Auslastung im Verlauf' });
				await expect(history.getByRole('img', { name: 'Prozessor: 1,1 %.', exact: true })).toBeVisible();
				await expect(page.getByRole('region', { name: 'Offene Updates' })).toContainText('1 Update offen, davon 0 für die Sicherheit.');
				await expect(history.getByRole('img').first().locator('text', { hasText: /^100$/ })).toBeVisible();
			});

			test('setting up a server says which step comes next', async ({ page }) => {
				const fresh = { ...server('mole'), agentIdentity: false, agents: [], agentVersion: undefined, agentSeenAt: undefined, reporting: undefined, reportedAt: undefined, report: undefined };
				// A server that never reported has no history either.
				const none = ok({ ...load(end, hour, 0), series: [] });
				await open(page, '/hosts/n-mole', theme, world([fresh, kran], { 'POST /api/v1/metrics/query': none }));
				await expect(main(page)).toContainText('Noch kein Verlauf aufgezeichnet');
				await expect(main(page)).toContainText('Noch ein Schritt: Drücke auf der Seite Swarms „Agenten bereitstellen“.');
				await expect(main(page).getByRole('link', { name: 'Zu den Swarms' })).toBeVisible();
				await shot(page, 'server-waiting');
				await page.goto('/hosts/n-kran');
				await expect(page.getByRole('button', { name: 'Einrichten' })).toHaveClass(/(^| )bg-primary( |$)/);
			});

			test('the load view shows when each server is busy', async ({ page }) => {
				await open(page, '/hosts', theme, world([hafen, mole, werft]));
				await page.getByRole('button', { name: 'Auslastung' }).click();
				await expect(page.getByRole('heading', { name: 'Wann haben die Server zu tun?' })).toBeVisible();
				await expect(main(page).getByRole('group', { name: 'hafen' })).toBeVisible();
				await expect(main(page)).toContainText(/Spitze \d+ % gegen \d\d:\d\d Uhr/);
				await shot(page, 'load');
				const row = main(page).getByRole('group', { name: 'hafen' });
				const hours = row.getByRole('button');
				await expect(hours).toHaveCount(24);
				await hours.nth(10).click();
				await expect(hours.nth(10)).toHaveAttribute('aria-pressed', 'true');
				const value = row.locator('xpath=..').getByRole('status');
				await expect(value).toContainText(/^hafen, \d\d:\d\d bis \d\d:\d\d Uhr: \d+ %$/);
				const tenth = await value.textContent();
				// Keyboard: one stop per server, arrows move through the day.
				await expect(row.locator('button[tabindex="0"]')).toHaveCount(1);
				await page.keyboard.press('ArrowRight');
				await expect(hours.nth(11)).toBeFocused();
				await expect(hours.nth(11)).toHaveAttribute('aria-pressed', 'true');
				await expect(value).not.toHaveText(tenth!);
				await page.keyboard.press('End');
				await expect(hours.nth(23)).toBeFocused();
				await page.keyboard.press('Home');
				await expect(hours.nth(0)).toBeFocused();
				await hours.nth(6).click();
				await shot(page, 'load-hour');
			});

			test('an hour without measurements says so', async ({ page }) => {
				await open(page, '/hosts', theme, world([hafen], { 'POST /api/v1/metrics/query': ok(load(end - 5 * hour, hour, 6)) }));
				await page.getByRole('button', { name: 'Auslastung' }).click();
				await main(page).getByRole('group', { name: 'hafen' }).getByRole('button').first().click();
				await expect(main(page)).toContainText(/hafen, \d\d:\d\d bis \d\d:\d\d Uhr: keine Messwerte/);
			});

			test('eight servers stay a readable picture', async ({ page }) => {
				await open(page, '/hosts', theme, world(eight));
				await expect(page.getByRole('heading', { name: '8 Server, einer braucht dich' })).toBeVisible();
				// One line per group of servers that are connected, not one per pair.
				await expect(page.locator('[data-bus]')).toHaveCount(3);
				await expect(page.locator('[data-bus-stop]')).toHaveCount(3 + 8 + 8);
				const connections = page.getByRole('region', { name: 'Verbindungen' }).getByRole('list').first();
				await expect(connections.getByRole('listitem')).toHaveCount(3);
				await expect(connections).toContainText('Datenbank shop gleicht sich ab · gemeinsames Netz shop_front: hafen, mole, werft');
				await expect(connections).toContainText('Gemeinsames Netz shopnet: alle 8 Server');
				await expect(connections).toContainText('Von außen erreichbar auf Port 8080: alle 8 Server');
				await expect(page.getByRole('link', { name: /hafen/ }).first()).toContainText('Verbunden über 1, 2, 3');
				await expect(page.getByRole('link', { name: /anker/ }).first()).toContainText('Verbunden über 2, 3');
				// The lines stand beside the cards and use the width there is.
				const last = (await page.locator('[data-bus]').last().boundingBox())!;
				const card = (await page.getByRole('link', { name: /anker/ }).first().boundingBox())!;
				const area = (await page.locator('#main').boundingBox())!;
				expect(card.x + card.width).toBeLessThanOrEqual(last.x + 1);
				expect(card.width).toBeGreaterThanOrEqual(size === 'phone' ? 180 : 280);
				expect(last.x + last.width).toBeGreaterThan(area.x + area.width * 0.85);
				expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(size === 'phone' ? 1900 : 1500);
				await shot(page, 'map-many');
			});

			test('very many connections are numbers on the cards, not columns beside them', async ({ page }) => {
				// Twelve networks, each on a different pair of servers.
				const names = ['anker', 'boje', 'hafen', 'kai', 'mole'];
				const pairs = names.flatMap((x, i) => names.slice(i + 1).map((y) => [x, y]));
				const extra = names.map((name) => server(name, {}, { containers: pairs.flatMap(([x, y]) => (x === name || y === name ? [running(`w_${x}_${y}`, { networks: [`net_${x}_${y}`] })] : [])) }));
				await open(page, '/hosts', theme, world(extra));
				await expect(page.getByRole('region', { name: 'Verbindungen' }).getByRole('list').first().getByRole('listitem')).toHaveCount(10);
				await expect(page.locator('[data-bus]')).toHaveCount(size === 'phone' ? 0 : 10);
				if (size === 'phone') await expect(page.getByText('Verbunden über 2, 3, 4, 5')).toBeVisible();
			});

			test('empty, loading, error and missing rights', async ({ page, browser }) => {
				const states: [string, string, Record<string, Override>, RegExp][] = [
					['empty', '/hosts', world([]), /Noch keine Server gemeldet/],
					['loading', '/hosts', world([], { 'GET /api/v1/hosts': { status: 200, body: {}, hold: true } }), /Wird geladen/],
					['error', '/hosts', world([], { 'GET /api/v1/hosts': { status: 500, body: { error: 'internal' } } }), /Fehler|nicht/],
					['forbidden', '/hosts', world([], { 'GET /api/v1/hosts': ok({ items: [], withheld: true }) }), /Du darfst die Server nicht sehen/],
					['server-missing', '/hosts/n-nirgends', world(), /Diesen Server gibt es nicht/],
					['server-forbidden', '/hosts/n-hafen', world([], { 'GET /api/v1/hosts': ok({ items: [], withheld: true }) }), /Du darfst die Server nicht sehen/],
					['server-not-set-up', '/hosts/n-kran', world(), /Richte den Server unten ein/],
					['server-no-history', '/hosts/n-mole', world(undefined, { 'POST /api/v1/metrics/query': ok({ ...load(end, hour, 0), series: [] }) }), /Noch kein Verlauf aufgezeichnet/]
				];
				for (const [name, path, overrides, text] of states) {
					const other = await browser.newPage({ viewport, baseURL: 'http://127.0.0.1:4179' });
					await open(other, path, theme, overrides);
					await expect(main(other).getByText(text).first()).toBeVisible();
					// The page itself is up, not only the frame around it.
					if (name === 'loading') await expect(other.getByRole('heading', { name: 'Server', level: 1 })).toBeVisible();
					if (name === 'server-not-set-up') {
						await expect(main(other).getByRole('button', { name: 'Einrichten', exact: true })).toBeVisible();
						await expect(main(other).getByRole('region', { name: 'Verwaltung' })).toContainText('Noch nicht eingerichtet');
					}
					if (name.endsWith('forbidden')) await expect(main(other)).toContainText('mindestens die Rolle Betrachter. Die vergibt eine Person mit Administratorrechten.');
					await shot(other, name);
					await other.close();
				}
				await page.close();
			});
		});
	}
}

test('English wording of the map', async ({ page }) => {
	await open(page, '/hosts', 'light', world(), 'en');
	await expect(page.getByRole('heading', { name: '4 servers, 2 need you' })).toBeVisible();
	await expect(main(page)).toContainText('Database shop keeps itself in sync');
});

test('the charts do not load again when the server list refreshes', async ({ page }) => {
	await page.clock.install();
	await open(page, '/hosts/n-hafen', 'light', world());
	const history = page.getByRole('region', { name: 'Auslastung im Verlauf' });
	await expect(history.getByRole('img')).toHaveCount(3);
	// From now on a new query would fail and replace the charts.
	await page.evaluate(() => ((globalThis as any).__mockOverrides['POST /api/v1/metrics/query'] = { status: 500, body: { error: 'internal' } }));
	await page.clock.runFor(16_000);
	await expect(main(page)).toContainText('Letzte Meldung vor');
	await expect(history.getByRole('img')).toHaveCount(3);
});

for (const [size, viewport] of Object.entries(sizes)) {
	test(`drawing the lines raises no browser errors (${size})`, async ({ page }) => {
		await page.setViewportSize(viewport);
		await page.addInitScript(() => {
			(globalThis as any).__errors = [];
			window.addEventListener('error', (e) => (globalThis as any).__errors.push(e.message));
		});
		await open(page, '/hosts', 'light', world());
		await expect(page.locator('path[data-link="database"]')).toHaveCount(3);
		await page.setViewportSize({ width: viewport.width - 40, height: viewport.height });
		await page.waitForTimeout(300);
		expect(await page.evaluate(() => (globalThis as any).__errors)).toEqual([]);
		await page.goto('/hosts/n-hafen');
		await expect(page.getByRole('region', { name: 'Auslastung im Verlauf' }).getByRole('img')).toHaveCount(3);
		await page.setViewportSize(viewport);
		await page.waitForTimeout(300);
		expect(await page.evaluate(() => (globalThis as any).__errors)).toEqual([]);
	});
}

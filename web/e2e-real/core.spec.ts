// Click-through of sign-in, hosts, events and notifications against the real
// manager binary (bin/manager, `make build`). The only stand-in is the Docker
// API: a small HTTP server below answers like a three-node Swarm manager, so no
// Docker is needed. It runs no agents, so hosts stay without one.
import { expect, test, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createServer as createTcp, type Server as TcpServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PORT = 4198;
const DOCKER_PORT = 4199;
const NUT_PORT = 4200;
const BASE = `http://localhost:${PORT}`;
const bin = path.resolve('..', 'bin');

let manager: ChildProcess;
let docker: Server;
let nut: TcpServer;
let dir: string;
let log = '';

const node = (n: number, state = 'ready') => ({
	ID: `node${n}abcdefghijklmnopqrstu`,
	Version: { Index: 1 },
	Spec: { Role: n === 1 ? 'manager' : 'worker', Availability: 'active', Labels: {} },
	Description: {
		Hostname: `swarm-${n}`,
		Platform: { OS: 'linux', Architecture: 'x86_64' },
		Resources: { NanoCPUs: 4e9, MemoryBytes: 8 * 2 ** 30 },
		Engine: { EngineVersion: '29.1.3' }
	},
	Status: { State: state, Addr: `10.0.0.${10 + n}` },
	...(n === 1 ? { ManagerStatus: { Leader: true, Addr: '10.0.0.11:2377' } } : {})
});

test.beforeAll(async () => {
	docker = createServer((req, res) => {
		const url = (req.url ?? '').replace(/^\/v\d+\.\d+/, '').split('?')[0];
		const answer = (body: unknown) => res.writeHead(200, { 'content-type': 'application/json', 'api-version': '1.52' }).end(JSON.stringify(body));
		if (url === '/_ping') return answer('OK');
		if (url === '/version') return answer({ Version: '29.1.3', ApiVersion: '1.52', MinAPIVersion: '1.44', Os: 'linux', Arch: 'amd64' });
		if (url === '/nodes') return answer([node(1), node(2), node(3, 'down')]);
		res.writeHead(404, { 'content-type': 'application/json' }).end('{"message":"not part of the stand-in"}');
	});
	await new Promise<void>((r) => docker.listen(DOCKER_PORT, '127.0.0.1', r));

	const list = (what: string, rows: string[]) => [`BEGIN LIST ${what}`, ...rows, `END LIST ${what}`, ''].join('\n');
	nut = createTcp((socket) => {
		socket.on('error', () => {});
		socket.on('data', (data) => {
			for (const line of data.toString().split('\n').filter(Boolean)) {
				if (line === 'LIST UPS') socket.write(list('UPS', ['UPS rack "Rack"']));
				else if (line === 'LIST VAR rack')
					socket.write(list('VAR rack', ['VAR rack ups.status "OB DISCHRG"', 'VAR rack battery.charge "71"', 'VAR rack battery.runtime "900"']));
				else if (line === 'LOGOUT') socket.end('OK Goodbye\n');
				else socket.write('ERR FEATURE-NOT-CONFIGURED\n');
			}
		});
	});
	await new Promise<void>((r) => nut.listen(NUT_PORT, '127.0.0.1', r));

	dir = mkdtempSync(path.join(tmpdir(), 'dcm-core-'));
	const config = path.join(dir, 'manager.json');
	writeFileSync(
		config,
		JSON.stringify({
			auth: { enabled: true, rpId: 'localhost', origins: [BASE] },
			manager: { nodeId: 'manager-1', dataDir: path.join(dir, 'data'), bind: '127.0.0.1:7498', bootstrap: true }
		})
	);
	manager = spawn(path.join(bin, 'manager'), ['-listen', `127.0.0.1:${PORT}`, '-config', config], { stdio: ['ignore', 'pipe', 'pipe'] });
	manager.stdout!.on('data', (d) => (log += d));
	manager.stderr!.on('data', (d) => (log += d));
	await expect.poll(() => /setup token[^\n]*: (\S+)/i.test(log), { message: 'setup token' }).toBeTruthy();
});

test.afterAll(async () => {
	manager?.kill();
	docker?.close();
	nut?.close();
	if (dir) rmSync(dir, { recursive: true, force: true });
});

const sizes = { desktop: { width: 1280, height: 900 }, phone: { width: 390, height: 844 } };

/** Pictures of the current page, desktop and phone, light and dark. */
async function pictures(page: Page, name: string) {
	for (const theme of ['light', 'dark']) {
		await page.evaluate((th) => localStorage.setItem('theme', th), theme);
		await page.reload();
		for (const [size, viewport] of Object.entries(sizes)) {
			await page.setViewportSize(viewport);
			await expect(page.locator('#page-title')).toBeVisible();
			await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
			await page.waitForTimeout(300);
			await page.screenshot({ path: `e2e-results/shots/core-${name}-${size}-${theme}.png`, fullPage: true });
		}
	}
	await page.setViewportSize(sizes.desktop);
}

test('sign in, hosts, events and notifications work against the real manager', async ({ page, context }) => {
	// Script errors and server errors anywhere in the run fail it.
	const problems: string[] = [];
	page.on('pageerror', (e) => problems.push(`script: ${e.message}`));
	page.on('response', (r) => {
		// 401 before the sign-in is how the UI learns that nobody is signed in.
		if (r.status() >= 400 && !(r.status() === 401 && r.url().endsWith('/auth/session'))) problems.push(`${r.status()} ${r.request().method()} ${r.url()}`);
	});

	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	let authenticatorId = '';
	const addAuthenticator = async () => {
		({ authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
			options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true }
		}));
	};
	await addAuthenticator();
	await page.addInitScript(() => localStorage.setItem('locale', 'de'));

	await test.step('set up, sign out, sign in again', async () => {
		await page.goto(`${BASE}/setup#token=${/setup token[^\n]*: (\S+)/i.exec(log)![1]}`);
		await page.getByLabel('Kontoname').fill('admin');
		await page.getByRole('button', { name: /Passkey/ }).click();
		await page.getByRole('checkbox').check();
		await page.getByRole('button', { name: /Weiter/ }).click();
		await expect(page.getByRole('button', { name: 'Abmelden' })).toBeVisible();
		await page.getByRole('button', { name: 'Abmelden' }).click();
		await expect(page).toHaveURL(`${BASE}/login`);
		await pictures(page, 'login');
		// Account recovery has only run against fakes and says so.
		await page.goto(`${BASE}/recover`);
		await expect(page.getByTestId('unverified-page')).toContainText('Ungeprüft');
		await page.screenshot({ path: 'e2e-results/shots/core-recover.png' });
		await page.goto(`${BASE}/login`);
		await page.getByRole('button', { name: 'Mit Passkey anmelden' }).click();
		await expect(page.getByRole('button', { name: 'Abmelden' })).toBeVisible();
		await expect(page).toHaveURL(`${BASE}/`);
	});

	await test.step('empty hosts and notifications', async () => {
		// Nothing to observe yet: the inbox stays empty (no "unknown" noise).
		await page.goto(`${BASE}/hosts`);
		await expect(page.locator('#page-title')).toHaveText('Server');
		await pictures(page, 'hosts-empty');
		await page.goto(`${BASE}/notifications`);
		await page.waitForTimeout(65_000);
		await page.reload();
		await expect(page.getByText('Keine Benachrichtigungen')).toBeVisible();
		await pictures(page, 'notifications-empty');
	});

	await test.step('connect a Swarm and see its hosts', async () => {
		await page.goto(`${BASE}/swarms`);
		await page.getByLabel('Anzeigename').fill('Werkstatt');
		await page.locator('form input').nth(1).fill(`tcp://127.0.0.1:${DOCKER_PORT}`);
		await page.locator('form button[type="submit"]').click();
		await expect(page.getByRole('cell', { name: /Werkstatt/ }).first()).toBeVisible();
		await page.getByRole('button', { name: /Abgleichen|Synchronisieren/ }).click();
		await page.goto(`${BASE}/hosts`);
		await expect(page.locator('a[data-node]').filter({ hasText: 'swarm-3' })).toBeVisible();
		await pictures(page, 'hosts');
	});

	await test.step('enroll, panels, revoke', async () => {
		await page.locator('a[data-node]').filter({ hasText: 'swarm-2' }).click();
		const admin = page.getByRole('region', { name: 'Verwaltung' });
		const marks = admin.getByTestId('unverified-panel');
		await admin.getByRole('button', { name: 'Einrichten', exact: true }).click();
		await expect(admin).toContainText('Dieser Server ist eingerichtet');
		await admin.getByRole('button', { name: 'Agent anzeigen' }).click();
		await expect(marks).toHaveCount(1);
		await admin.getByRole('button', { name: 'Wartung' }).click();
		await admin.getByRole('button', { name: 'Wartungsplan anzeigen' }).click();
		await expect(marks).toHaveCount(1);
		await page.waitForTimeout(1500);
		await pictures(page, 'hosts-enrolled');
		await admin.getByRole('button', { name: 'Server trennen' }).click();
		await expect(marks).toHaveCount(1);
		await page.screenshot({ path: 'e2e-results/shots/core-hosts-panel.png', fullPage: true });
		await admin.getByRole('button', { name: 'Ja, trennen' }).click();
		await expect(admin).toContainText('Getrennt');
	});

	await test.step('events', async () => {
		await page.goto(`${BASE}/events`);
		await expect(page.getByRole('row').nth(1)).toBeVisible();
		await expect(page.locator('main')).toContainText('hat die Leitung übernommen');
		await expect(page.getByTestId('unverified-page')).toHaveCount(0);
		await pictures(page, 'events');
	});

	await test.step('notifications: read and acknowledge', async () => {
		await page.goto(`${BASE}/ups`);
		await page.getByRole('button', { name: 'USV einbinden' }).click();
		await page.getByLabel('Adresse').fill('127.0.0.1');
		await page.getByLabel('Port').fill(String(NUT_PORT));
		await page.getByRole('button', { name: 'USVs suchen' }).click();
		await page.getByRole('textbox', { name: 'Angezeigter Name für rack' }).fill('Serverschrank');
		await page.getByRole('button', { name: 'Einbinden', exact: true }).click();
		await expect(page.getByRole('article', { name: 'Serverschrank' })).toContainText('auf Akku');
		await page.goto(`${BASE}/notifications`);
		const read = page.getByRole('button', { name: 'Als gelesen markieren' });
		await expect(async () => {
			await page.reload();
			await expect(read.first()).toBeVisible({ timeout: 3000 });
		}).toPass({ timeout: 60_000, intervals: [2000] });
		await expect(page.getByText('Serverschrank: Stromausfall, die USV läuft auf Akku')).toBeVisible();
		await pictures(page, 'notifications');
		await read.first().click();
		await expect(read).toHaveCount(0);
		await page.getByRole('button', { name: 'Quittieren' }).click();
		await expect(page.locator('main')).toContainText('quittiert');
		await page.screenshot({ path: 'e2e-results/shots/core-notifications-marked.png', fullPage: true });
		await page.getByRole('link', { name: 'Benachrichtigungseinstellungen' }).or(page.locator('main a[href="/notifications/settings"]')).first().click();
		await expect(page.locator('#page-title')).toBeVisible();
		await page.waitForTimeout(1000);
		await pictures(page, 'notification-settings');
	});

	await test.step('settings: version and a second passkey', async () => {
		await page.goto(`${BASE}/settings`);
		await expect(page.getByText('Plattform')).toBeVisible();
		await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
		await addAuthenticator();
		await page.getByLabel(/Name des Passkeys|Bezeichnung/).fill('Zweitschlüssel');
		await page.getByRole('button', { name: 'Passkey hinzufügen' }).click();
		await expect(page.getByText(/Zweitschlüssel/)).toBeVisible();
		await pictures(page, 'settings');
	});

	expect(problems).toEqual([]);
});

// The whole UPS flow with nothing mocked: a real manager in single-node mode,
// a real upsd with simulated devices, a browser with a virtual passkey and the
// CLI's MCP server with the same session.
import { expect, test, type Page } from '@playwright/test';
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PORT = 4197;
const BASE = `http://localhost:${PORT}`;
const bin = path.resolve('..', 'bin');
const { NUT_TEST_ADDR, NUT_TEST_CONTAINER, NUT_TEST_TLS_ADDR } = process.env;
const fakePassword = 'not-a-real-password';

test.skip(!NUT_TEST_ADDR || !NUT_TEST_CONTAINER || !NUT_TEST_TLS_ADDR, 'no NUT test servers (tests/nut/run.sh)');

let manager: ChildProcess;
let dir: string;
let log = '';

test.beforeAll(async () => {
	dir = mkdtempSync(path.join(tmpdir(), 'dcm-ups-'));
	const config = path.join(dir, 'manager.json');
	writeFileSync(
		config,
		JSON.stringify({
			auth: { enabled: true, rpId: 'localhost', origins: [BASE] },
			manager: { nodeId: 'manager-1', dataDir: path.join(dir, 'data'), bind: '127.0.0.1:7497', bootstrap: true }
		})
	);
	manager = spawn(path.join(bin, 'manager'), ['-listen', `127.0.0.1:${PORT}`, '-config', config], { stdio: ['ignore', 'pipe', 'pipe'] });
	manager.stdout!.on('data', (d) => (log += d));
	manager.stderr!.on('data', (d) => (log += d));
	await expect.poll(() => /setup token[^\n]*: (\S+)/i.test(log), { message: 'setup token' }).toBeTruthy();
});

test.afterAll(() => {
	manager?.kill();
	rmSync(dir, { recursive: true, force: true });
});

const docker = (script: string) => execFileSync('docker', ['exec', NUT_TEST_CONTAINER!, 'sh', '-c', script]);
/** Changes what the simulated UPS reports; its driver rereads the file by time stamp. */
async function ups(...lines: string[]) {
	await new Promise((r) => setTimeout(r, 1100));
	docker(`printf '%s\\n' ${lines.map((l) => `'${l}'`).join(' ')} > /etc/nut/rack.dev`);
}

/** Pictures of the current page on desktop and phone, light and dark. */
async function pictures(page: Page, name: string) {
	for (const theme of ['light', 'dark']) {
		await page.evaluate((th) => localStorage.setItem('theme', th), theme);
		await page.reload();
		for (const [size, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
			await page.setViewportSize(viewport);
			await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
			await page.waitForTimeout(300);
			await page.screenshot({ path: `e2e-results/shots/real-${name}-${size}-${theme}.png` });
		}
	}
	await page.setViewportSize({ width: 1280, height: 900 });
}

test('a real NUT server: add, power failure, notification, problems, MCP', async ({ page, context }) => {
	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true }
	});
	await page.addInitScript(() => localStorage.setItem('locale', 'de'));

	await page.goto(`${BASE}/setup#token=${/setup token[^\n]*: (\S+)/i.exec(log)![1]}`);
	await page.getByLabel('Kontoname').fill('admin');
	await page.getByRole('button', { name: /Passkey/ }).click();
	await page.getByRole('checkbox').check();
	await page.getByRole('button', { name: /Weiter/ }).click();

	await page.goto(`${BASE}/ups`);
	await expect(page.getByText('Noch keine USV')).toBeVisible();
	await pictures(page, '1-empty');

	const [host, port] = NUT_TEST_ADDR!.split(':');
	await page.getByRole('button', { name: 'USV einbinden' }).click();
	await page.getByLabel('Adresse').fill(host);
	await page.getByLabel('Port').fill(port);
	await page.getByRole('button', { name: 'USVs suchen' }).click();
	await expect(page.getByRole('heading', { name: '2 USVs gefunden' })).toBeVisible();
	await page.getByRole('textbox', { name: 'Angezeigter Name für rack' }).fill('Serverschrank');
	await page.getByRole('textbox', { name: 'Angezeigter Name für office' }).fill('Büro');
	await page.getByRole('group', { name: 'Versorgt von rack' }).getByLabel('Weitere Geräte').fill('Hafen, Mole, Werft');
	await formPictures(page);
	await page.getByRole('button', { name: 'Einbinden', exact: true }).click();

	const rack = page.getByRole('article', { name: 'Serverschrank' });
	await expect(rack).toContainText('am Netz');
	await expect(rack).toContainText('100 %');
	await expect(rack).toContainText('30 min');
	await expect(rack).toContainText('23 %');
	// The second device reports only its state: everything else stays unknown.
	await expect(page.getByRole('article', { name: 'Büro' })).toContainText('unbekannt');
	await pictures(page, '2-mains');

	const failedAt = Date.now();
	await ups('ups.status: OB DISCHRG', 'battery.charge: 71', 'battery.runtime: 900', 'ups.load: 30');
	await expect(rack).toContainText('auf Akku');
	await expect(rack).toContainText('15 min');
	await pictures(page, '3-battery');
	await page.goto(`${BASE}/notifications`);
	await expect(page.getByText('Serverschrank: Stromausfall, die USV läuft auf Akku')).toBeVisible();
	console.log(`power failure in the notification list after at most ${Math.round((Date.now() - failedAt) / 1000)} s (includes pictures)`);
	await pictures(page, '4-notification');

	await page.goto(`${BASE}/ups`);
	await ups('ups.status: OB LB', 'battery.charge: 9', 'battery.runtime: 60', 'ups.load: 30');
	await expect(rack).toContainText('Akku fast leer');
	await pictures(page, '5-low');
	await ups('ups.status: OL CHRG RB', 'battery.charge: 30', 'battery.runtime: 500', 'ups.load: 20');
	await expect(rack).toContainText('Akku bitte tauschen');
	await expect(rack).toContainText('am Netz');
	await pictures(page, '6-replace');
	// "Power is back" is told once the power has stayed for a minute.
	await page.goto(`${BASE}/notifications`);
	await expect(async () => {
		await page.reload();
		await expect(page.getByText('Serverschrank: Der Strom ist wieder da')).toBeVisible({ timeout: 2000 });
	}).toPass({ timeout: 100_000 });
	await expect(page.getByText('Serverschrank: Akku der USV muss getauscht werden')).toBeVisible();
	await pictures(page, '7-power-back');

	// A second NUT server, with encryption and a sign-in.
	await page.goto(`${BASE}/ups`);
	const [tlsHost, tlsPort] = NUT_TEST_TLS_ADDR!.split(':');
	await page.getByRole('button', { name: 'USV einbinden' }).click();
	await page.getByLabel('Adresse').fill(tlsHost);
	await page.getByLabel('Port').fill(tlsPort);
	await page.getByLabel('Benutzer').fill('monitor');
	await page.getByLabel('Passwort', { exact: true }).fill(fakePassword);
	await page.getByRole('button', { name: 'USVs suchen' }).click();
	await page.getByRole('textbox', { name: 'Angezeigter Name für rack' }).fill('Netzwerk');
	await page.getByRole('checkbox', { name: 'office' }).uncheck();
	await expect(page.getByText('unverschlüsselt')).toHaveCount(0);
	await page.getByRole('button', { name: 'Einbinden', exact: true }).click();
	await expect(page.getByRole('article', { name: 'Netzwerk' })).toContainText('am Netz');

	const list = await page.request.get(`${BASE}/api/v1/ups`);
	const body = await list.text();
	expect(body).toContain('"passwordSet":true');
	expect(body).toContain('"encrypted":true');
	expect(body).not.toContain(fakePassword);

	docker('upsdrvctl -u root stop rack');
	await expect(rack).toContainText('Keine aktuellen Werte');
	await pictures(page, '8-disconnected');

	// MCP, with the session of the browser and therefore its rights.
	const session = (await context.cookies()).find((c) => c.name.endsWith('dcm_session'))!.value;
	const cliConfig = path.join(dir, 'cli.json');
	writeFileSync(cliConfig, JSON.stringify({ currentContext: 't', contexts: { t: { url: BASE, origin: BASE } } }));
	const mcp = spawnSync(path.join(bin, 'cli'), ['--config', cliConfig, 'mcp'], {
		env: { ...process.env, CLI_SESSION_TOKEN: session },
		input: '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"ups_list","arguments":{}}}\n',
		encoding: 'utf8'
	});
	expect(mcp.stdout).toContain('Serverschrank');
	expect(mcp.stdout).toContain('Netzwerk');
	expect(mcp.stdout).not.toContain(fakePassword);

	execFileSync('docker', ['stop', '-t', '1', NUT_TEST_CONTAINER!]);
	try {
		await expect(rack).toContainText('Nicht erreichbar');
		await pictures(page, '9-unreachable');
		await page.goto(`${BASE}/notifications`);
		await expect(async () => {
			await page.reload();
			await expect(page.getByText('Serverschrank: USV nicht erreichbar')).toBeVisible({ timeout: 2000 });
		}).toPass({ timeout: 100_000 });
	} finally {
		execFileSync('docker', ['start', NUT_TEST_CONTAINER!]);
	}
	expect(log).not.toContain(fakePassword);
});

// The selection step cannot be reloaded, so it is pictured in one theme per size.
async function formPictures(page: Page) {
	for (const [size, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
		await page.setViewportSize(viewport);
		await page.screenshot({ path: `e2e-results/shots/real-add-${size}.png`, fullPage: true });
	}
	await page.setViewportSize({ width: 1280, height: 900 });
}

// The server pages with nothing mocked: a real manager, a real Swarm with at
// least two servers, real agents deployed by the manager and a browser with a
// virtual passkey. The environment is prepared by a harness:
// tests/servers/run.sh (one machine, the second server is a Docker-in-Docker
// worker) or tests/p0/e23-server-views.sh (lab VMs).
//
// The harness starts the manager, creates the services shop_web (first server,
// published port) and shop_api (second server) on the shared network shopnet
// and passes:
//   DCM_E2E_URL          the manager, e.g. http://localhost:4199
//   DCM_E2E_SETUP_TOKEN  its first-run setup token
//   DCM_E2E_NODES        node names, comma separated, first and second as above
//   DCM_E2E_PORT         the published port of shop_web
//   DCM_E2E_SILENCE      shell command that freezes the second server's agent
//   DCM_E2E_UPDATES      optional: shell command that starts the update check
//                        agents once the servers are set up
import { expect, test, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';

const { DCM_E2E_URL: URL, DCM_E2E_SETUP_TOKEN: TOKEN, DCM_E2E_NODES, DCM_E2E_PORT: PORT, DCM_E2E_SILENCE: SILENCE, DCM_E2E_UPDATES: START_UPDATES } = process.env;
const nodes = (DCM_E2E_NODES ?? '').split(',').filter(Boolean);

test.skip(!URL || !TOKEN || nodes.length < 2 || !SILENCE, 'no prepared Swarm (tests/servers/run.sh)');

const sizes = { desktop: { width: 1280, height: 900 }, tablet: { width: 820, height: 1180 }, phone: { width: 390, height: 844 } };

/** Pictures of the current page on desktop, tablet and phone, light and dark. */
async function pictures(page: Page, name: string, ready: () => Promise<unknown>) {
	for (const theme of ['light', 'dark']) {
		await page.evaluate((th) => localStorage.setItem('theme', th), theme);
		for (const [size, viewport] of Object.entries(sizes)) {
			await page.setViewportSize(viewport);
			await page.reload();
			await ready();
			await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
			await page.waitForTimeout(500);
			await page.screenshot({ path: `e2e-results/shots/real-servers-${name}-${size}-${theme}.png`, fullPage: true, animations: 'disabled' });
		}
	}
	await page.setViewportSize(sizes.desktop);
}

// A missing element fails after a minute instead of using up the whole test time.
test.use({ actionTimeout: 60_000 });

test('a real Swarm: services, connections, load and a silent server', async ({ page, context }) => {
	test.setTimeout(900_000);
	const [first, second] = nodes;
	const main = page.locator('main');
	const card = (node: string) => main.locator('a[data-node]').filter({ hasText: node });
	const openServer = async (node: string) => {
		await page.goto(`${URL}/hosts`);
		await card(node).click();
		await expect(page.getByRole('heading', { name: node, level: 1 })).toBeVisible();
	};

	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true }
	});
	await page.addInitScript(() => localStorage.setItem('locale', 'de'));

	await page.goto(`${URL}/setup#token=${TOKEN}`);
	await page.getByLabel('Kontoname').fill('admin');
	await page.getByRole('button', { name: /Passkey/ }).click();
	await page.getByRole('checkbox').check();
	await page.getByRole('button', { name: /Weiter/ }).click();

	await page.goto(`${URL}/hosts`);
	await expect(main.getByText('Noch keine Server gemeldet.')).toBeVisible();

	await page.goto(`${URL}/swarms`);
	await page.getByLabel('Anzeigename').fill('produktion');
	await page.getByLabel('Docker-Endpunkt').fill('unix:///var/run/docker.sock');
	await page.getByRole('button', { name: 'Verbinden' }).click();
	await page.getByRole('button', { name: 'Synchronisieren' }).click();
	await expect(main).toContainText('Synchronisierung für produktion angefordert.');

	await page.goto(`${URL}/hosts`);
	await expect(page.getByRole('heading', { name: `${nodes.length} Server, noch keiner eingerichtet` })).toBeVisible();
	await pictures(page, '1-not-set-up', () => expect(card(first)).toContainText('noch nicht eingerichtet'));

	for (const node of nodes) {
		await openServer(node);
		await page.getByRole('button', { name: 'Einrichten', exact: true }).click();
		await expect(page.getByRole('region', { name: 'Verwaltung' })).toContainText('Dieser Server ist eingerichtet');
	}
	await page.goto(`${URL}/swarms`);
	await page.getByRole('button', { name: 'Agenten bereitstellen' }).click();
	await expect(main).toContainText('Agenten für produktion');

	// The agents enroll themselves and then answer with their reports.
	await page.goto(`${URL}/hosts`);
	for (const node of nodes) await expect(card(node)).toContainText(/Dienste?, \d+ % Arbeitsspeicher/, { timeout: 240_000 });

	if (START_UPDATES) {
		execSync(START_UPDATES, { stdio: 'inherit' });
		// Ask for a first report instead of waiting for the next regular one.
		await expect(async () => {
			const failed = await page.evaluate(async () => {
				const hosts = (await (await fetch('/api/v1/hosts')).json()).items as { nodeId: string; hostname: string }[];
				const out: string[] = [];
				for (const h of hosts) {
					const id = encodeURIComponent(h.nodeId);
					const headers = { 'Content-Type': 'application/json' };
					await fetch(`/api/v1/patch/hosts/${id}`, { method: 'PUT', headers, body: JSON.stringify({ name: h.hostname }) });
					const res = await fetch(`/api/v1/patch/hosts/${id}/poll`, { method: 'POST', headers, body: '{}' });
					if (!res.ok) out.push(`${h.hostname}: ${res.status}`);
				}
				return out;
			});
			expect(failed).toEqual([]);
		}).toPass({ timeout: 300_000, intervals: [5000, 15_000, 30_000] });
		await page.reload();
	}

	// Services and connections.
	// The page names a pair in the order it lists the servers: by name.
	const [left, right] = [first, second].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
	await expect(main).toContainText(`${left} ↔ ${right}: gemeinsames Netz shopnet`);
	await expect(main).toContainText(`Netzwerk → ${first}: erreichbar auf Port ${PORT}`);
	await expect(page.locator('path[data-link="network"]').first()).toBeAttached();
	await expect(page.locator('path[data-link="outside"]').first()).toBeAttached();
	await pictures(page, '2-map', () => expect(card(first)).toContainText('Arbeitsspeicher'));

	// The English guide shows the map too. The language is switched with the
	// button, because every load starts in German.
	await page.evaluate(() => localStorage.setItem('theme', 'light'));
	await page.reload();
	await expect(card(first)).toContainText('Arbeitsspeicher');
	await page.getByRole('button', { name: 'EN', exact: true }).click();
	await expect(main).toContainText('Connections');
	await page.waitForTimeout(500);
	await page.screenshot({ path: 'e2e-results/shots/real-servers-2-map-desktop-light-en.png', fullPage: true, animations: 'disabled' });
	await page.getByRole('button', { name: 'DE', exact: true }).click();

	// One server: condition, what runs, updates and the load over time.
	await openServer(first);
	const state = page.getByRole('region', { name: 'Zustand' });
	await expect(state).toContainText(/\d+ %/);
	await expect(state).toContainText(/von [\d,]+ GB/);
	await expect(state).toContainText('Letzte Meldung');
	const runs = page.getByRole('region', { name: 'Was darauf läuft' });
	await expect(runs.getByRole('listitem').filter({ hasText: 'shop_web' })).toContainText('läuft');
	await expect(runs).toContainText(`Port ${PORT}`);
	await expect(runs).toContainText('Cluster-Manager (Verwaltung)');
	const updates = page.getByRole('region', { name: 'Offene Updates' });
	await expect(updates).toContainText(START_UPDATES ? /Updates? offen|Alles aktuell/ : 'Die Update-Prüfung ist ausgeschaltet.', { timeout: 60_000 });
	const history = page.getByRole('region', { name: 'Auslastung im Verlauf' });
	await expect(async () => {
		await page.reload();
		await history.getByRole('button', { name: '1 Stunde' }).click();
		await expect(history.getByRole('img')).toHaveCount(3, { timeout: 5000 });
	}).toPass({ timeout: 240_000 });
	await pictures(page, '3-server', () => expect(history.getByRole('img')).toHaveCount(3));

	await page.goto(`${URL}/hosts`);
	await page.getByRole('button', { name: 'Auslastung' }).click();
	// Choosing a measured hour writes its value out.
	await main.getByRole('group', { name: first, exact: true }).getByRole('button', { name: /: \d+ %$/ }).last().click();
	await expect(main).toContainText(new RegExp(`${first}, \\d\\d:\\d\\d bis \\d\\d:\\d\\d Uhr: \\d+ %`));
	await expect(main).toContainText(/Spitze \d+ % gegen \d\d:\d\d Uhr/);
	await page.screenshot({ path: 'e2e-results/shots/real-servers-4-load-desktop.png', fullPage: true, animations: 'disabled' });

	// The second server stops answering.
	execSync(SILENCE!, { stdio: 'inherit' });
	await page.goto(`${URL}/hosts`);
	await expect(card(second)).toContainText('meldet sich nicht', { timeout: 240_000 });
	await expect(card(first)).not.toContainText('meldet sich nicht');
	await pictures(page, '5-silent-map', () => expect(card(second)).toContainText('meldet sich nicht'));
	await openServer(second);
	await expect(main).toContainText('Der Server meldet sich nicht. Die Angaben unten sind der Stand vom');
	await pictures(page, '6-silent-server', () => expect(main).toContainText('Der Server meldet sich nicht.'));
});

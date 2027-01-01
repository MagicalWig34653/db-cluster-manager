// Card F9FA128A: disturbances and image updates read without internal names,
// variable names or raw values. The manager sentences are sample data laid over
// the mock backend (the e2e server runs with VITE_MOCK=1).
import { expect, test } from '@playwright/test';

const sentences = [
	'node n1 of cluster orders reports a damaged cluster state; keep all data and logs and do not restart or replace anything before the outage diagnosis',
	'node n2 of cluster orders became unknown: the database reports incomplete status values',
	'service shop-web became degraded (1 of 2 instances run): the last update failed and the previous version was restored',
	'admin removed manager m4 from the manager group',
	'scheduled backup of orders not started: the backup setup is incomplete'
];
const items = sentences.map((message, i) => ({
	id: `sample-${i}`, time: new Date(Date.now() - (i + 1) * 4 * 60_000).toISOString(), cluster: i < 2 || i === 4 ? 'orders' : undefined, swarm: i === 3 ? undefined : 'mock-swarm-a',
	severity: i === 0 ? 'critical' : 'warning', message, read: false, acknowledged: false
}));
const raw = /wsrep|zero_cluster|rollback_|remove=|\btasks?\b|became|restore(d)? the previous|patch ·|sun 03:00|\bbuilt\b|report-only|imagebuild|Digest|\bSie\b|Ihre/;

for (const theme of ['light', 'dark']) {
	for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 900 }]] as const) {
		const open = async (page: import('@playwright/test').Page, path: string, override?: object) => {
			await page.setViewportSize(viewport);
			await page.addInitScript(([th, body]) => {
				localStorage.setItem('theme', th);
				localStorage.setItem('locale', 'de');
				if (body) (globalThis as any).__mockOverrides = JSON.parse(body);
			}, [theme, override ? JSON.stringify(override) : '']);
			await page.goto(path);
			await expect(page.locator('#page-title')).toBeVisible();
			await page.waitForLoadState('networkidle');
		};
		for (const view of ['events', 'notifications']) {
			test(`disturbances on ${view} (${size}, ${theme})`, async ({ page }) => {
				await open(page, `/${view}`, { [`GET /api/v1/${view}`]: { status: 200, body: { items } } });
				const main = page.locator('main');
				await expect(main).toContainText('meldet einen beschädigten Clusterzustand');
				await expect(main).toContainText('Dienst shop-web ist nur eingeschränkt verfügbar. 1 von 2 Exemplaren laufen.');
				await expect(main).toContainText('Geplantes Backup von orders nicht gestartet: Die Backup-Einrichtung ist unvollständig.');
				await expect(main).not.toContainText(raw);
				await page.screenshot({ path: `e2e-results/shots/disturbance-${view}-${size}-${theme}.png`, fullPage: true });
			});
		}
		test(`host backup without an agent (${size}, ${theme})`, async ({ page }) => {
			await open(page, '/host-backups');
			await expect(page.locator('main')).toContainText('Prüfe den Agent dieses Servers');
			await expect(page.locator('main')).not.toContainText(/capability/);
		});
		test(`image updates in plain words (${size}, ${theme})`, async ({ page }) => {
			await open(page, '/image-updates');
			const main = page.locator('main');
			await expect(main).toContainText('Automatisch · Fehlerbehebungen · So 03:00 Uhr, 60 Min.');
			await expect(main).toContainText('Nur melden · neue Funktionsversionen');
			await expect(main).toContainText(/\d · Datenbank/);
			await expect(main).toContainText('Das Update ist nicht gelungen. Prüfe den Dienst.');
			await expect(main).not.toContainText(raw);
			await expect(main).not.toContainText(/registry unreachable|health gate/);
			await page.screenshot({ path: `e2e-results/shots/image-updates-${size}-${theme}.png`, fullPage: true });
			await page.getByRole('button', { name: 'Details' }).first().click();
			await expect(main).toContainText('Image-Verzeichnis');
			await expect(main).not.toContainText(raw);
		});
	}
}

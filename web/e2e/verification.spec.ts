// The navigation offers nothing as proven that is not: every entry is either on
// the list of pages that ran against a real manager or visibly marked, and the
// marked pages say so themselves. The list is written out here on purpose; a
// page only leaves the mark together with a change to this test.
import { expect, test, type Page } from '@playwright/test';

const proven = ['/', '/bootstrap', '/swarms', '/clusters', '/hosts', '/ups', '/backups', '/operations', '/events', '/notifications', '/settings'];
const unprovenBelowProven = ['/backups/copy-restore', '/notifications/settings', '/settings/replicas'];

async function open(page: Page, path: string, locale = 'en', theme = 'light') {
	await page.addInitScript(([th, loc]) => { localStorage.setItem('theme', th); localStorage.setItem('locale', loc); }, [theme, locale]);
	await page.goto(path);
	await expect(page.locator('#page-title')).toBeVisible();
}
const notice = (page: Page) => page.getByTestId('unverified-page');

test('every navigation entry is proven or marked as unverified', async ({ page }) => {
	await open(page, '/');
	const links = page.locator('aside nav a');
	await expect(links.filter({ hasText: 'Docker Engine updates' })).toBeVisible();
	// Optional modules appear after GET /modules.
	await expect(links.filter({ hasText: 'Vulnerabilities' })).toBeVisible();
	const entries = await links.evaluateAll((as) => as.map((a) => ({ href: a.getAttribute('href')!, marked: !!a.querySelector('[data-testid="unverified-mark"]') })));
	expect(entries.length).toBeGreaterThan(15);
	for (const e of entries) expect(e, e.href).toEqual({ href: e.href, marked: !proven.includes(e.href) });
});

for (const theme of ['light', 'dark']) {
	test(`marked pages say that they are unverified (${theme})`, async ({ page }) => {
		for (const path of ['/engine-updates', '/services', '/registries', ...unprovenBelowProven]) {
			await open(page, path, 'de', theme);
			await expect(notice(page), path).toContainText('Ungeprüft');
			await page.screenshot({ path: `e2e-results/shots/unverified${path.replaceAll('/', '-')}-${theme}.png` });
		}
		for (const path of proven) {
			await page.goto(path);
			await expect(page.locator('#page-title')).toBeVisible();
			await expect(notice(page), path).toHaveCount(0);
		}
	});
}

test('unverified actions on proven pages are marked', async ({ page }) => {
	await open(page, '/hosts');
	await page.locator('a[data-node]').first().click();
	// Agent details, maintenance and disconnecting have not run for real.
	const marks = page.getByTestId('unverified-panel');
	await page.getByRole('button', { name: 'Show agent' }).click();
	await expect(marks).toContainText('Unverified');
	await page.getByRole('button', { name: 'Show agent' }).click();
	await expect(marks).toHaveCount(0);
	await page.getByRole('button', { name: 'Disconnect server' }).click();
	await expect(marks).toContainText('Unverified');
});

test('the marks fit into the navigation on a phone', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await open(page, '/services', 'de');
	await page.screenshot({ path: 'e2e-results/shots/unverified-phone-page.png' });
	await page.getByRole('button', { name: /Navigation/ }).click();
	const mark = page.getByRole('dialog').getByTestId('unverified-mark').first();
	await expect(mark).toBeVisible();
	const overflow = await page.getByRole('dialog').evaluate((d) => d.scrollWidth - d.clientWidth);
	expect(overflow).toBeLessThanOrEqual(0);
	await page.waitForTimeout(400);
	await page.screenshot({ path: 'e2e-results/shots/unverified-phone-nav.png' });
});

// Four warnings have no data collection yet; the page that would show them says so.
for (const theme of ['light', 'dark']) {
	for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 900 }]] as const) {
		test(`the inbox names the warnings that never arrive (${size}, ${theme})`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await open(page, '/notifications', 'de', theme);
			const hint = page.getByTestId('alerts-not-collected');
			for (const what of ['Alter der Backups', 'Ablauf von Zertifikaten', 'volle Festplatte', 'Schreibknoten']) await expect(hint).toContainText(what);
			await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
			await page.screenshot({ path: `e2e-results/shots/alerts-not-collected-${size}-${theme}.png`, fullPage: true });
		});

		test(`the logical backup method is marked as unverified (${size}, ${theme})`, async ({ page }) => {
			await page.setViewportSize(viewport);
			await open(page, '/backups', 'de', theme);
			await page.getByRole('button', { name: 'Zeitplan bearbeiten' }).first().click();
			const method = page.getByLabel('Methode').first();
			await expect(method.locator('option[value="logical"]')).toContainText('ungeprüft');
			await method.selectOption('logical');
			await expect(page.getByTestId('unverified-panel')).toBeVisible();
			await method.scrollIntoViewIfNeeded();
			await page.screenshot({ path: `e2e-results/shots/logical-backup-${size}-${theme}.png` });
		});
	}
}

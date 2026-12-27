// E2E: a backup without proof of origin (made before the update, ADR 0033) is
// refused with that reason, not with the generic conflict message.
import { expect, test, type Page } from '@playwright/test';

const refusal = { status: 409, body: { error: 'conflict', reason: 'backup_no_origin' } };
const views = [
	{ locale: 'en', theme: 'light', width: 1280, height: 900 },
	{ locale: 'de', theme: 'light', width: 1280, height: 900 },
	{ locale: 'de', theme: 'dark', width: 390, height: 844 }
] as const;
const text = {
	en: { check: 'Check proposal', message: 'Backups made before the update that introduced the proof have none. Start a new backup' },
	de: { check: 'Vorschlag prüfen', message: 'Sicherungen von vor dem Update, das den Nachweis eingeführt hat, haben keinen. Starte eine neue Sicherung' }
};

async function open(page: Page, view: (typeof views)[number]) {
	await page.setViewportSize({ width: view.width, height: view.height });
	await page.addInitScript(
		([theme, locale, answer]) => {
			localStorage.setItem('theme', theme as string);
			localStorage.setItem('locale', locale as string);
			(globalThis as any).__mockOverrides = { 'POST /api/v1/backup-copies/mock-copy-1/restore-proposal': answer };
		},
		[view.theme, view.locale, refusal] as const
	);
	await page.goto('/backups/copy-restore');
}

for (const view of views) {
	test(`refused old backup names the reason (${view.locale}, ${view.theme}, ${view.width})`, async ({ page }) => {
		await open(page, view);
		await page.locator('select').nth(0).selectOption('mock-copy-1');
		await page.locator('select').nth(1).selectOption('mock-swarm-b');
		await page.locator('#cr-name').fill('galera-restored');
		await page.getByRole('button', { name: text[view.locale].check }).click();
		const notice = page.getByText(text[view.locale].message);
		await expect(notice).toBeVisible();
		await expect(page.locator('[class*="animate-spin"]')).toHaveCount(0);
		await notice.scrollIntoViewIfNeeded();
		expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
		await page.mouse.move(0, 0);
		await page.screenshot({ path: `e2e-results/shots/backup-no-origin-${view.locale}-${view.theme}-${view.width}.png`, animations: 'disabled' });
	});
}

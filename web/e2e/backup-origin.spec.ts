// E2E: a backup without proof of origin (made before the update, ADR 0033) is
// refused with that reason, not with the generic conflict message.
import { expect, test, type Page } from '@playwright/test';

const refusal = { status: 409, body: { error: 'conflict', reason: 'backup_no_origin' } };
const sizes = [
	{ width: 390, height: 844 },
	{ width: 820, height: 1180 },
	{ width: 1280, height: 900 }
];
const views = [
	...sizes.flatMap((size) => (['light', 'dark'] as const).map((theme) => ({ locale: 'de' as const, theme, ...size }))),
	{ locale: 'en' as const, theme: 'light' as const, width: 1280, height: 900 }
];
const text = {
	en: { check: 'Check proposal', next: 'Continue', run: 'Run inspection', message: 'Backups made before the update that introduced the proof have none. Start a new backup' },
	de: { check: 'Vorschlag prüfen', next: 'Weiter', run: 'Inspektion starten', message: 'Sicherungen von vor dem Update, das den Nachweis eingeführt hat, haben keinen. Starte eine neue Sicherung' }
};

async function open(page: Page, view: (typeof views)[number], path: string) {
	await page.setViewportSize({ width: view.width, height: view.height });
	await page.addInitScript(
		([theme, locale, answer]) => {
			localStorage.setItem('theme', theme as string);
			localStorage.setItem('locale', locale as string);
			(globalThis as any).__mockOverrides = {
				'POST /api/v1/backup-copies/mock-copy-1/restore-proposal': answer,
				'POST /api/v1/restores/inspect': answer
			};
		},
		[view.theme, view.locale, refusal] as const
	);
	await page.goto(path);
}

for (const view of views) {
	test(`refused old backup names the reason (${view.locale}, ${view.theme}, ${view.width})`, async ({ page }) => {
		await open(page, view, '/backups/copy-restore');
		await page.locator('select').nth(0).selectOption('mock-copy-1');
		await page.locator('select').nth(1).selectOption('mock-swarm-b');
		await page.locator('#cr-name').fill('galera-restored');
		await page.getByRole('button', { name: text[view.locale].check }).click();
		const notice = page.getByText(text[view.locale].message);
		await expect(notice).toBeVisible();
		await expect(page.locator('[class*="animate-spin"]')).toHaveCount(0);
		// Centred, so the whole notice is in the picture.
		await notice.evaluate((el) => el.scrollIntoView({ block: 'center' }));
		expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
		await page.mouse.move(0, 0);
		await page.screenshot({ path: `e2e-results/shots/backup-no-origin-${view.locale}-${view.theme}-${view.width}.png`, animations: 'disabled' });
	});

	test(`the test restore names the reason too (${view.locale}, ${view.theme}, ${view.width})`, async ({ page }) => {
		await open(page, view, '/backups');
		await page.locator('#rs-cluster').selectOption({ index: 1 });
		await page.locator('#rs-host').selectOption({ index: 1 });
		await page.getByRole('button', { name: text[view.locale].next, exact: true }).click();
		await page.getByRole('checkbox').check();
		await page.getByRole('button', { name: text[view.locale].run }).click();
		const notice = page.getByText(text[view.locale].message);
		await expect(notice).toBeVisible();
		await expect(page.locator('[class*="animate-spin"]')).toHaveCount(0);
		await notice.evaluate((el) => el.scrollIntoView({ block: 'center' }));
		expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
		await page.mouse.move(0, 0);
		await page.screenshot({ path: `e2e-results/shots/backup-no-origin-inspect-${view.locale}-${view.theme}-${view.width}.png`, animations: 'disabled' });
	});
}

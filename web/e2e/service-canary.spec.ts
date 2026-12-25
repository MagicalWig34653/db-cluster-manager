// E2E of the canary rollout in the service update view against the mock
// backend, in both themes (screenshots in e2e-results/shots are inspected by
// the author) and in German.
import { expect, test, type Page } from '@playwright/test';

const themes = ['light', 'dark'] as const;
const image = 'nginx:1.28@sha256:' + 'a'.repeat(64);

async function open(page: Page, theme: (typeof themes)[number], locale = 'en') {
	await page.addInitScript(([th, loc]) => { localStorage.setItem('theme', th); localStorage.setItem('locale', loc); }, [theme, locale]);
	await page.goto('/services');
	await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
}
const calls = (page: Page) => page.evaluate(() => ((globalThis as any).__mockCalls ?? []) as { method: string; path: string; body: any }[]);

for (const theme of themes) {
	test(`canary rollout plans the canary before the update (${theme})`, async ({ page }) => {
		await open(page, theme);
		await page.getByRole('row', { name: /shop-web/ }).getByRole('button', { name: 'Update service' }).click();
		const panel = page.getByRole('region', { name: 'Update service' });
		await panel.getByLabel('Image').fill(image);
		await panel.getByLabel('Canary rollout').check();
		await panel.getByLabel('Canary tasks').fill('1');
		await panel.getByLabel('Canary hold (seconds)').fill('120');
		await panel.getByRole('button', { name: 'Show plan' }).click();
		for (const kind of ['Start the service', 'Watch that it keeps running', 'Remove the service', 'Update the service']) {
			await expect(panel.getByText(kind, { exact: true }).locator('visible=true').first()).toBeVisible();
		}
		await expect(panel.getByRole('button', { name: 'Request update for approval' })).toBeEnabled();
		await expect(panel).not.toContainText('no canary executor');
		await panel.scrollIntoViewIfNeeded();
		await page.screenshot({ path: `e2e-results/shots/service-canary-${theme}.png`, fullPage: true });
		const post = (await calls(page)).filter((c) => c.path.endsWith('/update-plan'));
		expect(post.at(-1)?.body.strategy.canary).toEqual({ replicas: 1, holdSeconds: 120 });
	});
}

test('German canary label', async ({ page }) => {
	await open(page, 'light', 'de');
	await page.getByRole('row', { name: /shop-web/ }).getByRole('button', { name: 'Service aktualisieren' }).click();
	await expect(page.getByLabel('Canary-Rollout')).toBeVisible();
});

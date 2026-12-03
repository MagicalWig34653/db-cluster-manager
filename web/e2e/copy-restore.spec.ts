// E2E of the view that restores a verified backup copy into a NEW cluster
// (POST /backup-copies/{id}/restore-proposal, then POST /backup-copies/{id}/restore,
// ADR 0021 addendum 2026-12-03). Every scenario runs in both themes; the
// screenshots in e2e-results/shots are inspected by the author.
import { expect, test, type Page } from '@playwright/test';

const themes = ['light', 'dark'] as const;

async function open(page: Page, path: string, theme: (typeof themes)[number], locale = 'en', overrides: Record<string, unknown> = {}) {
	await page.addInitScript(
		([th, loc, ov]) => {
			localStorage.setItem('theme', th as string);
			localStorage.setItem('locale', loc as string);
			(globalThis as any).__mockOverrides = ov;
		},
		[theme, locale, overrides] as const
	);
	await page.goto(path);
	await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
}
const shot = (page: Page, name: string, theme: string, fullPage = false) => page.screenshot({ path: `e2e-results/shots/${name}-${theme}.png`, fullPage });
const calls = (page: Page) => page.evaluate(() => ((globalThis as any).__mockCalls ?? []) as { method: string; path: string; body: any }[]);

async function pickCopyAndTarget(page: Page, name: string) {
	await page.getByLabel('Backup copy').selectOption('mock-copy-1');
	await page.getByLabel('Target Swarm').selectOption('mock-swarm-b');
	await page.getByLabel('Name of the new cluster').fill(name);
	await page.getByRole('button', { name: 'Check proposal' }).click();
}

for (const theme of themes) {
	test.describe(`restore a copy into a new cluster (${theme})`, () => {
		test('proposal, new cluster, start: the operation waits for approval', async ({ page }) => {
			await open(page, '/backups', theme);
			const entry = page.getByRole('link', { name: 'Restore a copy into a new cluster' });
			await expect(page.getByText('Loading…')).toHaveCount(0);
			await entry.scrollIntoViewIfNeeded();
			await shot(page, 'copy-restore-entry', theme);
			await entry.click();
			await expect(page).toHaveURL(/\/backups\/copy-restore$/);
			await expect(page.getByRole('heading', { level: 1 })).toHaveText('Restore a copy into a new cluster');
			// Only succeeded copies are offered (mock-copy-2 failed).
			await expect(page.getByLabel('Backup copy').locator('option')).toHaveCount(2);
			await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();

			await pickCopyAndTarget(page, 'galera-restored');
			const proposal = page.getByRole('region', { name: 'Restore proposal' });
			await expect(proposal).toContainText('mock-backup-1');
			await expect(proposal).toContainText('Mock Galera');
			await expect(proposal).toContainText('mock-dr');
			await expect(proposal).toContainText('galera-restored');
			await expect(proposal).toContainText('Restore the copy before the first node starts');
			await expect(proposal).toContainText('sha256:');
			await shot(page, 'copy-restore-proposal', theme, true);

			await page.getByRole('button', { name: 'Continue' }).click();
			await page.getByLabel('Image').fill('mariadb:11.4');
			await page.getByLabel('Overlay network').fill('restored-net');
			await page.getByLabel('Root password secret').fill('restored-root');
			await page.getByLabel('CPU limit (CPUs)').fill('1');
			await page.getByLabel('Memory limit (GiB)').fill('2');
			await page.getByRole('button', { name: 'Continue' }).click();

			const review = page.getByRole('region', { name: 'Review' });
			await expect(review).toContainText('galera-restored');
			await expect(review).toContainText('Mock Swarm B');
			await expect(review).toContainText('3 nodes');
			const start = page.getByRole('button', { name: 'Start restore' });
			await expect(start).toBeDisabled();
			await page.getByLabel(/I understand: a new, separate cluster/).check();
			await shot(page, 'copy-restore-review', theme, true);
			await start.click();

			const started = page.getByRole('status').filter({ hasText: 'Restore requested' });
			await expect(started).toContainText('waits for your approval');
			await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible();
			await expect(page.getByText('The API does not list the steps')).toHaveCount(0);
			await expect(page.getByText(/restore job reads the copy/)).toBeVisible();
			await shot(page, 'copy-restore-started', theme, true);

			const posts = (await calls(page)).filter((c) => c.method === 'POST');
			const prop = posts.find((c) => c.path === '/api/v1/backup-copies/mock-copy-1/restore-proposal');
			expect(prop?.body).toEqual({ targetSwarm: 'mock-swarm-b', targetCluster: 'galera-restored' });
			const restore = posts.find((c) => c.path === '/api/v1/backup-copies/mock-copy-1/restore');
			expect(restore?.body.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
			expect(restore?.body.cluster).toMatchObject({
				swarm: 'mock-swarm-b', name: 'galera-restored', size: 3, image: 'mariadb:11.4', network: 'restored-net', rootPasswordSecret: 'restored-root',
				resources: { limits: { milli_cpu: 1000, memory_bytes: 2 * 1024 ** 3 } }
			});
			// Nothing ran: only the proposal and the restore request were sent, no approval.
			expect(posts.filter((c) => c.path.includes('/approve'))).toHaveLength(0);
		});

		test('changing the target after the check needs a new proposal', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme);
			await pickCopyAndTarget(page, 'galera-restored');
			await expect(page.getByRole('region', { name: 'Restore proposal' })).toBeVisible();
			await page.getByLabel('Name of the new cluster').fill('galera-other');
			await expect(page.getByText('The target changed after the check')).toBeVisible();
			await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
		});

		test('a proposal that no longer matches at the start asks for a new check', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme, 'en', { 'POST /api/v1/backup-copies/mock-copy-1/restore': { status: 409, body: { error: 'conflict' } } });
			await pickCopyAndTarget(page, 'galera-restored');
			await page.getByRole('button', { name: 'Continue' }).click();
			await page.getByLabel('Image').fill('mariadb:11.4');
			await page.getByLabel('Overlay network').fill('restored-net');
			await page.getByLabel('Root password secret').fill('restored-root');
			await page.getByLabel('CPU limit (CPUs)').fill('1');
			await page.getByLabel('Memory limit (GiB)').fill('2');
			await page.getByRole('button', { name: 'Continue' }).click();
			await page.getByLabel(/I understand: a new, separate cluster/).check();
			await page.getByRole('button', { name: 'Start restore' }).click();
			await expect(page.getByText('The proposal no longer matches the copy or the target.')).toBeVisible();
			await page.getByRole('button', { name: 'Check again' }).click();
			await expect(page.getByRole('button', { name: 'Check proposal' })).toBeVisible();
			await expect(page.getByRole('region', { name: 'Restore proposal' })).toHaveCount(0);
		});

		test('an existing name is refused by the proposal', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme);
			await pickCopyAndTarget(page, 'mock-galera');
			await expect(page.getByText('A cluster with this name already exists in the Swarm.')).toBeVisible();
			await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
			await shot(page, 'copy-restore-name-taken', theme);
		});

		test('without a verified copy the view explains where copies come from', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme, 'en', { 'GET /api/v1/backup-copies': { status: 200, body: { items: [] } } });
			await expect(page.getByText('There is no verified backup copy yet.')).toBeVisible();
			await expect(page.getByRole('link', { name: 'Go to Backups' })).toHaveAttribute('href', '/backups');
			await expect(page.getByRole('button', { name: 'Check proposal' })).toHaveCount(0);
			await shot(page, 'copy-restore-empty', theme);
		});

		test('when the copies cannot be loaded the view says so and offers a retry', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme, 'en', { 'GET /api/v1/backup-copies': { status: 500, body: { error: 'internal' } } });
			await expect(page.getByRole('button', { name: 'Retry' }).first()).toBeVisible();
			await expect(page.getByRole('button', { name: 'Check proposal' })).toHaveCount(0);
			await shot(page, 'copy-restore-load-error', theme);
		});

		test('without restore permission the proposal is refused', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme, 'en', { 'POST /api/v1/backup-copies/mock-copy-1/restore-proposal': { status: 403, body: { error: 'forbidden' } } });
			await pickCopyAndTarget(page, 'galera-restored');
			await expect(page.getByText(/not allowed|permission/i).first()).toBeVisible();
			await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
			await shot(page, 'copy-restore-forbidden', theme);
		});

		test('a missing secret for the copy target is named at the start', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme, 'en', { 'POST /api/v1/backup-copies/mock-copy-1/restore': { status: 409, body: { error: 'settings_incomplete' } } });
			await pickCopyAndTarget(page, 'galera-restored');
			await page.getByRole('button', { name: 'Continue' }).click();
			await page.getByLabel('Image').fill('mariadb:11.4');
			await page.getByLabel('Overlay network').fill('restored-net');
			await page.getByLabel('Root password secret').fill('restored-root');
			await page.getByLabel('CPU limit (CPUs)').fill('1');
			await page.getByLabel('Memory limit (GiB)').fill('2');
			await page.getByRole('button', { name: 'Continue' }).click();
			await page.getByLabel(/I understand: a new, separate cluster/).check();
			await page.getByRole('button', { name: 'Start restore' }).click();
			await expect(page.getByText('No Swarm secret is configured for the target of this copy')).toBeVisible();
			// The fix is a setting, not a new proposal.
			await expect(page.getByRole('button', { name: 'Check again' })).toHaveCount(0);
			await shot(page, 'copy-restore-no-secret', theme);
		});
	});
}

test('German texts and a 390 px wide screen', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 900 });
	await open(page, '/backups/copy-restore', 'light', 'de');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kopie in einen neuen Cluster wiederherstellen');
	await page.getByLabel('Backup-Kopie').selectOption('mock-copy-1');
	await page.getByLabel('Ziel-Swarm').selectOption('mock-swarm-b');
	await page.getByLabel('Name des neuen Clusters').fill('galera-restored');
	await page.getByRole('button', { name: 'Vorschlag prüfen' }).click();
	await expect(page.getByRole('region', { name: 'Wiederherstellungsvorschlag' })).toContainText('mock-backup-1');
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
	expect(overflow).toBeLessThanOrEqual(0);
	await shot(page, 'copy-restore-de-390', 'light', true);
});

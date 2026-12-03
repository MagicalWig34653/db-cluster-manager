// E2E of the view that restores a verified backup copy into a NEW cluster
// (POST /backup-copies/{id}/restore-proposal, then POST /backup-copies/{id}/restore,
// ADR 0021 addendum 2026-12-03). Every scenario runs in both themes; the
// screenshots in e2e-results/shots are inspected by the author. A screenshot
// is taken only after every finite CSS transition has ended, so buttons are
// never caught half-way between enabled and disabled.
import { expect, test, type Page } from '@playwright/test';

const themes = ['light', 'dark'] as const;
type Theme = (typeof themes)[number];

async function open(page: Page, path: string, theme: Theme, locale = 'en', overrides: Record<string, unknown> = {}) {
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

/** Waits until no finite animation or transition runs (spinners loop forever and are ignored). */
async function settle(page: Page) {
	await expect
		.poll(() =>
			page.evaluate(
				() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity).length
			)
		)
		.toBe(0);
}
/**
 * Screenshot of a settled view. Unless the loading state itself is the subject
 * (`loading: true`), it first waits until no loading spinner is left, so a
 * picture never shows data that is still on its way; the pointer is moved off
 * the content so no button is caught in its hover colour.
 */
async function shot(page: Page, name: string, theme: string, fullPage = false, loading = false) {
	if (!loading) await expect(page.locator('[class*="animate-spin"]')).toHaveCount(0);
	await page.mouse.move(0, 0);
	await settle(page);
	// A full-page capture of a scrolled page would cut the sticky header; start at the top.
	if (fullPage) await page.evaluate(() => window.scrollTo(0, 0));
	await page.screenshot({ path: `e2e-results/shots/${name}-${theme}.png`, fullPage, animations: 'disabled' });
}
const calls = (page: Page) => page.evaluate(() => ((globalThis as any).__mockCalls ?? []) as { method: string; path: string; body: any }[]);
const noOverflow = async (page: Page) =>
	expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

async function pickCopyAndTarget(page: Page, name: string) {
	await page.getByLabel('Backup copy').selectOption('mock-copy-1');
	await page.getByLabel('Target Swarm').selectOption('mock-swarm-b');
	await page.getByLabel('Name of the new cluster').fill(name);
	await page.getByRole('button', { name: 'Check proposal' }).click();
}
async function fillCluster(page: Page) {
	await page.getByLabel('Image').fill('mariadb:11.4');
	await page.getByLabel('Overlay network').fill('restored-net');
	await page.getByLabel('Root password secret').fill('restored-root');
	await page.getByLabel('CPU limit (CPUs)').fill('1');
	await page.getByLabel('Memory limit (GiB)').fill('2');
}
async function toReview(page: Page) {
	await pickCopyAndTarget(page, 'galera-restored');
	await page.getByRole('button', { name: 'Continue' }).click();
	await fillCluster(page);
	await page.getByRole('button', { name: 'Continue' }).click();
	await page.getByLabel(/I understand: a new, separate cluster/).check();
}

for (const theme of themes) {
	test.describe(`restore a copy into a new cluster (${theme})`, () => {
		test('proposal, new cluster, start: the operation waits for approval', async ({ page }) => {
			await open(page, '/backups', theme);
			// The entry picture shows the loaded page, not its loading state.
			await expect(page.getByRole('table').first()).toBeVisible();
			await expect(page.getByText('Loading…')).toHaveCount(0);
			// The entry sits in the page header: visible without scrolling, and
			// the inspection wizard further down is named as a test restore.
			const entry = page.getByRole('link', { name: 'Restore a copy into a new cluster' });
			await expect(entry).toBeInViewport();
			await expect(page.getByRole('heading', { name: 'Test restore (isolated instance)' })).toBeVisible();
			await shot(page, 'copy-restore-entry', theme);
			await entry.click();
			await expect(page).toHaveURL(/\/backups\/copy-restore$/);
			await expect(page.getByRole('heading', { level: 1 })).toHaveText('Restore a copy into a new cluster');
			// Only succeeded copies are offered (mock-copy-2 failed).
			await expect(page.getByLabel('Backup copy').locator('option')).toHaveCount(2);
			// The option names cluster, target and a local time; the long backup ID
			// is shown in full below the field once a copy is chosen.
			await expect(page.getByLabel('Backup copy').locator('option').nth(1)).not.toHaveText(/\d{4}-\d{2}-\d{2}|UTC|mock-backup/);
			await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();

			await pickCopyAndTarget(page, 'galera-restored');
			await expect(page.getByText('Backup: mock-backup-1')).toBeVisible();
			const proposal = page.getByRole('region', { name: 'Restore proposal' });
			await expect(proposal).toContainText('mock-backup-1');
			await expect(proposal).toContainText('Mock Galera');
			await expect(proposal).toContainText('mock-dr');
			await expect(proposal).toContainText('galera-restored');
			await expect(proposal).toContainText('Restore the copy before the first node starts');
			await expect(proposal).toContainText('sha256:');
			// Two digests exist; each is named for what it binds.
			await expect(proposal).toContainText('binds only the start to this checked copy and target');
			await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled();
			await shot(page, 'copy-restore-proposal', theme, true);

			await page.getByRole('button', { name: 'Continue' }).click();
			await expect(page.locator('li[aria-current="step"]')).toHaveText(/2\. New cluster/);
			// The chosen size is the filled button with a check mark, the other one is plain.
			const three = page.getByRole('button', { name: '3 nodes' });
			const five = page.getByRole('button', { name: '5 nodes' });
			await expect(three).toHaveAttribute('aria-pressed', 'true');
			await expect(three).toHaveClass(/bg-primary/);
			await expect(three.locator('svg')).toHaveCount(1);
			await expect(five).not.toHaveClass(/bg-primary/);
			await expect(five.locator('svg')).toHaveCount(0);
			// Continue with empty fields names every missing field and focuses the first.
			await page.getByRole('button', { name: 'Continue' }).click();
			await expect(page.getByLabel('Image')).toHaveAttribute('aria-invalid', 'true');
			await expect(page.getByLabel('Image')).toBeFocused();
			await shot(page, 'copy-restore-cluster-errors', theme, true);
			await fillCluster(page);
			await expect(page.getByLabel('Image')).not.toHaveAttribute('aria-invalid', 'true');
			await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
			await shot(page, 'copy-restore-cluster', theme, true);
			await page.getByRole('button', { name: 'Continue' }).click();

			const review = page.getByRole('region', { name: 'Review' });
			await expect(review).toContainText('galera-restored');
			await expect(review).toContainText('Mock Swarm B');
			await expect(review).toContainText('3 nodes');
			// Everything entered in step 2 is summarised before the start.
			for (const [label, value] of [['Root password secret', 'restored-root'], ['CPU limit (CPUs)', '1'], ['Memory limit (GiB)', '2'], ['Overlay network', 'restored-net'], ['Image', 'mariadb:11.4']]) {
				await expect(review.locator('dt', { hasText: label }).locator('+ dd')).toHaveText(value);
			}
			const start = page.getByRole('button', { name: 'Start restore' });
			await expect(start).toBeDisabled();
			await page.getByLabel(/I understand: a new, separate cluster/).check();
			await expect(start).toBeEnabled();
			await shot(page, 'copy-restore-review', theme, true);
			await start.click();

			const started = page.getByRole('status').filter({ hasText: 'Restore requested' });
			await expect(started).toContainText('waits for your approval');
			await expect(started).not.toContainText('mock-op');
			await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible();
			await expect(page.getByText('The API does not list the steps')).toHaveCount(0);
			await expect(page.getByText(/restore job reads the copy/)).toBeVisible();
			// The operation card speaks plain language: no raw kind or cluster ID,
			// one status (waiting for approval), and the plan digest is named as such.
			const card = page.getByTestId('copy-restore-operation');
			await expect(card).toContainText('Restore of a copy into a new cluster');
			await expect(card).not.toContainText('dbbackup/restore-cluster');
			await expect(card).toContainText('galera-restored');
			await expect(card).not.toContainText('mock-clu-');
			await expect(card).toContainText('Mock Swarm B');
			await expect(card).not.toContainText('Current step');
			await expect(card.getByText('Pending', { exact: true })).toHaveCount(0);
			// The badge says it waits; the approval box does not repeat it.
			await expect(card).not.toContainText('Approval: Waiting for approval');
			await expect(page.getByText(/approval binds to the plan digest .* not the proposal digest/)).toBeVisible();
			await expect(card.getByText(/^Plan digest/)).not.toContainText('ffffffff');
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

		test('the test restore on /backups points to the new-cluster view for a copy', async ({ page }) => {
			await open(page, '/backups', theme);
			await page.locator('#rs-cluster').selectOption({ index: 1 });
			await page.getByLabel('Copy on a second target (test only)').check();
			const hint = page.getByText(/To build a new cluster from a copy/);
			await expect(hint).toBeVisible();
			await expect(hint.getByRole('link', { name: 'Restore a copy into a new cluster' })).toHaveAttribute('href', '/backups/copy-restore');
		});

		test('changing the target after the check needs a new proposal', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme);
			await pickCopyAndTarget(page, 'galera-restored');
			await expect(page.getByRole('region', { name: 'Restore proposal' })).toBeVisible();
			await page.getByLabel('Name of the new cluster').fill('galera-other');
			await expect(page.getByText('The target changed after the check')).toBeVisible();
			await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
			await expect(page.getByRole('button', { name: 'Check proposal' })).toBeEnabled();
			await shot(page, 'copy-restore-target-changed', theme);
		});

		test('a proposal that no longer matches at the start asks for a new check', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme, 'en', { 'POST /api/v1/backup-copies/mock-copy-1/restore': { status: 409, body: { error: 'conflict' } } });
			await toReview(page);
			await page.getByRole('button', { name: 'Start restore' }).click();
			await expect(page.getByText('The proposal no longer matches the copy or the target.')).toBeVisible();
			await expect(page.getByRole('button', { name: 'Check again' })).toBeEnabled();
			// Starting again would fail the same way: the only way on is the new check.
			await expect(page.getByRole('button', { name: 'Start restore' })).toBeDisabled();
			await shot(page, 'copy-restore-stale-start', theme, true);
			await page.getByRole('button', { name: 'Check again' }).click();
			await expect(page.getByRole('button', { name: 'Check proposal' })).toBeVisible();
			await expect(page.getByRole('region', { name: 'Restore proposal' })).toHaveCount(0);
		});

		test('an existing name is refused by the proposal and marks the name field', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme);
			await pickCopyAndTarget(page, 'mock-galera');
			const nameField = page.getByLabel('Name of the new cluster');
			await expect(nameField).toHaveAttribute('aria-invalid', 'true');
			await expect(nameField).toBeFocused();
			await expect(page.locator('#cr-name-hint')).toHaveText('A cluster named “mock-galera” already exists in this Swarm. Choose another name, then check the proposal again.');
			await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
			// Typing a new name clears the mark; the check is offered again.
			await nameField.fill('mock-galera-2');
			await expect(nameField).not.toHaveAttribute('aria-invalid', 'true');
			await nameField.fill('mock-galera');
			await page.getByRole('button', { name: 'Check proposal' }).click();
			await expect(nameField).toHaveAttribute('aria-invalid', 'true');
			await expect(page.getByRole('button', { name: 'Check proposal' })).toBeEnabled();
			await shot(page, 'copy-restore-name-taken', theme);
		});

		test('without a verified copy the view explains where copies come from', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme, 'en', { 'GET /api/v1/backup-copies': { status: 200, body: { items: [] } } });
			await expect(page.getByText('There is no verified backup copy yet.')).toBeVisible();
			await expect(page.getByRole('link', { name: 'Go to Backups' })).toHaveAttribute('href', '/backups');
			await expect(page.getByRole('button', { name: 'Check proposal' })).toHaveCount(0);
			await shot(page, 'copy-restore-empty', theme);
		});

		test('while the copies load the view says so', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme, 'en', { 'GET /api/v1/backup-copies': { hold: true } });
			// The view itself is up (title, signed-in user); only the copies are still loading.
			await expect(page.getByRole('heading', { level: 1 })).toHaveText('Restore a copy into a new cluster');
			await expect(page.getByText(/Signed in as/)).toBeVisible();
			await expect(page.getByText('Loading…')).toBeVisible();
			await expect(page.getByRole('button', { name: 'Check proposal' })).toHaveCount(0);
			await shot(page, 'copy-restore-loading', theme, false, true);
		});

		test('while the copy is checked the button says what happens', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme, 'en', { 'POST /api/v1/backup-copies/mock-copy-1/restore-proposal': { hold: true } });
			await pickCopyAndTarget(page, 'galera-restored');
			await expect(page.getByRole('button', { name: 'Checking the copy…' })).toBeDisabled();
			await shot(page, 'copy-restore-checking', theme, false, true);
		});

		test('when the copies cannot be loaded the view says so and offers a retry', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme, 'en', { 'GET /api/v1/backup-copies': { status: 500, body: { error: 'internal' } } });
			await expect(page.getByRole('button', { name: 'Retry' }).first()).toBeVisible();
			await expect(page.getByRole('button', { name: 'Check proposal' })).toHaveCount(0);
			await shot(page, 'copy-restore-load-error', theme);
		});

		test('without restore permission the proposal names the missing permissions', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme, 'en', { 'POST /api/v1/backup-copies/mock-copy-1/restore-proposal': { status: 403, body: { error: 'forbidden' } } });
			await pickCopyAndTarget(page, 'galera-restored');
			const msg = page.getByRole('alert').filter({ hasText: 'missing a permission' });
			await expect(msg).toContainText('“restore” on the backups of Mock Galera');
			await expect(msg).toContainText('“create” for clusters in Mock Swarm B');
			await expect(msg).toContainText('Administrator role');
			await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
			await expect(page.getByRole('button', { name: 'Check proposal' })).toBeEnabled();
			await shot(page, 'copy-restore-forbidden', theme);
		});

		test('a missing secret for the copy target is explained with a way to add it', async ({ page }) => {
			await open(page, '/backups/copy-restore', theme, 'en', { 'POST /api/v1/backup-copies/mock-copy-1/restore': { status: 409, body: { error: 'settings_incomplete' } } });
			await toReview(page);
			await page.getByRole('button', { name: 'Start restore' }).click();
			const msg = page.getByRole('alert').filter({ hasText: 'cannot read the copy target' });
			await expect(msg).toContainText('“mock-dr”');
			await expect(msg).not.toContainText('backup.targetSecrets');
			const how = page.getByRole('link', { name: 'How to add the access for a copy target' });
			await expect(how).toHaveAttribute('href', 'https://magicalwig34653.github.io/db-cluster-manager/guides/en/12-configuration-reference.html#managersettings');
			// The fix is a setting, not a new proposal.
			await expect(page.getByRole('button', { name: 'Check again' })).toHaveCount(0);
			await expect(page.getByRole('button', { name: 'Start restore' })).toBeEnabled();
			await shot(page, 'copy-restore-no-secret', theme, true);
		});

		test('German texts and a 390 px wide screen in every step', async ({ page }) => {
			await page.setViewportSize({ width: 390, height: 900 });
			await open(page, '/backups', theme, 'de');
			await expect(page.getByText('Wird geladen …')).toHaveCount(0);
			const entry = page.getByRole('link', { name: 'Kopie in einen neuen Cluster wiederherstellen' });
			await expect(entry).toBeInViewport();
			await noOverflow(page);
			// The header action wraps below the title instead of squeezing or covering it.
			const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
			const button = (await entry.boundingBox())!;
			expect(title.width).toBeGreaterThan(250);
			expect(button.y).toBeGreaterThanOrEqual(title.y + title.height);
			await shot(page, 'copy-restore-de-390-entry', theme);
			await entry.click();
			await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kopie in einen neuen Cluster wiederherstellen');
			await page.getByLabel('Backup-Kopie').selectOption('mock-copy-1');
			await page.getByLabel('Ziel-Swarm').selectOption('mock-swarm-b');
			await page.getByLabel('Name des neuen Clusters').fill('galera-restored');
			await page.getByRole('button', { name: 'Vorschlag prüfen' }).click();
			await expect(page.getByRole('region', { name: 'Wiederherstellungsvorschlag' })).toContainText('mock-backup-1');
			await expect(page.getByLabel('Backup-Kopie').locator('option').nth(1)).toHaveText(/^Mock Galera auf mock-dr, \d{2}\.\d{2}\.\d{2}, \d{2}:\d{2}$/);
			await expect(page.getByRole('region', { name: 'Wiederherstellungsvorschlag' })).not.toContainText(/UTC|\d{4}-\d{2}-\d{2}/);
			await noOverflow(page);
			await shot(page, 'copy-restore-de-390-proposal', theme, true);
			await page.getByRole('button', { name: 'Weiter' }).click();
			await page.getByLabel('Image').fill('mariadb:11.4');
			await page.getByLabel('Overlay-Netzwerk').fill('restored-net');
			await page.getByLabel('Root-Passwort-Secret').fill('restored-root');
			await page.getByLabel('CPU-Limit (CPUs)').fill('1');
			await page.getByLabel('Speicher-Limit (GiB)').fill('2');
			await noOverflow(page);
			await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
			await shot(page, 'copy-restore-de-390-cluster', theme, true);
			await page.getByRole('button', { name: 'Weiter' }).click();
			const reviewDe = page.getByRole('region', { name: 'Prüfen' });
			await expect(reviewDe).toContainText('3 Knoten');
			await expect(reviewDe.locator('dt', { hasText: 'Root-Passwort-Secret' }).locator('+ dd')).toHaveText('restored-root');
			await expect(reviewDe.locator('dt', { hasText: 'Speicher-Limit (GiB)' }).locator('+ dd')).toHaveText('2');
			await page.getByLabel(/Mir ist klar/).check();
			await expect(page.getByRole('button', { name: 'Wiederherstellung starten' })).toBeEnabled();
			await noOverflow(page);
			await shot(page, 'copy-restore-de-390-review', theme, true);
			await page.getByRole('button', { name: 'Wiederherstellung starten' }).click();
			const card = page.getByTestId('copy-restore-operation');
			await expect(card).toContainText('Wiederherstellung einer Kopie in einen neuen Cluster');
			await expect(page.getByRole('button', { name: 'Freigeben' })).toBeVisible();
			// One page, one name: the hint and the button both say „Vorgänge“.
			await expect(page.getByText(/auf der Seite „Vorgänge“ frei/)).toBeVisible();
			await expect(page.getByRole('link', { name: 'Vorgänge', exact: true }).last()).toBeVisible();
			await expect(page.locator('main')).not.toContainText(/Operation/);
			await expect(page.locator('main')).not.toContainText(/UTC|\d{4}-\d{2}-\d{2}T/);
			await noOverflow(page);
			await shot(page, 'copy-restore-de-390-started', theme, true);
		});
	});
}

// Pictures: focus on "Start restore" (step 3) and focus on "Approve" (after
// the start), each in both themes, so the caption can name what is focused.
for (const theme of themes) test(`the whole restore can be done with the keyboard (${theme})`, async ({ page }) => {
	await open(page, '/backups/copy-restore', theme);
	const tabTo = async (locator: ReturnType<Page['getByLabel']>) => {
		for (let i = 0; i < 40; i++) {
			if (await locator.evaluate((el) => el === document.activeElement)) return;
			await page.keyboard.press('Tab');
		}
		throw new Error('element not reachable with Tab');
	};
	await tabTo(page.getByLabel('Backup copy'));
	await page.keyboard.type('Mock Galera');
	await expect(page.getByLabel('Backup copy')).toHaveValue('mock-copy-1');
	await page.keyboard.press('Tab');
	await expect(page.getByLabel('Target Swarm')).toBeFocused();
	await page.keyboard.type('Mock Swarm B');
	await expect(page.getByLabel('Target Swarm')).toHaveValue('mock-swarm-b');
	await page.keyboard.press('Tab');
	await expect(page.getByLabel('Name of the new cluster')).toBeFocused();
	await page.keyboard.type('galera-restored');
	await page.keyboard.press('Tab');
	await expect(page.getByRole('button', { name: 'Check proposal' })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('region', { name: 'Restore proposal' })).toBeVisible();
	await tabTo(page.getByRole('button', { name: 'Continue' }));
	await page.keyboard.press('Enter');
	for (const [label, value] of [['Image', 'mariadb:11.4'], ['Overlay network', 'restored-net'], ['Root password secret', 'restored-root'], ['CPU limit (CPUs)', '1'], ['Memory limit (GiB)', '2']]) {
		await tabTo(page.getByLabel(label, { exact: true }));
		await page.keyboard.type(value);
	}
	await tabTo(page.getByRole('button', { name: 'Continue' }));
	await page.keyboard.press('Enter');
	await tabTo(page.getByLabel(/I understand: a new, separate cluster/));
	await page.keyboard.press('Space');
	await expect(page.getByLabel(/I understand: a new, separate cluster/)).toBeChecked();
	await page.keyboard.press('Tab');
	await page.keyboard.press('Tab');
	await expect(page.getByRole('button', { name: 'Start restore' })).toBeFocused();
	await expect(page.locator(':focus-visible')).toHaveCount(1);
	await shot(page, 'copy-restore-keyboard-start', theme, true);
	await page.keyboard.press('Enter');
	await expect(page.getByRole('status').filter({ hasText: 'Restore requested' })).toBeVisible();
	await tabTo(page.getByLabel(/I have reviewed this plan/));
	await page.keyboard.press('Space');
	await page.keyboard.press('Tab');
	await expect(page.getByRole('button', { name: 'Approve' })).toBeFocused();
	await expect(page.locator(':focus-visible')).toHaveCount(1);
	await expect(page.locator(':focus-visible')).toHaveText('Approve');
	await shot(page, 'copy-restore-keyboard-approve', theme, true);
});

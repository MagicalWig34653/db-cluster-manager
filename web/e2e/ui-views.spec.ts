// E2E of the host-backup source edit/restore view, the engine-guard details of
// patch plans and the agent runtime view of hosts. Every scenario runs in both
// themes (screenshots in e2e-results/shots are inspected by the author).
import { expect, test, type Page } from '@playwright/test';

const themes = ['light', 'dark'] as const;

async function open(page: Page, path: string, theme: (typeof themes)[number], locale = 'en') {
	await page.addInitScript(([th, loc]) => { localStorage.setItem('theme', th); localStorage.setItem('locale', loc); }, [theme, locale]);
	await page.goto(path);
	await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
}
const shot = (page: Page, name: string, theme: string) => page.screenshot({ path: `e2e-results/shots/${name}-${theme}.png` });
const calls = (page: Page) => page.evaluate(() => ((globalThis as any).__mockCalls ?? []) as { method: string; path: string; body: any }[]);

for (const theme of themes) {
	test.describe(`host backup sources (${theme})`, () => {
		test('edit a source: validation, secrets are not sent unless typed, row updates', async ({ page }) => {
			await open(page, '/host-backups', theme);
			const row = page.getByRole('row', { name: /mock-worker-1 \/etc/ });
			await row.getByRole('button', { name: 'Edit' }).click();
			const form = page.getByRole('form', { name: 'Edit source mock-worker-1 /etc' });
			await expect(form).toBeVisible();
			await expect(form.getByLabel('Password')).toHaveValue('');

			await form.getByLabel('Schedule (UTC)').selectOption('custom');
			const cron = form.getByRole('textbox', { name: 'Cron expression' });
			await cron.fill('bogus');
			await form.getByRole('button', { name: 'Save' }).click();
			await expect(form.getByRole('alert')).toContainText('schedule');
			await expect(form.getByLabel('Schedule (UTC)')).toHaveAttribute('aria-invalid', 'true');
			expect((await calls(page)).filter((c) => c.method === 'PUT')).toHaveLength(0);

			await form.getByLabel('Name').fill('mock-worker-1 config');
			await form.getByLabel('Paths').fill('/etc\n/opt/app');
			await form.getByLabel('Schedule (UTC)').selectOption('30 2 * * *');
			await shot(page, 'host-backups-edit', theme);
			await form.getByRole('button', { name: 'Save' }).click();

			await expect(page.getByRole('status')).toContainText('Source saved');
			const updated = page.getByRole('row', { name: /mock-worker-1 config/ });
			await expect(updated).toContainText('Every day at 02:30');
			await expect(updated).toContainText('/opt/app');
			const put = (await calls(page)).filter((c) => c.method === 'PUT');
			expect(put).toHaveLength(1);
			expect(put[0].path).toBe('/api/v1/host-sources/src-mock-1');
			expect(put[0].body).toMatchObject({ id: 'src-mock-1', hostId: 'mock-h1', kind: 'managed-host', paths: ['/etc', '/opt/app'], schedule: '30 2 * * *' });
			expect(JSON.stringify(put[0].body)).not.toMatch(/"password"|"credentials"|sshPrivateKey/);
			await shot(page, 'host-backups-list', theme);
		});

		test('a typed password is sent once, write-only', async ({ page }) => {
			await open(page, '/host-backups', theme);
			await page.getByRole('row', { name: /mock-worker-1 \/etc/ }).getByRole('button', { name: 'Edit' }).click();
			const form = page.getByRole('form', { name: /Edit source/ });
			await form.getByLabel('Password').fill('new-repo-secret');
			await form.getByRole('button', { name: 'Save' }).click();
			await expect(page.getByRole('status')).toContainText('Source saved');
			const put = (await calls(page)).filter((c) => c.method === 'PUT')[0];
			expect(put.body.password).toBe('new-repo-secret');
			await expect(page.getByText('new-repo-secret')).toHaveCount(0);
		});

		test('restore plan needs snapshot and a new absolute target, then waits for approval', async ({ page }) => {
			await open(page, '/host-backups', theme);
			const row = page.getByRole('row', { name: /mock-worker-1 \/etc/ });
			await row.getByRole('button', { name: 'Restore' }).click();
			const form = page.getByRole('form', { name: 'Restore source mock-worker-1 /etc' });
			await form.getByLabel('Snapshot ID').fill('1a2b3c4d');
			await form.getByLabel('Target path').fill('relative/dir');
			await form.getByRole('button', { name: 'Plan restore' }).click();
			await expect(form.getByRole('alert')).toContainText('absolute');
			expect((await calls(page)).filter((c) => c.path.endsWith('/restore'))).toHaveLength(0);

			await form.getByLabel('Target path').fill('/srv/restore/etc-1a2b');
			await shot(page, 'host-backups-restore', theme);
			await form.getByRole('button', { name: 'Plan restore' }).click();
			const status = page.getByRole('status').filter({ hasText: 'Restore planned' });
			await expect(status).toContainText('approval');
			await expect(status.getByRole('link', { name: /op-mock-restore/ })).toHaveAttribute('href', '/operations');
			const post = (await calls(page)).filter((c) => c.path.endsWith('/restore'));
			expect(post).toHaveLength(1);
			expect(post[0].body).toEqual({ snapshot: '1a2b3c4d', target: '/srv/restore/etc-1a2b' });
			await shot(page, 'host-backups-restored', theme);
		});

		test('restore is unavailable without an agent runtime and for external sources', async ({ page }) => {
			await open(page, '/host-backups', theme);
			await expect(page.getByRole('row', { name: /mock-worker-2 data/ }).getByRole('button', { name: 'Restore' })).toBeDisabled();
			await expect(page.getByRole('row', { name: /external-nas/ }).getByRole('button', { name: 'Restore' })).toHaveCount(0);
			await expect(page.getByRole('row', { name: /external-nas/ }).getByRole('button', { name: 'Edit' })).toBeEnabled();
		});
	});

	test.describe(`engine guard details (${theme})`, () => {
		test('a blocked engine plan names every failed check; the guard is rechecked at apply', async ({ page }) => {
			await open(page, '/patch', theme);
			const row = page.getByRole('row', { name: /docker-ce/ }).filter({ hasText: 'Proposed' });
			await row.getByRole('button', { name: 'Guard details' }).click();
			const region = page.getByRole('region', { name: 'Engine guard' });
			await expect(region).toContainText('Blocked');
			await expect(region).toContainText('27.0.1');
			await expect(region).toContainText('Restarting the Docker daemon');
			await expect(region.getByRole('listitem')).toHaveCount(6);
			await expect(region.getByRole('listitem').filter({ hasText: 'Running tasks' })).toContainText('Failed');
			await expect(region.getByRole('listitem').filter({ hasText: 'Running tasks' })).toContainText('3 tasks');
			await expect(region.getByRole('listitem').filter({ hasText: 'Docker info' })).toContainText('Passed');
			await expect(region).toContainText('shop-db_n1.1');
			await expect(region).toContainText('rechecks it when the plan is applied');
			await expect(row.getByRole('button', { name: 'Approve' })).toBeEnabled();
			await shot(page, 'engine-guard-blocked', theme);
		});

		test('a finished engine plan shows the version change', async ({ page }) => {
			await open(page, '/patch', theme);
			const row = page.getByRole('row', { name: /docker-ce/ }).filter({ hasText: 'Succeeded' });
			await row.getByRole('button', { name: 'Guard details' }).click();
			const region = page.getByRole('region', { name: 'Engine guard' });
			await expect(region).toContainText('Allowed');
			await expect(region).toContainText('27.0.1 → 27.3.1');
			await shot(page, 'engine-guard-allowed', theme);
		});
	});

	test.describe(`agent runtimes (${theme})`, () => {
		test('slots show identity, certificate expiry and capabilities; one slot can be revoked', async ({ page }) => {
			await open(page, '/hosts', theme);
			const row = page.getByRole('row', { name: /mock-host-1/ });
			await row.getByRole('button', { name: 'Runtimes' }).click();
			const panel = page.getByRole('region', { name: 'Agent runtimes of mock-host-1' });
			const native = panel.getByRole('row', { name: /Native agent/ });
			await expect(native).toContainText('Certificate recorded');
			await expect(native).toContainText('patch, restic');
			await expect(native).toContainText('Expires');
			await expect(panel.getByRole('row', { name: /Container agent/ })).toContainText('docker-objects');
			await shot(page, 'runtimes', theme);

			await native.getByRole('button', { name: 'Revoke certificate' }).click();
			await expect(panel.getByRole('alert')).toContainText('enroll again');
			await panel.getByRole('button', { name: 'Yes, revoke' }).click();
			await expect(panel.getByRole('row', { name: /Native agent/ })).toContainText('No certificate');
			await expect(panel.getByRole('row', { name: /Container agent/ })).toContainText('Certificate recorded');
			const post = (await calls(page)).filter((c) => c.path.endsWith('/revoke'));
			expect(post.map((c) => c.path)).toEqual(['/api/v1/hosts/mock-host-1/agents/native/revoke']);
			await shot(page, 'runtimes-revoked', theme);
		});

		test('a host without agent slots says so', async ({ page }) => {
			await open(page, '/hosts', theme);
			await page.getByRole('row', { name: /mock-host-3/ }).getByRole('button', { name: 'Runtimes' }).click();
			await expect(page.getByRole('region', { name: 'Agent runtimes of mock-host-3' })).toContainText('No agent runtime reported');
		});
	});
}

test('German texts of the three views', async ({ page }) => {
	await open(page, '/host-backups', 'light', 'de');
	await page.getByRole('row', { name: /mock-worker-1 \/etc/ }).getByRole('button', { name: 'Bearbeiten' }).click();
	await expect(page.getByRole('form', { name: /Quelle bearbeiten/ })).toBeVisible();
	await page.getByRole('row', { name: /mock-worker-1 \/etc/ }).getByRole('button', { name: 'Wiederherstellen' }).click();
	await expect(page.getByRole('form', { name: /Quelle wiederherstellen/ })).toBeVisible();
	await page.goto('/hosts');
	await page.getByRole('row', { name: /mock-host-1/ }).getByRole('button', { name: 'Laufzeiten' }).click();
	await expect(page.getByRole('region', { name: /Agent-Laufzeiten von mock-host-1/ })).toContainText('Nativer Agent');
	await page.goto('/patch');
	await page.getByRole('row', { name: /docker-ce/ }).filter({ hasText: 'Vorgeschlagen' }).getByRole('button', { name: 'Guard-Details' }).click();
	await expect(page.getByRole('region', { name: 'Engine-Guard' })).toContainText('Blockiert');
});

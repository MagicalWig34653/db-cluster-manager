// Situations in which a person got stuck or lost a setting: a failed operation
// without a way to end it, a recovery request that could not be repeated, and a
// backup schedule edited before the stored one was known.
import { expect, test, type Page } from '@playwright/test';

const override = (page: Page, overrides: Record<string, unknown>) =>
	page.addInitScript((o) => {
		(globalThis as any).__mockOverrides = { ...JSON.parse(o) };
	}, JSON.stringify(overrides));

test('a failed operation can be aborted', async ({ page }) => {
	const operation = { id: 'op-failed', kind: 'inspection-restore', state: 'failed', startedAt: '2026-12-30T10:00:00Z', endedAt: '2026-12-30T10:05:00Z' };
	await override(page, { 'GET /api/v1/operations': { status: 200, body: { items: [operation] } } });
	await page.goto('/operations');
	await page.getByRole('button', { name: 'Abort operation' }).click();
	const answer = page.getByRole('button', { name: 'Yes, abort operation' });
	await expect(answer).toBeVisible();
	await answer.click();
	await expect(answer).toBeHidden();
});

test('a refused recovery request can be repeated', async ({ page }) => {
	const diagnosis = {
		candidate: 'n2', requires_approval: true, reasons: ['n2 has the highest position'],
		positions: [{ slot: 'n1', source: 'grastate', seqno: 10 }, { slot: 'n2', source: 'grastate', seqno: 12 }]
	};
	await page.goto('/clusters');
	const href = await page.locator('main a[href^="/clusters/"]:not([href$="/new"])').first().getAttribute('href');
	const id = (href ?? '').split('/').pop();
	await override(page, {
		[`GET /api/v1/clusters/${id}/outage-diagnosis`]: { status: 200, body: diagnosis },
		[`POST /api/v1/clusters/${id}/outage-recovery`]: { status: 409, body: { error: 'busy' } }
	});
	await page.goto(`/clusters/${id}`);
	await page.getByRole('button', { name: 'Run diagnosis' }).click();
	const request = page.getByRole('button', { name: 'Plan recovery with n2' });
	await request.click();
	await expect(page.locator('main [role="alert"]').first()).toBeVisible();
	await expect(request).toBeEnabled();
});

for (const [name, answer] of [['is loading', { hold: true }], ['could not be loaded', { status: 503, body: { error: 'not_leader' } }]] as const) {
	test(`the backup schedule cannot be edited while it ${name}`, async ({ page }) => {
		await override(page, { 'GET /api/v1/backups': answer });
		await page.goto('/backups');
		await expect(page.getByRole('button', { name: 'Edit schedule' }).first()).toBeDisabled();
	});
}

test('a loaded backup schedule can be edited', async ({ page }) => {
	await page.goto('/backups');
	await expect(page.getByRole('button', { name: 'Edit schedule' }).first()).toBeEnabled();
});

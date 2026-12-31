// What a person reads after a node or a whole cluster failed: the manager
// writes these sentences in English (internal/manager), the German UI does not
// show them that way. The sentences are sample data laid over the mock backend.
import { expect, test } from '@playwright/test';

const messages = [
	'cluster orders has no Primary component (full outage); run the outage diagnosis, recovery needs an approved plan',
	'node n2 of cluster orders became unhealthy: cluster status non-Primary',
	'node n1 of cluster orders became unknown: no answer from agent: context deadline exceeded',
	'node n2 of cluster orders is healthy again',
	'cluster orders has a Primary component again',
	'Host backup failed'
];
const items = messages.map((message, i) => ({
	id: `sample-${i}`, time: new Date(Date.now() - (i + 1) * 4 * 60_000).toISOString(), cluster: 'orders',
	severity: i < 2 ? 'critical' : i === 3 || i === 4 ? 'info' : 'warning', message, read: false, acknowledged: false
}));

for (const theme of ['light', 'dark']) {
	for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 900 }]] as const) {
		for (const view of ['events', 'notifications']) {
			test(`outages read in German on ${view} (${size}, ${theme})`, async ({ page }) => {
				await page.setViewportSize(viewport);
				await page.addInitScript(([th, path, body]) => {
					localStorage.setItem('theme', th);
					localStorage.setItem('locale', 'de');
					(globalThis as any).__mockOverrides = { [`GET /api/v1/${path}`]: { status: 200, body: JSON.parse(body) } };
				}, [theme, view, JSON.stringify({ items })]);
				await page.goto(`/${view}`);
				const main = page.locator('main');
				await expect(main).toContainText('Cluster orders ist komplett ausgefallen');
				await expect(main).toContainText('Knoten n2 des Clusters orders ist ausgefallen. Der Knoten gehört nicht zur Mehrheit des Clusters.');
				await expect(main).not.toContainText(/became|Primary component|full outage|Host backup failed/);
				await page.screenshot({ path: `e2e-results/shots/outage-${view}-${size}-${theme}.png`, fullPage: true });
			});
		}
	}
}

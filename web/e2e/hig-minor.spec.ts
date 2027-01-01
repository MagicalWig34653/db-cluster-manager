// The medium and minor HIG findings of the audit (M3 to M12, N1, N2), checked
// in a real browser against the mock backend. Screenshots land in
// e2e-results/shots/hig-minor. M1 and M2 wait for a design approval.
import { expect, test, type Page } from '@playwright/test';

const sizes = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 900 } };
type Size = keyof typeof sizes;
type Override = { status: number; body: unknown; hold?: boolean };

async function open(page: Page, path: string, size: Size = 'desktop', overrides: Record<string, Override> = {}, theme = 'light') {
	await page.setViewportSize(sizes[size]);
	await page.addInitScript(([th, o]) => {
		localStorage.setItem('theme', th as string);
		localStorage.setItem('locale', 'de');
		(globalThis as any).__mockOverrides = o;
	}, [theme, overrides] as const);
	await page.goto(path);
	await page.waitForLoadState('networkidle');
}

const main = (page: Page) => page.locator('main');
const get = (path: string, body: unknown = { items: [] }, status = 200): Record<string, Override> => ({ [`GET /api/v1${path}`]: { status, body } });
const failed = { error: 'internal' };

const routes = [
	'/', '/kubernetes', '/bootstrap', '/provision', '/swarms', '/clusters', '/clusters/new', '/clusters/mock-galera', '/hosts', '/hosts/mock-host-1', '/patch', '/engine-updates',
	'/databases', '/services', '/image-updates', '/images', '/image-composer', '/vulnerabilities', '/vulnerabilities/f-traefik',
	'/vulnerabilities/settings', '/vulnerabilities/audit', '/registries', '/backups', '/backups/copy-restore', '/host-backups', '/dashboards', '/operations',
	'/events', '/notifications', '/notifications/settings', '/settings', '/settings/replicas', '/settings/modules'
];

async function visit(page: Page, route: string) {
	await page.goto(route);
	await expect(page.locator('#page-title')).toBeVisible();
	await page.waitForLoadState('networkidle');
	await page.waitForTimeout(150);
}

test('M3 loading shows a placeholder shaped like content', async ({ page }) => {
	await open(page, '/clusters', 'desktop', { 'GET /api/v1/clusters': { status: 200, body: {}, hold: true } });
	await expect(main(page).locator('[data-slot="skeleton"]').first()).toBeVisible();
	await expect(main(page).getByRole('status')).toContainText('Wird geladen');
	await expect(main(page).getByText('Wird geladen')).toHaveClass(/sr-only/);
});

test.describe('M4 empty views name the next step', () => {
	const cases: [string, string, string, string][] = [
		['/', '/swarms', '/swarms', 'Swarm verbinden'],
		['/hosts', '/hosts', '/swarms', 'Zu den Swarms'],
		['/clusters', '/clusters', '/clusters/new', 'Cluster anlegen'],
		['/databases', '/clusters', '/clusters/new', 'Cluster anlegen'],
		['/events', '/events', '/clusters', 'Zu den Clustern'],
		['/operations', '/operations', '/clusters', 'Zu den Clustern'],
		['/backups', '/clusters', '/clusters/new', 'Cluster anlegen'],
		['/image-updates', '/image-updates/services', '/services', 'Zu den Diensten']
	];
	for (const [route, api, href, label] of cases) {
		test(route, async ({ page }) => {
			// The image update lists are bare arrays, the other ones wrap them in items.
			await open(page, route, 'desktop', get(api, api.startsWith('/image-updates') ? [] : { items: [] }));
			const link = main(page).getByRole('link', { name: label }).first();
			await expect(link).toBeVisible();
			await expect(link).toHaveAttribute('href', href);
		});
	}
	test('host backups, image update plans and registries explain what to do', async ({ page }) => {
		await open(page, '/host-backups', 'desktop', get('/host-sources'));
		await expect(main(page)).toContainText('außerhalb dieser Oberfläche');
		await open(page, '/image-updates', 'desktop', get('/image-updates/plans', []));
		await expect(main(page)).toContainText('Prüfe oben einen Dienst');
		await open(page, '/registries', 'desktop', get('/registries', []));
		await expect(main(page)).toContainText('im Formular darunter');
	});
	test('backups offers no restore without a cluster', async ({ page }) => {
		await open(page, '/backups', 'desktop', get('/clusters'));
		await expect(page.locator('#rs-cluster')).toHaveCount(0);
	});
});

test.describe('M6 errors say what to do', () => {
	test('once per page, with a way forward', async ({ page }) => {
		await open(page, '/backups', 'desktop', { ...get('/clusters', failed, 500), ...get('/backups', failed, 500), ...get('/hosts', failed, 500) });
		const alert = main(page).getByRole('alert');
		await expect(alert).toHaveCount(1);
		await expect(alert).toContainText('Bleibt der Fehler');
		await expect(alert.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
	});
});

test('M7 targets on the phone are at least 28 px', async ({ page }) => {
	test.setTimeout(240_000);
	const problems: string[] = [];
	await open(page, '/', 'phone');
	for (const route of routes) {
		await visit(page, route);
		const small = await page.evaluate(() => {
			const out: string[] = [];
			for (const el of document.querySelectorAll<HTMLElement>('a, summary, input[type=checkbox], input[type=radio]')) {
				// Links inside running text are read, not aimed at (HIG exempts them).
				if (el.matches('a') && el.closest('p') && el.closest('p')!.textContent!.trim() !== el.textContent!.trim()) continue;
				if (el.closest('.sr-only') || el.classList.contains('sr-only')) continue;
				const target = el.matches('input') ? (el.closest('label') ?? document.querySelector(`label[for="${el.id}"]`) ?? el) : el;
				const r = target.getBoundingClientRect();
				if (r.width === 0 || r.height >= 28) continue;
				if (el.matches('a') && r.height <= 1) continue;
				out.push(`${el.tagName} "${(target.textContent ?? '').trim().slice(0, 40)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
			}
			return [...new Set(out)];
		});
		problems.push(...small.map((s) => `${route}: ${s}`));
	}
	expect(problems).toEqual([]);
});

test('M8 no view has two equally prominent buttons', async ({ page }) => {
	test.setTimeout(240_000);
	const problems: string[] = [];
	await open(page, '/', 'desktop');
	for (const route of routes) {
		await visit(page, route);
		const names = await main(page).locator('[data-slot="button"][class*="bg-primary "]:not([aria-pressed]):visible').allInnerTexts();
		if (names.length > 1) problems.push(`${route}: ${names.join(' | ')}`);
	}
	expect(problems).toEqual([]);
});

test.describe('M9 choose instead of typing', () => {
	test('backup schedule and time zone', async ({ page }) => {
		await open(page, '/backups');
		await page.getByRole('button', { name: 'Zeitplan bearbeiten' }).first().click();
		const form = main(page).locator('form').filter({ has: page.locator('[id^="bp-sched-"]') });
		const schedule = form.locator('select[id^="bp-sched-"]');
		await expect(schedule.locator('option', { hasText: 'Jeden Tag um 02:00' })).toHaveCount(1);
		await schedule.selectOption('custom');
		await expect(form.locator('input[id$="-custom"]')).toBeVisible();
		await schedule.selectOption('0 2 * * *');
		await expect(form.locator('input[id$="-custom"]')).toHaveCount(0);
		await expect(form.locator('select[id^="bp-tz-"] option', { hasText: 'Europe/Berlin' })).toHaveCount(1);
		await page.screenshot({ path: 'e2e-results/shots/hig-minor/m9-backup-policy.png', fullPage: true });
	});
	test('host backup schedule', async ({ page }) => {
		await open(page, '/host-backups');
		await main(page).getByRole('button', { name: 'Bearbeiten' }).first().click();
		await expect(main(page).locator('select[id$="-sched"]')).toBeVisible();
		await expect(main(page).getByRole('table')).not.toContainText(/\d+ \d+ \* \* \*/);
	});
});

test('M10 explanations are short, the rest is behind "Mehr dazu"', async ({ page }) => {
	const problems: string[] = [];
	await open(page, '/', 'phone');
	for (const route of ['/hosts', '/bootstrap', '/image-composer', '/vulnerabilities', '/vulnerabilities/settings', '/settings/modules']) {
		await visit(page, route);
		const long = await main(page).locator('p:visible, [data-slot="card-description"]:visible, [data-slot="alert"]:visible').evaluateAll((els) =>
			els.filter((e) => !e.closest('details')).map((e) => { const c = e.cloneNode(true) as Element; c.querySelectorAll('details').forEach((d) => d.remove()); return c.textContent!.trim(); }).filter((t) => t.length > 200)
		);
		problems.push(...long.map((s) => `${route}: ${s.length} ${s.slice(0, 50)}`));
	}
	expect(problems).toEqual([]);
});

test('M11 the plan digest stays inside its card on the phone', async ({ page }) => {
	await open(page, '/vulnerabilities/f-traefik', 'phone');
	await page.getByRole('button', { name: /^Behebung vorschlagen/ }).first().click();
	const digest = main(page).locator('p', { hasText: /sha256:[0-9a-f]{64}/ }).first();
	await expect(digest).toBeVisible();
	expect(await digest.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
	await expect(main(page)).toContainText('Image aktualisieren');
	await expect(main(page)).not.toContainText(/The manager did not build|The finding closes/);
	await digest.scrollIntoViewIfNeeded();
	await page.screenshot({ path: 'e2e-results/shots/hig-minor/m11-plan.png' });
});

test('M12 service health looks like every other state', async ({ page }) => {
	await open(page, '/services');
	const row = page.getByRole('row', { name: /shop-db-files/ });
	await expect(row.locator('[data-slot="status"] svg')).toBeVisible();
	await expect(row.locator('[data-slot="badge"]')).toHaveCount(0);
});

test('M5 drift findings are German', async ({ page }) => {
	await open(page, '/clusters/mock-galera');
	await expect(main(page)).toContainText('Für diesen Knoten läuft keine Aufgabe.');
	await expect(main(page)).not.toContainText(/no running task|no longer pinned|not marked as belonging/);
});

test('N1 chart labels are at least 11 px on the phone', async ({ page }) => {
	await open(page, '/dashboards', 'phone');
	await main(page).getByRole('listitem').getByRole('button').first().click();
	const text = main(page).locator('svg[role="img"] text').first();
	await expect(text).toBeVisible();
	const size = await text.evaluate((e) => parseFloat(getComputedStyle(e).fontSize) * (e as SVGTextElement).getScreenCTM()!.a);
	expect(size).toBeGreaterThanOrEqual(11);
	const cut = await main(page).locator('svg[role="img"]').first().evaluate((svg) => {
		const box = svg.getBoundingClientRect();
		return Array.from(svg.querySelectorAll('text')).map((t) => t.getBoundingClientRect()).filter((r) => r.left < box.left - 0.5 || r.right > box.right + 0.5).length;
	});
	expect(cut).toBe(0);
});

test('N2 the finding keeps its heading while loading and on errors', async ({ page }) => {
	await open(page, '/vulnerabilities/f-traefik', 'desktop', get('/vulns/findings/f-traefik', failed, 500));
	await expect(page.locator('#page-title')).toBeVisible();
});

test('M9 labels and texts carry no technical shorthand', async ({ page }) => {
	await open(page, '/backups');
	await expect(main(page)).toContainText('02:00 (Europe/Berlin)');
	await page.getByRole('button', { name: 'Zeitplan bearbeiten' }).first().click();
	await expect(main(page)).not.toContainText(/IANA|Cron, fünf Felder/);
	await open(page, '/vulnerabilities/f-traefik');
	await page.getByRole('button', { name: /^Behebung vorschlagen/ }).first().click();
	await expect(main(page).getByRole('region', { name: 'Prüfprotokoll' })).toContainText('Deterministische Regeln');
});

test.describe('pictures for review', () => {
	for (const theme of ['light', 'dark']) {
		for (const size of ['phone', 'desktop'] as const) {
			const shot = (page: Page, name: string) => page.screenshot({ path: `e2e-results/shots/hig-minor/review/${name}-${size}-${theme}.png` });
			test(`${size} ${theme}`, async ({ browser }) => {
				test.setTimeout(120_000);
				const views: [string, string, Record<string, Override>][] = [
					['loading', '/clusters', { 'GET /api/v1/clusters': { status: 200, body: {}, hold: true } }],
					['empty', '/hosts', get('/hosts')],
					['error', '/backups', { ...get('/clusters', failed, 500), ...get('/backups', failed, 500) }],
					['services', '/services', {}],
					['backups', '/backups', {}],
					['hosts', '/hosts', {}],
					['cluster', '/clusters/mock-galera', {}],
					['dashboards', '/dashboards', {}],
					['patch', '/patch', {}],
					['vulnerabilities', '/vulnerabilities', {}],
					['composer', '/image-composer', {}]
				];
				for (const [name, path, overrides] of views) {
					const page = await browser.newPage({ baseURL: 'http://127.0.0.1:4179' });
					await open(page, path, size, overrides, theme);
					if (name === 'cluster') await main(page).getByRole('heading', { name: /Abweich|Swarm-Abgleich/ }).first().scrollIntoViewIfNeeded().catch(() => {});
					if (name === 'dashboards') {
						await main(page).getByRole('button', { name: /Mock/ }).first().click();
						await main(page).getByRole('img').first().scrollIntoViewIfNeeded();
					}
					if (name === 'hosts') await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
					if (name !== 'loading') await expect(page.getByText('Wird geladen …')).toHaveCount(0);
					await shot(page, name);
					await page.close();
				}
			});
		}
	}
});

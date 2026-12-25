// The HIG findings of the audit (blocker B1 and high H-1 to H-6), checked in a
// real browser against the mock backend. Screenshots land in
// e2e-results/shots/hig and are inspected by the author.
import { expect, test, type Locator, type Page } from '@playwright/test';

const themes = ['light', 'dark'] as const;
type Theme = (typeof themes)[number];
const sizes = { phone: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, desktop: { width: 1280, height: 900 } };

async function open(page: Page, path: string, size: keyof typeof sizes, theme: Theme = 'light', locale = 'de') {
	await page.setViewportSize(sizes[size]);
	await page.addInitScript(([th, loc]) => { localStorage.setItem('theme', th); localStorage.setItem('locale', loc); }, [theme, locale]);
	await page.goto(path);
	await expect(page.locator('#page-title')).toBeVisible();
	await page.waitForLoadState('networkidle');
}
const shot = (page: Page, name: string) => page.screenshot({ path: `e2e-results/shots/hig/${name}.png` });

/** The element is completely inside the window and nothing clips it sideways. */
async function expectWhole(el: Locator) {
	await el.scrollIntoViewIfNeeded();
	await expect(el).toBeVisible();
	const clipped = await el.evaluate((node) => {
		const r = node.getBoundingClientRect();
		if (r.left < -0.5 || r.right > document.documentElement.clientWidth + 0.5) return `outside the window: ${r.left}..${r.right}`;
		if (node.scrollWidth > node.clientWidth + 1 && node.clientWidth > 0) return `own content cut: ${node.scrollWidth} > ${node.clientWidth}`;
		for (let p = node.parentElement; p; p = p.parentElement) {
			if (getComputedStyle(p).overflowX === 'visible') continue;
			const b = p.getBoundingClientRect();
			if (r.left < b.left - 0.5 || r.right > b.right + 0.5) return `clipped by ${p.tagName}.${p.className}`;
		}
		return '';
	});
	expect(clipped).toBe('');
}

/** No table scrolls sideways and nothing in any table sticks out of it. */
async function cutTables(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const out: string[] = [];
		for (const box of document.querySelectorAll<HTMLElement>('[data-slot="table-container"]')) {
			const name = box.querySelector('th')?.textContent?.trim() ?? '?';
			if (box.scrollWidth > box.clientWidth + 1) out.push(`table "${name}" scrolls: ${box.scrollWidth} > ${box.clientWidth}`);
			const right = Math.min(box.getBoundingClientRect().right, document.documentElement.clientWidth);
			for (const el of box.querySelectorAll<HTMLElement>('td, td button, td a, td input, td select')) {
				const r = el.getBoundingClientRect();
				if (r.width > 0 && r.right > right + 1) out.push(`table "${name}": ${el.tagName} "${el.textContent?.trim().slice(0, 30)}" cut off`);
			}
		}
		return out.slice(0, 5);
	});
}

const routes = [
	'/', '/kubernetes', '/bootstrap', '/provision', '/swarms', '/clusters', '/clusters/mock-galera', '/hosts', '/patch', '/engine-updates',
	'/databases', '/services', '/image-updates', '/images', '/image-composer', '/vulnerabilities', '/vulnerabilities/f-traefik',
	'/vulnerabilities/settings', '/vulnerabilities/audit', '/registries', '/backups', '/host-backups', '/dashboards', '/operations',
	'/events', '/notifications', '/settings/replicas'
];

test.describe('H-1 tables are never cut off', () => {
	for (const size of ['phone', 'tablet', 'desktop'] as const) {
		test(size, async ({ page }) => {
			test.setTimeout(240_000);
			const problems: string[] = [];
			await open(page, '/', size);
			for (const route of routes) {
				await page.goto(route);
				await expect(page.locator('#page-title')).toBeVisible();
				await page.waitForLoadState('networkidle');
				await page.waitForTimeout(150);
				for (const p of await cutTables(page)) problems.push(`${route}: ${p}`);
				const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
				if (wide > 1) problems.push(`${route}: page scrolls sideways by ${wide}px`);
				const name = route === '/' ? 'overview' : route.slice(1).replaceAll('/', '-');
				await page.screenshot({ path: `e2e-results/shots/hig/all/${size}-${name}.png`, fullPage: true });
			}
			expect(problems).toEqual([]);
		});
	}
});

test.describe('B1 revoke confirmation shows name, whole warning and both buttons', () => {
	for (const theme of themes) {
		for (const size of ['phone', 'desktop'] as const) {
			test(`hosts ${size} ${theme}`, async ({ page }) => {
				await open(page, '/hosts', size, theme);
				const row = page.getByRole('row', { name: /mock-host-1/ }).first();
				await row.getByRole('button', { name: 'Widerrufen', exact: true }).click();
				// The confirmation is a row of its own below the host.
				const confirm = page.getByRole('row').filter({ hasText: /widerrufen\?/ });
				await expectWhole(confirm.getByText(/Agent von mock-host-1 widerrufen/));
				await expectWhole(confirm.getByRole('button', { name: 'Ja, widerrufen' }));
				await expectWhole(confirm.getByRole('button', { name: 'Abbrechen' }));
				// Asking must not re-lay out the table under the pointer.
				if (size === 'desktop') await expect(page.locator('[data-slot="table-container"]').first()).not.toHaveAttribute('data-stacked', '');
				await expectWhole(row.getByRole('cell').first());
				await confirm.getByRole('button', { name: 'Ja, widerrufen' }).scrollIntoViewIfNeeded();
				await shot(page, `b1-hosts-${size}-${theme}`);
			});
		}
		test(`replicas phone ${theme}`, async ({ page }) => {
			await open(page, '/settings/replicas', 'phone', theme);
			const row = page.getByRole('table').getByRole('row').nth(1);
			const id = (await row.getByRole('cell').first().innerText()).split(/\s/)[0];
			await row.getByRole('button', { name: /widerrufen/i }).click();
			const confirm = page.getByRole('row').filter({ hasText: /widerrufen\?/ });
			await expectWhole(confirm.getByText(/widerrufen\?/));
			await expectWhole(confirm.getByRole('button', { name: /^Ja,/ }));
			await expectWhole(confirm.getByRole('button', { name: 'Abbrechen' }));
			await expect(row.getByRole('cell').first()).toContainText(id);
			await confirm.getByRole('button', { name: /^Ja,/ }).scrollIntoViewIfNeeded();
			await shot(page, `b1-replicas-phone-${theme}`);
		});
	}
});

const internal = /mock-(backup|inspection|replace|failover|deploy)|\b(galera|cluster|dbbackup|patch|service|restic|imageupdate)\/[a-z-]+|\b(gate-synced|wait-synced|restart-node|verify-donor|create-service|update-service)\b/;

test.describe('H-2 operations and steps are named in everyday words', () => {
	for (const locale of ['de', 'en']) {
		test(`operations list and approval (${locale})`, async ({ page }) => {
			await open(page, '/operations', 'desktop', 'light', locale);
			await expect(page.locator('main')).not.toContainText(internal);
			await expect(page.locator('main')).not.toContainText(/The API does not list|Die API listet/);
			await shot(page, `h2-operations-${locale}`);
		});
		test(`cluster operation plan steps (${locale})`, async ({ page }) => {
			await open(page, '/clusters/mock-galera', 'desktop', 'light', locale);
			await page.getByRole('button', { name: locale === 'de' ? 'Plan erstellen' : 'Create plan', exact: true }).click();
			const panel = page.locator('main');
			await expect(panel).toContainText(locale === 'de' ? 'Prüfen, dass alle Knoten synchron sind' : 'Check that all nodes are in sync');
			await expect(panel).not.toContainText(internal);
			await shot(page, `h2-plan-${locale}`);
		});
	}
});

test('H-4 abort confirmation has two clearly different buttons', async ({ page }) => {
	await open(page, '/operations', 'phone');
	await page.getByRole('button', { name: 'Vorgang abbrechen' }).first().click();
	const group = page.getByRole('group', { name: 'Vorgang abbrechen' });
	await expect(group.getByRole('button')).toHaveText(['Ja, Vorgang abbrechen', 'Nein, weiter behalten']);
	for (const b of await group.getByRole('button').all()) await expectWhole(b);
	await group.scrollIntoViewIfNeeded();
	await shot(page, 'h4-abort');
});

/** WCAG contrast of the text against all backgrounds painted below it. */
const contrast = (el: Locator) =>
	el.evaluate((node) => {
		const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
		const chain: Element[] = [];
		for (let p: Element | null = node; p; p = p.parentElement) chain.unshift(p);
		const read = () => Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3);
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, 1, 1);
		for (const p of chain) {
			ctx.fillStyle = getComputedStyle(p).backgroundColor;
			ctx.fillRect(0, 0, 1, 1);
		}
		const lum = (c: number[]) => {
			const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};
		const bg = lum(read());
		ctx.fillStyle = getComputedStyle(node).color;
		ctx.fillRect(0, 0, 1, 1);
		const fg = lum(read());
		return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
	});

test.describe('H-5 red on red reaches 4.5 : 1', () => {
	for (const theme of themes) {
		test(theme, async ({ page }) => {
			await open(page, '/services', 'desktop', theme);
			const badge = page.locator('[data-slot="status"]').filter({ hasText: 'Ungesund' }).first();
			expect(await contrast(badge)).toBeGreaterThanOrEqual(4.5);
			await badge.scrollIntoViewIfNeeded();
			await shot(page, `h5-badge-${theme}`);
			await page.goto('/hosts');
			await page.getByRole('row', { name: /mock-host-1/ }).getByRole('button', { name: 'Widerrufen', exact: true }).click();
			const yes = page.getByRole('button', { name: 'Ja, widerrufen' });
			await page.mouse.move(0, 0);
			expect(await contrast(yes)).toBeGreaterThanOrEqual(4.5);
			await yes.hover();
			await page.waitForTimeout(300);
			expect(await contrast(yes)).toBeGreaterThanOrEqual(4.5);
		});
	}
});

test.describe('H-6 provision buttons fit on the phone', () => {
	for (const locale of ['de', 'en']) {
		test(locale, async ({ page }) => {
			await open(page, '/provision', 'phone', 'light', locale);
			const button = page.getByRole('button', { name: locale === 'de' ? 'Vorprüfung durchführen und Plan erstellen' : /plan/i }).last();
			await expectWhole(button);
			await shot(page, `h6-provision-${locale}`);
		});
	}
});

// Follow-up of the acceptance of card F9FA128A: the screenshot is taken before
// the check, so a failing run still shows the state it failed on.
test.describe('states, choices and events in plain words', () => {
	for (const locale of ['de', 'en']) {
		const de = locale === 'de';
		for (const theme of themes) {
			test(`cluster operation choices ${locale} ${theme}`, async ({ page }) => {
				await open(page, '/clusters/mock-galera', 'desktop', theme, locale);
				const select = page.locator('#cp-kind');
				// A closed native list is invisible in a screenshot, so show its rows.
				await select.evaluate((el: HTMLSelectElement) => { el.size = 4; el.style.height = 'auto'; });
				// The innermost card holds only the planning form.
				const card = page.locator('[data-slot="card"]').filter({ has: select }).last();
				await card.screenshot({ path: `e2e-results/shots/hig/f1-choices-${locale}-${theme}.png` });
				await expect(select.locator('option').nth(2)).toHaveText(de ? 'Knoten nacheinander neu starten' : 'Restart the nodes one after another');
				await expect(card).not.toContainText(/Rolling|Scale-|Digest|digest/);
			});
		}
		for (const size of ['phone', 'desktop'] as const) {
			test(`service states ${locale} ${size}`, async ({ page }) => {
				await open(page, '/services', size, 'light', locale);
				const row = page.getByRole('row', { name: /shop-db-files/ });
				await row.scrollIntoViewIfNeeded();
				await shot(page, `f4-services-${locale}-${size}`);
				await expect(row).toContainText(de ? 'Voriger Stand wiederhergestellt' : 'Previous version restored');
				await expect(page.locator('main')).not.toContainText('rollback_completed');
			});
			test(`host backup states ${locale} ${size}`, async ({ page }) => {
				await open(page, '/host-backups', size, 'light', locale);
				const table = page.getByRole('table').first();
				await expect(table).toBeVisible();
				await shot(page, `f4-host-backups-${locale}-${size}`);
				await expect(table).toContainText(de ? 'Erfolgreich' : 'Succeeded');
				await expect(table).not.toContainText(/\bsucceeded\b|\bfailed\b/);
			});
		}
	}
	for (const theme of themes) {
		test(`events ${theme}`, async ({ page }) => {
			await open(page, '/events', 'desktop', theme);
			await shot(page, `f2-events-${theme}`);
			await expect(page.locator('main')).toContainText('turned automatic recovery of Mock Galera on');
			await expect(page.locator('main')).not.toContainText('autoRecover');
		});
	}
});

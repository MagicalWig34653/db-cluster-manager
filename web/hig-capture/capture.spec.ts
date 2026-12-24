// Evidence only (HIG audit branch, never merged): screenshots and measurements
// of every page against the development mock backend.
import AxeBuilder from '@axe-core/playwright';
import { test, type Page } from '@playwright/test';
import { appendFileSync, mkdirSync } from 'node:fs';

const OUT = 'hig-out';
const widths = { phone: [390, 844], tablet: [820, 1180], desktop: [1280, 900] } as const;
const themes = ['light', 'dark'] as const;
const states = ['full', 'empty', 'loading', 'error'] as const;
type State = (typeof states)[number];

const appPages: [string, string][] = [
	['overview', '/'], ['kubernetes', '/kubernetes'], ['bootstrap', '/bootstrap'], ['provision', '/provision'],
	['swarms', '/swarms'], ['clusters', '/clusters'], ['cluster-detail', '/clusters/mock-galera'],
	['cluster-new', '/clusters/new'], ['hosts', '/hosts'], ['patch', '/patch'], ['image-updates', '/image-updates'],
	['engine-updates', '/engine-updates'], ['databases', '/databases'], ['services', '/services'], ['images', '/images'],
	['image-composer', '/image-composer'], ['vulnerabilities', '/vulnerabilities'],
	['vuln-detail', '/vulnerabilities/f-traefik'], ['vuln-settings', '/vulnerabilities/settings'],
	['vuln-audit', '/vulnerabilities/audit'], ['registries', '/registries'], ['backups', '/backups'],
	['copy-restore', '/backups/copy-restore'], ['host-backups', '/host-backups'], ['dashboards', '/dashboards'],
	['operations', '/operations'], ['events', '/events'], ['notifications', '/notifications'],
	['notification-settings', '/notifications/settings'], ['settings', '/settings'],
	['modules', '/settings/modules'], ['replicas', '/settings/replicas']
];
const authPages: [string, string, string][] = [
	['login', '/login', 'anonymous'], ['setup', '/setup#token=sample', 'setup'], ['recover', '/recover', 'anonymous'],
	['recover-link', '/recover/link', 'anonymous'], ['recover-passkey', '/recover/passkey', 'restricted']
];

async function prepare(page: Page, theme: string, state: State, auth = 'signedIn', locale = 'de') {
	await page.emulateMedia({ colorScheme: theme as 'light' | 'dark', reducedMotion: 'reduce' });
	await page.addInitScript(([theme, state, auth, locale]) => {
		localStorage.setItem('theme', theme);
		localStorage.setItem('locale', locale);
		const always = ['/health', '/version', '/setup/status', '/auth/session', '/modules'].map((p) => 'GET /api/v1' + p);
		const arrays = /\/(image-builds|registries|kubernetes-clusters|bootstrap\/drafts|vuln\/(findings|proposals|feeds|providers|audit)|patch\/(hosts|groups|plans)|image-updates\/(services|plans))$/;
		const lists = /\/(swarms|clusters|operations|events|hosts|backups|backup-copies|dashboards|notifications|services|host-sources)$/;
		(globalThis as any).__mockOverrides = new Proxy({}, {
			get: (_, key: string) => {
				if (auth !== 'signedIn') {
					if (key === 'GET /api/v1/auth/session')
						return auth === 'restricted'
							? { status: 200, body: { accountId: 'mock-admin', restricted: true, pendingPasskeyEnrollment: true, createdAt: new Date().toISOString() } }
							: { status: 401, body: { error: 'unauthenticated' } };
					if (key === 'GET /api/v1/setup/status') return { status: 200, body: { setupRequired: auth === 'setup' } };
				}
				if (state === 'full' || !key.startsWith('GET ') || always.includes(key)) return undefined;
				if (state === 'loading') return { status: 200, body: {}, hold: true };
				if (state === 'error') return { status: 500, body: { error: 'internal' } };
				if (arrays.test(key)) return { status: 200, body: [] };
				if (lists.test(key)) return { status: 200, body: { items: [] } };
				return undefined;
			}
		});
	}, [theme, state, auth, locale]);
}

/** Rendered-geometry facts axe does not report: overflow, small targets, small text, clipped text. */
const measure = (page: Page) => page.evaluate(() => {
	const visible = (e: Element) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && !e.closest('.sr-only'); };
	const label = (e: Element) => `${e.tagName.toLowerCase()}:${(e.getAttribute('aria-label') || (e as HTMLElement).innerText || e.getAttribute('name') || e.id || '').trim().replace(/\s+/g, ' ').slice(0, 40)}`;
	const targets = [...document.querySelectorAll('a[href],button,input,select,textarea,summary,[role=button],[role=switch],[role=checkbox]')]
		.filter(visible).map((e) => { const h = (e.matches('input[type=checkbox],input[type=radio]') && e.closest('label')) || e; const r = h.getBoundingClientRect(); return { l: label(e), w: Math.round(r.width), h: Math.round(r.height), inline: getComputedStyle(e).display === 'inline' }; })
		.filter((t) => t.h < 44 || t.w < 28);
	const small: string[] = [], clipped: string[] = [];
	for (const e of document.querySelectorAll('body *')) {
		if (!visible(e)) continue;
		const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
		const s = getComputedStyle(e);
		if (own && parseFloat(s.fontSize) < 13) small.push(`${parseFloat(s.fontSize)}px ${label(e)}`);
		if (own && s.overflowX !== 'visible' && (e as HTMLElement).scrollWidth > (e as HTMLElement).clientWidth + 1) clipped.push(label(e));
	}
	const scrollers = [...document.querySelectorAll('body *')].filter((e) => visible(e) && /auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1)
		.map((e) => `${label(e).slice(0, 30)} ${e.scrollWidth}/${e.clientWidth}`);
	return { docOverflow: document.documentElement.scrollWidth - innerWidth, height: document.documentElement.scrollHeight, h1: [...document.querySelectorAll('h1')].map((h) => h.textContent?.trim()), targets, small: [...new Set(small)], clipped: [...new Set(clipped)], scrollers };
});

async function shot(page: Page, file: string, meta: object, axe: boolean) {
	mkdirSync(`${OUT}/shots`, { recursive: true });
	await page.screenshot({ path: `${OUT}/shots/${file}.png`, fullPage: true, animations: 'disabled' });
	const facts = await measure(page);
	const violations = axe ? (await new AxeBuilder({ page }).analyze()).violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, first: v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} | ${n.any[0]?.message ?? ''}`.slice(0, 220)) })) : undefined;
	appendFileSync(`${OUT}/facts.jsonl`, JSON.stringify({ file, ...meta, ...facts, violations }) + '\n');
}

const settle = async (page: Page, state: State) => {
	await page.waitForSelector('h1, [role=status], [role=alert], form', { timeout: 15_000 }).catch(() => {});
	await page.waitForTimeout(state === 'loading' ? 600 : 1100);
};

for (const [size, [width, height]] of Object.entries(widths)) {
	for (const theme of themes) {
		for (const state of states) {
			test(`pages ${size} ${theme} ${state}`, async ({ browser }) => {
				for (const [name, path] of appPages) {
					const page = await (await browser.newContext({ viewport: { width, height }, hasTouch: size !== 'desktop' })).newPage();
					await prepare(page, theme, state);
					await page.goto(path);
					await settle(page, state);
					await shot(page, `${name}--${size}-${theme}-${state}`, { name, size, theme, state }, state === 'full' || (state === 'error' && theme === 'light' && size === 'desktop'));
					await page.context().close();
				}
			});
		}
		test(`auth ${size} ${theme}`, async ({ browser }) => {
			for (const [name, path, auth] of authPages) {
				const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
				await prepare(page, theme, 'full', auth);
				await page.goto(path);
				await settle(page, 'full');
				await shot(page, `${name}--${size}-${theme}-full`, { name, size, theme, state: 'full' }, true);
				await page.context().close();
			}
		});
		test(`drawer ${size} ${theme}`, async ({ browser }) => {
			test.skip(size === 'desktop', 'fixed sidebar');
			const page = await (await browser.newContext({ viewport: { width, height }, hasTouch: true })).newPage();
			await prepare(page, theme, 'full');
			await page.goto('/');
			await settle(page, 'full');
			await page.getByRole('button', { name: /Navigation/i }).first().click();
			await page.waitForTimeout(500);
			await page.screenshot({ path: `${OUT}/shots/drawer--${size}-${theme}-full.png` });
			await page.context().close();
		});
	}
}

// Every button in the main area once: what opens (form, confirmation, dialog, result, error).
for (const [size, theme] of [['desktop', 'light'], ['phone', 'dark']] as const) {
	test(`actions ${size}`, async ({ browser }) => {
		const [width, height] = widths[size];
		for (const [name, path] of appPages) {
			const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
			await prepare(page, theme, 'full');
			const buttons = page.locator('main button:visible, main summary:visible');
			const seen = new Set<string>();
			await page.goto(path);
			await settle(page, 'full');
			const names = (await buttons.allInnerTexts()).map((n) => n.trim());
			for (let i = 0; i < names.length && seen.size < 8; i++) {
				if (seen.has(names[i])) continue;
				seen.add(names[i]);
				await page.goto(path);
				await settle(page, 'full');
				const b = buttons.nth(i);
				if (!(await b.isEnabled().catch(() => false))) continue;
				await b.click({ timeout: 3000 }).catch(() => {});
				await page.waitForTimeout(700);
				await shot(page, `${name}--${size}-${theme}-action${i}`, { name, size, theme, state: `action ${i} "${names[i]}"` }, false);
			}
			await page.context().close();
		}
	});
}

// English wording check.
test('pages desktop light english', async ({ browser }) => {
	for (const [name, path] of appPages) {
		const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
		await prepare(page, 'light', 'full', 'signedIn', 'en');
		await page.goto(path);
		await settle(page, 'full');
		await page.screenshot({ path: `${OUT}/shots/${name}--desktop-light-en.png`, fullPage: true });
		await page.context().close();
	}
});

// E2E of the UPS view against the development mock backend: adding, assigning
// servers, changing, removing and every state a UPS can be in. Each scenario
// runs light and dark, on a desktop, a tablet and a phone (screenshots in
// e2e-results/shots are inspected by the author).
import { expect, test, type Page } from '@playwright/test';

const themes = ['light', 'dark'] as const;
const sizes = { desktop: { width: 1280, height: 900 }, tablet: { width: 820, height: 1180 }, phone: { width: 390, height: 844 } };

async function open(page: Page, path: string, theme: string, locale = 'en', overrides?: Record<string, unknown>) {
	await page.addInitScript(
		([th, loc, over]) => {
			localStorage.setItem('theme', th);
			localStorage.setItem('locale', loc);
			if (over) (globalThis as any).__mockOverrides = JSON.parse(over);
		},
		[theme, locale, overrides ? JSON.stringify(overrides) : ''] as const
	);
	await page.goto(path);
	await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
}
const shot = (page: Page, name: string) => page.screenshot({ path: `e2e-results/shots/${name}.png`, fullPage: true });
const calls = (page: Page) => page.evaluate(() => ((globalThis as any).__mockCalls ?? []) as { method: string; path: string; body: any }[]);
const noSideScroll = async (page: Page) =>
	expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

const now = new Date().toISOString();
const device = (name: string, label: string, status: Record<string, unknown>, servers: string[] = []) => ({
	name,
	label,
	servers,
	status: { power: 'unknown', observedAt: now, ...status }
});
const listOf = (rights: boolean, ups: unknown[]) => ({
	'GET /api/v1/ups': { status: 200, body: { canCreate: rights, items: [{ id: 'nut-1', host: 'nut.example', port: 3493, passwordSet: false, encrypted: false, canUpdate: rights, canDelete: rights, ups }] } }
});
const answer = (...ups: unknown[]) => listOf(true, ups);

for (const theme of themes) {
	for (const [size, viewport] of Object.entries(sizes)) {
		const tag = `${size}-${theme}`;
		test.describe(`UPS (${tag})`, () => {
			test.use({ viewport });

			test('add a NUT server, choose a UPS and the servers it powers', async ({ page }) => {
				await open(page, '/ups', theme);
				await expect(page.getByRole('heading', { name: 'UPS', level: 1 })).toBeVisible();
				await expect(page.getByText('No UPS yet')).toBeVisible();
				await shot(page, `ups-empty-${tag}`);

				await page.getByRole('button', { name: 'Add UPS' }).click();
				await page.getByRole('button', { name: 'Search for UPSes' }).click();
				await expect(page.getByRole('alert')).toContainText('address');
				await page.getByLabel('Address').fill('nut.example');
				await shot(page, `ups-add-address-${tag}`);
				await page.getByRole('button', { name: 'Search for UPSes' }).click();

				await expect(page.getByRole('heading', { name: '2 UPSes found' })).toBeVisible();
				await page.getByRole('checkbox', { name: 'network' }).uncheck();
				await page.getByRole('textbox', { name: 'Name shown for rack' }).fill('Server rack');
				const rack = page.getByRole('group', { name: 'Powered by rack' });
				await rack.getByRole('checkbox', { name: 'mock-host-1' }).check();
				await rack.getByRole('textbox', { name: 'Other devices' }).fill('Router, Switch');
				await noSideScroll(page);
				await shot(page, `ups-add-select-${tag}`);
				await page.getByRole('button', { name: 'Add', exact: true }).click();

				const card = page.getByRole('article', { name: 'Server rack' });
				await expect(card).toContainText('On mains');
				await expect(card).toContainText('100 %');
				await expect(card).toContainText('42 min');
				await expect(card).toContainText('31 %');
				for (const s of ['mock-host-1', 'Router', 'Switch']) await expect(card).toContainText(s);
				const post = (await calls(page)).filter((c) => c.method === 'POST' && c.path === '/api/v1/ups');
				expect(post).toHaveLength(1);
				expect(post[0].body).toEqual({ host: 'nut.example', port: 3493, ups: [{ name: 'rack', label: 'Server rack', servers: ['mock-host-1', 'Router', 'Switch'] }] });
				await noSideScroll(page);
				await shot(page, `ups-overview-${tag}`);

				// change: rename without searching again
				await card.getByRole('button', { name: 'Change' }).click();
				await page.getByRole('textbox', { name: 'Name shown for rack' }).fill('Basement rack');
				await page.getByRole('button', { name: 'Save' }).click();
				await expect(page.getByRole('article', { name: 'Basement rack' })).toBeVisible();

				// remove, after confirming
				await page.getByRole('article', { name: 'Basement rack' }).getByRole('button', { name: 'Change' }).click();
				await page.getByRole('button', { name: 'Remove NUT server' }).click();
				await shot(page, `ups-remove-${tag}`);
				await page.getByRole('button', { name: 'Yes, remove' }).click();
				await expect(page.getByText('No UPS yet')).toBeVisible();
				expect((await calls(page)).filter((c) => c.method === 'DELETE')).toHaveLength(1);
			});

			test('a password to a server without encryption needs consent', async ({ page }) => {
				await open(page, '/ups', theme);
				await page.getByRole('button', { name: 'Add UPS' }).click();
				await page.getByLabel('Address').fill('nut.example');
				await page.getByLabel('User').fill('monitor');
				await page.getByLabel('Password', { exact: true }).fill('not-a-real-password');
				await page.getByRole('button', { name: 'Search for UPSes' }).click();
				await expect(page.getByText('would be sent unencrypted')).toBeVisible();
				await page.getByRole('button', { name: 'Add', exact: true }).click();
				await expect(page.getByRole('alert')).toContainText('unencrypted');
				expect((await calls(page)).filter((c) => c.method === 'POST' && c.path === '/api/v1/ups')).toHaveLength(0);
				await shot(page, `ups-plaintext-${tag}`);
				await page.getByRole('checkbox', { name: /sent unencrypted/ }).check();
				await page.getByRole('button', { name: 'Add', exact: true }).click();
				await expect(page.getByRole('article').first()).toBeVisible();
				const post = (await calls(page)).filter((c) => c.method === 'POST' && c.path === '/api/v1/ups')[0];
				expect(post.body.allowPlaintext).toBe(true);
			});

			test('consent for an unencrypted password belongs to one address', async ({ page }) => {
				await open(page, '/ups', theme, 'en', { 'POST /api/v1/ups/probe': { status: 409, body: { error: 'conflict', reason: 'plaintext_password' } } });
				await page.getByRole('button', { name: 'Add UPS' }).click();
				await page.getByLabel('Address').fill('nut.example');
				await page.getByLabel('Password', { exact: true }).fill('not-a-real-password');
				await page.getByRole('button', { name: 'Search for UPSes' }).click();
				const consent = page.getByRole('checkbox', { name: /sent unencrypted/ });
				await expect(consent).toHaveAttribute('aria-invalid', 'true');
				await consent.check();
				await expect(page.getByRole('alert')).toHaveCount(0);
				await noSideScroll(page);
				await shot(page, `ups-consent-address-${tag}`);
				await page.getByLabel('Address').fill('other.example');
				await expect(consent).not.toBeChecked();
				await consent.check();
				await page.evaluate(() => ((globalThis as any).__mockOverrides = {}));
				await page.getByRole('button', { name: 'Search for UPSes' }).click();
				await expect(page.getByRole('heading', { name: '2 UPSes found' })).toBeVisible();
				const probe = (await calls(page)).filter((c) => c.path === '/api/v1/ups/probe').at(-1)!;
				expect(probe.body).toMatchObject({ host: 'other.example', allowPlaintext: true });
			});

			test('another certificate is only accepted on an explicit yes', async ({ page }) => {
				await open(page, '/ups', theme, 'de', answer(device('a', 'Serverschrank', { problem: 'certificate' })));
				await page.getByRole('article', { name: 'Serverschrank' }).getByRole('button', { name: 'Ändern' }).click();
				const trust = page.getByRole('checkbox', { name: /neuen Zertifikat/ });
				await expect(trust).not.toBeChecked();
				await trust.check();
				await noSideScroll(page);
				await shot(page, `ups-certificate-de-${tag}`);
				await page.getByRole('button', { name: 'Speichern' }).click();
				await expect.poll(async () => (await calls(page)).filter((c) => c.method === 'PUT').map((c) => c.body.trustNewCertificate)).toEqual([true]);
			});

			test('a server that stopped offering encryption can be accepted', async ({ page }) => {
				await open(page, '/ups', theme, 'en', answer(device('a', 'Server rack', { problem: 'tls_refused' })));
				await page.getByRole('article', { name: 'Server rack' }).getByRole('button', { name: 'Change' }).click();
				await page.getByRole('checkbox', { name: /no longer encrypts/ }).check();
				await shot(page, `ups-no-encryption-${tag}`);
				await page.getByRole('button', { name: 'Save' }).click();
				await expect.poll(async () => (await calls(page)).filter((c) => c.method === 'PUT').map((c) => c.body.trustNewCertificate)).toEqual([true]);
			});

			test('a placeholder shows while the list loads', async ({ page }) => {
				await open(page, '/ups', theme, 'de', { 'GET /api/v1/ups': { hold: true } });
				await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
				await expect(page.locator('[data-slot="skeleton"]').first()).toBeVisible();
				await noSideScroll(page);
				await shot(page, `ups-loading-de-${tag}`);
			});

			test('an account without the right sees values and who can change them', async ({ page }) => {
				await open(page, '/ups', theme, 'de', listOf(false, [device('a', 'Serverschrank', { power: 'line', charge: 100, runtimeSeconds: 2520, load: 31 }, ['Hafen'])]));
				await expect(page.getByRole('article', { name: 'Serverschrank' })).toContainText('am Netz');
				await expect(page.getByRole('button', { name: 'USV einbinden' })).toHaveCount(0);
				await expect(page.getByRole('button', { name: 'Ändern' })).toHaveCount(0);
				await expect(page.getByRole('main')).toContainText('nur Administratoren');
				await noSideScroll(page);
				await shot(page, `ups-read-only-de-${tag}`);
			});

			test('an outage names who is on battery', async ({ page }) => {
				await open(page, '/ups', theme, 'de', answer(device('a', 'Serverschrank', { power: 'battery', charge: 68, runtimeSeconds: 1560, load: 31 }, ['Hafen', 'Mole'])));
				await expect(page.getByRole('heading', { name: 'Stromausfall: noch etwa 26 min' })).toBeVisible();
				await expect(page.getByText('Gerade auf Akku: Hafen, Mole')).toBeVisible();
				await noSideScroll(page);
				await shot(page, `ups-outage-de-${tag}`);
			});

			test('without known hosts only one question asks what is plugged in', async ({ page }) => {
				await open(page, '/ups', theme, 'de', { 'GET /api/v1/hosts': { status: 200, body: { items: [] } } });
				await page.getByRole('button', { name: 'USV einbinden' }).click();
				await page.getByLabel('Adresse').fill('nut.example');
				await page.getByRole('button', { name: 'USVs suchen' }).click();
				await expect(page.getByRole('textbox', { name: 'Was hängt daran?' }).first()).toBeVisible();
				await expect(page.getByText('Welche Server hängen daran?')).toHaveCount(0);
				await noSideScroll(page);
				await shot(page, `ups-no-hosts-de-${tag}`);
			});

			test('a message in the inbox has room to be read', async ({ page }) => {
				const text = 'Serverschrank: Power is back (after 2 more short interruptions)';
				await open(page, '/notifications', theme, 'de', {
					'GET /api/v1/notifications': { status: 200, body: { items: [{ id: 'n1', time: now, severity: 'error', message: text, read: false, acknowledged: false }] } }
				});
				const message = page.getByText('nach 2 weiteren kurzen Unterbrechungen');
				await expect(message).toBeVisible();
				expect((await message.boundingBox())!.width).toBeGreaterThan(280);
				await noSideScroll(page);
				await shot(page, `ups-inbox-de-${tag}`);
			});

			test('power failure, weak and defective battery, unknown values', async ({ page }) => {
				await open(
					page,
					'/ups',
					theme,
					'en',
					answer(
						device('a', 'Server rack', { power: 'battery', charge: 68, runtimeSeconds: 1560, load: 31 }, ['mock-host-1']),
						device('b', 'Network', { power: 'battery', batteryLow: true, charge: 9, runtimeSeconds: 120, load: 12 }, ['Router']),
						device('c', 'Office', { power: 'line', batteryReplace: true, charge: 80 }),
						device('d', 'Attic', {})
					)
				);
				await expect(page.getByRole('heading', { name: 'Power failure: about 2 min left' })).toBeVisible();
				await expect(page.getByRole('article', { name: 'Server rack' })).toContainText('On battery');
				await expect(page.getByRole('article', { name: 'Network' })).toContainText('Battery almost empty');
				await expect(page.getByRole('article', { name: 'Office' })).toContainText('Replace the battery');
				await expect(page.getByRole('article', { name: 'Attic' })).toContainText('Unknown');
				await noSideScroll(page);
				await shot(page, `ups-outage-${tag}`);
			});

			test('problems say what is wrong and what to do', async ({ page }) => {
				await open(
					page,
					'/ups',
					theme,
					'de',
					answer(
						device('a', 'Serverschrank', { problem: 'unreachable' }, ['mock-host-1']),
						device('b', 'Netzwerk', { problem: 'access' }),
						device('c', 'Büro', { problem: 'stale' }),
						device('d', 'Dachboden', { problem: 'missing' }),
						device('e', 'Keller', { problem: 'certificate' }),
						device('f', 'Garage', { problem: 'waiting' })
					)
				);
				await expect(page.getByRole('article', { name: 'Serverschrank' })).toContainText('Nicht erreichbar');
				await expect(page.getByRole('article', { name: 'Netzwerk' })).toContainText('Zugang falsch');
				await expect(page.getByRole('article', { name: 'Büro' })).toContainText('Keine aktuellen Werte');
				await expect(page.getByRole('article', { name: 'Dachboden' })).toContainText('Nicht gefunden');
				await expect(page.getByRole('article', { name: 'Keller' })).toContainText('Zertifikat geändert');
				await expect(page.getByRole('article', { name: 'Garage' })).toContainText('Wird abgelesen');
				await expect(page.getByRole('article', { name: 'Serverschrank' })).not.toContainText('%');
				await noSideScroll(page);
				await shot(page, `ups-problems-de-${tag}`);
			});

			test('a search that fails, a missing right and a list that cannot be loaded', async ({ page }) => {
				await open(page, '/ups', theme, 'en', { 'POST /api/v1/ups/probe': { status: 200, body: { problem: 'unreachable', encrypted: false, ups: [] } } });
				await page.getByRole('button', { name: 'Add UPS' }).click();
				await page.getByLabel('Address').fill('nothing.example');
				await page.getByRole('button', { name: 'Search for UPSes' }).click();
				await expect(page.getByRole('alert')).toContainText('does not answer');
				await shot(page, `ups-search-failed-${tag}`);
				await page.evaluate(() => ((globalThis as any).__mockOverrides = { 'POST /api/v1/ups/probe': { status: 403, body: { error: 'forbidden' } } }));
				await page.getByRole('button', { name: 'Search for UPSes' }).click();
				await expect(page.getByRole('alert')).toContainText(/permission|not allowed/i);
				await shot(page, `ups-forbidden-${tag}`);

				await page.addInitScript(() => {
					localStorage.setItem('locale', 'de');
					(globalThis as any).__mockOverrides = { 'GET /api/v1/ups': { status: 500, body: { error: 'internal' } } };
				});
				await page.reload();
				await expect(page.getByRole('alert')).toBeVisible();
				await shot(page, `ups-load-error-de-${tag}`);
			});

			test('German texts and the help page', async ({ page }) => {
				await open(page, '/ups', theme, 'de', answer(device('a', 'Serverschrank', { power: 'line', charge: 100, runtimeSeconds: 2520, load: 31 }, ['Hafen', 'Mole'])));
				await expect(page.getByRole('heading', { name: 'Strom ist da' })).toBeVisible();
				await expect(page.getByRole('article', { name: 'Serverschrank' })).toContainText('am Netz');
				await shot(page, `ups-overview-de-${tag}`);
				await page.getByRole('link', { name: 'Hilfe zu USVs' }).click();
				await expect(page.getByRole('heading', { level: 1, name: 'Hilfe zu USVs' })).toBeVisible();
				await expect(page.getByRole('main')).toContainText('liest nur');
				await noSideScroll(page);
				await shot(page, `ups-help-de-${tag}`);
			});
		});
	}
}

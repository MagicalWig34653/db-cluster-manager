// SPDX-License-Identifier: AGPL-3.0-only
//
// Signs in to a manager installed by deploy/setup.sh, in a real browser that
// trusts the installation's CA, with a virtual passkey. Writes pictures.
//
//   node e2e-install/browser.mjs https://host TOKEN_FILE OUT_DIR
import { chromium, expect } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const [url, tokenFile, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium' });
const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
await cdp.send('WebAuthn.enable');
await cdp.send('WebAuthn.addVirtualAuthenticator', {
	options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true }
});

// Pictures carry a labelled line with the address, which a screenshot lacks.
async function picture(name, check) {
	for (const [size, viewport] of [['desktop', { width: 1280, height: 800 }], ['tablet', { width: 820, height: 1180 }], ['phone', { width: 390, height: 844 }]]) {
		for (const theme of ['light', 'dark']) {
			await page.setViewportSize(viewport);
			await page.emulateMedia({ colorScheme: theme });
			await page.evaluate((v) => localStorage.setItem('theme', v), theme);
			await page.reload();
			await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.evaluate((text) => {
				const line = document.createElement('div');
				line.textContent = text;
				line.style.cssText = 'background:#fde047;color:#111;font:14px/1.4 sans-serif;padding:8px 12px';
				document.body.prepend(line);
			}, `Testbild · Adresse: ${page.url()} · Hier prüfen: ${check}`);
			await page.screenshot({ path: `${out}/${name}-${size}-${theme}.png` });
		}
	}
	await page.setViewportSize({ width: 1280, height: 800 });
}

// No ignored certificate errors: the CA from the installation must be enough.
await page.goto(url);
await page.waitForURL('**/setup');
if (!(await page.evaluate(() => window.isSecureContext))) throw new Error('not a secure context');
await picture('1-setup', 'erster Aufruf nach setup.sh über HTTPS, Verwalter anlegen');
await page.locator('#setup-token').fill(readFileSync(tokenFile, 'utf8').trim());
await page.locator('#account-id').fill('admin');
await page.locator('form button[type=submit]').click();
await page.getByRole('checkbox').check(); // recovery codes: never pictured
await page.locator('[data-slot=card-content] button.w-full').click();
await page.waitForURL((u) => u.pathname === '/');

await context.clearCookies();
await page.goto(url + '/login');
await picture('2-login', 'Anmeldeseite');
await page.locator('[data-slot=card-content] button').first().click();
await page.waitForURL((u) => u.pathname === '/');
await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
await picture('3-signed-in', 'nach der Anmeldung mit Passkey');
console.log('ok   browser: first administrator created and signed in at ' + url);
await browser.close();

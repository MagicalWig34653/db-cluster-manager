// Browser E2E against the real manager binary (bin/manager, `make build`) and
// the NUT test servers of tests/nut/run.sh. Run:
//   tests/nut/run.sh sh -c 'cd web && npx playwright test -c playwright.real.config.ts'
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
	testDir: './e2e-real',
	outputDir: './e2e-results/real-artifacts',
	workers: 1,
	timeout: 240_000,
	expect: { timeout: 30_000 },
	reporter: [['list']],
	use: { locale: 'de-DE', trace: 'off' },
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } }]
});

// Browser E2E for the views that are driven by the development mock backend
// (VITE_MOCK=1). The mock replays the contract of api/openapi.yaml; runs
// against a real manager and lab VMs are recorded under tests/p0.
import { defineConfig, devices } from '@playwright/test';

const PORT = 4179;

export default defineConfig({
	testDir: './e2e',
	outputDir: './e2e-results/artifacts',
	fullyParallel: true,
	reporter: [['list']],
	use: { baseURL: `http://127.0.0.1:${PORT}`, locale: 'en-US', trace: 'off' },
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 1100 } } }],
	webServer: {
		command: `VITE_MOCK=1 npx vite dev --host 127.0.0.1 --port ${PORT} --strictPort`,
		url: `http://127.0.0.1:${PORT}/`,
		reuseExistingServer: false,
		timeout: 120_000
	}
});

import { defineConfig } from '@playwright/test';
const PORT = 4180;
export default defineConfig({
	testDir: '.',
	outputDir: '../hig-out/artifacts',
	fullyParallel: true,
	workers: 3,
	timeout: 20 * 60_000,
	reporter: [['list']],
	use: { baseURL: `http://127.0.0.1:${PORT}`, locale: 'de-DE', actionTimeout: 10_000 },
	webServer: { command: `VITE_MOCK=1 npx vite dev --host 127.0.0.1 --port ${PORT} --strictPort`, cwd: '..', url: `http://127.0.0.1:${PORT}/`, timeout: 120_000 }
});

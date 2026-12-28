// Which pages have been used against a real manager. Everything that is not
// listed here is marked as unverified in the navigation and on the page, so a
// new page starts out marked. The value is the record of the run.

export const provenPages: Record<string, string> = {
	'/': 'tests/p0/results/e13-rc-lab.md',
	'/bootstrap': 'tests/p0/results/e19-copy-archive-bootstrap.md',
	'/swarms': 'tests/p0/results/e13-rc-lab.md',
	'/clusters': 'tests/p0/results/e13-rc-lab.md',
	'/hosts': 'web/e2e-real/core.spec.ts',
	'/ups': 'web/e2e-real/ups.spec.ts',
	'/backups': 'tests/p0/results/e16-install-walkthrough.md',
	'/operations': 'tests/p0/results/e13-rc-lab.md',
	'/events': 'web/e2e-real/core.spec.ts',
	'/notifications': 'web/e2e-real/core.spec.ts',
	'/settings': 'web/e2e-real/core.spec.ts',
	'/login': 'web/e2e-real/core.spec.ts',
	'/setup': 'web/e2e-real/core.spec.ts'
};

/** Pages below a proven one that have not run themselves. */
const unprovenBelow = ['/backups/copy-restore', '/notifications/settings', '/settings/replicas'];

const within = (pathname: string, base: string) => pathname === base || pathname.startsWith(base + '/');

export function isProven(pathname: string): boolean {
	if (unprovenBelow.some((p) => within(pathname, p))) return false;
	return Object.keys(provenPages).some((p) => (p === '/' ? pathname === '/' : within(pathname, p)));
}

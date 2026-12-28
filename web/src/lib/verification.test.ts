import { describe, expect, it } from 'vitest';
import { isProven, provenPages } from './verification';

// Keys are paths relative to this file; nothing is loaded.
const records = Object.keys(import.meta.glob(['../../../tests/p0/results/*.md', '../../e2e-real/*.spec.ts']));

describe('proven pages', () => {
	it.each(Object.entries(provenPages))('%s has a record of its run', (_page, record) => {
		const relative = record.startsWith('web/') ? '../../' + record.slice(4) : '../../../' + record;
		expect(records).toContain(relative);
	});
	it('marks whatever is not listed', () => {
		for (const p of ['/engine-updates', '/services', '/registries', '/something-new', '/backups/copy-restore', '/settings/replicas', '/recover']) expect(isProven(p), p).toBe(false);
		for (const p of ['/', '/hosts', '/clusters/abc', '/settings/modules', '/ups/help']) expect(isProven(p), p).toBe(true);
	});
});

import { describe, expect, it } from 'vitest';
import { translate, messageKeys, type MessageKey } from './i18n';
import { hasStepName, kindLabel, knownOperationKinds, planSteps, stepLabel, plainKinds } from './names';

const files = import.meta.glob<string>('../../../internal/**/*.go', { query: '?raw', import: 'default', eager: true });
const sources = Object.entries(files)
	.filter(([name]) => !name.endsWith('_test.go'))
	.map(([, text]) => text)
	.join('\n');
const found = (re: RegExp) => [...new Set([...sources.matchAll(re)].map((m) => m[1]))];

describe('names for operations and steps', () => {
	it('covers every operation kind of the manager', () => {
		const galera = found(/Plan[A-Za-z]*\s+PlanKind = "([a-z0-9-]+)"/g)
			.filter((k) => !['create', 'delete', 'update'].includes(k)) // service plans
			.map((k) => `galera/${k}`);
		const literal = found(/(?:Op[A-Za-z]*\s*=|OperationKind[A-Za-z]*\s*=|provisionKind\s*=|Kind:|Begin\([^,]+,|steps, kind = [^\n]*,)\s*"((?:cluster|service|dbbackup|patch|restic|imageupdate|provision)\/[a-z-]+)"/g);
		expect(galera.length).toBeGreaterThan(5);
		expect(literal.length).toBeGreaterThan(10);
		expect([...galera, ...literal].filter((k) => !knownOperationKinds.includes(k))).toEqual([]);
	});

	it('covers every step kind of the manager', () => {
		const kinds = found(/Step[A-Za-z]*\s+StepKind = "([a-z0-9-]+)"/g);
		expect(kinds.length).toBeGreaterThan(20);
		const ids = found(/(?:command|gate)\("([a-z-]+?)-?"/g);
		expect([...kinds, ...ids].filter((k) => !hasStepName(k))).toEqual([]);
	});

	it('reads the node and number out of step IDs', () => {
		expect(stepLabel('03-wait-synced-node-1')).toBe('stWaitSynced');
		expect(stepLabel('00-allow-objects-2')).toBe('stAllowObjects');
		expect(stepLabel('synced-node-2')).toBe('stWaitSynced');
		expect(stepLabel('wait-restore-ab12')).toBe('stWaitRestore');
		expect(stepLabel('something-new')).toBe('stOther');
	});

	it('has a description for every known kind, in both languages', () => {
		const keys = new Set(messageKeys('de'));
		for (const kind of knownOperationKinds) {
			const all: MessageKey[] = [kindLabel(kind), ...(planSteps(kind) ?? [])];
			expect(all.length).toBeGreaterThan(1);
			for (const key of all) {
				expect(keys.has(key), key).toBe(true);
				for (const locale of ['de', 'en'] as const) expect(translate(locale, key)).not.toMatch(/^$|\b[a-z]+\/[a-z-]+\b|wsrep|grastate|safe_to_bootstrap/);
			}
		}
		expect(kindLabel('brand/new')).toBe('opOther');
		expect(planSteps('brand/new')).toBeUndefined();
	});

	it('names operation kinds inside manager messages', () => {
		const say = (m: string) => plainKinds(m, (k) => translate('en', k));
		expect(say('operation op-1 (galera/rolling-restart) succeeded')).toBe('operation op-1 (Restart the nodes one after another) succeeded');
		expect(say('swarm/a/cluster/b')).toBe('swarm/a/cluster/b');
	});
});

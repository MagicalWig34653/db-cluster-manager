import { describe, expect, it } from 'vitest';
import { clusterOperationKinds } from './api';
import { clusterOperationLabel } from './clusterplan';
import { translate, messageKeys } from './i18n';
import { kindLabel, knownOperationKinds, planSteps, runStatusLabel, updateStateLabel } from './names';

const jargon = /digest|bootstrap|init.?secret|galera.?(komponente|component)|scale.?(out|in)\b|rolling|patch.?upgrade|job.?services?|wsrep|seqno|\bSST\b/i;

describe('plain language before approval and for states', () => {
	for (const locale of ['de', 'en'] as const) {
		const say = (k: Parameters<typeof translate>[1]) => translate(locale, k);

		it(`names cluster operations like the operations list does (${locale})`, () => {
			for (const kind of clusterOperationKinds) expect(say(clusterOperationLabel[kind])).toBe(say(kindLabel(`galera/${kind}`)));
		});

		it(`has no technical terms in what is read before approval (${locale})`, () => {
			const keys = [...knownOperationKinds.flatMap((k) => planSteps(k) ?? []), 'cpIntro', 'cpApprovalHint', 'cpBelowThree'] as const;
			expect(keys.map(say).filter((text) => jargon.test(text))).toEqual([]);
		});

		it(`shows service and backup states as words (${locale})`, () => {
			const known = new Set<string>(messageKeys(locale));
			for (const state of ['updating', 'paused', 'completed', 'rollback_started', 'rollback_paused', 'rollback_completed', 'brand_new']) {
				const key = updateStateLabel(state);
				expect(known.has(key), key).toBe(true);
				expect(say(key)).not.toContain('_');
				expect(say(key)).not.toBe(state);
			}
			for (const state of ['started', 'succeeded', 'failed', 'brand_new']) expect(say(runStatusLabel(state))).not.toBe(state);
		});
	}
});

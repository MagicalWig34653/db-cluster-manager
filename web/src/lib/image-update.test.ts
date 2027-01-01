import { describe, expect, it } from 'vitest';
import { createClient } from './api';
import { imageUpdateMock } from './mock-image-update';
import { kindName, policySummary, planActions, routeName, runnerName, sourceName } from './image-update';
import { translate, type MessageKey, type Params } from './i18n';

const client = createClient(async (url, init) => imageUpdateMock(init?.method ?? 'GET', String(url).replace(/^.*(?=\/api\/)/, ''), init?.body ? JSON.parse(String(init.body)) : undefined) ?? new Response('', { status: 404 }));

describe('image updates', () => {
	it('lists services with policy and marks foreign services as opt-in', async () => {
		const services = await client.imageUpdateServices();
		expect(services.map((s) => s.service.id)).toContain('svc-mock-1');
		expect(services.find((s) => s.service.foreign)?.scope).toBe('opt-in');
	});
	it('says a policy in everyday words and treats a missing one as manual', () => {
		const de = (k: MessageKey, p?: Params) => translate('de', k, p);
		expect(policySummary(undefined, de)).toBe('Nur von Hand');
		expect(policySummary({ mode: 'auto', track: 'patch', windows: [{ days: ['sun'], start: '03:00', durationMinutes: 60 }] }, de)).toBe('Automatisch · Fehlerbehebungen · So 03:00 Uhr, 60 Min.');
		expect(policySummary({ mode: 'notify', track: 'digest' }, de)).toBe('Nur melden · neu gebaute Fassungen derselben Version');
		expect(policySummary({ mode: 'auto', track: 'brand_new', windows: [{ start: '01:00', durationMinutes: 30, zone: 'UTC' }] }, de)).toBe('Automatisch · täglich 01:00 Uhr, 30 Min. (UTC)');
	});
	it('names every kind, source, route and runner without the raw value', () => {
		for (const locale of ['de', 'en'] as const) {
			const say = (k: MessageKey) => translate(locale, k);
			for (const [name, values] of [[kindName, ['digest', 'patch', 'minor', 'major', 'built', 'rollback', 'x_y']], [sourceName, ['registry', 'imagebuild', 'rollback', 'x_y']], [routeName, ['service-update', 'planner', 'report-only', 'x_y']], [runnerName, ['container', 'swarm', 'x_y']]] as const)
				for (const v of values) expect(say(name(v))).not.toMatch(/_|-only|-update|imagebuild|digest/);
		}
	});
	it('offers only the actions the plan state and route allow', () => {
		expect(planActions({ state: 'proposed', route: 'service-update' })).toEqual(['approve', 'decline']);
		expect(planActions({ state: 'proposed', route: 'planner' })).toEqual(['decline']);
		expect(planActions({ state: 'proposed', route: 'report-only' })).toEqual(['decline']);
		expect(planActions({ state: 'approved', route: 'service-update' })).toEqual(['apply', 'decline']);
		expect(planActions({ state: 'succeeded', route: 'service-update', kind: 'patch' })).toEqual(['rollback']);
		expect(planActions({ state: 'succeeded', route: 'service-update', kind: 'rollback' })).toEqual([]);
		expect(planActions({ state: 'rolled_back', route: 'service-update' })).toEqual([]);
	});
	it('approves with the digest, refuses a mismatch, applies and rolls back', async () => {
		const plans = await client.imageUpdatePlans();
		const open = plans.find((p) => p.state === 'proposed' && p.route === 'service-update')!;
		await expect(client.approveImageUpdatePlan(open.id, 'x'.repeat(64))).rejects.toMatchObject({ status: 409 });
		expect((await client.approveImageUpdatePlan(open.id, open.digest)).state).toBe('approved');
		expect((await client.applyImageUpdatePlan(open.id)).state).toBe('succeeded');
		const back = await client.rollbackImageUpdatePlan(open.id);
		expect(back).toMatchObject({ kind: 'rollback', state: 'proposed' });
		expect((await client.declineImageUpdatePlan(back.id)).state).toBe('declined');
		expect((await client.imageUpdatePlan(open.id)).id).toBe(open.id);
	});
	it('refuses approval of a foreign service plan with 409', async () => {
		const foreign = (await client.imageUpdatePlans()).find((p) => p.route === 'report-only')!;
		await expect(client.approveImageUpdatePlan(foreign.id, foreign.digest)).rejects.toMatchObject({ status: 409 });
	});
	it('lists built offers from image builds as never auto', async () => {
		const built = (await client.imageUpdatePlans()).find((p) => p.kind === 'built')!;
		expect(built.source).toBe('imagebuild');
		expect(built.auto ?? false).toBe(false);
	});
	it('checks a service and reports the message', async () => {
		expect((await client.checkImageUpdate('svc-mock-1')).message).toBeTruthy();
	});
});

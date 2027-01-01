import type { ImageUpdatePlan, ImageUpdatePolicy } from './api';
import type { MessageKey, Params } from './i18n';

export type ImageUpdateAction = 'approve' | 'apply' | 'decline' | 'rollback';

type Translate = (key: MessageKey, params?: Params) => string;

const pick = (names: Record<string, MessageKey>, value: string): MessageKey => (Object.hasOwn(names, value) ? names[value] : 'iuUnknown');

const modes: Record<string, MessageKey> = { manual: 'iuModeManual', notify: 'iuModeNotify', auto: 'iuModeAuto' };
const tracks: Record<string, MessageKey> = { digest: 'iuTrackDigest', patch: 'iuTrackPatch', minor: 'iuTrackMinor', major: 'iuTrackMajor' };
const days: Record<string, MessageKey> = { mon: 'iuDayMon', tue: 'iuDayTue', wed: 'iuDayWed', thu: 'iuDayThu', fri: 'iuDayFri', sat: 'iuDaySat', sun: 'iuDaySun' };

export const kindName = (kind: string) => pick({ digest: 'iuKindDigest', patch: 'iuKindPatch', minor: 'iuKindMinor', major: 'iuKindMajor', built: 'iuKindBuilt', rollback: 'iuKindRollback' }, kind);
export const sourceName = (source: string) => pick({ registry: 'iuSourceRegistry', imagebuild: 'iuSourceBuild', rollback: 'iuKindRollback' }, source);
export const routeName = (route: string) => pick({ 'service-update': 'iuRouteService', planner: 'iuRoutePlanner', 'report-only': 'iuRouteReport' }, route);
export const runnerName = (runtime: string) => pick({ container: 'iuRunnerContainer', native: 'iuRunnerNative' }, runtime);

/** A missing policy means manual (DELETE on the policy route has the same result). */
export function policySummary(p: ImageUpdatePolicy | undefined, t: Translate): string {
	if (!p?.mode || p.mode === 'manual') return t('iuModeManual');
	const windows = (p.windows ?? []).map((w) => {
		const on = w.days?.length ? w.days.map((d) => t(pick(days, d))).join(', ') : t('iuDaily');
		const text = t('iuWindow', { days: on, start: w.start, minutes: String(w.durationMinutes) });
		return w.zone ? `${text} (${w.zone})` : text;
	});
	const track = p.track && Object.hasOwn(tracks, p.track) ? t(tracks[p.track]) : '';
	return [t(pick(modes, p.mode)), track, ...windows].filter(Boolean).join(' · ');
}

/**
 * The actions worth offering. Approval is hidden for plans the API refuses with
 * policy_conflict (Galera plans use the planner; foreign services are report-only).
 */
export function planActions(p: Pick<ImageUpdatePlan, 'state' | 'route' | 'kind'>): ImageUpdateAction[] {
	if (p.state === 'proposed') return p.route === 'service-update' ? ['approve', 'decline'] : ['decline'];
	if (p.state === 'approved') return ['apply', 'decline'];
	if (p.state === 'succeeded' && p.kind !== 'rollback') return ['rollback'];
	return [];
}

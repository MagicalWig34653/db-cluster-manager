// Common schedules to choose from, so that nobody has to type cron fields.
import type { MessageKey, Params } from './i18n';

export const schedulePresets: { value: string; label: MessageKey }[] = [
	{ value: '0 * * * *', label: 'schedHourly' },
	{ value: '0 */6 * * *', label: 'schedSixHours' },
	{ value: '0 2 * * *', label: 'schedDaily2' },
	{ value: '30 2 * * *', label: 'schedDaily230' },
	{ value: '0 3 * * *', label: 'schedDaily3' },
	{ value: '0 23 * * *', label: 'schedDaily23' },
	{ value: '0 3 * * 0', label: 'schedWeekly' },
	{ value: '0 3 1 * *', label: 'schedMonthly' }
];

const normal = (spec: string) => spec.trim().split(/\s+/).join(' ');

export const presetOf = (spec: string) => schedulePresets.find((p) => p.value === normal(spec));

export function scheduleText(spec: string, t: (key: MessageKey, params?: Params) => string): string {
	const preset = presetOf(spec);
	return preset ? t(preset.label) : t('schedCustomShown', { cron: spec });
}

/** Zone names to choose from; a stored name the browser does not list stays available. */
export function timezones(current: string): string[] {
	const all = ['UTC', ...Intl.supportedValuesOf('timeZone').filter((z) => z !== 'UTC')];
	return current && !all.includes(current) ? [current, ...all] : all;
}

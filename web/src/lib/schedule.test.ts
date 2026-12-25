import { describe, expect, it } from 'vitest';
import { presetOf, scheduleText, timezones } from './schedule';
import { translate, type MessageKey } from './i18n';

const de = (k: MessageKey, p?: Record<string, string | number>) => translate('de', k, p);

describe('schedules', () => {
	it('knows the common ones, ignoring spacing', () => {
		expect(presetOf(' 0  2 * * * ')?.value).toBe('0 2 * * *');
		expect(presetOf('5 4 * * 2')).toBeUndefined();
	});
	it('reads in words and keeps an unusual expression visible', () => {
		expect(scheduleText('0 2 * * *', de)).toBe('Jeden Tag um 02:00');
		expect(scheduleText('5 4 * * 2', de)).toBe('Eigener Zeitplan: 5 4 * * 2');
	});
	it('offers zones to choose, including the stored one', () => {
		expect(timezones('Europe/Berlin')).toContain('Europe/Berlin');
		expect(timezones('UTC')).not.toContain('');
		expect(timezones('Etc/Somewhere')[0]).toBe('Etc/Somewhere');
	});
});

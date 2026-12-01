import { describe, expect, it } from 'vitest';
import type { HostSource } from './api';
import { draftOf, sourceInput, validateRestore, validateSource } from './hostsource';

const src: HostSource = { id: 's1', name: 'etc', kind: 'managed-host', transport: 'agent', hostId: 'h1', paths: ['/etc'], backend: 'sftp', repository: 'sftp:u@h:/r', schedule: '0 3 * * *', runtime: 'native' };

describe('host source form', () => {
	it('round-trips a source without changes and sends no secret', () => {
		const out = sourceInput(src, draftOf(src));
		expect(out).toMatchObject({ id: 's1', hostId: 'h1', kind: 'managed-host', paths: ['/etc'], schedule: '0 3 * * *' });
		expect('password' in out).toBe(false);
	});
	it('sends a typed password and clears emptied optional fields', () => {
		const d = { ...draftOf(src), schedule: '', password: 'x' };
		const out = sourceInput(src, d);
		expect(out.password).toBe('x');
		expect('schedule' in out).toBe(false);
	});
	it('validates name, paths, schedule and subset', () => {
		expect(validateSource({ ...draftOf(src), name: ' ', paths: 'rel', schedule: 'a b', checkSubset: '5' })).toEqual(['hostBackupsErrName', 'hostBackupsErrPaths', 'hostBackupsErrSchedule', 'hostBackupsErrSubset']);
		expect(validateSource({ ...draftOf(src), schedule: '*/15 1-5 * * 1,3', checkSubset: '5%' })).toEqual([]);
	});
	it('validates a restore request', () => {
		expect(validateRestore('', 'x')).toEqual(['hostBackupsErrSnapshot', 'hostBackupsErrTarget']);
		expect(validateRestore('1a2b', '/srv/new')).toEqual([]);
	});
});

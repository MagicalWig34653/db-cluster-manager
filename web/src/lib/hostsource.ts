// Form logic of the restic host-source edit and restore views. The checks mirror
// what the manager enforces so that obvious mistakes are shown before a request.
import type { HostSource, HostSourceInput } from './api';
import type { MessageKey } from './i18n';

export interface HostSourceDraft { name: string; paths: string; excludes: string; repository: string; schedule: string; checkSubset: string; password: string }

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);
const cronField = /^(\*|\d+(-\d+)?)(\/\d+)?(,(\*|\d+(-\d+)?)(\/\d+)?)*$/;

export const draftOf = (s: HostSource): HostSourceDraft => ({
	name: s.name, paths: s.paths.join('\n'), excludes: (s.excludes ?? []).join('\n'), repository: s.repository, schedule: s.schedule ?? '', checkSubset: s.checkSubset ?? '', password: ''
});

export function validateSource(d: HostSourceDraft): MessageKey[] {
	const errors: MessageKey[] = [];
	if (!d.name.trim()) errors.push('hostBackupsErrName');
	const paths = lines(d.paths);
	if (!paths.length || paths.some((p) => !p.startsWith('/'))) errors.push('hostBackupsErrPaths');
	const sched = d.schedule.trim();
	if (sched && !(sched.split(/\s+/).length === 5 && sched.split(/\s+/).every((f) => cronField.test(f)))) errors.push('hostBackupsErrSchedule');
	const subset = d.checkSubset.trim();
	if (subset && !/^\d{1,3}(\.\d+)?%$/.test(subset)) errors.push('hostBackupsErrSubset');
	return errors;
}

/** The stored source with the edited fields; a secret is only sent when typed. */
export function sourceInput(cur: HostSource, d: HostSourceDraft): HostSourceInput {
	const { schedule: _s, checkSubset: _c, excludes: _e, ...rest } = cur;
	const out: HostSourceInput = { ...rest, name: d.name.trim(), paths: lines(d.paths), repository: d.repository.trim() };
	if (lines(d.excludes).length) out.excludes = lines(d.excludes);
	if (d.schedule.trim()) out.schedule = d.schedule.trim().replace(/\s+/g, ' ');
	if (d.checkSubset.trim()) out.checkSubset = d.checkSubset.trim();
	if (d.password !== '') out.password = d.password;
	return out;
}

export function validateRestore(snapshot: string, target: string): MessageKey[] {
	const errors: MessageKey[] = [];
	if (!/^[A-Za-z0-9]+$/.test(snapshot.trim())) errors.push('hostBackupsErrSnapshot');
	if (!target.trim().startsWith('/')) errors.push('hostBackupsErrTarget');
	return errors;
}

import type { BackupCopy } from './api';

const newestFirst = (a: BackupCopy, b: BackupCopy) => Date.parse(b.finishedAt ?? b.startedAt) - Date.parse(a.finishedAt ?? a.startedAt);

/** Copies a restore into a new cluster may start from: succeeded copies of every cluster, newest first. */
export function restorableCopies(copies: BackupCopy[]): BackupCopy[] {
	return copies.filter((c) => c.status === 'succeeded').sort(newestFirst);
}

/** Copies a restore may start from: succeeded copies of the cluster, newest first. */
export function copyChoices(copies: BackupCopy[], cluster: string): BackupCopy[] {
	return restorableCopies(copies.filter((c) => c.cluster === cluster));
}

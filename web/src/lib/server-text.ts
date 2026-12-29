// The words for what servers.ts derives.

import type { MessageKey } from './i18n';
import type { Host } from './api';
import { relativeAge } from './format';
import { locale, t } from './locale.svelte';
import type { Problem, ServiceRow } from './servers';

/** `rows` are the server's services; they give a disturbed one the name shown elsewhere. */
export function problemText(p: Problem, rows: ServiceRow[] = []): string {
	switch (p.kind) {
		case 'down':
			return t('srvDown');
		case 'silent': {
			const ago = relativeAge(p.since, locale.value);
			return ago ? t('srvSilentSince', { ago }) : t('srvSilent');
		}
		case 'outdated':
			return t('srvOutdated');
		case 'unhealthy':
			return t('srvUnhealthy', { names: [...new Set(p.services.map((key) => {
				const row = rows.find((r) => r.key === key);
				return row ? serviceName(row) : key;
			}))].join(', ') });
		case 'disk':
			return t('srvDiskFull', { percent: p.percent });
		case 'memory':
			return t('srvMemoryFull', { percent: p.percent });
		case 'security':
			return p.count === 1 ? t('srvSecurityOne') : t('srvSecurityMany', { count: p.count });
		case 'reboot':
			return t('srvReboot');
	}
}

/** The one-word state of a server without problems. */
export function calmText(h: Host): string {
	if (h.enrollment === 'discovered') return t('srvNotSetUp');
	if (h.enrollment === 'revoked') return t('srvRevoked');
	return h.reporting === 'current' ? t('srvRunning') : t('srvWaiting');
}

export const serviceName = (s: ServiceRow) => (s.kind === 'manager' ? t('srvKindManager') : s.label);

export const servicesCount = (n: number) => (n === 0 ? t('srvServicesNone') : n === 1 ? t('srvServicesOne') : t('srvServicesMany', { count: n }));

export function bytes(n: number | undefined): string {
	if (n === undefined) return t('srvUnknown');
	const gib = n / 2 ** 30;
	return `${new Intl.NumberFormat(locale.value, { maximumFractionDigits: gib < 10 ? 1 : 0 }).format(gib)} GB`;
}

const capability: Record<string, MessageKey> = { 'docker-objects': 'capDockerObjects', 'galera-steps': 'capGaleraSteps', 'host-report': 'capHostReport', restic: 'capRestic', patch: 'capPatch' };

/** What an agent can do, in words; reserved names that no agent claims yet are left out. */
export const capabilityText = (codes: string[]) => codes.flatMap((c) => (capability[c] ? [t(capability[c])] : [])).join(', ');

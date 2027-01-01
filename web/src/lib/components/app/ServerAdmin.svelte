<script lang="ts">
	import { api, asApiError, type ApiError, type Host } from '../../api';
	import { dateTime, relativeAge } from '../../format';
	import type { MessageKey } from '../../i18n';
	import { locale, t } from '../../locale.svelte';
	import { canEnroll, canRevoke } from '../../operations';
	import { canEnterMaintenance, canLeaveMaintenance } from '../../platform';
	import { capabilityText } from '../../server-text';
	import { serverName } from '../../servers';
	import * as Alert from '../ui/alert/index.js';
	import { Button } from '../ui/button/index.js';
	import ErrorNotice from './ErrorNotice.svelte';
	import Freshness from './Freshness.svelte';
	import Help from './Help.svelte';
	import HostRuntimes from './HostRuntimes.svelte';
	import MaintenancePanel from './MaintenancePanel.svelte';
	import Unverified from './Unverified.svelte';

	// Everything that changes what the manager may do on one server.
	let { host, onchange }: { host: Host; onchange: () => void } = $props();

	const enrollLabel: Record<string, MessageKey> = { discovered: 'enrollDiscovered', enrolled: 'enrollEnrolled', revoked: 'enrollRevoked' };
	let panel = $state<'maintenance' | 'runtimes' | undefined>();
	let confirming = $state(false);
	let busy = $state(false);
	let error = $state<ApiError | undefined>();

	async function act(action: 'enroll' | 'revoke') {
		busy = true;
		error = undefined;
		try {
			await api.setEnrollment(host.nodeId, action);
			onchange();
		} catch (e) {
			error = asApiError(e);
		} finally {
			busy = false;
			confirming = false;
		}
	}
</script>

<p class="text-sm">
	{t(enrollLabel[host.enrollment])}{#if host.spare} · {t('hostReserve')}{/if}
</p>
<div class="mt-2 flex flex-wrap gap-2">
	{#if canEnroll(host)}
		<Button disabled={busy} onclick={() => act('enroll')}>{t('enrollAction')}</Button>
	{/if}
	{#if canEnterMaintenance(host) || canLeaveMaintenance(host)}
		<Button variant="outline" aria-expanded={panel === 'maintenance'} onclick={() => (panel = panel === 'maintenance' ? undefined : 'maintenance')}>{t('mntAction')}</Button>
	{/if}
	<Button variant="outline" aria-expanded={panel === 'runtimes'} onclick={() => (panel = panel === 'runtimes' ? undefined : 'runtimes')}>{t('hostsRuntimesAction')}</Button>
	{#if canRevoke(host) && !confirming}
		<Button variant="outline" disabled={busy} onclick={() => (confirming = true)}>{t('revokeAction')}</Button>
	{/if}
</div>
{#if error}<div class="mt-2" aria-live="polite"><ErrorNotice {error} /></div>{/if}
{#if confirming}
	<Alert.Root variant="destructive" class="mt-3">
		<Alert.Description class="space-y-2">
			<p>{t('revokeConfirm', { host: serverName(host) })}</p>
			<Unverified panel />
			<div class="flex flex-wrap gap-2">
				<Button variant="destructive" disabled={busy} onclick={() => act('revoke')}>{t('srvDisconnectYes')}</Button>
				<Button variant="ghost" onclick={() => (confirming = false)}>{t('cancel')}</Button>
			</div>
		</Alert.Description>
	</Alert.Root>
{/if}
{#if panel === 'runtimes'}
	<div class="mt-4"><HostRuntimes {host} {onchange} /></div>
{:else if panel === 'maintenance'}
	<div class="mt-4">{#key String(!!host.maintenance)}<MaintenancePanel {host} {onchange} />{/key}</div>
{/if}

<details class="mt-4 text-sm">
	<summary class="min-h-11 cursor-pointer py-2 underline underline-offset-4">{t('srvTech')}</summary>
	<dl class="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[max-content_1fr] [&_dd]:min-w-0 [&_dd]:break-words [&_dt]:text-muted-foreground">
		<dt>{t('colSwarm')}</dt><dd class="font-mono text-xs">{host.swarm}</dd>
		<dt>{t('colAgentIdentity')}</dt><dd>{host.agentIdentity ? t('identityRecorded') : t('identityNone')}</dd>
		<dt>{t('dockerLabel')}</dt><dd>{host.engineVersion ?? t('stateUnknown')}</dd>
		<dt>{t('colAgentVersion')}</dt><dd>{host.agentVersion ?? t('stateUnknown')}</dd>
		<dt>{t('colAgentRuntime')}</dt>
		<dd>
			{#each host.agents ?? [] as a (a.runtime)}
				<span class="mr-1 inline-block rounded border px-1.5 py-0.5 text-xs" data-testid="runtime-badge">{t(a.runtime === 'native' ? 'runtimeNative' : 'runtimeContainer')}{#if capabilityText(a.capabilities)}: {capabilityText(a.capabilities)}{/if}</span>
			{:else}
				<span class="text-muted-foreground">{t('runtimeNone')}</span>
			{/each}
			{#if host.agentReportError}<p class="mt-1 font-medium text-destructive">{t('runtimeMismatch', { error: host.agentReportError })}</p>{/if}
		</dd>
		<dt>{t('colAgentSeen')}</dt>
		<dd>{#if host.agentSeenAt}<time datetime={host.agentSeenAt} title={dateTime(host.agentSeenAt, locale.value)}>{relativeAge(host.agentSeenAt, locale.value)}</time>{:else}<span class="text-muted-foreground">{t('agentNeverSeen')}</span>{/if}</dd>
		<dt>{t('colLastObserved')}</dt><dd><Freshness at={host.observedAt} /></dd>
	</dl>
</details>
<Help class="mt-2"><p>{t('hostsHint')}</p><p>{t('hostsAgentNote')}</p><p>{t('hostsRuntimeNote')}</p></Help>

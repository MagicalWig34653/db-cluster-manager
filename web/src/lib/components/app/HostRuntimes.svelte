<script lang="ts">
	import Unverified from './Unverified.svelte';
	import { api, asApiError, type AgentRuntime, type ApiError, type Host } from '../../api';
	import { t, locale } from '../../locale.svelte';
	import { dateTime } from '../../format';
	import { capabilityText } from '../../server-text';
	import ErrorNotice from './ErrorNotice.svelte';
	import * as Alert from '../ui/alert/index.js';
	import * as Table from '../ui/table/index.js';
	import { Button } from '../ui/button/index.js';

	let { host, onchange }: { host: Host; onchange: () => void } = $props();
	const name = $derived(host.hostname ?? host.nodeId);
	let confirming = $state<AgentRuntime | undefined>();
	let busy = $state(false);
	let error = $state<ApiError | undefined>();

	async function revoke(runtime: AgentRuntime) {
		busy = true; error = undefined;
		try { await api.revokeAgentRuntime(host.nodeId, runtime); confirming = undefined; onchange(); }
		catch (e) { error = asApiError(e); }
		finally { busy = false; }
	}
	const runtimeName = (r: AgentRuntime) => t(r === 'native' ? 'runtimeFullNative' : 'runtimeFullContainer');
</script>

<section class="space-y-3 rounded-lg border p-4" aria-label={t('hostsRuntimesTitle', { host: name })}>
	<h2 class="text-base font-medium">{t('hostsRuntimesTitle', { host: name })}</h2>
	<Unverified panel />
	{#if host.agentReportError}<p class="text-sm font-medium text-destructive">{t('runtimeMismatch', { error: host.agentReportError })}</p>{/if}
	{#if !host.agents?.length}
		<p class="text-sm text-muted-foreground">{t('hostsRuntimeNone')}</p>
	{:else}
		<div class="overflow-x-auto">
		<Table.Root>
			<Table.Header><Table.Row>
				<Table.Head>{t('hostsRuntimeSlot')}</Table.Head><Table.Head>{t('hostsRuntimeCert')}</Table.Head><Table.Head>{t('hostsRuntimeCaps')}</Table.Head><Table.Head></Table.Head>
			</Table.Row></Table.Header>
			<Table.Body>
				{#each host.agents as a (a.runtime)}
					<Table.Row>
						<Table.Cell class="font-medium">{runtimeName(a.runtime)}</Table.Cell>
						<Table.Cell>{a.identity ? t('hostsRuntimeCertYes') : t('hostsRuntimeCertNo')}
							{#if a.identity && a.certificateExpiresAt}<div class="text-xs text-muted-foreground">{t('hostsRuntimeExpires', { when: dateTime(a.certificateExpiresAt, locale.value) ?? a.certificateExpiresAt })}</div>{/if}</Table.Cell>
						<Table.Cell class="whitespace-normal text-sm">{capabilityText(a.capabilities) || '—'}</Table.Cell>
						<Table.Cell>{#if a.identity && host.enrollment === 'enrolled' && confirming !== a.runtime}<Button size="sm" variant="outline" disabled={busy} onclick={() => (confirming = a.runtime)}>{t('hostsRuntimeRevoke')}</Button>{/if}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
		</div>
	{/if}
	{#if confirming}
		<Alert.Root variant="destructive">
			<Alert.Description class="space-y-2">
				<p>{t('hostsRuntimeRevokeConfirm', { runtime: runtimeName(confirming), host: name })}</p>
				<div class="flex gap-2">
					<Button size="sm" variant="destructive" disabled={busy} onclick={() => confirming && revoke(confirming)}>{t('revokeYes')}</Button>
					<Button size="sm" variant="ghost" onclick={() => (confirming = undefined)}>{t('cancel')}</Button>
				</div>
			</Alert.Description>
		</Alert.Root>
	{/if}
	{#if error}<ErrorNotice {error} />{/if}
	<p class="text-xs text-muted-foreground">{t('hostsRuntimeCertNote')}</p>
</section>

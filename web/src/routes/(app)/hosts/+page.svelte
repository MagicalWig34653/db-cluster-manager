<script lang="ts">
	import Help from '../../../lib/components/app/Help.svelte';
	import StateView from '../../../lib/components/app/StateView.svelte';

	import { api, asApiError, type ApiError, type Host } from '../../../lib/api';
	import { load } from '../../../lib/load.svelte';
	import { locale, t } from '../../../lib/locale.svelte';
	import { dateTime, relativeAge } from '../../../lib/format';
	import type { MessageKey } from '../../../lib/i18n';
	import { canEnroll, canRevoke } from '../../../lib/operations';
	import { canEnterMaintenance, canLeaveMaintenance, maintenanceState } from '../../../lib/platform';
	import * as Table from '../../../lib/components/ui/table/index.js';
	import * as Alert from '../../../lib/components/ui/alert/index.js';
	import { Button } from '../../../lib/components/ui/button/index.js';
	import PageHeader from '../../../lib/components/app/PageHeader.svelte';
	import Freshness from '../../../lib/components/app/Freshness.svelte';
	import Status from '../../../lib/components/app/Status.svelte';
	import ApiGate from '../../../lib/components/app/ApiGate.svelte';
	import ErrorNotice from '../../../lib/components/app/ErrorNotice.svelte';
	import Loading from '../../../lib/components/app/Loading.svelte';
	import Unverified from '../../../lib/components/app/Unverified.svelte';
	import HostRuntimes from '../../../lib/components/app/HostRuntimes.svelte';
	import MaintenancePanel from '../../../lib/components/app/MaintenancePanel.svelte';

	const hosts = load(api.hosts);
	const enrollLabel: Record<string, MessageKey> = {
		discovered: 'enrollDiscovered',
		enrolled: 'enrollEnrolled',
		revoked: 'enrollRevoked'
	};
	// Swarm node status maps to the shared state vocabulary; anything else is unknown.
	const nodeState = (s?: string) => (s === 'ready' ? 'healthy' : s === 'down' ? 'unavailable' : 'unknown');

	let maintHost = $state<string | undefined>(); // nodeId whose maintenance panel is open
	let busy = $state<string | undefined>(); // nodeId of the running action
	let runtimesHost = $state<string | undefined>(); // nodeId whose runtime panel is open
	let revoking = $state<string | undefined>(); // nodeId awaiting confirmation
	let error = $state<{ node: string; error: ApiError } | undefined>();
	async function act(h: Host, action: 'enroll' | 'revoke') {
		busy = h.nodeId;
		error = undefined;
		try {
			await api.setEnrollment(h.nodeId, action);
			hosts.refresh();
		} catch (e) {
			error = { node: h.nodeId, error: asApiError(e) };
		} finally {
			busy = undefined;
			revoking = undefined;
		}
	}
</script>

<PageHeader title={t('navHosts')} intro={t('hostsIntro')} />

{#if hosts.state.status === 'loading'}
	<Loading />
{:else if hosts.state.status === 'error'}
	<ApiGate error={hosts.state.error} retry={hosts.reload} />
{:else if hosts.state.value.length === 0}
	<StateView kind="empty" message="hostsEmpty" hint="hostsEmptyNext" action={{ href: '/swarms', label: 'toSwarms' }} />
{:else}
	<div class="overflow-x-auto rounded-lg border">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>{t('colHost')}</Table.Head>
					<Table.Head>{t('colSwarm')}</Table.Head>
					<Table.Head>{t('colEnrollment')}</Table.Head>
					<Table.Head>{t('colState')}</Table.Head>
					<Table.Head>{t('colAgentIdentity')}</Table.Head>
					<Table.Head>{t('dockerLabel')}</Table.Head>
					<Table.Head>{t('colAgentVersion')}</Table.Head>
					<Table.Head>{t('colAgentRuntime')}</Table.Head>
					<Table.Head>{t('colAgentSeen')}</Table.Head>
					<Table.Head>{t('colLastObserved')}</Table.Head>
					<Table.Head>{t('colActions')}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each hosts.state.value as h (h.swarm + '/' + h.nodeId)}
					<Table.Row>
						<Table.Cell class="font-medium">
							{h.hostname ?? h.nodeId}
							{#if h.spare}<span class="ml-1 text-xs text-muted-foreground">({t('spare')})</span>{/if}
						</Table.Cell>
						<Table.Cell class="font-mono text-xs">{h.swarm}</Table.Cell>
						<Table.Cell>{t(enrollLabel[h.enrollment])}</Table.Cell>
						<Table.Cell>
							<Status value={nodeState(h.state)} />
							{#if h.maintenance}<p class="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">{maintenanceState(h) === 'ready' ? t('mntReady') : t('mntInProgress')}</p>{/if}
						</Table.Cell>
						<Table.Cell>{h.agentIdentity ? t('identityRecorded') : t('identityNone')}</Table.Cell>
						<Table.Cell class="font-mono text-xs">{h.engineVersion ?? t('stateUnknown')}</Table.Cell>
						<Table.Cell class="font-mono text-xs">{h.agentVersion ?? t('stateUnknown')}</Table.Cell>
						<Table.Cell>
							{#each h.agents ?? [] as a (a.runtime)}
								<span class="mr-1 inline-block rounded border px-1.5 py-0.5 text-xs" title={a.capabilities.join(', ')} data-testid="runtime-badge">{t(a.runtime === 'native' ? 'runtimeNative' : 'runtimeContainer')}{#if a.capabilities.length > 0}: {a.capabilities.join(', ')}{/if}</span>
							{:else}
								<span class="text-xs text-muted-foreground">{t('runtimeNone')}</span>
							{/each}
							{#if h.agentReportError}<p class="mt-1 text-xs font-medium text-destructive">{t('runtimeMismatch', { error: h.agentReportError })}</p>{/if}
						</Table.Cell>
						<Table.Cell>{#if h.agentSeenAt}<time class="text-xs" datetime={h.agentSeenAt} title={dateTime(h.agentSeenAt, locale.value)}>{relativeAge(h.agentSeenAt, locale.value)}</time>{:else}<span class="text-xs text-muted-foreground">{t('agentNeverSeen')}</span>{/if}</Table.Cell>
						<Table.Cell><Freshness at={h.observedAt} /></Table.Cell>
						<Table.Cell>
							<div class="flex flex-wrap gap-2">
								{#if canEnroll(h)}
									<Button size="sm" variant="outline" disabled={busy !== undefined} onclick={() => act(h, 'enroll')}>{t('enrollAction')}</Button>
								{/if}
								{#if canEnterMaintenance(h) || canLeaveMaintenance(h)}
									<Button size="sm" variant="outline" aria-expanded={maintHost === h.nodeId} onclick={() => (maintHost = maintHost === h.nodeId ? undefined : h.nodeId)}>{t('mntAction')}</Button>
								{/if}
								<Button size="sm" variant="outline" aria-expanded={runtimesHost === h.nodeId} onclick={() => (runtimesHost = runtimesHost === h.nodeId ? undefined : h.nodeId)}>{t('hostsRuntimesAction')}</Button>
								{#if canRevoke(h) && revoking !== h.nodeId}
									<Button size="sm" variant="outline" disabled={busy !== undefined} onclick={() => (revoking = h.nodeId)}>{t('revokeAction')}</Button>
								{/if}
							</div>
							{#if error?.node === h.nodeId}<div class="mt-2" aria-live="polite"><ErrorNotice error={error.error} /></div>{/if}
						</Table.Cell>
					</Table.Row>
					<!-- A row of its own: the confirmation never widens a column and re-lays out the table. -->
					{#if revoking === h.nodeId}
						<Table.Row>
							<Table.Cell colspan={11}>
								<Alert.Root variant="destructive">
									<Alert.Description class="space-y-2">
										<p>{t('revokeConfirm', { host: h.hostname ?? h.nodeId })}</p>
										<Unverified panel />
										<div class="flex gap-2">
											<Button size="sm" variant="destructive" disabled={busy !== undefined} onclick={() => act(h, 'revoke')}>{t('revokeYes')}</Button>
											<Button size="sm" variant="ghost" onclick={() => (revoking = undefined)}>{t('cancel')}</Button>
										</div>
									</Alert.Description>
								</Alert.Root>
							</Table.Cell>
						</Table.Row>
					{/if}
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
	{#if runtimesHost}
		{@const rh = hosts.state.value.find((x) => x.nodeId === runtimesHost)}
		{#if rh}<div class="mt-4">{#key rh.nodeId}<HostRuntimes host={rh} onchange={hosts.refresh} />{/key}</div>{/if}
	{/if}
	{#if maintHost}
		{@const mh = hosts.state.value.find((x) => x.nodeId === maintHost)}
		{#if mh}<div class="mt-4">{#key mh.nodeId + String(!!mh.maintenance)}<MaintenancePanel host={mh} onchange={hosts.refresh} />{/key}</div>{/if}
	{/if}
	<p class="mt-3 text-sm text-muted-foreground">{t('hostsShort')}</p>
	<Help><p>{t('hostsHint')}</p><p>{t('hostsAgentNote')}</p><p>{t('hostsRuntimeNote')}</p></Help>
{/if}

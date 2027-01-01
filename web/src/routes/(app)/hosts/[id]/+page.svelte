<script lang="ts">
	import { Button } from '../../../../lib/components/ui/button/index.js';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleDashed from '@lucide/svelte/icons/circle-dashed';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { api, type PatchHostSummary } from '../../../../lib/api';
	import { dateTime, relativeAge } from '../../../../lib/format';
	import { load } from '../../../../lib/load.svelte';
	import { locale, t } from '../../../../lib/locale.svelte';
	import { percent, problemsOf, serverName, servicesOf, upsOf, type ServiceRow } from '../../../../lib/servers';
	import { bytes, calmText, problemText, serviceName } from '../../../../lib/server-text';
	import ApiGate from '../../../../lib/components/app/ApiGate.svelte';
	import Loading from '../../../../lib/components/app/Loading.svelte';
	import ServerAdmin from '../../../../lib/components/app/ServerAdmin.svelte';
	import ServerHistory from '../../../../lib/components/app/ServerHistory.svelte';
	import ServerUpdates from '../../../../lib/components/app/ServerUpdates.svelte';
	import StateView from '../../../../lib/components/app/StateView.svelte';

	const id = $derived(page.params.id ?? '');
	const hosts = load(api.hostList);
	const clusters = load(api.clusters);
	const ups = load(api.upsList);
	onMount(() => {
		const timer = setInterval(() => {
			hosts.refresh();
			clusters.refresh();
		}, 15000);
		return () => clearInterval(timer);
	});

	const host = $derived(hosts.state.status === 'ok' ? hosts.state.value.items.find((h) => h.nodeId === id) : undefined);
	let updates = $state<PatchHostSummary | undefined>();

	const stateText = (s: ServiceRow) =>
		s.state === 'problem' ? t('srvDisturbed') : s.state === 'stopped' ? t('srvStopped') : s.total > 1 ? t('srvRunningOf', { running: s.running, total: s.total }) : t('srvRunning');
	const kindText = { database: 'srvKindDatabase', service: 'srvKindService', container: 'srvKindContainer', manager: 'srvKindService' } as const;
	const uptime = (s: number) =>
		s >= 2 * 86400 ? t('srvUpDays', { count: Math.floor(s / 86400) }) : s >= 2 * 3600 ? t('srvUpHours', { count: Math.floor(s / 3600) }) : s >= 120 ? t('srvUpMinutes', { count: Math.floor(s / 60) }) : t('srvUpMinute');
</script>

<a href="/hosts" class="inline-flex min-h-11 items-center gap-1.5 text-sm underline underline-offset-4"><ArrowLeft class="size-4" aria-hidden="true" />{t('srvBack')}</a>

{#if hosts.state.status === 'loading'}
	<h1 id="page-title" tabindex="-1" class="sr-only">{t('navHosts')}</h1>
	<Loading />
{:else if hosts.state.status === 'error'}
	<h1 id="page-title" tabindex="-1" class="mb-4 text-2xl font-semibold tracking-tight">{t('navHosts')}</h1>
	<ApiGate error={hosts.state.error} retry={hosts.reload} />
{:else if hosts.state.value.withheld}
	<h1 id="page-title" tabindex="-1" class="mb-4 text-2xl font-semibold tracking-tight">{t('navHosts')}</h1>
	<StateView kind="empty" message="srvNoRight" hint="srvNoRightNext" />
{:else if !host}
	<h1 id="page-title" tabindex="-1" class="mb-4 text-2xl font-semibold tracking-tight">{t('navHosts')}</h1>
	<StateView kind="empty" message="srvNotFound" action={{ href: '/hosts', label: 'srvBack' }} />
{:else}
	{@const managed = host.enrollment === 'enrolled'}
	{@const report = managed ? host.report : undefined}
	{@const problems = managed ? problemsOf(host, updates) : []}
	{@const power = upsOf(host, ups.state.status === 'ok' ? ups.state.value.items : [])}
	<h1 id="page-title" tabindex="-1" class="break-words text-2xl font-semibold tracking-tight outline-none">{serverName(host)}</h1>
	<div class="mt-1 space-y-0.5" aria-live="polite">
		{#if problems.length === 0}
			<p class="flex items-center gap-1.5">
				{#if host.reporting === 'current'}<CircleCheck class="size-5 shrink-0 text-green-700 dark:text-green-400" aria-hidden="true" />{:else}<CircleDashed class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />{/if}
				{calmText(host)}
			</p>
		{:else}
			{#each problems as p (p.kind)}
				<p class="flex items-start gap-1.5 font-medium text-destructive"><TriangleAlert class="mt-0.5 size-5 shrink-0" aria-hidden="true" />{problemText(p, servicesOf(host, clusters.state.status === 'ok' ? clusters.state.value : []))}</p>
			{/each}
		{/if}
	</div>
	{#if host.reporting === 'silent' && host.report}<p class="mt-3 rounded-lg border border-destructive p-3 text-sm">{t('srvOldData', { time: dateTime(host.reportedAt, locale.value) ?? '' })}</p>{/if}
	{#if host.reporting === 'outdated'}<p class="mt-3 rounded-lg border p-3 text-sm">{t('srvOutdatedHelp')}</p>{/if}
	{#if host.enrollment === 'discovered'}<p class="mt-3 rounded-lg border p-3 text-sm">{t('srvNotSetUpHelp')}</p>{/if}
	{#if host.enrollment === 'enrolled' && !host.agentIdentity}
		<!-- "Set up" only allows the agent; it is delivered from the Swarms page. -->
		<div class="mt-3 rounded-lg border p-3 text-sm">
			<p>{t('srvDeployHelp')}</p>
			<Button class="mt-2" href="/swarms">{t('toSwarms')}</Button>
		</div>
	{/if}
	{#if host.maintenance}<p class="mt-3 text-sm font-medium text-amber-700 dark:text-amber-400">{t(host.maintenance.ready ? 'mntReady' : 'mntInProgress')}</p>{/if}

	<div class="mt-5 grid items-start gap-4 lg:grid-cols-2">
		{#if managed}
			<section class="rounded-xl border p-4" aria-labelledby="srv-state">
				<h2 id="srv-state" class="font-semibold">{t('srvStateTitle')}</h2>
				<dl class="mt-3 space-y-3">
					{#each [
						{ label: 'srvCpu', value: report?.cpuRatio === undefined ? undefined : Math.round(report.cpuRatio * 100), detail: report?.cpus ? t('srvCpuCores', { count: report.cpus }) : '' },
						{ label: 'srvMemory', value: percent(report?.memoryUsedBytes, report?.memoryTotalBytes), detail: report?.memoryTotalBytes ? t('srvOfTotal', { used: bytes(report.memoryUsedBytes), total: bytes(report.memoryTotalBytes) }) : '' },
						{ label: 'srvDisk', value: percent(report?.diskUsedBytes, report?.diskTotalBytes), detail: report?.diskTotalBytes ? t('srvOfTotal', { used: bytes(report.diskUsedBytes), total: bytes(report.diskTotalBytes) }) : '' }
					] as const as m (m.label)}
						<div>
							<dt class="flex flex-wrap justify-between gap-x-3 text-sm"><span>{t(m.label)}</span><span class="text-muted-foreground">{m.detail}</span></dt>
							<dd class="mt-1 flex items-center gap-3">
								<span class="h-3 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
									<span class="block h-full rounded-full {m.value !== undefined && m.value > 90 ? 'bg-destructive' : 'bg-primary'}" style="width: {m.value ?? 0}%"></span>
								</span>
								<span class="min-w-16 shrink-0 text-right text-sm font-medium">{m.value === undefined ? t('srvUnknown') : `${m.value} %`}</span>
							</dd>
						</div>
					{/each}
				</dl>
				<div class="mt-3 space-y-0.5 text-sm text-muted-foreground">
					{#if report?.uptimeSeconds && host.reporting === 'current'}<p>{uptime(report.uptimeSeconds)}</p>{/if}
					{#if host.reportedAt}<p>{t('srvLastHeard', { ago: relativeAge(host.reportedAt, locale.value) ?? '' })}</p>{/if}
					{#if power.length > 0}<p>{t('srvPower', { names: power.join(', ') })}</p>{/if}
				</div>
			</section>

			<section class="rounded-xl border p-4" aria-labelledby="srv-runs">
				<h2 id="srv-runs" class="font-semibold">{t('srvWhatRuns')}</h2>
				{#if !report}
					<p class="mt-2 text-sm text-muted-foreground">{calmText(host)}</p>
				{:else if report.containersUnknown}
					<p class="mt-2 text-sm text-muted-foreground">{t('srvServicesUnreadable')}</p>
				{:else}
					{@const services = servicesOf(host, clusters.state.status === 'ok' ? clusters.state.value : [], hosts.state.value.items)}
					{#if services.length === 0}
						<p class="mt-2 text-sm text-muted-foreground">{t('srvNothingRuns')}</p>
					{:else}
						<ul class="mt-2 divide-y">
							{#each services as s (s.key)}
								<li class="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
									<div class="min-w-0">
										<p class="break-words font-medium">{serviceName(s)}</p>
										<p class="break-words text-xs text-muted-foreground">
											{[s.kind === 'manager' ? '' : t(kindText[s.kind]), s.image ?? '', s.ports.length > 0 ? t('srvPorts', { ports: s.ports.map((p) => p.published).join(', ') }) : ''].filter(Boolean).join(' · ')}
										</p>
									</div>
									<p class="text-sm {s.state === 'problem' ? 'font-medium text-destructive' : s.state === 'stopped' ? 'text-muted-foreground' : ''}">{stateText(s)}</p>
								</li>
							{/each}
						</ul>
					{/if}
					{#if report.containersDropped}<p class="text-sm text-muted-foreground">{t('srvMore', { count: report.containersDropped })}</p>{/if}
				{/if}
			</section>

			<section class="rounded-xl border p-4" aria-labelledby="srv-updates">
				<h2 id="srv-updates" class="mb-2 font-semibold">{t('srvUpdates')}</h2>
				{#key host.nodeId}<ServerUpdates nodeId={host.nodeId} onsummary={(s) => (updates = s)} />{/key}
			</section>
		{/if}

		<section class="rounded-xl border p-4" aria-labelledby="srv-admin">
			<h2 id="srv-admin" class="mb-2 font-semibold">{t('srvAdmin')}</h2>
			{#key host.nodeId}<ServerAdmin {host} onchange={hosts.refresh} />{/key}
		</section>

		{#if managed}
			<!-- Last, across both columns: the charts are wide and tall. -->
			<section class="rounded-xl border p-4 lg:col-span-2" aria-labelledby="srv-history">
				<h2 id="srv-history" class="mb-2 font-semibold">{t('srvHistory')}</h2>
				{#key host.swarm + host.nodeId}<ServerHistory swarm={host.swarm} node={host.nodeId} />{/key}
			</section>
		{/if}
	</div>
{/if}

<script lang="ts">
	import { api, type Host } from '../../api';
	import { load } from '../../load.svelte';
	import { locale, t } from '../../locale.svelte';
	import { hourlyLoad, serverName } from '../../servers';
	import ApiGate from './ApiGate.svelte';
	import Loading from './Loading.svelte';
	import StateView from './StateView.svelte';

	let { hosts }: { hosts: Host[] } = $props();

	const hour = 3600_000;
	// The last full hour and the running one.
	const end = Math.ceil(Date.now() / hour) * hour;
	const result = load(() => api.queryMetrics({ selector: 'dcm_host_cpu_ratio', start: end - 23 * hour, end, stepSeconds: 3600, windowSeconds: 3600, func: 'avg' }));

	const clock = (ms: number) => new Intl.DateTimeFormat(locale.value, { hour: '2-digit', minute: '2-digit' }).format(ms);
	const share = (v: number) => Math.round(v * 100);
	// Each cell is the hour that ends at its time.
	const cellTitle = (i: number, v: number) => t('srvLoadHour', { time: clock(end - (24 - i) * hour), percent: share(v) });
</script>

<h2 class="text-lg font-semibold">{t('srvLoadTitle')}</h2>
<p class="mt-1 text-sm text-muted-foreground">{t('srvLoadHint')}</p>

{#if result.state.status === 'loading'}
	<div class="mt-4"><Loading /></div>
{:else if result.state.status === 'error'}
	<div class="mt-4"><ApiGate error={result.state.error} retry={result.reload} /></div>
{:else}
	{@const rows = hosts.map((h) => ({ h, load: hourlyLoad((result.state.status === 'ok' ? result.state.value.series.find((s) => s.labels.host === h.nodeId && s.labels.swarm === h.swarm)?.points : undefined) ?? [], end) }))}
	{#if rows.every((r) => !r.load.peak)}
		<div class="mt-4"><StateView kind="empty" message="srvLoadNone" /></div>
	{:else}
		<ul class="mt-4 space-y-5">
			{#each rows as r (r.h.swarm + '/' + r.h.nodeId)}
				<li>
					<div class="flex flex-wrap items-baseline justify-between gap-x-3">
						<a href="/hosts/{encodeURIComponent(r.h.nodeId)}" class="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{serverName(r.h)}</a>
						<span class="text-sm text-muted-foreground">
							{r.load.peak ? t('srvPeak', { percent: share(r.load.peak.value), time: clock(r.load.peak.time - hour) }) : t('srvLoadNone')}
						</span>
					</div>
					<div class="grid gap-px" style="grid-template-columns: repeat(24, minmax(0, 1fr))" role="img" aria-label="{serverName(r.h)}: {r.load.values.map((v, i) => (v === null ? '' : cellTitle(i, v))).filter(Boolean).join(', ') || t('srvLoadNone')}">
						{#each r.load.values as v, i (i)}
							{#if v === null}
								<span class="h-9 rounded-sm border border-dashed border-border"></span>
							{:else}
								<span class="h-9 rounded-sm" title={cellTitle(i, v)} style="background: color-mix(in oklab, var(--primary) {Math.max(share(v), 6)}%, var(--muted))"></span>
							{/if}
						{/each}
					</div>
				</li>
			{/each}
		</ul>
		<div class="mt-1 flex justify-between text-xs text-muted-foreground" aria-hidden="true">
			<span>{clock(end - 24 * hour)}</span><span>{clock(end - 12 * hour)}</span><span>{clock(end)}</span>
		</div>
	{/if}
{/if}

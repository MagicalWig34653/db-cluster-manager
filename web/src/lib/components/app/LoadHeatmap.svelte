<script lang="ts">
	import { api, type Host } from '../../api';
	import { load } from '../../load.svelte';
	import { locale, t } from '../../locale.svelte';
	import { hourlyLoad, serverName } from '../../servers';
	import { cn } from '../../utils';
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
	// Each cell is one hour; the last one is the running hour.
	const cellText = (server: string, i: number, v: number | null) => {
		const range = { server, from: clock(end - (24 - i) * hour), to: clock(end - (23 - i) * hour) };
		return v === null ? t('srvLoadCellNone', range) : t('srvLoadCell', { ...range, percent: share(v) });
	};

	// The hour whose value is written out. Until one is chosen: the busiest hour
	// of the first server, so that the line shows what the cells offer.
	let picked = $state<{ row: string; i: number }>();

	// One tab stop per server; the arrows move through its day.
	function move(e: KeyboardEvent, row: string, i: number) {
		const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: 23 }[e.key];
		if (to === undefined) return;
		e.preventDefault();
		if (to < 0 || to > 23) return;
		picked = { row, i: to };
		((e.currentTarget as HTMLElement).parentElement!.children[to] as HTMLElement).focus();
	}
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
		{@const busiest = (values: (number | null)[]) => Math.max(0, values.indexOf(Math.max(...values.map((v) => v ?? -1))))}
		{@const first = rows.find((r) => r.load.peak)!}
		{@const chosen = picked ?? { row: first.h.swarm + '/' + first.h.nodeId, i: busiest(first.load.values) }}
		<ul class="mt-4 space-y-5">
			{#each rows as r (r.h.swarm + '/' + r.h.nodeId)}
				{@const key = r.h.swarm + '/' + r.h.nodeId}
				{@const stop = chosen.row === key ? chosen.i : busiest(r.load.values)}
				<li>
					<div class="flex flex-wrap items-baseline justify-between gap-x-3">
						<a href="/hosts/{encodeURIComponent(r.h.nodeId)}" class="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{serverName(r.h)}</a>
						<span class="text-sm text-muted-foreground">
							{r.load.peak ? t('srvPeak', { percent: share(r.load.peak.value), time: clock(r.load.peak.time - hour) }) : t('srvLoadNone')}
						</span>
					</div>
					<!-- Rows of twelve on a phone, of eight on a very narrow one: 24 cells side by side could not be tapped. -->
					<div class="grid grid-cols-8 gap-px min-[360px]:grid-cols-12 sm:grid-cols-[repeat(24,minmax(0,1fr))]" role="group" aria-label={serverName(r.h)}>
						{#each r.load.values as v, i (i)}
							<button
								type="button"
								class={cn(
									'h-11 rounded-sm border focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
									v === null ? 'border-dashed border-muted-foreground/60' : 'border-foreground/20',
									chosen.row === key && chosen.i === i && 'relative z-10 border-foreground ring-2 ring-foreground'
								)}
								style={v === null ? undefined : `background: color-mix(in oklab, var(--primary) ${Math.max(share(v), 6)}%, var(--muted))`}
								aria-label={cellText(serverName(r.h), i, v)}
								aria-pressed={chosen.row === key && chosen.i === i}
								tabindex={i === stop ? 0 : -1}
								onclick={() => (picked = { row: key, i })}
								onkeydown={(e) => move(e, key, i)}
							></button>
						{/each}
					</div>
					<p role="status" class={cn('text-sm font-medium', chosen.row === key && 'mt-2')}>{chosen.row === key ? cellText(serverName(r.h), chosen.i, r.load.values[chosen.i]) : ''}</p>
				</li>
			{/each}
		</ul>
		<div class="mt-1 hidden justify-between text-xs text-muted-foreground sm:flex" aria-hidden="true">
			<span>{clock(end - 24 * hour)}</span><span>{clock(end - 12 * hour)}</span><span>{clock(end)}</span>
		</div>
		<p class="mt-2 text-xs text-muted-foreground sm:hidden">{t('srvLoadRows', { from: clock(end - 24 * hour) })}</p>
	{/if}
{/if}

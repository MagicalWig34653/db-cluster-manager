<script lang="ts">
	import { api, type MetricSeries, type MetricsResult } from '../../api';
	import type { MessageKey } from '../../i18n';
	import { load } from '../../load.svelte';
	import { t } from '../../locale.svelte';
	import { chartRange } from '../../servers';
	import { Button } from '../ui/button/index.js';
	import ApiGate from './ApiGate.svelte';
	import LineChart from './LineChart.svelte';
	import Loading from './Loading.svelte';
	import StateView from './StateView.svelte';

	// Two strings, not the host: a refreshed host list must not load the charts again.
	let { swarm, node }: { swarm: string; node: string } = $props();

	const metrics: [string, MessageKey][] = [['dcm_host_cpu_ratio', 'srvCpu'], ['dcm_host_memory_used_ratio', 'srvMemory'], ['dcm_host_disk_used_ratio', 'srvDisk']];
	// Span and resolution in seconds.
	const ranges = { '1h': { span: 3600, step: 60 }, '24h': { span: 86400, step: 900 } };
	let range = $state<keyof typeof ranges>('24h');

	// Its own derived value: it only changes when the text does.
	const labels = $derived(`{swarm="${swarm.replaceAll('"', '')}",host="${node.replaceAll('"', '')}"}`);

	const history = $derived.by(() => {
		const { span, step } = ranges[range];
		const { start, end } = chartRange(Date.now(), span, step);
		const selected = labels;
		return load(() =>
			Promise.all(metrics.map(([name]) => api.queryMetrics({ selector: name + selected, start, end, stepSeconds: step, windowSeconds: step, func: 'avg' })))
		);
	});

	// The charts show percent; the manager stores shares of one.
	const percentSeries = (r: MetricsResult): MetricSeries => ({
		labels: {},
		points: (r.series[0]?.points ?? []).map((p) => ({ ...p, v: p.v === null ? null : Math.round(p.v * 1000) / 10 }))
	});
	const hasValues = (r: MetricsResult) => (r.series[0]?.points ?? []).some((p) => p.state === 'ok');
</script>

<div class="flex gap-1" role="group" aria-label={t('srvRangeLabel')}>
	<Button size="sm" variant={range === '1h' ? 'default' : 'outline'} aria-pressed={range === '1h'} onclick={() => (range = '1h')}>{t('srvRange1h')}</Button>
	<Button size="sm" variant={range === '24h' ? 'default' : 'outline'} aria-pressed={range === '24h'} onclick={() => (range = '24h')}>{t('srvRange24h')}</Button>
</div>

{#if history.state.status === 'loading'}
	<div class="mt-3"><Loading /></div>
{:else if history.state.status === 'error'}
	<div class="mt-3"><ApiGate error={history.state.error} retry={history.reload} /></div>
{:else if !history.state.value.some(hasValues)}
	<div class="mt-3"><StateView kind="empty" message="srvNoHistory" /></div>
{:else}
	<div class="mt-4 grid gap-4 lg:grid-cols-3">
		{#each history.state.value as r, i (metrics[i][0])}
			<figure class="min-w-0">
				<figcaption class="mb-1 text-sm font-medium">{t('srvPercentOf', { label: t(metrics[i][1]) })}</figcaption>
				<LineChart series={percentSeries(r)} gaps={r.gaps} from={r.start} to={r.end} step={r.stepSeconds * 1000} label={t(metrics[i][1])} percent />
			</figure>
		{/each}
	</div>
{/if}

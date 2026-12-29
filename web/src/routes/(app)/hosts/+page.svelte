<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { api, type PatchHostSummary } from '../../../lib/api';
	import { load } from '../../../lib/load.svelte';
	import { t } from '../../../lib/locale.svelte';
	import { modules } from '../../../lib/modules.svelte';
	import { byName, problemsOf } from '../../../lib/servers';
	import ApiGate from '../../../lib/components/app/ApiGate.svelte';
	import LoadHeatmap from '../../../lib/components/app/LoadHeatmap.svelte';
	import Loading from '../../../lib/components/app/Loading.svelte';
	import PageHeader from '../../../lib/components/app/PageHeader.svelte';
	import ServerMap from '../../../lib/components/app/ServerMap.svelte';
	import StateView from '../../../lib/components/app/StateView.svelte';
	import { Button } from '../../../lib/components/ui/button/index.js';

	const hosts = load(api.hostList);
	// Databases, power and updates only add to the picture; without them the
	// servers are still shown.
	const clusters = load(api.clusters);
	const ups = load(api.upsList);
	const patch = load(async () => (modules.enabled('patch') ? api.patchHosts() : []));
	$effect(() => {
		// refresh reads the state it writes: keep it out of the effect.
		if (modules.enabled('patch')) untrack(patch.refresh);
	});
	onMount(() => {
		const timer = setInterval(() => {
			hosts.refresh();
			clusters.refresh();
		}, 15000);
		return () => clearInterval(timer);
	});

	const updates = $derived(new Map<string, PatchHostSummary>(patch.state.status === 'ok' ? patch.state.value.map((s) => [s.host.id, s]) : []));
	let tab = $state<'map' | 'load'>('map');

	const summary = $derived.by(() => {
		if (hosts.state.status !== 'ok') return '';
		const all = hosts.state.value.items;
		const count = all.length;
		const managed = all.filter((h) => h.enrollment === 'enrolled');
		if (managed.length === 0) return count === 1 ? t('srvNoneSetUpOne') : t('srvNoneSetUp', { count });
		const problems = managed.filter((h) => problemsOf(h, updates.get(h.nodeId)).length > 0).length;
		if (problems === 0) return count === 1 ? t('srvAllFineOne') : t('srvAllFine', { count });
		if (count === 1) return t('srvNeedsOnly');
		return problems === 1 ? t('srvNeedsOne', { count }) : t('srvNeedsMany', { count, problems });
	});
</script>

<PageHeader title={t('navHosts')} intro={t('srvIntro')} />

{#if hosts.state.status === 'loading'}
	<Loading />
{:else if hosts.state.status === 'error'}
	<ApiGate error={hosts.state.error} retry={hosts.reload} />
{:else if hosts.state.value.withheld}
	<StateView kind="empty" message="srvNoRight" hint="srvNoRightNext" />
{:else if hosts.state.value.items.length === 0}
	<StateView kind="empty" message="srvEmpty" hint="hostsEmptyNext" action={{ href: '/swarms', label: 'toSwarms' }} />
{:else}
	{@const all = byName(hosts.state.value.items)}
	{@const managed = all.filter((h) => h.enrollment === 'enrolled')}
	{@const notSetUp = all.length - managed.length}
	<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
		<div>
			<h2 class="text-lg font-semibold" aria-live="polite">{summary}</h2>
			{#if notSetUp > 0 && managed.length > 0}<p class="text-sm text-muted-foreground">{t('srvSomeNotSetUp', { count: notSetUp })}</p>{/if}
		</div>
		<div class="flex gap-1" role="group" aria-label={t('srvViewLabel')}>
			<Button variant={tab === 'map' ? 'default' : 'outline'} aria-pressed={tab === 'map'} onclick={() => (tab = 'map')}>{t('srvTabMap')}</Button>
			<Button variant={tab === 'load' ? 'default' : 'outline'} aria-pressed={tab === 'load'} onclick={() => (tab = 'load')}>{t('srvTabLoad')}</Button>
		</div>
	</div>
	{#if tab === 'map'}
		<p class="mb-3 text-sm text-muted-foreground">{t('srvOpenHint')}</p>
		<ServerMap hosts={all} clusters={clusters.state.status === 'ok' ? clusters.state.value : []} ups={ups.state.status === 'ok' ? ups.state.value.items : []} {updates} />
	{:else}
		<LoadHeatmap hosts={managed} />
	{/if}
{/if}

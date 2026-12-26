<script lang="ts">
	import CircleQuestionMark from '@lucide/svelte/icons/circle-question-mark';
	import { api, type UPSServer } from '../../../lib/api';
	import { load } from '../../../lib/load.svelte';
	import { t } from '../../../lib/locale.svelte';
	import { upsSummary } from '../../../lib/ups';
	import { Button } from '../../../lib/components/ui/button/index.js';
	import PageHeader from '../../../lib/components/app/PageHeader.svelte';
	import ApiGate from '../../../lib/components/app/ApiGate.svelte';
	import Loading from '../../../lib/components/app/Loading.svelte';
	import StateView from '../../../lib/components/app/StateView.svelte';
	import UpsCard from '../../../lib/components/app/UpsCard.svelte';
	import UpsForm from '../../../lib/components/app/UpsForm.svelte';

	const servers = load(api.upsServers);
	// Host names to tick; without them the free text field still works.
	const hosts = load(async () => (await api.hosts()).map((h) => h.hostname || h.nodeId));
	const hostNames = $derived(hosts.state.status === 'ok' ? [...new Set(hosts.state.value)] : []);

	// undefined: overview; 'new': adding; otherwise the server being changed.
	let editing = $state<UPSServer | 'new'>();

	$effect(() => {
		const timer = setInterval(() => {
			if (!editing && !document.hidden) servers.refresh();
		}, 5000);
		return () => clearInterval(timer);
	});

	function close(saved: boolean) {
		editing = undefined;
		if (saved) servers.refresh();
		requestAnimationFrame(() => document.getElementById('page-title')?.focus());
	}
	const summary = $derived(servers.state.status === 'ok' ? upsSummary(servers.state.value) : undefined);
</script>

<PageHeader title={t('navUps')} intro={t('upsIntro')}>
	{#snippet actions()}
		<Button variant="outline" href="/ups/help"><CircleQuestionMark aria-hidden="true" />{t('upsHelpTitle')}</Button>
		{#if !editing}<Button onclick={() => (editing = 'new')}>{t('upsAddUps')}</Button>{/if}
	{/snippet}
</PageHeader>

{#if editing}
	<UpsForm server={editing === 'new' ? undefined : editing} hosts={hostNames} onclose={close} />
{:else if servers.state.status === 'loading'}
	<Loading />
{:else if servers.state.status === 'error'}
	<ApiGate error={servers.state.error} retry={servers.reload} />
{:else if servers.state.value.length === 0}
	<StateView kind="empty" title="upsNone" message="upsNoneBody" />
{:else}
	{#if summary}<h2 class="mb-3 text-lg font-semibold" aria-live="polite">{t(summary.key, summary.params)}</h2>{/if}
	<div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-3">
		{#each servers.state.value as server (server.id)}
			{#each server.ups as ups (ups.name)}
				<UpsCard {ups} onchange={() => (editing = server)} />
			{/each}
		{/each}
	</div>
{/if}

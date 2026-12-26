<script lang="ts">
	import CircleQuestionMark from '@lucide/svelte/icons/circle-question-mark';
	import { api, type UPSServer } from '../../../lib/api';
	import { load } from '../../../lib/load.svelte';
	import { t } from '../../../lib/locale.svelte';
	import { upsAffected, upsSummary } from '../../../lib/ups';
	import { Button } from '../../../lib/components/ui/button/index.js';
	import PageHeader from '../../../lib/components/app/PageHeader.svelte';
	import ApiGate from '../../../lib/components/app/ApiGate.svelte';
	import Loading from '../../../lib/components/app/Loading.svelte';
	import StateView from '../../../lib/components/app/StateView.svelte';
	import UpsCard from '../../../lib/components/app/UpsCard.svelte';
	import UpsForm from '../../../lib/components/app/UpsForm.svelte';

	const servers = load(api.upsList);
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
	const items = $derived(servers.state.status === 'ok' ? servers.state.value.items : []);
	// Nothing is offered that the manager would refuse.
	const canCreate = $derived(servers.state.status === 'ok' && servers.state.value.canCreate === true);
	const summary = $derived(upsSummary(items));
	const affected = $derived(upsAffected(items));
</script>

<PageHeader title={t('navUps')} intro={t('upsIntro')}>
	{#snippet actions()}
		<Button variant="outline" href="/ups/help"><CircleQuestionMark aria-hidden="true" />{t('upsHelpTitle')}</Button>
		{#if !editing && canCreate}<Button onclick={() => (editing = 'new')}>{t('upsAddUps')}</Button>{/if}
	{/snippet}
</PageHeader>

{#if editing}
	<UpsForm server={editing === 'new' ? undefined : editing} hosts={hostNames} onclose={close} />
{:else if servers.state.status === 'loading'}
	<Loading />
{:else if servers.state.status === 'error'}
	<ApiGate error={servers.state.error} retry={servers.reload} />
{:else if items.length === 0}
	<StateView kind="empty" title="upsNone" message={canCreate ? 'upsNoneBody' : 'upsAdminOnly'} />
{:else}
	{#if summary}
		<div class="mb-3" aria-live="polite">
			<h2 class="text-lg font-semibold">{t(summary.key, summary.params)}</h2>
			{#if affected.length > 0}<p class="text-sm break-words">{t('upsAffected', { names: affected.join(', ') })}</p>{/if}
		</div>
	{/if}
	{#if !canCreate}<p class="mb-3 text-sm text-muted-foreground">{t('upsAdminOnly')}</p>{/if}
	<div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-3">
		{#each items as server (server.id)}
			{#each server.ups as ups (ups.name)}
				<UpsCard {ups} onchange={server.canUpdate ? () => (editing = server) : undefined} />
			{/each}
		{/each}
	</div>
{/if}

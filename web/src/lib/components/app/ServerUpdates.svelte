<script lang="ts">
	import { untrack } from 'svelte';
	import { api, type PatchHostSummary } from '../../api';
	import { relativeAge } from '../../format';
	import { load } from '../../load.svelte';
	import { locale, t } from '../../locale.svelte';
	import { modules } from '../../modules.svelte';
	import { Button } from '../ui/button/index.js';
	import Loading from './Loading.svelte';

	let { nodeId, onsummary }: { nodeId: string; onsummary?: (s: PatchHostSummary | undefined) => void } = $props();

	const enabled = $derived(modules.enabled('patch'));
	const patch = load(async () => {
		if (!modules.enabled('patch')) return undefined;
		const summary = (await api.patchHosts()).find((s) => s.host.id === nodeId);
		return summary && { summary, view: await api.patchHost(nodeId) };
	});
	// The module list may arrive after this page did; until then there is nothing to claim.
	$effect(() => {
		// refresh reads the state it writes: keep it out of the effect.
		if (enabled) untrack(patch.reload);
	});
	$effect(() => onsummary?.(patch.state.status === 'ok' ? patch.state.value?.summary : undefined));
	const listed = 8;
</script>

{#if !modules.loaded}
	<Loading />
{:else if !enabled}
	<p class="text-sm text-muted-foreground">{t('srvUpdatesOff')}</p>
	<Button class="mt-2" variant="outline" href="/settings/modules">{t('srvModulesOpen')}</Button>
{:else if patch.state.status === 'loading'}
	<Loading />
{:else if patch.state.status === 'error'}
	<p class="text-sm text-muted-foreground">{t('srvUpdatesError')}</p>
	<Button class="mt-2" variant="outline" onclick={patch.reload}>{t('retry')}</Button>
{:else if !patch.state.value}
	<p class="text-sm text-muted-foreground">{t('srvUpdatesNotSetUp')}</p>
	<Button class="mt-2" variant="outline" href="/patch">{t('srvUpdatesOpen')}</Button>
{:else}
	{@const { summary, view } = patch.state.value}
	{#if !summary.collectedAt}
		<p class="text-sm">{t('srvUpdatesNever')}</p>
	{:else if summary.updatesPending === 0}
		<p class="text-sm">{t('srvUpdatesNone')}</p>
	{:else}
		<p class="text-sm font-medium">{t(summary.updatesPending === 1 ? 'srvUpdatesOne' : 'srvUpdatesSome', { count: summary.updatesPending, security: summary.securityPending })}</p>
		<ul class="mt-2 space-y-0.5 text-sm">
			{#each [...view.updates].sort((a, b) => Number(!!b.security) - Number(!!a.security)).slice(0, listed) as u (u.name + (u.arch ?? ''))}
				<li class="break-words">{u.name} <span class="text-muted-foreground">{u.available}</span></li>
			{/each}
		</ul>
		{#if view.updates.length > listed}<p class="text-sm text-muted-foreground">{t('srvMore', { count: view.updates.length - listed })}</p>{/if}
	{/if}
	{#if summary.rebootRequired === 'yes'}<p class="mt-1 text-sm font-medium text-destructive">{t('srvReboot')}</p>{/if}
	{#if summary.stale && summary.collectedAt}<p class="mt-1 text-sm text-muted-foreground">{t('srvUpdatesStale', { ago: relativeAge(summary.collectedAt, locale.value) ?? '' })}</p>{/if}
	<Button class="mt-2" variant="outline" href="/patch">{t('srvUpdatesOpen')}</Button>
{/if}

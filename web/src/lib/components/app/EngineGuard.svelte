<script lang="ts">
	import { managerText } from '../../manager-text';
	import type { PatchPlan } from '../../api';
	import type { MessageKey } from '../../i18n';
	import { t } from '../../locale.svelte';
	import { CircleCheck, CircleX } from '@lucide/svelte';

	let { plan }: { plan: PatchPlan } = $props();
	const guard = $derived(plan.engineGuard);
	// Check names are API enum values with hyphens; message keys use underscores.
	const label = (name: string): string => {
		const key = `patchGuard_${name.replaceAll('-', '_')}` as MessageKey;
		const text = t(key);
		return text === key ? name : text;
	};
</script>

<section class="space-y-2 rounded-md border p-3 text-sm" aria-label={t('patchGuardTitle')}>
	<div class="flex flex-wrap items-center gap-2">
		<h3 class="font-medium">{t('patchGuardTitle')}</h3>
		{#if guard}
			<span class="rounded border px-1.5 py-0.5 text-xs font-medium {guard.allowed ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400' : 'border-destructive text-destructive'}">{guard.allowed ? t('patchGuardAllowed') : t('patchGuardBlocked')}</span>
		{/if}
	</div>
	{#if guard}
		<p class="text-xs text-muted-foreground">{t('patchGuardVersion')}: <span class="font-mono">{guard.version ?? '—'}</span>{#if plan.engineVersionBefore && plan.engineVersionAfter}{' · '}{t('patchGuardChange')}: <span class="font-mono">{plan.engineVersionBefore} → {plan.engineVersionAfter}</span>{/if}</p>
		<p>{managerText(guard.restartNote, t)}</p>
		<ul class="space-y-1">
			{#each guard.checks as c (c.name)}
				<li class="flex items-start gap-2">
					{#if c.ok}<CircleCheck class="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />{:else}<CircleX class="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />{/if}
					<span><span class="font-medium">{label(c.name)}</span>: {c.ok ? t('patchGuardPassed') : t('patchGuardFailed')}{#if c.detail}<span class="text-muted-foreground"> — {c.detail}</span>{/if}</span>
				</li>
			{/each}
		</ul>
		{#if !guard.allowed}<p class="text-xs text-amber-700 dark:text-amber-400">{t('patchGuardRecheck')}</p>{/if}
	{/if}
	{#if plan.acknowledgeTasks?.length}<p class="text-xs"><span class="font-medium">{t('patchGuardAcknowledged')}:</span> <span class="font-mono">{plan.acknowledgeTasks.join(', ')}</span></p>{/if}
</section>

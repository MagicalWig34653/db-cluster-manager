<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import type { MessageKey } from '../../i18n';
	import { t } from '../../locale.svelte';
	import { Button } from '../ui/button/index.js';

	// Galera size choice. The chosen size is the filled primary button with a
	// check mark, so it is recognisable without colour and in both themes.
	let { size = $bindable(), hint }: { size: 3 | 5; hint?: MessageKey } = $props();
</script>

<fieldset class="space-y-1.5">
	<legend class="text-sm font-medium">{t('topology')}</legend>
	<div class="flex gap-2" role="group">
		{#each [3, 5] as const as n (n)}
			<Button variant={size === n ? 'default' : 'outline'} size="sm" aria-pressed={size === n} onclick={() => (size = n)}>
				{#if size === n}<Check aria-hidden="true" />{/if}
				{t('nodeCount', { count: n })}
			</Button>
		{/each}
	</div>
	{#if hint}<p class="text-xs text-muted-foreground">{t(hint)}</p>{/if}
</fieldset>

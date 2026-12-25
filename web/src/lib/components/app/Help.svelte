<script lang="ts">
	import type { Snippet } from 'svelte';
	import { t } from '../../locale.svelte';

	// The long explanation stays one tap away, so the page itself stays short.
	let { children, class: className = '' }: { children: Snippet; class?: string } = $props();
</script>

<details class="text-sm text-muted-foreground {className}">
	<summary class="cursor-pointer text-foreground underline underline-offset-4">{t('more')}</summary>
	<div class="mt-1 space-y-2">{@render children()}</div>
</details>

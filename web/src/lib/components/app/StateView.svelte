<script lang="ts">
	import CircleDashed from '@lucide/svelte/icons/circle-dashed';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import type { MessageKey, Params } from '../../i18n';
	import { t } from '../../locale.svelte';
	import { Button } from '../ui/button/index.js';

	let { kind, title, message, params, retry, hint, action }: {
		kind: 'empty' | 'error' | 'loading';
		title?: MessageKey;
		message?: MessageKey;
		params?: Params;
		retry?: () => void;
		/** A second sentence: the next step, or what to do if an error stays. */
		hint?: MessageKey;
		action?: { href: string; label: MessageKey };
	} = $props();
</script>

{#if kind === 'loading'}
	<!-- A placeholder in the shape of content; the words are for screen readers. -->
	<div role="status" aria-live="polite" class="min-w-0 space-y-2 py-1">
		<span class="sr-only">{t(message ?? 'loading')}</span>
		{#each ['w-1/3', 'w-full', 'w-5/6'] as width (width)}
			<div data-slot="skeleton" aria-hidden="true" class="h-4 min-w-16 rounded bg-muted motion-safe:animate-pulse {width}"></div>
		{/each}
	</div>
{:else}
	<div
		role={kind === 'error' ? 'alert' : 'status'}
		aria-live={kind === 'error' ? 'assertive' : 'polite'}
		class="flex min-w-0 items-start gap-3 rounded-lg border p-4 text-sm {kind === 'error' ? 'border-destructive text-foreground' : 'border-border text-foreground'}"
	>
		{#if kind === 'error'}<CircleX class="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
		{:else}<CircleDashed class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />{/if}
		<div class="min-w-0 space-y-2">
			{#if title}<p class="font-medium">{t(title)}</p>{/if}
			{#if message}<p class="break-words">{t(message, params)}</p>{/if}
			{#if hint}<p class="text-muted-foreground">{t(hint)}</p>{/if}
			{#if retry}<Button size="sm" variant="outline" onclick={retry}>{t('retry')}</Button>{/if}
			{#if action}<Button size="sm" variant="outline" href={action.href}>{t(action.label)}</Button>{/if}
		</div>
	</div>
{/if}

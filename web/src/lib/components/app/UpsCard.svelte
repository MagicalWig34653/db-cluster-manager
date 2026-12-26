<script lang="ts">
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleQuestionMark from '@lucide/svelte/icons/circle-question-mark';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import type { UPSView } from '../../api';
	import { t } from '../../locale.svelte';
	import { runtimeText, upsState, type Tone } from '../../ups';
	import { toneClass } from './status';
	import { Button } from '../ui/button/index.js';
	import * as Card from '../ui/card/index.js';

	let { ups, onchange }: { ups: UPSView; onchange?: () => void } = $props();

	const view = $derived(upsState(ups.status));
	const st = $derived(ups.status);
	// Only the icon carries the status colour; the words stay in text colour.
	const icons: Record<Tone, typeof CircleCheck> = { ok: CircleCheck, warn: TriangleAlert, bad: CircleX, neutral: CircleQuestionMark };
	const Icon = $derived(icons[view.tone]);
	const percent = (v: number | undefined) => (v === undefined ? t('upsValueUnknown') : `${Math.round(v)} %`);
</script>

<article aria-label={ups.label} class="min-w-0">
	<Card.Root class="h-full">
		<Card.Header>
			<div class="flex flex-wrap items-start justify-between gap-2">
				<Card.Title><h2 class="break-words">{ups.label}</h2></Card.Title>
				<span class="inline-flex items-center gap-1.5 text-sm font-medium">
					<Icon class="size-5 shrink-0 {toneClass[view.tone]}" aria-hidden="true" />{t(view.label)}
				</span>
			</div>
		</Card.Header>
		<Card.Content class="space-y-4">
			{#if st.batteryReplace && !st.problem}
				<p class="flex items-start gap-2 text-sm font-medium">
					<TriangleAlert class="mt-0.5 size-4 shrink-0 {toneClass.warn}" aria-hidden="true" />{t('upsReplaceBattery')}
				</p>
			{/if}
			{#if view.explain}<p class="text-sm text-muted-foreground">{t(view.explain)}</p>{/if}
			{#if !st.problem}
				<div class="flex items-center gap-4">
					<div class="relative mt-2 h-28 w-[4.5rem] shrink-0 rounded-md border-[3px] border-muted-foreground p-1" aria-hidden="true">
						<span class="absolute -top-2.5 left-1/2 h-2 w-6 -translate-x-1/2 rounded-t-sm bg-muted-foreground"></span>
						<div class="flex h-full items-end">
							{#if st.charge === undefined}
								<span class="m-auto text-2xl font-semibold text-muted-foreground">?</span>
							{:else}
								<div class="w-full rounded-sm bg-primary motion-safe:transition-[height]" style="height: {Math.max(0, Math.min(100, st.charge))}%"></div>
							{/if}
						</div>
					</div>
					<dl class="grid min-w-0 flex-1 grid-cols-2 gap-x-3 gap-y-2">
						<div class="col-span-2">
							<dd class="text-3xl font-semibold tabular-nums">{st.runtimeSeconds === undefined ? t('upsValueUnknown') : runtimeText(st.runtimeSeconds)}</dd>
							<dt class="text-sm text-muted-foreground">{st.power === 'battery' ? t('upsRuntimeLeft') : t('upsRuntimeWould')}</dt>
						</div>
						<div>
							<dd class="text-lg font-semibold tabular-nums">{percent(st.charge)}</dd>
							<dt class="text-sm text-muted-foreground">{t('upsCharge')}</dt>
						</div>
						<div>
							<dd class="text-lg font-semibold tabular-nums">{percent(st.load)}</dd>
							<dt class="text-sm text-muted-foreground">{t('upsLoad')}</dt>
						</div>
					</dl>
				</div>
			{/if}
			{#if ups.servers.length > 0}
				<div class="border-t pt-3">
					<p class="mb-1.5 text-sm text-muted-foreground">{t('upsPowers')}</p>
					<ul class="flex flex-wrap gap-1.5">
						{#each ups.servers as s (s)}<li class="rounded-md bg-secondary px-2.5 py-1 text-sm font-medium break-all text-secondary-foreground">{s}</li>{/each}
					</ul>
				</div>
			{/if}
			{#if onchange}<Button variant="outline" size="sm" class="min-h-11 sm:min-h-8" onclick={onchange}>{t('upsChange')}</Button>{/if}
		</Card.Content>
	</Card.Root>
</article>

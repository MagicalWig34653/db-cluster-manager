<script lang="ts">
	import { t } from '../../locale.svelte';
	import { presetOf, schedulePresets } from '../../schedule';
	import { Input } from '../ui/input/index.js';
	import { selectClass } from './fieldClass';

	// Choose a common schedule; typing cron fields is only for the unusual case.
	let { id, value = $bindable(), manual = false, invalid = false, describedby }: {
		id: string;
		value: string;
		/** Offer "no schedule, started by hand". */
		manual?: boolean;
		invalid?: boolean;
		describedby?: string;
	} = $props();

	const chosen = () => (manual && value.trim() === '' ? '' : (presetOf(value)?.value ?? 'custom'));
	let choice = $state(chosen());
</script>

<select {id} class={selectClass} value={choice} aria-invalid={invalid} aria-describedby={describedby}
	onchange={(e) => { choice = e.currentTarget.value; if (choice !== 'custom') value = choice; }}>
	{#if manual}<option value="">{t('hostBackupsManual')}</option>{/if}
	{#each schedulePresets as p (p.value)}<option value={p.value}>{t(p.label)}</option>{/each}
	<option value="custom">{t('schedCustom')}</option>
</select>
{#if choice === 'custom'}
	<Input id="{id}-custom" class="font-mono" bind:value aria-label={t('schedCustomField')} autocomplete="off" aria-invalid={invalid} />
{/if}

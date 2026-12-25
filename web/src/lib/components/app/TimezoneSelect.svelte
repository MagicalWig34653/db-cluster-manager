<script lang="ts">
	import { timezones } from '../../schedule';
	import { selectClass } from './fieldClass';

	// An empty value means UTC to the manager.
	let { id, value = $bindable(), invalid = false }: { id: string; value: string | undefined; invalid?: boolean } = $props();
</script>

<select {id} class={selectClass} aria-invalid={invalid} bind:value={() => value?.trim() || 'UTC', (v) => (value = v)}>
	{#each timezones(value?.trim() ?? '') as zone (zone)}<option value={zone}>{zone}</option>{/each}
</select>

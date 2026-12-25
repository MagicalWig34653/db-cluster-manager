<script lang="ts">
	import { api, asApiError, type ApiError, type HostSource } from '../../api';
	import { draftOf, sourceInput, validateSource } from '../../hostsource';
	import type { MessageKey } from '../../i18n';
	import { t } from '../../locale.svelte';
	import { textareaClass, selectClass } from './fieldClass';
	import { focusFirstInvalid } from './form-focus';
	import ErrorNotice from './ErrorNotice.svelte';
	import ScheduleField from './ScheduleField.svelte';
	import FormErrors from './FormErrors.svelte';
	import { Button } from '../ui/button/index.js';
	import { Input } from '../ui/input/index.js';
	import { Label } from '../ui/label/index.js';

	let { source, onsaved, oncancel }: { source: HostSource; onsaved: (s: HostSource) => void; oncancel: () => void } = $props();
	// svelte-ignore state_referenced_locally
	let draft = $state(draftOf(source));
	let errors = $state<MessageKey[]>([]);
	let error = $state<ApiError | undefined>();
	let busy = $state(false);
	let form: HTMLFormElement | null = $state(null);
	const id = $derived(`hse-${source.id}`);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = undefined; errors = validateSource(draft);
		if (errors.length) { await focusFirstInvalid(form); return; }
		busy = true;
		try { onsaved(await api.updateHostSource(sourceInput(source, draft))); }
		catch (x) { error = asApiError(x); }
		finally { busy = false; }
	}
</script>

<form bind:this={form} aria-label={t('hostBackupsEditTitle', { name: source.name })} class="mt-3 space-y-4 rounded-lg border p-4" onsubmit={submit} novalidate>
	<h2 class="text-base font-medium">{t('hostBackupsEditTitle', { name: source.name })}</h2>
	<p class="text-xs text-muted-foreground">{t('hostBackupsFixed')} {source.kind === 'external-host' ? `${source.sshUser ?? ''}@${source.sshAddress ?? ''}` : source.hostId}</p>
	<FormErrors {errors} />
	<div class="grid gap-4 md:grid-cols-2">
		<div class="space-y-1.5">
			<Label for="{id}-name">{t('hostBackupsName')}</Label>
			<Input id="{id}-name" bind:value={draft.name} aria-invalid={errors.includes('hostBackupsErrName')} />
		</div>
		<div class="space-y-1.5">
			<Label for="{id}-repo">{t('hostBackupsRepository')}</Label>
			<Input id="{id}-repo" class="font-mono text-xs" bind:value={draft.repository} />
		</div>
		<div class="space-y-1.5">
			<Label for="{id}-paths">{t('hostBackupsPathsField')}</Label>
			<textarea id="{id}-paths" class={textareaClass} bind:value={draft.paths} aria-invalid={errors.includes('hostBackupsErrPaths')}></textarea>
		</div>
		<div class="space-y-1.5">
			<Label for="{id}-excl">{t('hostBackupsExcludesField')}</Label>
			<textarea id="{id}-excl" class={textareaClass} bind:value={draft.excludes}></textarea>
		</div>
		<div class="space-y-1.5">
			<Label for="{id}-sched">{t('hostBackupsSchedule')}</Label>
			<ScheduleField id="{id}-sched" manual bind:value={draft.schedule} invalid={errors.includes('hostBackupsErrSchedule')} />
		</div>
		<div class="space-y-1.5">
			<Label for="{id}-subset">{t('hostBackupsCheckSubset')}</Label>
			<Input id="{id}-subset" class="font-mono text-xs" placeholder="5%" bind:value={draft.checkSubset} aria-invalid={errors.includes('hostBackupsErrSubset')} />
		</div>
		<div class="space-y-1.5">
			<Label for="{id}-pw">{t('hostBackupsPassword')}</Label>
			<Input id="{id}-pw" type="password" autocomplete="new-password" bind:value={draft.password} />
		</div>
	</div>
	{#if error}<ErrorNotice {error} />{/if}
	<div class="flex gap-2">
		<Button type="submit" size="sm" disabled={busy}>{t('save')}</Button>
		<Button type="button" size="sm" variant="ghost" onclick={oncancel}>{t('cancel')}</Button>
	</div>
</form>

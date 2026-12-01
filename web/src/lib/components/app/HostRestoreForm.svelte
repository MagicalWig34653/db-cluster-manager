<script lang="ts">
	import { api, asApiError, type ApiError, type HostSource } from '../../api';
	import { validateRestore } from '../../hostsource';
	import type { MessageKey } from '../../i18n';
	import { t } from '../../locale.svelte';
	import { focusFirstInvalid } from './form-focus';
	import ErrorNotice from './ErrorNotice.svelte';
	import FormErrors from './FormErrors.svelte';
	import { Button } from '../ui/button/index.js';
	import { Input } from '../ui/input/index.js';
	import { Label } from '../ui/label/index.js';

	let { source, onplanned, oncancel }: { source: HostSource; onplanned: (operationId: string) => void; oncancel: () => void } = $props();
	let snapshot = $state('');
	let target = $state('');
	let errors = $state<MessageKey[]>([]);
	let error = $state<ApiError | undefined>();
	let busy = $state(false);
	let form: HTMLFormElement | null = $state(null);
	const id = $derived(`hsr-${source.id}`);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = undefined; errors = validateRestore(snapshot, target);
		if (errors.length) { await focusFirstInvalid(form); return; }
		busy = true;
		try { onplanned((await api.planHostRestore(source.id, snapshot.trim(), target.trim())).id); }
		catch (x) { error = asApiError(x); }
		finally { busy = false; }
	}
</script>

<form bind:this={form} aria-label={t('hostBackupsRestoreTitle', { name: source.name })} class="mt-3 space-y-4 rounded-lg border p-4" onsubmit={submit} novalidate>
	<h2 class="text-base font-medium">{t('hostBackupsRestoreTitle', { name: source.name })}</h2>
	<p class="text-xs text-muted-foreground">{t('hostBackupsRestoreHint')}</p>
	<FormErrors {errors} />
	<div class="grid gap-4 md:grid-cols-2">
		<div class="space-y-1.5">
			<Label for="{id}-snap">{t('hostBackupsRestoreSnapshot')}</Label>
			<Input id="{id}-snap" class="font-mono text-xs" bind:value={snapshot} aria-invalid={errors.includes('hostBackupsErrSnapshot')} />
		</div>
		<div class="space-y-1.5">
			<Label for="{id}-target">{t('hostBackupsRestoreTarget')}</Label>
			<Input id="{id}-target" class="font-mono text-xs" placeholder="/srv/restore/…" bind:value={target} aria-invalid={errors.includes('hostBackupsErrTarget')} />
		</div>
	</div>
	{#if error}<ErrorNotice {error} />{/if}
	<div class="flex gap-2">
		<Button type="submit" size="sm" disabled={busy}>{t('hostBackupsRestorePlan')}</Button>
		<Button type="button" size="sm" variant="ghost" onclick={oncancel}>{t('cancel')}</Button>
	</div>
</form>

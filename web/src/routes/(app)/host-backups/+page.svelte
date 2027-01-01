<script lang="ts">
	import ErrorNotice from '../../../lib/components/app/ErrorNotice.svelte';
	import { api, asApiError, type ApiError, type HostSource } from '../../../lib/api';
	import { load } from '../../../lib/load.svelte';
	import { locale, t } from '../../../lib/locale.svelte';
	import { scheduleText } from '../../../lib/schedule';
	import { runStatusLabel } from '../../../lib/names';
	import { dateTime } from '../../../lib/format';
	import PageHeader from '../../../lib/components/app/PageHeader.svelte';
	import StateView from '../../../lib/components/app/StateView.svelte';
	import ApiGate from '../../../lib/components/app/ApiGate.svelte';
	import Loading from '../../../lib/components/app/Loading.svelte';
	import { Button } from '../../../lib/components/ui/button/index.js';
	import HostSourceForm from '../../../lib/components/app/HostSourceForm.svelte';
	import HostRestoreForm from '../../../lib/components/app/HostRestoreForm.svelte';
	import * as Table from '../../../lib/components/ui/table/index.js';

	const sources = load(api.hostSources);
	let busy = $state('');
	let started = $state<{ source: string; operation: string } | undefined>();
	let error = $state<ApiError | undefined>();
	let panel = $state<{ id: string; mode: 'edit' | 'restore' } | undefined>(); // open form under the table
	let notice = $state<{ kind: 'saved' | 'planned'; name: string; operation?: string } | undefined>();
	const toggle = (s: HostSource, mode: 'edit' | 'restore') => { panel = panel?.id === s.id && panel.mode === mode ? undefined : { id: s.id, mode }; };

	async function start(s: HostSource) {
		busy = s.id; error = undefined; started = undefined; notice = undefined;
		try { started = { source: s.name, operation: (await api.startHostBackup(s.id)).id }; sources.refresh(); }
		catch (e) { error = asApiError(e); }
		finally { busy = ''; }
	}
	// The repository can carry credentials in its URL; show scheme and host only.
	const repo = (r: string) => r.replace(/\/\/[^@/]*@/, '//');
</script>

<PageHeader title={t('hostBackupsTitle')} intro={t('hostBackupsIntro')} />
{#if notice?.kind === 'saved'}<p class="text-sm" role="status">{t('hostBackupsSaved')}: {notice.name}</p>{/if}
{#if notice?.kind === 'planned'}<p class="text-sm" role="status">{t('hostBackupsRestorePlanned')}: {notice.name} · <a class="underline" href="/operations">{notice.operation}</a> — {t('hostBackupsRestoreApproval')}</p>{/if}
{#if started}<p class="text-sm" role="status">{t('hostBackupsStarted')}: {started.source} · <a class="underline" href="/operations">{started.operation}</a></p>{/if}
{#if error}<ErrorNotice {error} />{/if}
{#if sources.state.status === 'loading'}<Loading />
{:else if sources.state.status === 'error'}<ApiGate error={sources.state.error} retry={sources.reload} />
{:else if !sources.state.value.items.length}<StateView kind="empty" message="hostBackupsNone" hint="hostBackupsNoneNext" />
{:else}
	<div class="overflow-x-auto">
	<Table.Root>
		<Table.Header><Table.Row>
			<Table.Head>{t('hostBackupsSource')}</Table.Head><Table.Head>{t('hostBackupsPaths')}</Table.Head><Table.Head>{t('hostBackupsTarget')}</Table.Head>
			<Table.Head>{t('hostBackupsSchedule')}</Table.Head><Table.Head>{t('hostBackupsLastRun')}</Table.Head><Table.Head></Table.Head>
		</Table.Row></Table.Header>
		<Table.Body>
			{#each sources.state.value.items as s (s.id)}
				<Table.Row>
					<Table.Cell><div class="font-medium">{s.name}</div>
						<div class="text-xs text-muted-foreground">{s.transport === 'ssh-plan' ? t('hostBackupsExternal') : t(`hostBackupsRuntime_${s.runtime ?? 'none'}`)}</div>
						{#if s.runtimeNote}<div class="text-xs text-amber-700 dark:text-amber-400">{t('hbNoAgentNext')}</div>{/if}</Table.Cell>
					<Table.Cell class="font-mono text-xs">{s.paths.join(', ')}</Table.Cell>
					<Table.Cell><div>{s.backend}</div><div class="font-mono text-xs text-muted-foreground">{repo(s.repository)}</div></Table.Cell>
					<Table.Cell class="text-xs">{s.schedule ? scheduleText(s.schedule, t) : t('hostBackupsManual')}</Table.Cell>
					<Table.Cell>{#if s.lastRunAt}{dateTime(s.lastRunAt, locale.value)}<div class="text-xs {s.lastRunStatus === 'failed' ? 'text-destructive' : 'text-muted-foreground'}">{s.lastRunStatus ? t(runStatusLabel(s.lastRunStatus)) : ''}</div>{:else}—{/if}</Table.Cell>
					<Table.Cell><div class="flex flex-wrap justify-end gap-2">
						{#if s.transport === 'agent'}<Button size="sm" variant="outline" disabled={busy !== '' || !s.runtime} onclick={() => start(s)}>{t('hostBackupsStart')}</Button>
							<Button size="sm" variant="outline" disabled={!s.runtime} aria-expanded={panel?.id === s.id && panel.mode === 'restore'} onclick={() => toggle(s, 'restore')}>{t('hostBackupsRestore')}</Button>{/if}
						<Button size="sm" variant="outline" aria-expanded={panel?.id === s.id && panel.mode === 'edit'} onclick={() => toggle(s, 'edit')}>{t('hostBackupsEdit')}</Button>
					</div></Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
	</div>
	{#each sources.state.value.items.filter((x) => x.id === panel?.id) as s (s.id + panel?.mode)}
		{#if panel?.mode === 'edit'}
			<HostSourceForm source={s} oncancel={() => (panel = undefined)} onsaved={(saved) => { notice = { kind: 'saved', name: saved.name }; panel = undefined; started = undefined; sources.refresh(); }} />
		{:else}
			<HostRestoreForm source={s} oncancel={() => (panel = undefined)} onplanned={(op) => { notice = { kind: 'planned', name: s.name, operation: op }; panel = undefined; started = undefined; }} />
		{/if}
	{/each}
{/if}

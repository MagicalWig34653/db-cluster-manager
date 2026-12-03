<script lang="ts">
	import { api, asApiError, type ApiError, type CopyRestoreProposal, type CopyRestoreStarted } from '../../../../lib/api';
	import { buildRequest, emptyForm, validate, type ClusterForm } from '../../../../lib/cluster';
	import { restorableCopies } from '../../../../lib/copies';
	import { dateTime } from '../../../../lib/format';
	import { load } from '../../../../lib/load.svelte';
	import { locale, t } from '../../../../lib/locale.svelte';
	import { tick } from 'svelte';
	import type { MessageKey } from '../../../../lib/i18n';
	import { checkClass, selectClass } from '../../../../lib/components/app/fieldClass';
	import * as Card from '../../../../lib/components/ui/card/index.js';
	import * as Alert from '../../../../lib/components/ui/alert/index.js';
	import { Button } from '../../../../lib/components/ui/button/index.js';
	import { Input } from '../../../../lib/components/ui/input/index.js';
	import { Label } from '../../../../lib/components/ui/label/index.js';
	import TopologyPicker from '../../../../lib/components/app/TopologyPicker.svelte';
	import PageHeader from '../../../../lib/components/app/PageHeader.svelte';
	import ApiGate from '../../../../lib/components/app/ApiGate.svelte';
	import ErrorNotice from '../../../../lib/components/app/ErrorNotice.svelte';
	import Loading from '../../../../lib/components/app/Loading.svelte';
	import OperationCard from '../../../../lib/components/app/OperationCard.svelte';
	import StateView from '../../../../lib/components/app/StateView.svelte';
	import FormErrors from '../../../../lib/components/app/FormErrors.svelte';
	import { focusFirstInvalid } from '../../../../lib/components/app/form-focus';

	// Restore of a verified backup copy into a NEW cluster (ADR 0021 addendum
	// 2026-12-03): pick a copy and the target, get the read-only proposal
	// (POST /backup-copies/{id}/restore-proposal, re-verifies the copy), describe
	// the new cluster, then POST /backup-copies/{id}/restore with the proposal
	// digest. The started operation waits for the approval of its own
	// definition digest; the source cluster and the copy are never changed.
	const copies = load(api.backupCopies);
	const clusters = load(api.clusters);
	const swarms = load(api.swarms);
	const ops = load(api.operations);

	const when = (iso: string) => dateTime(iso, locale.value) ?? iso;
	// Short local time for the copy choice, so the option fits a phone-wide select.
	const shortWhen = (iso: string | undefined) => {
		const ms = iso ? Date.parse(iso) : NaN;
		return Number.isNaN(ms) ? (iso ?? '') : new Intl.DateTimeFormat(locale.value, { dateStyle: 'short', timeStyle: 'short' }).format(ms);
	};
	const choices = $derived(copies.state.status === 'ok' ? restorableCopies(copies.state.value) : []);
	const clusterName = (id: string) => (clusters.state.status === 'ok' ? clusters.state.value.find((c) => c.id === id)?.name : undefined) ?? id;
	const swarmName = (id: string) => (swarms.state.status === 'ok' ? swarms.state.value.find((s) => s.id === id)?.name : undefined) ?? id;

	const steps = ['copyRestoreStepSource', 'copyRestoreStepCluster', 'copyRestoreStepReview'] as const;
	let step = $state(0);
	let copyId = $state('');
	let targetSwarm = $state('');
	let name = $state('');
	let nameTouched = $state(false);
	const nameOk = $derived(/^[a-z0-9]([a-z0-9-]{0,40}[a-z0-9])?$/.test(name));
	// A name the manager refused as existing stays marked until it is changed.
	let takenName = $state<string | undefined>();
	const nameTaken = $derived(takenName !== undefined && takenName === name);
	const nameInvalid = $derived((nameTouched && !nameOk) || nameTaken);
	const copy = $derived(choices.find((c) => c.id === copyId));

	let proposal = $state<CopyRestoreProposal | undefined>();
	let checking = $state(false);
	let proposalError = $state<ApiError | undefined>();
	const stale = $derived(proposal !== undefined && (proposal.copy !== copyId || proposal.targetSwarm !== targetSwarm || proposal.targetCluster !== name));
	const proposalReady = $derived(proposal !== undefined && !stale);

	async function check() {
		nameTouched = true;
		if (!copyId || !targetSwarm || !nameOk) return;
		checking = true;
		proposalError = undefined;
		proposal = undefined;
		try {
			proposal = await api.copyRestoreProposal(copyId, targetSwarm, name);
		} catch (e) {
			const err = asApiError(e);
			if (err.code === 'cluster_exists') {
				takenName = name;
				checking = false;
				await tick();
				document.getElementById('cr-name')?.focus();
			} else proposalError = err;
		} finally {
			checking = false;
		}
	}
	// What a refused request needs, in words: the two permissions and where the
	// target's access is configured (the settings cannot be edited in the UI yet).
	const forbiddenParams = () => ({ cluster: copy ? clusterName(copy.cluster) : '—', swarm: swarmName(proposal?.targetSwarm ?? targetSwarm) });
	const guideUrl = $derived(`https://magicalwig34653.github.io/db-cluster-manager/guides/${locale.value === 'de' ? 'de' : 'en'}/12-configuration-reference.html#managersettings`);

	let form = $state<ClusterForm>(emptyForm());
	let shown = $state(false);
	let wizard = $state<HTMLDivElement | null>(null);
	const errors = $derived(validate(form));
	const errFor = (f: keyof ClusterForm) => (shown ? errors.find((e) => e.field === f)?.key : undefined);
	const clusterFields: (keyof ClusterForm)[] = ['image', 'network', 'rootPasswordSecret', 'cpuLimit', 'memLimit', 'cpuReservation', 'memReservation'];

	function toCluster() {
		if (!proposalReady || !proposal) return;
		form.swarm = proposal.targetSwarm;
		form.name = proposal.targetCluster;
		step = 1;
	}
	function toReview() {
		shown = true;
		if (errors.length > 0) {
			void focusFirstInvalid(wizard);
			return;
		}
		shown = false;
		step = 2;
	}

	let confirmed = $state(false);
	let starting = $state(false);
	let startError = $state<ApiError | undefined>();
	let started = $state<CopyRestoreStarted | undefined>();
	const op = $derived(started && ops.state.status === 'ok' ? ops.state.value.find((o) => o.id === started!.id) : undefined);
	const startMessage = (e: ApiError): MessageKey | undefined =>
		e.code === 'settings_incomplete'
			? 'copyRestoreNoSecret'
			: e.kind === 'forbidden'
				? 'copyRestoreForbidden'
				: e.kind === 'conflict' && !e.code
					? 'copyRestoreStaleStart'
					: undefined;
	const startParams = (key: MessageKey | undefined) =>
		key === 'copyRestoreNoSecret' ? { target: copy?.target ?? '—' } : key === 'copyRestoreForbidden' ? forbiddenParams() : undefined;

	async function start() {
		if (!proposal || !confirmed || errors.length > 0) return;
		starting = true;
		startError = undefined;
		try {
			started = await api.restoreCopy(proposal.copy, proposal.digest, buildRequest(form));
			ops.refresh();
		} catch (e) {
			startError = asApiError(e);
		} finally {
			starting = false;
		}
	}
	function recheck() {
		startError = undefined;
		proposal = undefined;
		confirmed = false;
		step = 0;
	}
	function again() {
		started = undefined;
		proposal = undefined;
		confirmed = false;
		copyId = '';
		name = '';
		nameTouched = false;
		takenName = undefined;
		form = emptyForm();
		step = 0;
	}
</script>

{#snippet field(id: string, label: MessageKey, key: keyof ClusterForm, hint?: MessageKey, placeholder = '')}
	{@const err = errFor(key)}
	<div class="space-y-1.5">
		<Label for={id}>{t(label)}</Label>
		<Input
			{id}
			placeholder={placeholder ? t('examplePlaceholder', { value: placeholder }) : undefined}
			value={form[key] as string}
			oninput={(e) => ((form[key] as string) = e.currentTarget.value)}
			aria-invalid={err ? true : undefined}
			aria-describedby={err ? `${id}-err` : hint ? `${id}-hint` : undefined}
			autocomplete="off"
		/>
		{#if hint}<p id="{id}-hint" class="text-xs text-muted-foreground">{t(hint)}</p>{/if}
		{#if err}<p id="{id}-err" class="text-xs text-red-700 dark:text-red-400">{t(err)}</p>{/if}
	</div>
{/snippet}

<PageHeader title={t('copyRestoreTitle')} intro={t('copyRestoreIntro')} />

{#if copies.state.status === 'loading'}
	<Loading />
{:else if copies.state.status === 'error'}
	<ApiGate error={copies.state.error} retry={copies.reload} />
{:else if choices.length === 0}
	<div class="space-y-3">
		<StateView kind="empty" message="copyRestoreEmpty" />
		<Button variant="outline" href="/backups">{t('copyRestoreToBackups')}</Button>
	</div>
{:else if started}
	<Card.Root>
		<Card.Content class="space-y-4">
			<p role="status" class="text-sm font-medium">{t('copyRestoreStarted')}</p>
			<p class="text-sm text-muted-foreground">{t('copyRestoreApproveHint')}</p>
			{#if ops.state.status === 'error'}
				<ApiGate error={ops.state.error} retry={ops.reload} />
			{:else if op}
				<div class="rounded-md border p-3" data-testid="copy-restore-operation"><OperationCard {op} onchange={ops.refresh} clusterLabel={form.name || undefined} swarmLabel={form.swarm ? swarmName(form.swarm) : undefined} /></div>
			{:else}
				<Loading />
			{/if}
			<div class="flex flex-wrap gap-2">
				<Button variant="outline" onclick={again}>{t('copyRestoreAnother')}</Button>
				<Button variant="ghost" href="/operations#{encodeURIComponent(started.id)}">{t('navOperations')}</Button>
			</div>
		</Card.Content>
	</Card.Root>
{:else}
	<ol class="mb-6 flex flex-wrap gap-2 text-sm" aria-label={t('wizardSteps')}>
		{#each steps as s, i (s)}
			<li aria-current={i === step ? 'step' : undefined} class={i === step ? 'font-semibold' : 'text-muted-foreground'}>{i + 1}. {t(s)}{i < steps.length - 1 ? ' ›' : ''}</li>
		{/each}
	</ol>
	<div bind:this={wizard}>
		<Card.Root>
			<Card.Content class="space-y-5">
				{#if step === 0}
					<div class="space-y-1.5">
						<Label for="cr-copy">{t('copyPick')}</Label>
						<select id="cr-copy" class={selectClass} bind:value={copyId}>
							<option value="">{t('choose')}</option>
							{#each choices as c (c.id)}
								<option value={c.id}>{t('copyRestoreCopyOption', { cluster: clusterName(c.cluster), target: c.target, when: shortWhen(c.finishedAt ?? c.startedAt) })}</option>
							{/each}
						</select>
						{#if copy}<p class="text-xs text-muted-foreground">{t('copyRestoreBackup')}: <code class="font-mono break-all">{copy.backup}</code></p>{/if}
					</div>
					<div class="space-y-1.5">
						<Label for="cr-swarm">{t('copyRestoreTargetSwarm')}</Label>
						{#if swarms.state.status === 'loading'}
							<Loading />
						{:else if swarms.state.status === 'error'}
							<ErrorNotice error={swarms.state.error} retry={swarms.reload} />
						{:else}
							<select id="cr-swarm" class={selectClass} bind:value={targetSwarm}>
								<option value="">{t('choose')}</option>
								{#each swarms.state.value as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
							</select>
						{/if}
					</div>
					<div class="space-y-1.5">
						<Label for="cr-name">{t('copyRestoreName')}</Label>
						<Input
							id="cr-name"
							bind:value={name}
							autocomplete="off"
							aria-invalid={nameInvalid ? true : undefined}
							aria-describedby="cr-name-hint"
							onblur={() => (nameTouched = name !== '')}
						/>
						<p id="cr-name-hint" class="text-xs {nameInvalid ? 'text-red-700 dark:text-red-400' : 'text-muted-foreground'}">
							{nameTaken ? t('copyRestoreNameTaken', { name }) : nameTouched && !nameOk ? t('valClusterName') : t('copyRestoreNameHint')}
						</p>
					</div>
					<div class="space-y-2">
						<Button type="button" variant="outline" disabled={!copyId || !targetSwarm || !name || checking} onclick={check}>
							{checking ? t('copyRestoreChecking') : t('copyRestoreCheck')}
						</Button>
						<p class="text-xs text-muted-foreground">{t('copyRestoreCheckHint')}</p>
					</div>
					<div aria-live="polite" class="space-y-3">
						{#if proposalError?.kind === 'forbidden'}<StateView kind="error" message="copyRestoreForbidden" params={forbiddenParams()} />{:else if proposalError}<ErrorNotice error={proposalError} />{/if}
						{#if stale}<p class="text-sm text-amber-800 dark:text-amber-300">{t('copyRestoreStale')}</p>{/if}
						{#if proposal && !stale}
							<section aria-label={t('copyRestoreProposal')} class="space-y-3 rounded-md border p-4">
								<h2 class="font-medium">{t('copyRestoreProposal')}</h2>
								<dl class="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(9rem,auto)_1fr]">
									<dt class="text-muted-foreground">{t('copyRestoreBackup')}</dt><dd class="font-mono text-xs break-all">{proposal.backupId}</dd>
									<dt class="text-muted-foreground">{t('copyRestoreSource')}</dt><dd>{clusterName(proposal.sourceCluster)}</dd>
									<dt class="text-muted-foreground">{t('copyRestoreCopyTarget')}</dt><dd>{copy?.target ?? '—'}</dd>
									<dt class="text-muted-foreground">{t('copyRestoreCopiedBy')}</dt><dd>{proposal.copiedBy}, {when(proposal.copiedAt)}</dd>
									<dt class="text-muted-foreground">{t('copyRestoreNewCluster')}</dt><dd>{proposal.targetCluster} · {swarmName(proposal.targetSwarm)}</dd>
									<dt class="text-muted-foreground">{t('copyRestoreObject')}</dt><dd class="font-mono text-xs break-all">{proposal.objectSha256}</dd>
									<dt class="text-muted-foreground">{t('copyRestoreDigest')}</dt><dd class="font-mono text-xs break-all">{proposal.digest}</dd>
								</dl>
								<p class="text-xs text-muted-foreground">{t('copyRestoreDigestHint')}</p>
								<h3 class="text-sm font-medium">{t('copyRestoreStepsTitle')}</h3>
								<ol class="list-decimal space-y-1 pl-5 text-sm">
									<li>{t('copyRestorePlan1')}</li>
									<li>{t('copyRestorePlan2')}</li>
									<li>{t('copyRestorePlan3')}</li>
									<li>{t('copyRestorePlan4')}</li>
								</ol>
								{#if !proposal.autoPromotion}<p class="text-sm text-muted-foreground">{t('copyRestoreNoPromotion')}</p>{/if}
							</section>
						{/if}
					</div>
					<Button disabled={!proposalReady} onclick={toCluster}>{t('continue')}</Button>
				{:else if step === 1}
					<p class="text-sm text-muted-foreground">{t('copyRestoreClusterHint')}</p>
					<FormErrors errors={shown ? errors.filter((e) => clusterFields.includes(e.field)).map((e) => e.key) : []} />
					<TopologyPicker bind:size={form.size} />
					{@render field('cr-image', 'image', 'image', undefined, 'mariadb:11.4')}
					{@render field('cr-network', 'network', 'network', 'networkHint')}
					{@render field('cr-secret', 'rootSecret', 'rootPasswordSecret', 'rootSecretHint')}
					<div class="grid gap-4 sm:grid-cols-2">
						{@render field('cr-cl', 'cpuLimit', 'cpuLimit', undefined, '2')}
						{@render field('cr-ml', 'memLimit', 'memLimit', undefined, '4')}
					</div>
					<label class="flex items-center gap-2 text-sm">
						<input type="checkbox" class={checkClass} bind:checked={form.binlog} />{t('binlogOption')}
					</label>
					<div class="flex flex-wrap gap-2">
						<Button variant="outline" onclick={() => (step = 0)}>{t('back')}</Button>
						<Button onclick={toReview}>{t('continue')}</Button>
					</div>
				{:else if proposal}
					<section aria-label={t('copyRestoreStepReview')} class="space-y-3">
						<h2 class="font-medium">{t('copyRestoreStepReview')}</h2>
						<dl class="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(9rem,auto)_1fr]">
							<dt class="text-muted-foreground">{t('copyRestoreBackup')}</dt><dd class="font-mono text-xs break-all">{proposal.backupId}</dd>
							<dt class="text-muted-foreground">{t('copyRestoreSource')}</dt><dd>{clusterName(proposal.sourceCluster)}</dd>
							<dt class="text-muted-foreground">{t('copyRestoreNewCluster')}</dt><dd>{form.name}</dd>
							<dt class="text-muted-foreground">{t('copyRestoreTargetSwarm')}</dt><dd>{swarmName(form.swarm)}</dd>
							<dt class="text-muted-foreground">{t('topology')}</dt><dd>{t('nodeCount', { count: form.size })}</dd>
							<dt class="text-muted-foreground">{t('image')}</dt><dd class="font-mono text-xs break-all">{form.image}</dd>
							<dt class="text-muted-foreground">{t('network')}</dt><dd class="font-mono text-xs break-all">{form.network}</dd>
							<dt class="text-muted-foreground">{t('rootSecret')}</dt><dd class="font-mono text-xs break-all">{form.rootPasswordSecret}</dd>
							<dt class="text-muted-foreground">{t('cpuLimit')}</dt><dd>{form.cpuLimit}</dd>
							<dt class="text-muted-foreground">{t('memLimit')}</dt><dd>{form.memLimit}</dd>
							<dt class="text-muted-foreground">{t('binlogOption')}</dt><dd>{form.binlog ? t('yes') : t('no')}</dd>
						</dl>
					</section>
					<Alert.Root><Alert.Description>{t('copyRestoreNoPromotion')}</Alert.Description></Alert.Root>
					<label class="flex items-start gap-2 text-sm">
						<input type="checkbox" class="{checkClass} mt-0.5" bind:checked={confirmed} />
						<span>{t('copyRestoreConfirm')}</span>
					</label>
					{#if startError}
						<div aria-live="polite" class="space-y-2">
							{#if startMessage(startError)}
								<StateView kind="error" message={startMessage(startError)} params={startParams(startMessage(startError))} />
							{:else}
								<ErrorNotice error={startError} />
							{/if}
							{#if startMessage(startError) === 'copyRestoreNoSecret'}
								<p class="text-sm"><a class="underline underline-offset-4" href={guideUrl} target="_blank" rel="noopener noreferrer">{t('copyRestoreNoSecretHow')}</a></p>
							{/if}
							{#if startMessage(startError) === 'copyRestoreStaleStart'}<Button size="sm" variant="outline" onclick={recheck}>{t('copyRestoreRecheck')}</Button>{/if}
						</div>
					{/if}
					<div class="flex flex-wrap gap-2">
						<Button variant="outline" onclick={() => (step = 1)}>{t('back')}</Button>
						<Button disabled={!confirmed || starting || (startError !== undefined && startMessage(startError) === 'copyRestoreStaleStart')} onclick={start}>{starting ? t('copyRestoreStarting') : t('copyRestoreStart')}</Button>
					</div>
				{/if}
			</Card.Content>
		</Card.Root>
	</div>
{/if}

<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { api, asApiError, type ApiError, type UPSServer } from '../../api';
	import { errorMessage } from '../../format';
	import { noteError } from '../../auth.svelte';
	import type { MessageKey } from '../../i18n';
	import { t } from '../../locale.svelte';
	import { deviceChoices, poweredList, problemText, type DeviceChoice } from '../../ups';
	import { checkClass } from './fieldClass';
	import { Button } from '../ui/button/index.js';
	import * as Card from '../ui/card/index.js';
	import { Input } from '../ui/input/index.js';
	import { Label } from '../ui/label/index.js';
	import ApiGate from './ApiGate.svelte';
	import FormErrors from './FormErrors.svelte';

	// Adding: address first, then the UPSes found there. Changing: the watched
	// UPSes first; the address is behind "Change address or sign-in".
	let { server, hosts, onclose }: { server?: UPSServer; hosts: string[]; onclose: (saved: boolean) => void } = $props();

	// svelte-ignore state_referenced_locally
	const start = server;
	let host = $state(start?.host ?? '');
	let port = $state(String(start?.port ?? 3493));
	let username = $state(start?.username ?? '');
	let password = $state('');
	let forget = $state(false);
	// Consent and "encrypted" hold for exactly what they were given for.
	let consentFor = $state('');
	const changed = (p: string) => start?.ups.some((u) => u.status.problem === p) ?? false;
	// svelte-ignore state_referenced_locally
	const plain = changed('tls_refused');
	// svelte-ignore state_referenced_locally
	let encryptedFor = $state(start?.encrypted && !plain ? `${start.host}:${start.port}` : '');
	let trust = $state(false);
	// svelte-ignore state_referenced_locally
	let certificateChanged = $state(changed('certificate') || plain);
	let step = $state<'address' | 'select'>(start ? 'select' : 'address');
	// svelte-ignore state_referenced_locally
	let rows = $state<DeviceChoice[]>(start ? deviceChoices(start.ups, [], hosts) : []);
	let found = $state(0);
	let invalid = $state<MessageKey[]>([]);
	let failure = $state<ApiError | undefined>();
	let busy = $state(false);
	let confirmRemove = $state(false);
	// The server asked for the password already while searching.
	let asked = $state(false);
	let root = $state<HTMLElement>();

	const address = $derived(`${host.trim()}:${Number(port)}`);
	const target = $derived([address, username.trim(), password].join('\n'));
	const needsConsent = $derived(encryptedFor !== address && password !== '');
	const consent = $derived(consentFor === target);

	const focusHeading = async () => {
		await tick();
		root?.querySelector<HTMLElement>('h2')?.focus();
	};
	onMount(() => void focusHeading());

	function connection() {
		return {
			host: host.trim(),
			port: Number(port),
			...(username.trim() ? { username: username.trim() } : {}),
			...(forget ? { password: '' } : password ? { password } : {}),
			...(needsConsent && consent ? { allowPlaintext: true } : {}),
			...(certificateChanged && trust ? { trustNewCertificate: true } : {})
		};
	}
	function fail(e: unknown) {
		const err = asApiError(e);
		noteError(err);
		const key = err.code ? errorMessage(err).key : undefined;
		if (err.code === 'plaintext_password') {
			encryptedFor = '';
			asked = true;
		}
		if (err.code === 'certificate') certificateChanged = true;
		if (key) invalid = [key];
		else failure = err;
	}
	function checkAddress() {
		const p = Number(port);
		invalid = [...(host.trim() ? [] : ['upsValAddress' as const]), ...(Number.isInteger(p) && p > 0 && p < 65536 ? [] : ['upsValPort' as const])];
		return invalid.length === 0;
	}

	// What the search said about the address marks the address fields.
	const unanswered = $derived(invalid.some((k) => k === 'upsNoneThere' || Object.values(problemText).some((p) => p.explain === k)));

	async function search(e: SubmitEvent) {
		e.preventDefault();
		failure = undefined;
		if (!checkAddress()) return;
		busy = true;
		try {
			const answer = await api.probeUPS({ ...connection(), ...(start ? { id: start.id } : {}) });
			if (answer.problem === 'certificate') certificateChanged = true;
			if (answer.problem) invalid = [problemText[answer.problem].explain];
			else if (answer.ups.length === 0) invalid = ['upsNoneThere'];
			else {
				encryptedFor = answer.encrypted ? address : '';
				found = answer.ups.length;
				rows = deviceChoices(start?.ups ?? [], answer.ups, hosts);
				step = 'select';
				void focusHeading();
			}
		} catch (err) {
			fail(err);
		} finally {
			busy = false;
		}
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		failure = undefined;
		if (!checkAddress()) {
			step = 'address';
			return;
		}
		const chosen = rows.filter((r) => r.chosen);
		invalid = [...(chosen.length ? [] : ['upsValChoose' as const]), ...(needsConsent && !consent ? ['upsValConsent' as const] : [])];
		if (invalid.length) return;
		busy = true;
		const input = { ...connection(), ups: chosen.map((r) => ({ name: r.name, label: r.label.trim() || r.name, servers: poweredList(r.hosts, r.other) })) };
		try {
			if (start) await api.updateUPS(start.id, input);
			else await api.createUPS(input);
			onclose(true);
		} catch (err) {
			fail(err);
		} finally {
			busy = false;
		}
	}

	async function remove() {
		if (!start) return;
		busy = true;
		try {
			await api.deleteUPS(start.id);
			onclose(true);
		} catch (err) {
			fail(err);
		} finally {
			busy = false;
		}
	}
	const touch = 'min-h-11 sm:min-h-9';
</script>

{#snippet questions(showConsent: boolean)}
	{#if showConsent}
		<div class="space-y-2 rounded-lg border p-3 text-sm {invalid.includes('upsValConsent') ? 'border-destructive' : ''}">
			<p>{t('upsPlaintextWarning')}</p>
			<label class="flex min-h-11 items-center gap-2 font-medium"
				><input type="checkbox" class={checkClass} checked={consent}
					aria-invalid={invalid.includes('upsValConsent')}
					onchange={(e) => {
						consentFor = e.currentTarget.checked ? target : '';
						if (consent) invalid = invalid.filter((k) => k !== 'upsValConsent');
					}} />{t('upsPlaintextConsent')}</label
			>
		</div>
	{/if}
	{#if certificateChanged}
		<div class="rounded-lg border p-3 text-sm">
			<label class="flex min-h-11 items-center gap-2 font-medium"><input type="checkbox" class={checkClass} bind:checked={trust} />{t(plain ? 'upsTrustPlain' : 'upsTrustCertificate')}</label>
		</div>
	{/if}
{/snippet}

<div bind:this={root}>
	<Card.Root class="max-w-2xl">
		<Card.Header>
			<Card.Title>
				<h2 tabindex="-1" class="outline-none">
					{#if step === 'address'}{t('upsWhere')}{:else if start && found === 0}{t('upsOfServer', { host: start.host })}{:else if found === 1}{t('upsFoundOne')}{:else}{t('upsFound', { count: found })}{/if}
				</h2>
			</Card.Title>
			<p class="text-sm text-muted-foreground">{step === 'address' ? t('upsWhereHint') : t('upsChooseHint')}</p>
		</Card.Header>
		<Card.Content class="space-y-4">
			<FormErrors errors={invalid} />
			{#if failure}<ApiGate error={failure} />{/if}

			{#if step === 'address'}
				<form class="space-y-4" onsubmit={search} novalidate>
					<div class="grid grid-cols-[1fr_6rem] gap-3">
						<div class="space-y-1.5">
							<Label for="ups-host">{t('upsAddress')}</Label>
							<Input id="ups-host" class={touch} bind:value={host} autocomplete="off" autocapitalize="none" spellcheck={false} aria-invalid={unanswered || invalid.includes('upsValAddress')} />
						</div>
						<div class="space-y-1.5">
							<Label for="ups-port">{t('upsPort')}</Label>
							<Input id="ups-port" class={touch} bind:value={port} inputmode="numeric" autocomplete="off" aria-invalid={unanswered || invalid.includes('upsValPort')} />
						</div>
					</div>
					<div class="grid gap-3 sm:grid-cols-2">
						<div class="space-y-1.5">
							<Label for="ups-user">{t('upsUser')}</Label>
							<Input id="ups-user" class={touch} bind:value={username} autocomplete="off" autocapitalize="none" spellcheck={false} placeholder={t('upsOptional')} />
						</div>
						<div class="space-y-1.5">
							<Label for="ups-password">{t('upsPassword')}</Label>
							<Input id="ups-password" class={touch} type="password" bind:value={password} disabled={forget} autocomplete="new-password" placeholder={start?.passwordSet ? t('upsPasswordKept') : t('upsOptional')} />
						</div>
					</div>
					{#if start?.passwordSet}
						<label class="flex min-h-11 items-center gap-2 text-sm sm:min-h-0"><input type="checkbox" class={checkClass} bind:checked={forget} />{t('upsForget')}</label>
					{/if}
					{@render questions(asked && needsConsent)}
					<p class="text-sm text-muted-foreground">{t('upsAddressEnough')}</p>
					<div class="flex flex-wrap gap-2">
						<Button type="submit" class={touch} disabled={busy}>{busy ? t('upsSearching') : t('upsSearch')}</Button>
						<Button type="button" variant="outline" class={touch} onclick={() => onclose(false)}>{t('cancel')}</Button>
					</div>
				</form>
			{:else}
				<form class="space-y-4" onsubmit={save} novalidate>
					{#each rows as row (row.name)}
						<fieldset class="space-y-3 rounded-lg border p-3">
							<label class="flex min-h-11 items-center gap-2 font-medium sm:min-h-0">
								<input type="checkbox" class={checkClass} bind:checked={row.chosen} />
								<span class="break-all">{row.name}</span>
							</label>
							{#if row.description}<p class="text-sm text-muted-foreground">{row.description}</p>{/if}
							{#if row.chosen}
								<div class="space-y-1.5">
									<Label for="ups-label-{row.name}">{t('upsShownName', { name: row.name })}</Label>
									<Input id="ups-label-{row.name}" class={touch} bind:value={row.label} maxlength={64} autocomplete="off" />
								</div>
								<div role="group" aria-label={t('upsPoweredBy', { name: row.name })} class="space-y-2">
									{#if hosts.length > 0}
										<p class="text-sm font-medium">{t('upsWhichServers')}</p>
										<div class="flex flex-wrap gap-x-4 gap-y-1">
											{#each hosts as h (h)}
												<label class="flex min-h-11 items-center gap-2 text-sm sm:min-h-7"><input type="checkbox" class={checkClass} value={h} bind:group={row.hosts} />{h}</label>
											{/each}
										</div>
									{/if}
									<div class="space-y-1.5">
										<Label for="ups-other-{row.name}">{t(hosts.length > 0 ? 'upsOther' : 'upsWhatPlugged')}</Label>
										<Input id="ups-other-{row.name}" class={touch} bind:value={row.other} autocomplete="off" aria-describedby="ups-other-hint-{row.name}" />
										<p id="ups-other-hint-{row.name}" class="text-xs text-muted-foreground">{t(hosts.length > 0 ? 'upsOtherHint' : 'upsWhatPluggedHint')}</p>
									</div>
								</div>
							{/if}
						</fieldset>
					{/each}
					{@render questions(needsConsent)}
					<div class="flex flex-wrap gap-2">
						<Button type="submit" class={touch} disabled={busy}>{start ? t('save') : t('upsAdd')}</Button>
						<Button
							type="button"
							variant="outline"
							class={touch}
							onclick={() => {
								step = 'address';
								invalid = [];
								void focusHeading();
							}}>{start ? t('upsEditAddress') : t('upsBack')}</Button
						>
						<Button type="button" variant="ghost" class={touch} onclick={() => onclose(false)}>{t('cancel')}</Button>
					</div>
				</form>
				{#if start?.canDelete}
					<div class="border-t pt-4">
						{#if confirmRemove}
							<div role="group" aria-label={t('upsRemove')} class="space-y-2">
								<p class="text-sm">{t('upsRemoveConfirm', { host: start.host })}</p>
								<div class="flex flex-wrap gap-2">
									<Button variant="destructive" class={touch} disabled={busy} onclick={remove}>{t('upsRemoveYes')}</Button>
									<Button variant="outline" class={touch} onclick={() => (confirmRemove = false)}>{t('cancel')}</Button>
								</div>
							</div>
						{:else}
							<Button variant="outline" class={touch} onclick={() => (confirmRemove = true)}>{t('upsRemove')}</Button>
						{/if}
					</div>
				{/if}
			{/if}
		</Card.Content>
	</Card.Root>
</div>

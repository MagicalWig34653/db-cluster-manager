<script lang="ts">
	// Says that a page, or one action on a proven page, has not run against a
	// real environment yet (lib/verification.ts).
	import FlaskConical from '@lucide/svelte/icons/flask-conical';
	import { t } from '../../locale.svelte';
	import * as Alert from '../ui/alert/index.js';

	let { panel = false }: { panel?: boolean } = $props();
</script>

{#if panel}
	<p class="flex items-start gap-2 text-sm text-muted-foreground" data-testid="unverified-panel">
		<FlaskConical class="mt-0.5 size-4 shrink-0" aria-hidden="true" />{t('unverifiedPanel')}
	</p>
{:else}
	<Alert.Root class="mb-6" data-testid="unverified-page">
		<FlaskConical aria-hidden="true" />
		<Alert.Description>{t('unverifiedPage')}</Alert.Description>
	</Alert.Root>
{/if}

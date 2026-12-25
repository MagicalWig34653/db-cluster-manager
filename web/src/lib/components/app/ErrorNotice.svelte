<script lang="ts">
	import type { ApiError } from '../../api';
	import { errorMessage } from '../../format';
	import StateView from './StateView.svelte';

	let { error, retry }: { error: ApiError; retry?: () => void } = $props();
	const msg = $derived(errorMessage(error));
	// Trouble on the manager's side does not go away by the user's doing: say where to look.
	const hint = $derived(!error.code && ['server_error', 'unavailable', 'network', 'invalid_response'].includes(error.kind) ? 'errNextStep' : undefined);
</script>

<StateView kind="error" message={msg.key} params={msg.params} {hint} {retry} />

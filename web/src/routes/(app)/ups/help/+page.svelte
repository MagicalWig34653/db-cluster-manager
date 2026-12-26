<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import type { MessageKey } from '../../../../lib/i18n';
	import { t } from '../../../../lib/locale.svelte';
	import PageHeader from '../../../../lib/components/app/PageHeader.svelte';

	const sections: [MessageKey, MessageKey[]][] = [
		['upsHelpWhat', ['upsHelpWhatText', 'upsHelpReadOnly', 'upsHelpNot']],
		['upsHelpNeed', ['upsHelpNeedText', 'upsHelpListen']],
		['upsHelpAdd', ['upsHelpAddText', 'upsHelpRights']],
		['upsHelpPassword', ['upsHelpPasswordText', 'upsHelpEncrypted', 'upsHelpAnyPassword']],
		['upsHelpNotify', ['upsHelpNotifyText', 'upsHelpFlicker']],
		['upsHelpMcp', ['upsHelpMcpText']]
	];
</script>

<a href="/ups" class="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:underline sm:min-h-0">
	<ArrowLeft class="size-4" aria-hidden="true" />{t('upsHelpBack')}
</a>
<PageHeader title={t('upsHelpTitle')} />

<div class="max-w-2xl space-y-6">
	{#each sections as [title, texts] (title)}
		<section class="space-y-2">
			<h2 class="text-lg font-semibold">{t(title)}</h2>
			{#each texts as text (text)}<p class="text-sm leading-relaxed">{t(text)}</p>{/each}
		</section>
	{/each}
</div>

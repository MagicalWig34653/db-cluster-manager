<script lang="ts">
	import { stepLabel } from '../../names';
	import PlanBlock from './PlanBlock.svelte';
	import type { ServicePlan } from '../../api';
	import { downloadPlan, planView } from '../../services';
	import { t } from '../../locale.svelte';
	import * as Alert from '../ui/alert/index.js';

	// Shows a service plan the way the manager returned it: ordered steps,
	// the files it would generate (never secret values), warnings and blockers.
	let { plan }: { plan: ServicePlan } = $props();
	const view = $derived(planView(plan));
</script>

<div class="space-y-3 text-sm">
 <div class="flex gap-3"><button type="button" class="underline" onclick={() => downloadPlan(plan, 'json')}>{t('svcExportJson')}</button><button type="button" class="underline" onclick={() => downloadPlan(plan, 'yaml')}>{t('svcExportYaml')}</button></div>
 <details class="rounded border p-3"><summary class="cursor-pointer font-medium">{t('svcExpert')}</summary>
 <p class="my-2 text-muted-foreground">{t(plan.provisionalIds ? 'svcProvisional' : 'svcActualSteps')}</p>
 {#if !plan.agentSteps?.length}<p>{t('svcNoAgentSteps')}</p>{/if}
 {#each plan.agentSteps ?? [] as step (step.id)}
 <div class="my-3"><p class="font-mono text-xs">{step.id} · {step.command ?? t('svcGate')} · {step.target ?? ''}</p>
 {#if step.note}<p>{step.note}</p>{/if}
 <pre class="max-h-64 overflow-auto rounded bg-muted p-2 text-xs">{JSON.stringify(step.args ?? {}, null, 2)}</pre>
 <ul class="list-disc pl-5">{#each step.preconditions ?? [] as condition}<li>{condition}</li>{/each}</ul></div>
 {/each}
 </details>
 {#if plan.rollback}<details class="rounded border p-3"><summary class="cursor-pointer font-medium">{t('svcRollbackPlan')}</summary><PlanBlock plan={plan.rollback} /></details>{/if}
	<p class="text-muted-foreground">{t('svcPlanIntro')}</p>
	{#if plan.text}<p class="whitespace-pre-line">{plan.text}</p>{/if}
 {#if plan.steps.some(s => s.config)}
 <section class="space-y-2 rounded border p-3">
  <h4 class="font-medium">{t('svcConfigs')}</h4><p class="text-muted-foreground">{t('svcConfigsHint')}</p>
  {#each plan.steps.filter(s => s.config) as step (step.id)}
   <div class="break-all text-xs"><p>{t(stepLabel(step.kind))} · <span class="font-mono">{step.config}</span></p>
    {#if step.artifact}<p>{t('svcConfigArtifact')}: {step.artifact}</p>{/if}
    {#if step.after?.length}<p>{t('svcConfigAfter')}: {step.after.join(', ')}</p>{/if}
   </div>
  {/each}
 </section>
 {/if}
	<div>
		<h4 class="mb-1 font-medium">{t('svcPlanSteps')}</h4>
		<ol class="list-decimal space-y-1 pl-5">
			{#each plan.steps as s (s.id)}
				<li>
					<span>{t(stepLabel(s.kind))}</span>{#if s.slot} <span class="text-muted-foreground">({s.slot})</span>{/if}
					{#if s.note}<span class="text-muted-foreground"> — {s.note}</span>{/if}
					{#if s.conditions?.length}
						<ul class="list-disc pl-5 text-xs text-muted-foreground">{#each s.conditions as c (c)}<li>{c}</li>{/each}</ul>
					{/if}
				</li>
			{/each}
		</ol>
	</div>
	{#if plan.artifacts.length > 0}
		<div class="space-y-2">
			<h4 class="font-medium">{t('svcPlanArtifacts')}</h4>
			{#each plan.artifacts as a (a.name)}
				<div>
					<p class="font-mono text-xs text-muted-foreground">{a.name} <span class="opacity-70">({a.mediaType})</span></p>
					<pre class="max-h-64 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs"><code>{a.content}</code></pre>
				</div>
			{/each}
		</div>
	{/if}
	{#if plan.warnings.length > 0}
		<Alert.Root>
			<Alert.Title>{t('svcPlanWarnings')}</Alert.Title>
			<Alert.Description><ul class="list-disc pl-5">{#each plan.warnings as w (w)}<li>{w}</li>{/each}</ul></Alert.Description>
		</Alert.Root>
	{/if}
	{#if view.blocked}
		<Alert.Root variant="destructive">
			<Alert.Title>{t('svcPlanBlockers')}</Alert.Title>
			<Alert.Description class="space-y-2">
				<ul class="list-disc pl-5">{#each plan.blockers as b (b)}<li>{b}</li>{/each}</ul>
				<p>{t('svcBlockedNote')}</p>
			</Alert.Description>
		</Alert.Root>
	{/if}
</div>

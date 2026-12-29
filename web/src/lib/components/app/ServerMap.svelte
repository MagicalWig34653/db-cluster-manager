<script lang="ts">
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleDashed from '@lucide/svelte/icons/circle-dashed';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Zap from '@lucide/svelte/icons/zap';
	import type { Cluster, Host, PatchHostSummary, UPSServer } from '../../api';
	import { t } from '../../locale.svelte';
	import { connectionsOf, percent, problemsOf, routeLinks, serverName, servicesOf, upsOf } from '../../servers';
	import { calmText, problemText, serviceName, servicesCount } from '../../server-text';
	import { cn } from '../../utils';

	let { hosts, clusters, ups, updates }: {
		hosts: Host[];
		clusters: Cluster[];
		ups: UPSServer[];
		updates: Map<string, PatchHostSummary>;
	} = $props();

	const links = $derived(connectionsOf(hosts, clusters));
	const name = (id: string) => serverName(hosts.find((h) => h.nodeId === id)!);
	const blocksShown = 14;
	// Ribbed like a shipping container, so a block does not read as a button.
	const ribs = 'bg-[image:repeating-linear-gradient(90deg,transparent_0_3px,color-mix(in_oklab,var(--card)_40%,transparent)_3px_4px)]';

	// Cards sit side by side when there is room, otherwise below each other; the
	// lines run below the row or along the right edge, never behind a card.
	let width = $state(0);
	const row = $derived(width >= 760 && hosts.length <= 4);
	let lanes = $state(0);

	let root: HTMLElement | undefined = $state();
	let paths = $state<{ d: string; kind: 'database' | 'network' | 'outside' }[]>([]);
	let box = $state({ w: 0, h: 0 });

	// From the network box down to a card in a row, with round corners.
	function drop(from: { x: number; bottom: number }, to: { x: number; top: number }) {
		const y = (from.bottom + to.top) / 2;
		const r = Math.min(8, Math.abs(to.x - from.x) / 2) * Math.sign(to.x - from.x);
		const c = Math.abs(r);
		return `M${from.x} ${from.bottom}V${y - c}Q${from.x} ${y} ${from.x + r} ${y}H${to.x - r}Q${to.x} ${y} ${to.x} ${y + c}V${to.top}`;
	}

	function draw() {
		if (!root) return;
		const origin = root.getBoundingClientRect();
		const rect = (selector: string) => {
			const r = root!.querySelector(selector)?.getBoundingClientRect();
			return r && { left: r.left - origin.left, right: r.right - origin.left, top: r.top - origin.top, bottom: r.bottom - origin.top, x: r.left - origin.left + r.width / 2, y: r.top - origin.top + r.height / 2 };
		};
		const card = (id: string) => rect(`[data-node="${CSS.escape(id)}"]`);
		const network = rect('[data-network]');
		const next: typeof paths = [];
		if (network) {
			for (const o of links.outside) {
				const c = card(o.host);
				if (!c) continue;
				next.push({
					kind: 'outside',
					d: row
						? drop(network, c)
						: `M${network.left + 14} ${network.bottom}V${c.y - 8}Q${network.left + 14} ${c.y} ${c.left} ${c.y}`
				});
			}
		}
		const position = (id: string) => hosts.findIndex((h) => h.nodeId === id);
		const lines = links.between.map((l) => {
			const [first, second] = [l.a, l.b].sort((x, y) => position(x) - position(y));
			return { kind: l.databases.length > 0 ? ('database' as const) : ('network' as const), a: card(first), b: card(second), at: [position(first), position(second)] as [number, number] };
		});
		const routes = routeLinks(lines.map((l) => l.at));
		const count = routes.reduce((max, r) => Math.max(max, r.lane + 1), 0);
		const cards = lines.flatMap((l) => [l.a, l.b]).filter((c) => c !== undefined);
		const below = Math.max(...cards.map((c) => c.bottom));
		const beside = Math.max(...cards.map((c) => c.right));
		lines.forEach(({ kind, a, b }, i) => {
			if (!a || !b) return;
			const { lane, from, to } = routes[i];
			// Right-angled lines with round corners: below a row of cards, to
			// the right of a column.
			const r = 8;
			if (row) {
				const y = below + 16 + 16 * lane;
				const x1 = a.left + (a.right - a.left) * from;
				const x2 = b.left + (b.right - b.left) * to;
				next.push({ kind, d: `M${x1} ${a.bottom}V${y - r}Q${x1} ${y} ${x1 + r} ${y}H${x2 - r}Q${x2} ${y} ${x2} ${y - r}V${b.bottom}` });
			} else {
				const x = beside + 12 + (count > 1 ? Math.min(12, 34 / (count - 1)) : 0) * lane;
				const y1 = a.top + (a.bottom - a.top) * from;
				const y2 = b.top + (b.bottom - b.top) * to;
				next.push({ kind, d: `M${a.right} ${y1}H${x - r}Q${x} ${y1} ${x} ${y1 + r}V${y2 - r}Q${x} ${y2} ${x - r} ${y2}H${b.right}` });
			}
		});
		paths = next;
		lanes = count;
		box = { w: origin.width, h: origin.height };
	}

	$effect(() => {
		if (!root) return;
		// Redraw when the data or the layout changes.
		void links;
		void row;
		// Measuring can switch the layout and drawing can change the padding, so
		// neither runs inside the observer's callback.
		const measure = () => {
			width = root!.clientWidth;
			draw();
		};
		let frame = requestAnimationFrame(measure);
		const watch = new ResizeObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(measure);
		});
		watch.observe(root);
		for (const card of root.querySelectorAll('[data-node]')) watch.observe(card);
		return () => {
			cancelAnimationFrame(frame);
			watch.disconnect();
		};
	});

	const stroke = { database: 'stroke-primary', network: 'stroke-primary', outside: 'stroke-muted-foreground' };
</script>

<div bind:this={root} class="relative">
	{#if links.outside.length > 0}
		<div class={cn('flex', row ? 'justify-center' : 'justify-start')}>
			<div data-network class="relative rounded-md bg-foreground px-3 py-1 text-sm font-semibold text-background">{t('srvNetwork')}</div>
		</div>
	{/if}
	<svg class="pointer-events-none absolute inset-0 overflow-visible" width={box.w} height={box.h} aria-hidden="true">
		{#each paths as p, i (i)}
			<path d={p.d} fill="none" class={stroke[p.kind]} stroke-width={p.kind === 'database' ? 3 : 2} stroke-dasharray={p.kind === 'network' ? '6 5' : undefined} data-link={p.kind} />
			<circle r="3.5" class="fill-primary motion-reduce:hidden"><animateMotion dur="{4 + (i % 3)}s" repeatCount="indefinite" path={p.d} /></circle>
		{/each}
	</svg>
	<ul class={cn(row ? 'grid items-start gap-4 pt-9' : cn('space-y-5 pt-5', links.between.length > 0 && 'pr-12', links.outside.length > 0 && 'pl-8'))} style={row ? `grid-template-columns: repeat(${hosts.length}, minmax(0, 1fr)); padding-bottom: ${lanes > 0 ? 16 + 16 * lanes : 0}px` : undefined}>
		{#each hosts as h (h.swarm + '/' + h.nodeId)}
			{@const summary = updates.get(h.nodeId)}
			{@const problems = h.enrollment === 'enrolled' ? problemsOf(h, summary) : []}
			{@const services = h.enrollment === 'enrolled' ? servicesOf(h, clusters) : []}
			{@const memory = h.reporting === 'current' ? percent(h.report?.memoryUsedBytes, h.report?.memoryTotalBytes) : undefined}
			{@const stale = h.reporting === 'silent'}
			{@const power = upsOf(h, ups)}
			<li class={row ? '' : 'sm:max-w-xl'}>
				<a
					data-node={h.nodeId}
					href="/hosts/{encodeURIComponent(h.nodeId)}"
					class={cn(
						'block min-w-0 rounded-xl border-2 bg-card p-3 text-card-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
						problems.length > 0 ? 'border-destructive' : 'border-border',
						(h.enrollment !== 'enrolled' || stale) && 'border-dashed'
					)}
				>
					{#if services.length > 0}
						<span class={cn('mb-2 flex flex-wrap gap-1', stale && 'opacity-40')} aria-hidden="true">
							{#each services.slice(0, blocksShown) as s (s.key)}
								<span title={serviceName(s)} class={cn('h-4 w-7 rounded-sm', s.state !== 'stopped' && ribs, s.state === 'ok' ? 'bg-primary' : s.state === 'problem' ? 'bg-destructive' : 'border border-dashed border-muted-foreground')}></span>
							{/each}
							{#if services.length > blocksShown}<span class="text-xs text-muted-foreground">+{services.length - blocksShown}</span>{/if}
						</span>
					{/if}
					<span class="block break-words text-base font-semibold">{serverName(h)}</span>
					{#if problems.length === 0}
						<span class="mt-0.5 flex items-center gap-1.5 text-sm">
							{#if h.reporting === 'current'}<CircleCheck class="size-4 shrink-0 text-green-700 dark:text-green-400" aria-hidden="true" />{:else}<CircleDashed class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />{/if}
							{calmText(h)}
						</span>
					{:else}
						{#each problems as p (p.kind)}
							<span class="mt-0.5 flex items-start gap-1.5 text-sm font-medium text-destructive"><TriangleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span class="min-w-0 break-words">{problemText(p, services)}</span></span>
						{/each}
					{/if}
					{#if h.reporting === 'current' && h.report && !h.report.containersUnknown}
						<span class="mt-1 block text-sm text-muted-foreground">
							{servicesCount(services.filter((s) => s.running > 0 || s.state === 'problem').length)}{#if memory !== undefined}, {t('srvMemoryShare', { percent: memory })}{/if}
						</span>
					{/if}
					{#if h.maintenance}<span class="mt-1 block text-sm font-medium text-amber-700 dark:text-amber-400">{t(h.maintenance.ready ? 'mntReady' : 'mntInProgress')}</span>{/if}
					{#if power.length > 0}<span class="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><Zap class="size-3.5 shrink-0" aria-hidden="true" />{t('srvPower', { names: power.join(', ') })}</span>{/if}
				</a>
			</li>
		{/each}
	</ul>
</div>

<section class="mt-6" aria-labelledby="srv-connections">
	<h3 id="srv-connections" class="text-sm font-semibold">{t('srvConnections')}</h3>
	{#if links.between.length === 0 && links.outside.length === 0}
		<p class="mt-1 text-sm text-muted-foreground">{t('srvNoConnections')}</p>
	{:else}
		<ul class="mt-2 space-y-1 text-sm">
			{#each links.between as l (l.a + l.b)}
				<li><span class="font-medium">{name(l.a)} ↔ {name(l.b)}</span>: {[...l.databases.map((n) => t('srvLinkDatabase', { name: n })), ...l.networks.map((n) => t('srvLinkNetwork', { name: n }))].join(' · ')}</li>
			{/each}
			{#each links.outside as o (o.host)}
				<li><span class="font-medium">{t('srvNetwork')} → {name(o.host)}</span>: {t('srvReachable', { ports: o.ports.join(', ') })}</li>
			{/each}
		</ul>
	{/if}
	<ul class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
		{#if links.between.some((l) => l.databases.length > 0)}<li class="flex items-center gap-1.5"><span class="h-0 w-5 border-t-[3px] border-primary" aria-hidden="true"></span>{t('srvLegendDatabase')}</li>{/if}
		{#if links.between.some((l) => l.databases.length === 0)}<li class="flex items-center gap-1.5"><span class="h-0 w-5 border-t-2 border-dashed border-primary" aria-hidden="true"></span>{t('srvLegendNetwork')}</li>{/if}
		{#if links.outside.length > 0}<li class="flex items-center gap-1.5"><span class="h-0 w-5 border-t-2 border-muted-foreground" aria-hidden="true"></span>{t('srvLegendOutside')}</li>{/if}
		{#if hosts.some((h) => h.enrollment === 'enrolled' && servicesOf(h, clusters).length > 0)}<li class="flex items-center gap-1.5"><span class={cn('h-3 w-5 rounded-sm bg-primary', ribs)} aria-hidden="true"></span>{t('srvLegendService')}</li>{/if}
	</ul>
</section>

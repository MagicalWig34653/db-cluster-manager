<script lang="ts" module>
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import Boxes from '@lucide/svelte/icons/boxes';
	import Database from '@lucide/svelte/icons/database';
	import Server from '@lucide/svelte/icons/server';
	import HardDrive from '@lucide/svelte/icons/hard-drive';
	import Archive from '@lucide/svelte/icons/archive';
	import Layers from '@lucide/svelte/icons/layers';
	import Hammer from '@lucide/svelte/icons/hammer';
	import Blocks from '@lucide/svelte/icons/blocks';
	import ShieldAlert from '@lucide/svelte/icons/shield-alert';
	import PackageOpen from '@lucide/svelte/icons/package-open';
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import Activity from '@lucide/svelte/icons/activity';
	import Bell from '@lucide/svelte/icons/bell';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Settings from '@lucide/svelte/icons/settings';
	import BatteryCharging from '@lucide/svelte/icons/battery-charging';
	import type { MessageKey } from '../../i18n';

	/** `module` names the optional module (internal/modules) the page belongs to. */
	export const navItems: { href: string; label: MessageKey; icon: typeof Settings; module?: string }[] = [
		{ href: '/', label: 'navOverview', icon: LayoutDashboard },
		{ href: '/kubernetes', label: 'kubeTitle', icon: Boxes, module: 'kubernetes' },
		{ href: '/bootstrap', label: 'navBootstrap', icon: Server, module: 'bootstrap' },
		{ href: '/provision', label: 'provisionTitle', icon: Server, module: 'provisioning' },
		{ href: '/swarms', label: 'navSwarms', icon: Boxes },
		{ href: '/clusters', label: 'navClusters', icon: Database },
		{ href: '/hosts', label: 'navHosts', icon: Server },
		{ href: '/patch', label: 'navPatch', icon: PackageCheck, module: 'patch' },
		{ href: '/image-updates', label: 'navImageUpdates', icon: RefreshCw, module: 'image-update' },
		{ href: '/ups', label: 'navUps', icon: BatteryCharging },
		{ href: '/engine-updates', label: 'engineTitle', icon: Server },
		{ href: '/databases', label: 'navDatabases', icon: HardDrive },
		{ href: '/services', label: 'navServices', icon: Layers },
		{ href: '/images', label: 'navImages', icon: Hammer, module: 'image-build' },
		{ href: '/image-composer', label: 'navComposer', icon: Blocks, module: 'image-composer' },
		{ href: '/vulnerabilities', label: 'navVulnerabilities', icon: ShieldAlert, module: 'vuln' },
		{ href: '/registries', label: 'navRegistries', icon: PackageOpen },
		{ href: '/backups', label: 'navBackups', icon: Archive },
		{ href: '/host-backups', label: 'navHostBackups', icon: Archive, module: 'host-backups' },
		{ href: '/dashboards', label: 'navDashboards', icon: ChartColumn },
		{ href: '/operations', label: 'navOperations', icon: ListChecks },
		{ href: '/events', label: 'navEvents', icon: Activity },
		{ href: '/notifications', label: 'navNotifications', icon: Bell },
		{ href: '/settings', label: 'navSettings', icon: Settings }
	];

	export function isCurrent(href: string, pathname: string) {
		return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(href + '/');
	}
</script>

<script lang="ts">
	import { page } from '$app/state';
	import { t } from '../../locale.svelte';
	import { cn } from '../../utils';
	import { modules } from '../../modules.svelte';
	import { isProven } from '../../verification';

	let { onnavigate }: { onnavigate?: () => void } = $props();
</script>

<nav aria-label={t('mainNavigation')}>
	<ul class="flex flex-col gap-0.5">
		{#each navItems.filter((i) => !i.module || modules.enabled(i.module)) as item (item.href)}
			{@const current = isCurrent(item.href, page.url.pathname)}
			<li>
				<a
					href={item.href}
					aria-current={current ? 'page' : undefined}
					onclick={onnavigate}
					class={cn(
						'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring',
						current ? 'bg-primary/10 font-medium text-foreground' : 'text-muted-foreground'
					)}
				>
					<item.icon class={cn('size-4 shrink-0', current && 'text-primary')} aria-hidden="true" />
					<span class="min-w-0 flex-1 break-words hyphens-auto">{t(item.label)}</span>
					{#if !isProven(item.href)}
						<span class="shrink-0 rounded border px-1 text-[0.6875rem] leading-4 font-normal text-muted-foreground" data-testid="unverified-mark">{t('unverifiedMark')}</span>
					{/if}
				</a>
			</li>
		{/each}
	</ul>
</nav>

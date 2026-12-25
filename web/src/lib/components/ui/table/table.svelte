<script lang="ts">
	import { cn, type WithElementRef } from "#lib/utils.js";
	import { stackWhenNarrow } from "../../../stack-table";
	import type { HTMLTableAttributes } from "svelte/elements";

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLTableAttributes> = $props();
</script>

<div use:stackWhenNarrow data-slot="table-container" class="relative w-full max-w-full">
	<table bind:this={ref} data-slot="table" class={cn("w-full caption-bottom text-sm", className)} {...restProps}>
		{@render children?.()}
	</table>
</div>

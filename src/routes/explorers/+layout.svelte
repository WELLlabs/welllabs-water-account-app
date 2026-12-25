<script lang="ts">
	import { page } from '$app/state';
	import AppNav from '$lib/components/AppNav.svelte';
	import SiteFooter from '$lib/components/SiteFooter.svelte';
	import { TLAB_APP } from '$lib/tlabEntry';

	let { children } = $props();

	// The Aqua Harvest app fills the window with its map and panels; the footer stays on the landing and docs pages
	const footer = $derived(!page.url.pathname.startsWith(TLAB_APP));
</script>

<!-- The footer sits at the bottom of the window on short pages -->
<div class="shell">
	<AppNav section="explorers" />
	<div class="shell-main">{@render children()}</div>
	{#if footer}<SiteFooter />{/if}
</div>

<style>
	.shell {
		display: flex;
		flex-direction: column;
		min-height: 100dvh;
	}

	.shell-main {
		flex: 1 0 auto;
	}
</style>

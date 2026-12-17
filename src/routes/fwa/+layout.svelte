<script lang="ts">
	import AppNav from '$lib/components/AppNav.svelte';
	import SiteFooter from '$lib/components/SiteFooter.svelte';

	let { children } = $props();
</script>

<svelte:head>
	<title>Farm Water Accounting</title>
</svelte:head>

<!-- The footer sits at the bottom of the window on short pages -->
<div class="shell">
	<AppNav section="fwa" />
	<div class="shell-main">{@render children()}</div>
	<SiteFooter />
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

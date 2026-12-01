<script lang="ts">
	import { onMount } from 'svelte';
	import { auth } from '$lib/auth.svelte';
	import AppNav from '$lib/components/AppNav.svelte';

	let { children } = $props();

	onMount(async () => {
		await auth.init();
		if (!auth.isLoggedIn) await auth.signIn();
	});
</script>

<svelte:head>
	<title>Farm Water Accounting</title>
</svelte:head>

<AppNav section="fwa" />

{#if auth.ready && auth.isLoggedIn}
	{@render children()}
{:else}
	<div class="mx-auto max-w-7xl p-6 text-slate-600">
		<p>Checking your login...</p>
	</div>
{/if}

<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { auth } from '$lib/auth.svelte';
	import AppNav from '$lib/components/AppNav.svelte';

	let { children } = $props();

	// The sign-in return page must run without the guard, or it would bounce back to login
	const isCallback = $derived($page.url.pathname.replace(/\/$/, '').endsWith('/fwa/auth/callback'));

	onMount(async () => {
		if (isCallback) return;
		await auth.init();
		if (!auth.isLoggedIn) await auth.signIn();
	});
</script>

<svelte:head>
	<title>Farm Water Accounting</title>
</svelte:head>

<AppNav section="fwa" />

{#if isCallback || (auth.ready && auth.isLoggedIn)}
	{@render children()}
{:else}
	<div class="mx-auto max-w-7xl p-6 text-slate-600">
		<p>Checking your login...</p>
	</div>
{/if}

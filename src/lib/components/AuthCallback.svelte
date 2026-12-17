<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import type { AuthState } from '$lib/auth.svelte';

	interface Props {
		/** The sign-in this page finishes */
		auth: AuthState;
		/** Where "Back" goes if it fails */
		home: string;
	}

	let { auth, home }: Props = $props();

	let error = $state('');

	onMount(async () => {
		try {
			// A quiet token renewal in a hidden frame: hand the result to the page and stop
			if (window.parent !== window) {
				await auth.handleSilentCallback();
				return;
			}
			const returnTo = await auth.handleCallback();
			if (/^https?:\/\//i.test(returnTo)) {
				window.location.href = returnTo;
			} else {
				await goto(returnTo, { replaceState: true });
			}
		} catch (e) {
			console.error(e);
			error = 'Sign in could not be completed. Please try again.';
		}
	});
</script>

<div class="cb">
	{#if error}
		<p>{error}</p>
		<a href={home}>Back</a>
	{:else}
		<p>Signing you in…</p>
	{/if}
</div>

<style>
	.cb {
		display: grid;
		place-content: center;
		gap: 0.75rem;
		min-height: 60dvh;
		text-align: center;
		font-family: 'Montserrat', sans-serif;
		color: #00296b;
	}

	.cb a {
		color: #1b75e0;
		font-weight: 600;
	}
</style>

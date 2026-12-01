<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { auth } from '$lib/auth.svelte';

	let error = $state('');

	onMount(async () => {
		try {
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

{#if error}
	<p>{error}</p>
	<a href="/">Back to home</a>
{:else}
	<p>Signing you in...</p>
{/if}
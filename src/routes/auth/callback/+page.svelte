<script lang="ts">
	import AuthCallback from '$lib/components/AuthCallback.svelte';
	import { siteAuth } from '$lib/auth.svelte';
</script>

<!-- The whole website's sign-in comes back here -->
<AuthCallback auth={siteAuth} home="/" />

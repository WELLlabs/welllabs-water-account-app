<script lang="ts">
	import AuthCallback from '$lib/components/AuthCallback.svelte';
	import { explorerAuth } from '$lib/auth.svelte';
</script>

<!-- The Data Explorers' sign-in comes back here. It skips the explorers' nav, which would start
     its own sign-in check inside the hidden renewal frame. -->
<AuthCallback auth={explorerAuth} home="/explorers" />

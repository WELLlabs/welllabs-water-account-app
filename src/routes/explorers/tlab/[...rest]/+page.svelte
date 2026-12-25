<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	/** The explorer was renamed Aqua Harvest: old /explorers/tlab links (projects, docs sections) go to the same page there */
	$effect(() => {
		const rest = page.params.rest ? `/${page.params.rest}` : '';
		void goto(`/explorers/aquaharvest${rest}${location.search}${location.hash}`, { replaceState: true });
	});
</script>

<script lang="ts">
	import { goto } from '$app/navigation';
	import { TLAB_DOCS } from '$lib/tlabEntry';

	/** The docs were renamed How it works: old links, section anchors included, go to the same place there */
	$effect(() => {
		void goto(`${TLAB_DOCS}${location.hash}`, { replaceState: true });
	});
</script>

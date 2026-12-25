<script lang="ts">
	import type { Attribution } from '$lib/attribution';

	/** "About this dataset": the citation a dataset's licence asks for, in GODL's order, with its links live */
	let { about, heading = true }: { about: Attribution; heading?: boolean } = $props();
	const lead = $derived(
		[about.provider, about.year ?? 'n.d.', about.title, about.repository, about.version].filter(Boolean).join(', ')
	);
</script>

<div class="about">
	{#if heading}<p class="about-h">About this dataset</p>{/if}
	<p class="about-text">
		{lead}, <a href={about.url} target="_blank" rel="noopener noreferrer">{about.url}</a>.
		{#if about.license}
			Published under {about.license.name}{#if about.license.url}:
				<a href={about.license.url} target="_blank" rel="noopener noreferrer">{about.license.url}</a>{/if}
		{:else if about.terms}
			Used under the {about.terms.name}{#if about.terms.url}:
				<a href={about.terms.url} target="_blank" rel="noopener noreferrer">{about.terms.url}</a>{/if}
		{:else}
			No licence stated by the publisher.
		{/if}
	</p>
</div>

<style>
	.about {
		margin: 0;
	}
	.about + :global(.about) {
		margin-top: 0.4rem;
	}
	.about-h {
		margin: 0 0 0.15rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		font-size: 0.66rem;
		color: #00296b99;
	}
	.about-text {
		margin: 0;
		font-size: inherit;
		line-height: 1.45;
		overflow-wrap: anywhere;
	}
	a {
		color: #1b75e0;
		text-decoration: none;
	}
	a:hover {
		text-decoration: underline;
	}
</style>

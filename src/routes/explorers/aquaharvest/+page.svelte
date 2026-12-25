<script lang="ts">
	import ExplorerLayerCarousel from '$lib/components/ExplorerLayerCarousel.svelte';
	import ScrollSteps from '$lib/components/ScrollSteps.svelte';
	import WaveBackground from '$lib/components/WaveBackground.svelte';
	import { EXPLORER_LAYERS } from '$lib/explorerLayers';
	import { explorerAuth as auth } from '$lib/auth.svelte';
	import { markTlabEntry, TLAB_APP } from '$lib/tlabEntry';

	const signedIn = $derived(auth.ready && auth.isLoggedIn);

	const GIF = '/explorer_gifs';

	const steps = [
		{
			title: 'Pick an area',
			text: 'Search any of the 732 districts of India or a major or medium canal command area (India-WRIS and state WRIS archives, each labelled with its source), or upload your own boundary as a Shapefile, GeoJSON or GeoPackage. You see the boundary on satellite imagery, its area, its grid cells and how long it will take to load.',
			gif: 'choose.gif',
			alt: 'Choosing Arwal district, Bihar, from the district search and previewing its boundary'
		},
		{
			title: 'Query the layers',
			text: 'The area is split into a grid of ~1.3 km cells and Google is queried for the crops in every cell. While that runs, each layer shows what it holds, where it comes from and how far it has loaded. The map opens as soon as the crops are in; the satellite layers keep loading behind it.',
			gif: 'loading.gif',
			alt: 'The loading screen, with a progress bar and a card for each data layer listing its sources (sped up 5×)'
		},
		{
			title: 'See what is grown, plot by plot',
			text: 'Each cell is coloured by its main crop. Click a cell to load its farm plots with their predicted crop, sowing and harvest dates and crop stage, along with wells, ponds and tree cover.',
			gif: 'crops.gif',
			alt: 'Clicking a grid cell to show its farm plots coloured by crop, with a sowing-to-harvest chart'
		},
		{
			title: 'Estimate the water crops need',
			text: 'The water budget layer turns those crops into water need in m³ for every cell and season, with the total for the area and the month demand peaks. Click a cell for its plots by crop, and export cells or plots as CSV.',
			gif: 'water.gif',
			alt: 'The water budget map of Arwal, then a cell opened to show its water need by crop'
		},
		{
			title: 'Price the harvest',
			text: 'The market revenue layer multiplies each crop\u2019s area by its district yield and the median mandi price from the last 30 days, giving gross revenue per cell and per plot, and which crops earn the most for their water.',
			gif: 'market.gif',
			alt: 'The market revenue map of Arwal, then a cell opened to show revenue by crop'
		},
		{
			title: 'And many other layers',
			text: 'Evapotranspiration, rainfall, net primary production, biomass and water productivity from FAO WaPOR, month by month or year by year since 2018. Click a cell for its full time series.',
			gif: 'layers.gif',
			alt: 'Switching between the WaPOR evapotranspiration, precipitation, net primary production, biomass and water productivity layers over Arwal'
		}
	];

	/** Height of the hero text, so the waves start below it */
	let heroTextH = $state(0);
</script>

<svelte:head>
	<title>Aqua Harvest - Crop, Water, Revenue</title>
	<meta
		name="description"
		content="Estimate crop water need, crops, evapotranspiration, rainfall and water productivity for any district, canal command area or boundary in India."
	/>
</svelte:head>

<div class="lp-page">
<WaveBackground top="calc(2.5rem + {heroTextH}px)" />
<main class="lp">
	<section class="lp-hero">
		<div class="lp-hero-text" bind:offsetHeight={heroTextH}>
			<p class="lp-eyebrow">Aqua Harvest</p>
			<h1>Crop, Water, Revenue all in one place</h1>
			<p class="lp-lead">
				Pick a district, canal command area or a custom boundary and see what is grown, how much water it needs and
				how much revenue it generates
			</p>
			<div class="lp-cta">
				{#if signedIn}
					<a class="lp-btn" href={TLAB_APP} onclick={markTlabEntry}>Go to your projects</a>
				{:else}
					<a class="lp-btn" href={TLAB_APP} onclick={markTlabEntry}>Open the explorer</a>
					{#if auth.ready}
						<button type="button" class="lp-link" onclick={() => auth.signIn(TLAB_APP)}>Sign in to save projects</button>
					{/if}
				{/if}
			</div>
			{#if auth.ready && !signedIn}
				<p class="lp-note">No sign-in needed to try it. Signing in only adds saved projects.</p>
			{/if}
		</div>
		<figure class="lp-shot lp-hero-shot">
			<!-- An animated image, not a video, so browsers show no play, pause or hover controls. The AVIF is a
			     sharp 2560×1600 recording of the whole explorer; browsers without animated AVIF get a smaller GIF. -->
			<picture>
				<source srcset="{GIF}/water-hero.avif" type="image/avif" />
				<img src="{GIF}/water-hero.gif" alt="Arwal district, Bihar, in the explorer: hovering grid cells on the water budget, then market revenue, then the crop map, clicking a cell to show its farm plots, then clicking a rice plot to show its crop history" width="2560" height="1600" />
			</picture>
		</figure>
	</section>


	<ScrollSteps
		title="How it works"
		steps={steps.map((s) => ({ ...s, src: `${GIF}/${s.gif}` }))}
	/>

	<section class="lp-section" id="layers">
		<h2>Data layers that we bring together</h2>

		<div class="lp-bleed">
			<ExplorerLayerCarousel layers={EXPLORER_LAYERS} />
		</div>
	</section>
</main>
</div>

<style>
	.lp-page {
		position: relative;
		overflow-x: clip;
	}

	.lp {
		position: relative;
		max-width: 74rem;
		margin: 0 auto;
		padding: 2.5rem 1.5rem 4rem;
		font-family: 'Montserrat', sans-serif;
		color: #00296b;
	}

	h1,
	h2 {
		font-family: 'Josefin Sans', sans-serif;
		margin: 0;
	}

	.lp-hero {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2.5rem;
		text-align: center;
	}

	.lp-hero-text {
		max-width: 52rem;
	}

	.lp-hero-shot {
		width: 100%;
	}

	.lp-eyebrow {
		margin: 0 0 0.9rem;
		font-size: 0.72rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: color-mix(in srgb, #00296b 55%, white);
	}

	h1 {
		margin-bottom: 1.25rem;
		font-size: clamp(2.3rem, 5.2vw, 3.6rem);
		font-weight: 700;
		line-height: 1.1;
		letter-spacing: -0.01em;
		color: #0d4ea6;
		text-wrap: balance;
	}

	.lp-lead {
		margin: 0 auto 2rem;
		max-width: 40rem;
		font-size: 1.1rem;
		line-height: 1.65;
		color: color-mix(in srgb, #00296b 75%, white);
	}

	.lp-cta {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		align-items: center;
		gap: 1.2rem;
	}

	.lp-btn {
		display: inline-block;
		border-radius: 0.55rem;
		background: #00296b;
		color: white;
		font-size: 0.9rem;
		font-weight: 600;
		padding: 0.75rem 1.3rem;
		text-decoration: none;
	}

	.lp-btn:hover {
		background: #1b75e0;
	}

	.lp-link {
		border: 0;
		background: none;
		padding: 0;
		font: inherit;
		font-size: 0.85rem;
		font-weight: 600;
		color: #1b75e0;
		cursor: pointer;
	}

	.lp-link:hover {
		text-decoration: underline;
	}

	.lp-note {
		margin: 0.9rem 0 0;
		font-size: 0.75rem;
		color: color-mix(in srgb, #00296b 55%, white);
	}

	/* Recordings, framed like a browser window */
	.lp-shot {
		margin: 0;
		border-radius: 0.8rem;
		overflow: hidden;
		border: 1px solid color-mix(in srgb, #00296b 12%, white);
		box-shadow: 0 12px 32px rgb(0 41 107 / 12%);
		background: #f1f5f9;
		padding-top: 1.4rem;
		position: relative;
	}

	.lp-shot::before {
		content: '';
		position: absolute;
		top: 0.5rem;
		left: 0.7rem;
		width: 0.45rem;
		height: 0.45rem;
		border-radius: 50%;
		background: #f87171;
		box-shadow:
			0.75rem 0 0 #fbbf24,
			1.5rem 0 0 #34d399;
	}

	.lp-shot img {
		display: block;
		width: 100%;
		height: auto;
		aspect-ratio: 960 / 600;
		background: white;
	}

	.lp-section {
		padding-top: 3rem;
		margin-top: 5rem;
		border-top: 1px solid color-mix(in srgb, #00296b 8%, white);
	}

	.lp-section h2 {
		font-size: clamp(1.8rem, 3.2vw, 2.4rem);
		margin-bottom: 1.75rem;
	}




	/* The carousel runs the full width of the window, like the one on the home page */
	.lp-bleed {
		width: 100vw;
		margin-left: calc(50% - 50vw);
	}

</style>

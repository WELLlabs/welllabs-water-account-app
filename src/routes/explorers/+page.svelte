<script lang="ts">
	import { EXPLORER_LAYERS } from '$lib/explorerLayers';
	import { markTlabEntry, TLAB_APP } from '$lib/tlabEntry';
</script>

<svelte:head>
	<title>Data Explorers · WELL Labs</title>
</svelte:head>

<main class="hub">
	<header class="hub-head">
		<h1>Data Explorers</h1>
		<p>
			Open data from Google, FAO and Indian government sources, brought together for any area you choose so you can
			make sense of land and water there.
		</p>
	</header>

	<article class="hub-card">
		<a class="hub-shot" href="/explorers/aquaharvest" tabindex="-1" aria-hidden="true">
			<img src="/explorer_gifs/crops.gif" alt="" width="960" height="600" />
		</a>
		<div class="hub-body">
			<h2>Aqua Harvest - Crop, Water, Revenue</h2>
			<p>
				For any district, canal command area or boundary in India: the farm plots, what is grown in them each season,
				how much water those crops need, and satellite records of evapotranspiration, rainfall, biomass and water
				productivity.
			</p>
			<ul class="hub-layers" aria-label="Data layers">
				{#each EXPLORER_LAYERS as l (l.id)}
					<li><span style:background={l.color} aria-hidden="true"></span>{l.title}</li>
				{/each}
			</ul>
			<div class="hub-actions">
				<a class="hub-btn" href={TLAB_APP} onclick={markTlabEntry}>Open the explorer</a>
				<a class="hub-link" href="/explorers/aquaharvest">How it works and the data layers →</a>
			</div>
		</div>
	</article>
</main>

<style>
	.hub {
		max-width: 72rem;
		margin: 0 auto;
		padding: 2.5rem 1.5rem 4rem;
		font-family: 'Montserrat', sans-serif;
		color: #00296b;
	}

	.hub-head {
		max-width: 44rem;
		margin: 0 auto 2.5rem;
		text-align: center;
	}

	h1,
	h2 {
		font-family: 'Josefin Sans', sans-serif;
		margin: 0;
	}

	h1 {
		font-size: 2.4rem;
		margin-bottom: 0.8rem;
	}

	.hub-head p {
		margin: 0;
		font-size: 1rem;
		line-height: 1.6;
		color: color-mix(in srgb, #00296b 70%, white);
	}

	.hub-card {
		display: grid;
		grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
		gap: 2rem;
		align-items: center;
		padding: 1.5rem;
		background: white;
		border: 1px solid color-mix(in srgb, #00296b 10%, white);
		border-radius: 1rem;
		box-shadow: 0 1px 3px rgb(0 41 107 / 6%);
	}

	.hub-shot {
		display: block;
		border-radius: 0.7rem;
		overflow: hidden;
		border: 1px solid color-mix(in srgb, #00296b 10%, white);
	}

	.hub-shot img {
		display: block;
		width: 100%;
		height: auto;
		aspect-ratio: 960 / 600;
	}

	h2 {
		font-size: 1.6rem;
		margin-bottom: 0.7rem;
	}

	.hub-body p {
		margin: 0 0 1rem;
		font-size: 0.9rem;
		line-height: 1.6;
		color: color-mix(in srgb, #00296b 75%, white);
	}

	.hub-layers {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin: 0 0 1.4rem;
		padding: 0;
		list-style: none;
	}

	.hub-layers li {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.25rem 0.6rem;
		border-radius: 999px;
		background: #f1f5f9;
		font-size: 0.72rem;
		font-weight: 600;
	}

	.hub-layers span {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 0.15rem;
	}

	.hub-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 1.2rem;
	}

	.hub-btn {
		border-radius: 0.55rem;
		background: #00296b;
		color: white;
		font-size: 0.88rem;
		font-weight: 600;
		padding: 0.7rem 1.2rem;
		text-decoration: none;
	}

	.hub-btn:hover {
		background: #1b75e0;
	}

	.hub-link {
		font-size: 0.85rem;
		font-weight: 600;
		color: #1b75e0;
		text-decoration: none;
	}

	.hub-link:hover {
		text-decoration: underline;
	}

	@media (max-width: 860px) {
		.hub-card {
			grid-template-columns: 1fr;
		}
	}
</style>

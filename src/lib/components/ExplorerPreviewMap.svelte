<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type * as Leaflet from 'leaflet';

	interface Props {
		/** The area to show; without one the map shows all of India */
		boundary?: GeoJSON.FeatureCollection | null;
	}

	let { boundary = null }: Props = $props();

	const INDIA: Leaflet.LatLngBoundsExpression = [
		[7, 68],
		[36, 97.5]
	];

	let el: HTMLDivElement;
	let L: typeof Leaflet | null = $state.raw(null);
	let map: Leaflet.Map | null = $state.raw(null);
	let layer: Leaflet.GeoJSON | null = null;
	let observer: ResizeObserver | null = null;

	function fit() {
		if (!map) return;
		if (layer) map.fitBounds(layer.getBounds(), { padding: [32, 32] });
		else map.fitBounds(INDIA);
	}

	onMount(async () => {
		L = await import('leaflet');
		const m = L.map(el, { zoomControl: true, attributionControl: true });
		L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
			maxZoom: 19,
			attribution: 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
		}).addTo(m);
		map = m;
		// Keep the whole boundary in view when the box changes size
		observer = new ResizeObserver(() => {
			m.invalidateSize();
			fit();
		});
		observer.observe(el);
	});

	// Show the current boundary, and move to it whenever it changes
	$effect(() => {
		const b = boundary;
		if (!map || !L) return;
		layer?.remove();
		layer = b
			? L.geoJSON(b, {
					style: { color: '#fde047', weight: 2.5, opacity: 1, fillColor: '#fde047', fillOpacity: 0.12 }
				}).addTo(map)
			: null;
		fit();
	});

	onDestroy(() => {
		observer?.disconnect();
		map?.remove();
		map = null;
	});
</script>

<div class="preview-map" bind:this={el}></div>

<style>
	.preview-map {
		width: 100%;
		height: 100%;
		min-height: 16rem;
	}
</style>

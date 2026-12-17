<script lang="ts">
	/**
	 * A project's thumbnail: Esri satellite imagery of its area with the boundary outlined, as on the
	 * map. Everything is in Web Mercator (metres), the projection of both the imagery and the outline.
	 * The imagery is the same cached map tiles the explorer uses (a few small files, usually already in
	 * the browser or CDN cache), not a rendered export, so it appears almost at once.
	 */
	interface Props {
		/** [west, south, east, north] in degrees */
		bounds: [number, number, number, number];
		/** SVG path in EPSG:3857 with y = -northing */
		outline?: string | null;
	}

	let { bounds, outline = null }: Props = $props();

	const ASPECT = 16 / 10;
	const R = 6378137;
	const WORLD = 2 * Math.PI * R;
	const HALF = WORLD / 2;
	/** Thumbnail width in device pixels the tiles should roughly fill */
	const TARGET_PX = 640;
	const TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile';
	const mx = (lon: number) => (R * lon * Math.PI) / 180;
	const my = (lat: number) => R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

	/** The area with some margin, widened or heightened to the thumbnail's shape */
	const box = $derived.by(() => {
		const [w, s, e, n] = bounds;
		const x0 = mx(w), x1 = mx(e), y0 = my(s), y1 = my(n);
		let bw = Math.max(x1 - x0, 1) * 1.25;
		let bh = Math.max(y1 - y0, 1) * 1.25;
		if (bw / bh > ASPECT) bh = bw / ASPECT;
		else bw = bh * ASPECT;
		const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
		return { minX: cx - bw / 2, minY: cy - bh / 2, maxX: cx + bw / 2, maxY: cy + bh / 2, w: bw, h: bh };
	});

	/** The map tiles covering the box, each placed in percent of the thumbnail */
	const tiles = $derived.by(() => {
		const b = box;
		const z = Math.max(1, Math.min(17, Math.round(Math.log2((TARGET_PX * WORLD) / (256 * b.w)))));
		const n = 2 ** z;
		const size = WORLD / n;
		const tx0 = Math.max(0, Math.floor((b.minX + HALF) / size));
		const tx1 = Math.min(n - 1, Math.floor((b.maxX + HALF) / size));
		const ty0 = Math.max(0, Math.floor((HALF - b.maxY) / size));
		const ty1 = Math.min(n - 1, Math.floor((HALF - b.minY) / size));
		const out: { src: string; left: number; top: number; w: number; h: number }[] = [];
		for (let ty = ty0; ty <= ty1; ty++) {
			for (let tx = tx0; tx <= tx1; tx++) {
				out.push({
					src: `${TILE_URL}/${z}/${ty}/${tx}`,
					left: ((tx * size - HALF - b.minX) / b.w) * 100,
					top: ((b.maxY - (HALF - ty * size)) / b.h) * 100,
					w: (size / b.w) * 100,
					h: (size / b.h) * 100
				});
			}
		}
		return out;
	});
</script>

<div class="pt">
	{#each tiles as t (t.src)}
		<img
			src={t.src}
			alt=""
			width="256"
			height="256"
			decoding="async"
			fetchpriority="high"
			style:left="{t.left}%"
			style:top="{t.top}%"
			style:width="calc({t.w}% + 1px)"
			style:height="calc({t.h}% + 1px)"
		/>
	{/each}
	{#if outline}
		<svg viewBox="{box.minX} {-box.maxY} {box.w} {box.h}" preserveAspectRatio="none" aria-hidden="true">
			<path d={outline} />
		</svg>
	{/if}
</div>

<style>
	.pt {
		position: relative;
		aspect-ratio: 16 / 10;
		overflow: hidden;
		background: #2f3b2a;
	}

	img {
		position: absolute;
		display: block;
		/* Each tile is 1px larger than its slot, so no hairline seams show between them */
		max-width: none;
	}

	svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		display: block;
	}

	path {
		fill: rgb(250 204 21 / 18%);
		stroke: #facc15;
		stroke-width: 2;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
	}
</style>

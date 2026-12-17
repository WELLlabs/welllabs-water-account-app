<script lang="ts">
	import ExplorerLayerCard from '$lib/components/ExplorerLayerCard.svelte';
	import type { ExplorerLayer } from '$lib/explorerLayers';

	/**
	 * The data layer cards as an endless carousel, the same as the Data Layers carousel on the home
	 * page: the list is repeated three times and the scroll position kept inside the middle copy.
	 */
	interface Props {
		layers: ExplorerLayer[];
	}

	let { layers }: Props = $props();

	const looped = $derived([...layers, ...layers, ...layers]);

	let el = $state<HTMLElement | null>(null);
	let scrolling = false;

	function setWidth(): number {
		return el ? el.scrollWidth / 3 : 0;
	}

	function cardStep(): number {
		if (!el) return 0;
		const card = el.querySelector('.lcar-item') as HTMLElement | null;
		if (!card) return el.clientWidth * 0.3;
		const styles = getComputedStyle(el);
		const gap = parseFloat(styles.columnGap || styles.gap || '12') || 12;
		return card.offsetWidth + gap;
	}

	function jump(left: number) {
		if (!el) return;
		el.style.scrollBehavior = 'auto';
		el.scrollLeft = left;
		el.style.scrollBehavior = '';
	}

	/** Keep the scroll position inside the middle copy of the loop */
	function normalizeLoop() {
		if (!el) return;
		const w = setWidth();
		if (w <= 0) return;
		if (el.scrollLeft < w * 0.5) jump(el.scrollLeft + w);
		else if (el.scrollLeft >= w * 1.5) jump(el.scrollLeft - w);
	}

	function onScroll() {
		if (!scrolling) normalizeLoop();
	}

	async function scrollBy(dir: -1 | 1) {
		if (!el || scrolling) return;
		const target = el;
		scrolling = true;
		target.scrollBy({ left: dir * cardStep(), behavior: 'smooth' });
		await new Promise<void>((resolve) => {
			let settled = false;
			const done = () => {
				if (settled) return;
				settled = true;
				target.removeEventListener('scrollend', done);
				resolve();
			};
			target.addEventListener('scrollend', done, { once: true });
			setTimeout(done, 500);
		});
		normalizeLoop();
		scrolling = false;
	}

	$effect(() => {
		if (!el) return;
		// Start in the middle copy so both directions are endless
		requestAnimationFrame(() => {
			const w = setWidth();
			if (w > 0) jump(w);
		});
	});
</script>

<div class="lcar">
	<button type="button" class="lcar-arrow lcar-prev" aria-label="Previous data layers" onclick={() => scrollBy(-1)}>
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
			<path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
		</svg>
	</button>
	<div class="lcar-list" bind:this={el} onscroll={onScroll}>
		{#each looped as layer, i (i)}
			<div class="lcar-item" aria-hidden={i < layers.length || i >= layers.length * 2 ? 'true' : undefined}>
				<ExplorerLayerCard {layer} />
			</div>
		{/each}
	</div>
	<button type="button" class="lcar-arrow lcar-next" aria-label="Next data layers" onclick={() => scrollBy(1)}>
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
			<path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7" />
		</svg>
	</button>
</div>

<style>
	.lcar {
		/* Card width, so the arrows can sit at the middle of the 2.2:1 card images */
		--card-w: calc((100cqw - 2.25rem) / 3.28);
		position: relative;
		width: 100%;
		container-type: inline-size;
	}

	.lcar-list {
		display: flex;
		gap: 0.75rem;
		width: 100%;
		overflow-x: auto;
		scroll-snap-type: x mandatory;
		scroll-behavior: smooth;
		scrollbar-width: none;
	}

	.lcar-list::-webkit-scrollbar {
		display: none;
	}

	/* ~3 cards and a peek of the 4th under the arrow */
	.lcar-item {
		display: flex;
		flex: 0 0 var(--card-w);
		min-width: 0;
		max-width: var(--card-w);
		scroll-snap-align: start;
	}

	.lcar-item > :global(*) {
		flex: 1;
	}

	.lcar-arrow {
		position: absolute;
		top: calc(var(--card-w) / 4.4 + 1px);
		z-index: 3;
		translate: 0 -50%;
		display: grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		border: 1px solid color-mix(in srgb, #00296b 14%, white);
		border-radius: 0;
		background: color-mix(in srgb, white 92%, transparent);
		color: #00296b;
		cursor: pointer;
		box-shadow: 0 2px 12px color-mix(in srgb, #00296b 16%, transparent);
		transition:
			background 160ms ease,
			color 160ms ease;
	}

	.lcar-prev {
		left: 0.5rem;
	}

	.lcar-next {
		right: 0.5rem;
	}

	.lcar-arrow:hover {
		background: #1b75e0;
		border-color: #1b75e0;
		color: white;
	}

	.lcar-arrow svg {
		width: 1.25rem;
		height: 1.25rem;
	}

	@media (max-width: 1100px) {
		.lcar {
			--card-w: calc((100cqw - 0.75rem) / 2.2);
		}
	}

	@media (max-width: 720px) {
		.lcar {
			--card-w: 82cqw;
		}

		.lcar-arrow {
			width: 2.4rem;
			height: 2.4rem;
		}

		.lcar-prev {
			left: 0.35rem;
		}

		.lcar-next {
			right: 0.35rem;
		}
	}

	@media (max-width: 420px) {
		.lcar {
			--card-w: 88cqw;
		}
	}
</style>

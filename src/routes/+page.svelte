<script lang="ts">
	import LandingNav from '$lib/components/LandingNav.svelte';
	import { goto } from '$app/navigation';
	import { auth } from '$lib/auth.svelte';

	async function handleToolClick(e: MouseEvent, href: string) {
		e.preventDefault();
		await auth.init();
		if (!auth.isLoggedIn) {
			// First time: not logged in, redirect to login and return to this tool
			await auth.signIn(href);
		} else {
			// Already logged in: directly open the tool without asking for login again
			if (isExternal(href)) {
				window.open(href, '_blank', 'noopener,noreferrer');
			} else {
				await goto(href);
			}
		}
	}

	const dataLayers = [
		{
			title: 'Bengaluru Citizen Observatory',
			description:
				'This GEE app includes layers pertaining to the administrative boundaries of Bengaluru, along with hydrology layers such as watersheds, catchments, drainage networks, and flood risk zones. In addition, we have layers that highlight rejuvenation work undertaken in the city.',
			href: 'https://gcp-welllabs.projects.earthengine.app/view/urban-water'
		},
		{
			title: 'Rural Futures',
			description:
				'This GEE app contains data layers relating to the state of Karnataka, where both our transformation labs are located. It has layers relating to the administrative boundaries, land use, hydrological features such as watersheds, drainage, etc., and finally details of the canal command in the Raichur district, which is one of our transformation labs.',
			href: 'https://gcp-welllabs.projects.earthengine.app/view/rural-futures'
		},
		{
			title: 'River Water Quality Data',
			description:
				'The Central Pollution Control Board collects data on water quality across the length of all major Indian rivers. This GEE App brings all of that data synthesised in a form where you can look at the water quality by station across a 12-year period.',
			href: 'https://gcp-welllabs.projects.earthengine.app/view/india-river-water-quality'
		},
		{
			title: 'Groundwater Data',
			description:
				'The Central Ground Water Board monitors thousands of wells across India where it collects groundwater levels. This GEE App contains the data across 5 years for the wells tracked. This makes the data accessible spatially.',
			href: 'https://gcp-welllabs.projects.earthengine.app/view/ground-water-mapping'
		}
	];

	const digitalSolutions = [
		{
			title: 'Farm Water Accounting',
			description:
				'The Farm Water Accounting App helps match water demand and supply in rural landscapes. Farmer collectives can map cropping patterns across a Water User Association to estimate demand, then balance it against supply available to assess equity. The toolset includes creating QField-ready survey forms, visualising collected data, and planning crop water use.',
			status: 'live' as const,
			href: '/fwa'
		},
		{
			title: 'Water Security Toolbox',
			description:
				'The Water Security Toolbox makes hydrology accessible for field-level water security programmes across rural India. It combines GIS layers with local intelligence to power three tools that scientifically diagnose problems in a landscape, design relevant solutions, and assess the impact of interventions through continuous monitoring.',
			status: 'live' as const,
			href: '/wst'
		},
		{
			title: 'Wastewater Audit Tool',
			description:
				'To help Resident Welfare Associations that run decentralised sewage treatment plants (STPs) face and manage audits of their STPs. The tool also helps them evaluate upgrades and repairs.',
			status: 'live' as const,
			href: 'https://ai.welllabs.org/dstp-tool'
		},
		{
			title: 'Bengaluru Flood Reporting Tool',
			description:
				'We have built a tool to collect flooding data points across Bengaluru using this citizen engagement tool to better calibrate flood models.',
			status: 'live' as const,
			href: 'https://ai.welllabs.org/reportflood'
		},
		{
			title: 'Canal Vegetation Identification',
			description:
				'We are developing an AI pipeline that will allow canal operators to feed drone data and identify vegetation along the chainage of the canal. This will be helpful in planning repair and maintenance of the canal.',
			status: 'coming' as const,
			href: null
		},
		{
			title: 'Floodwater Depth',
			description:
				'We are developing an AI pipeline that can assess flooding images and deliver depth data based on various objects in the field of view. This can be used to generate flooding datasets in urban landscapes.',
			status: 'coming' as const,
			href: null
		}
	];

	const dataExplorers = [
		{
			title: 'Crop water estimation',
			description:
				"An estimated crop water requirement for a custom boundary file. The explorer fetches farm plots in the boundary and what is being grown in them using Google's Agricultural Landscape Understanding API and calculates water estimate at a plot and boundary level",
			href: '/explorers/tlab',
			thumb: 'crop_water_estimate.webp'
		}
	];

	function isExternal(href: string): boolean {
		return /^https?:\/\//i.test(href);
	}

	/** Triplicate for seamless endless scroll */
	const carouselLayers = [...dataLayers, ...dataLayers, ...dataLayers];

	let carouselEl = $state<HTMLElement | null>(null);
	let scrolling = false;

	/** Bump when replacing files in static/landing_page_images/ so browsers refetch */
	const THUMB_VERSION = '2026-08-21b';

	/** `file` overrides the default `<title>.png` */
	function thumbSrc(title: string, file?: string): string {
		return `/landing_page_images/${encodeURIComponent(file ?? `${title}.png`)}?v=${THUMB_VERSION}`;
	}

	function onThumbError(e: Event) {
		const img = e.currentTarget as HTMLImageElement;
		img.style.display = 'none';
		const fallback = img.nextElementSibling as HTMLElement | null;
		if (fallback) fallback.hidden = false;
	}

	function setWidth(): number {
		const el = carouselEl;
		if (!el) return 0;
		return el.scrollWidth / 3;
	}

	function cardStep(): number {
		const el = carouselEl;
		if (!el) return 0;
		const card = el.querySelector('.layer-card') as HTMLElement | null;
		if (!card) return el.clientWidth * 0.3;
		const styles = getComputedStyle(el);
		const gap = parseFloat(styles.columnGap || styles.gap || '12') || 12;
		return card.offsetWidth + gap;
	}

	/** Keep scroll position inside the middle copy of the loop */
	function normalizeLoop(instant = false) {
		const el = carouselEl;
		if (!el) return;
		const w = setWidth();
		if (w <= 0) return;
		if (el.scrollLeft < w * 0.5) {
			if (instant) el.style.scrollBehavior = 'auto';
			el.scrollLeft += w;
			if (instant) el.style.scrollBehavior = '';
		} else if (el.scrollLeft >= w * 1.5) {
			if (instant) el.style.scrollBehavior = 'auto';
			el.scrollLeft -= w;
			if (instant) el.style.scrollBehavior = '';
		}
	}

	function onCarouselScroll() {
		if (scrolling) return;
		normalizeLoop(true);
	}

	async function scrollCarousel(dir: -1 | 1) {
		const el = carouselEl;
		if (!el || scrolling) return;
		scrolling = true;
		const step = cardStep();
		el.scrollBy({ left: dir * step, behavior: 'smooth' });
		await new Promise<void>((resolve) => {
			let settled = false;
			const done = () => {
				if (settled) return;
				settled = true;
				el.removeEventListener('scrollend', done);
				resolve();
			};
			el.addEventListener('scrollend', done, { once: true });
			setTimeout(done, 500);
		});
		normalizeLoop(true);
		scrolling = false;
	}

	$effect(() => {
		const el = carouselEl;
		if (!el) return;
		// Start in the middle set so both directions are endless
		requestAnimationFrame(() => {
			const w = setWidth();
			if (w > 0) {
				el.style.scrollBehavior = 'auto';
				el.scrollLeft = w;
				el.style.scrollBehavior = '';
			}
		});
	});
</script>

<svelte:head>
	<title>AI @ WELL Labs</title>
</svelte:head>

<div class="landing">
	<LandingNav />

	<section class="hero">
		<div class="hero-inner">
			<div class="hero-copy">
				<h1 class="hero-title">Data Layers. Digital Solutions.</h1>
				<p class="hero-lead">
					Open data and digital tools from WELL Labs - built so those closest to the problem can
					act on it
				</p>
			</div>
			<img
				class="hero-art"
				src="/landing_page_images/difu-illustration.webp"
				alt="Illustration of layered maps, a well, crop data and a community meeting across rural and urban landscapes"
				width="3944"
				height="2368"
				fetchpriority="high"
			/>
		</div>
	</section>

	<section class="section section-alt">
		<div class="section-inner">
			<div class="section-head">
				<h2>Digital Solutions</h2>
				<p>
					We translate our understanding of water and hydrology into tools that can be used in rural
					and urban landscapes to understand and solve problems experienced on the ground.
				</p>
			</div>
			<div class="platform-grid">
				{#each digitalSolutions as item}
					{#if item.href}
						<a
							class="platform-card platform-card-live"
							href={item.href}
							onclick={(e) => handleToolClick(e, item.href!)}
						>
							<div class="thumb thumb-card" aria-hidden="true">
								<img src={thumbSrc(item.title)} alt="" loading="lazy" onerror={onThumbError} />
								<span class="thumb-fallback" hidden></span>
							</div>
							<div class="platform-body">
								<div class="platform-top">
									<h3>{item.title}</h3>
									<span class="badge badge-live">Available</span>
								</div>
								<p>{item.description}</p>
								<span class="open-cta">Open app →</span>
							</div>
						</a>
					{:else}
						<div class="platform-card">
							<div class="thumb thumb-card" aria-hidden="true">
								<img src={thumbSrc(item.title)} alt="" loading="lazy" onerror={onThumbError} />
								<span class="thumb-fallback" hidden></span>
							</div>
							<div class="platform-body">
								<div class="platform-top">
									<h3>{item.title}</h3>
									<span class="badge">Coming soon</span>
								</div>
								<p>{item.description}</p>
							</div>
						</div>
					{/if}
				{/each}
			</div>
		</div>
	</section>

	<section class="section section-explorers">
		<div class="section-inner">
			<div class="section-head">
				<h2>Data Explorers</h2>
				<p>A collection of explorers for data aggregated from various sources for sensemaking</p>
			</div>
			<div class="explorer-list">
				{#each dataExplorers as item (item.href)}
					<a class="platform-card platform-card-live explorer-card" href={item.href}>
						<div class="thumb thumb-explorer" aria-hidden="true">
							<img src={thumbSrc(item.title, item.thumb)} alt="" loading="lazy" onerror={onThumbError} />
							<span class="thumb-fallback" hidden></span>
						</div>
						<div class="platform-body">
							<div class="platform-top">
								<h3>{item.title}</h3>
								<span class="badge badge-live">Available</span>
							</div>
							<p>{item.description}</p>
							<span class="open-cta">Open explorer →</span>
						</div>
					</a>
				{/each}
			</div>
		</div>
	</section>

	<section class="section section-alt section-layers">
		<div class="section-inner">
			<div class="section-head">
				<h2>Data Layers</h2>
				<p>
					We wanted to make datasets on water released by the government, as well as synthesised by
					WELL Labs, easier to access and visualise spatially.
				</p>
			</div>
		</div>
		<div class="carousel">
			<button
				type="button"
				class="carousel-arrow carousel-arrow-prev"
				aria-label="Previous data layers"
				onclick={() => scrollCarousel(-1)}
			>
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
					<path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
				</svg>
			</button>
			<div
				class="product-list"
				bind:this={carouselEl}
				onscroll={onCarouselScroll}
			>
				{#each carouselLayers as product, i (i)}
					<a
						class="layer-card"
						href={product.href}
						onclick={(e) => handleToolClick(e, product.href)}
					>
						<div class="thumb thumb-layer" aria-hidden="true">
							<img src={thumbSrc(product.title)} alt="" loading="lazy" onerror={onThumbError} />
							<span class="thumb-fallback" hidden></span>
						</div>
						<div class="layer-body">
							<h3>{product.title}</h3>
							<p>{product.description}</p>
							<span class="explore-cta">Explore layer</span>
						</div>
					</a>
				{/each}
			</div>
			<button
				type="button"
				class="carousel-arrow carousel-arrow-next"
				aria-label="Next data layers"
				onclick={() => scrollCarousel(1)}
			>
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
					<path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7" />
				</svg>
			</button>
		</div>
	</section>

	<footer class="landing-foot">
		<div class="landing-foot-inner">
			<span>ai.welllabs.org</span>
			<a href="https://welllabs.org" target="_blank" rel="noopener noreferrer">
				WELL Labs Website · welllabs.org
			</a>
		</div>
	</footer>
</div>

<style>
	.landing {
		--ink: #00296b;
		--ink-soft: color-mix(in srgb, #00296b 78%, white);
		--muted: color-mix(in srgb, #00296b 55%, white);
		--paper: #f4f7fb;
		--panel: #ffffff;
		--line: color-mix(in srgb, #00296b 14%, white);
		--accent: #1b75e0;
		--accent-deep: #00296b;
		--sand: color-mix(in srgb, #1b75e0 8%, white);
		min-height: 100vh;
		background: var(--paper);
		color: var(--ink);
		font-family: 'Montserrat', sans-serif;
	}

	.hero-inner,
	.section-inner,
	.landing-foot-inner {
		width: min(1100px, calc(100% - 2rem));
		margin-inline: auto;
	}

	/* Background matches the flat blue of difu-illustration.webp */
	.hero {
		position: relative;
		overflow: hidden;
		display: flex;
		align-items: center;
		min-height: clamp(32rem, 72vh, 48rem);
		padding: 2.5rem 0;
		background: #7fc3fe;
		border-bottom: 1px solid var(--line);
	}

	.hero .hero-inner {
		position: relative;
		width: min(1600px, calc(100% - 2rem));
		display: grid;
		grid-template-columns: minmax(0, 0.7fr) minmax(0, 1.3fr);
		align-items: center;
		gap: 2rem;
	}

	.hero-copy {
		padding-left: clamp(1rem, 3vw, 3rem);
	}

	.hero-art {
		display: block;
		width: 100%;
		height: auto;
		/* Feather edges so webp compression noise never shows a seam against the bg */
		-webkit-mask-image:
			linear-gradient(to right, transparent, #000 5%, #000 95%, transparent),
			linear-gradient(to bottom, transparent, #000 5%, #000 95%, transparent);
		-webkit-mask-composite: source-in;
		mask-image:
			linear-gradient(to right, transparent, #000 5%, #000 95%, transparent),
			linear-gradient(to bottom, transparent, #000 5%, #000 95%, transparent);
		mask-composite: intersect;
	}

	.hero-title {
		margin: 0;
		max-width: 16ch;
		font-family: 'Josefin Sans', sans-serif;
		font-size: clamp(2rem, 3.6vw, 3rem);
		font-weight: 600;
		line-height: 1.08;
		letter-spacing: -0.03em;
		color: var(--ink);
	}

	.hero-lead {
		margin: 1.4rem 0 0;
		max-width: 42rem;
		font-size: 1.08rem;
		line-height: 1.65;
		color: var(--accent-deep);
	}

	@media (max-width: 900px) {
		.hero .hero-inner {
			grid-template-columns: 1fr;
			gap: 1.25rem;
		}

		.hero-copy {
			padding-inline: 1.25rem;
		}
	}

	.section {
		padding: 4rem 0;
	}

	.section-alt {
		background: var(--sand);
		border-block: 1px solid var(--line);
	}

	.section-head {
		margin-bottom: 1.75rem;
	}

	.section-head h2 {
		margin: 0;
		font-family: 'Josefin Sans', sans-serif;
		font-size: clamp(1.6rem, 3vw, 2.1rem);
		font-weight: 700;
		letter-spacing: -0.02em;
	}

	.section-head p {
		margin: 0.55rem 0 0;
		max-width: 44rem;
		color: var(--muted);
		line-height: 1.55;
	}

	.thumb {
		position: relative;
		overflow: hidden;
		background: var(--accent);
		flex-shrink: 0;
	}

	.thumb img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.thumb-fallback {
		display: block;
		width: 100%;
		height: 100%;
		background: var(--accent);
	}

	.thumb-fallback[hidden] {
		display: none;
	}

	.thumb-layer {
		width: 100%;
		aspect-ratio: 16 / 10;
	}

	.thumb-card {
		width: 100%;
		aspect-ratio: 16 / 9;
	}

	.carousel {
		position: relative;
		width: 100%;
	}

	.carousel-arrow {
		position: absolute;
		top: 38%;
		z-index: 3;
		translate: 0 -50%;
		display: grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		border: 1px solid var(--line);
		border-radius: 0;
		background: color-mix(in srgb, var(--panel) 92%, transparent);
		color: var(--ink);
		cursor: pointer;
		box-shadow: 0 2px 12px color-mix(in srgb, #00296b 16%, transparent);
		transition:
			background 160ms ease,
			color 160ms ease;
	}

	.carousel-arrow-prev {
		left: 0.5rem;
	}

	.carousel-arrow-next {
		right: 0.5rem;
	}

	.carousel-arrow:hover {
		background: var(--accent);
		color: white;
		border-color: var(--accent);
	}

	.carousel-arrow svg {
		width: 1.25rem;
		height: 1.25rem;
	}

	.section-layers .product-list {
		display: flex;
		gap: 0.75rem;
		width: 100%;
		margin: 0;
		padding: 0;
		overflow-x: auto;
		scroll-snap-type: x mandatory;
		scroll-behavior: smooth;
		scrollbar-width: none;
		-ms-overflow-style: none;
	}

	.section-layers .product-list::-webkit-scrollbar {
		display: none;
	}

	/* ~3 cards + slight peek of the 4th under the arrow */
	.layer-card {
		display: flex;
		flex: 0 0 calc((100% - 2.25rem) / 3.28);
		flex-direction: column;
		min-width: 0;
		max-width: calc((100% - 2.25rem) / 3.28);
		border: 1px solid var(--line);
		border-radius: 1rem;
		background: var(--panel);
		overflow: hidden;
		scroll-snap-align: start;
		text-decoration: none;
		color: inherit;
		box-shadow: 0 1px 3px color-mix(in srgb, #00296b 8%, transparent);
		transition:
			border-color 160ms ease,
			box-shadow 160ms ease,
			transform 160ms ease;
	}

	.layer-card:hover {
		border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
		box-shadow: 0 8px 22px color-mix(in srgb, #00296b 14%, transparent);
		transform: translateY(-2px);
	}

	.layer-body {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.55rem;
		padding: 1rem 1.05rem 1.15rem;
	}

	.layer-body h3 {
		margin: 0;
		font-family: 'Josefin Sans', sans-serif;
		font-size: 1.05rem;
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.layer-body p,
	.platform-card p {
		margin: 0;
		color: var(--muted);
		font-size: 0.88rem;
		line-height: 1.5;
	}

	.explore-cta,
	.open-cta {
		margin-top: auto;
		padding-top: 0.35rem;
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--accent);
	}

	.explore-cta {
		font-size: 0.85rem;
	}

	.platform-grid {
		display: grid;
		gap: 1rem;
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	.platform-card {
		display: flex;
		flex-direction: column;
		gap: 0;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: 1rem;
		background: var(--panel);
		overflow: hidden;
		text-decoration: none;
		color: inherit;
		box-shadow: 0 1px 3px color-mix(in srgb, #00296b 8%, transparent);
		transition:
			border-color 160ms ease,
			box-shadow 160ms ease,
			transform 160ms ease;
	}

	.platform-body {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.7rem;
		padding: 0.9rem 1rem 1.1rem;
	}

	.platform-card:hover {
		border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
		box-shadow: 0 8px 22px color-mix(in srgb, #00296b 14%, transparent);
		transform: translateY(-2px);
	}

	.platform-top {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem;
	}

	.platform-card h3 {
		margin: 0;
		font-family: 'Josefin Sans', sans-serif;
		font-size: 1.1rem;
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.badge {
		flex-shrink: 0;
		border-radius: 0;
		padding: 0.25rem 0.55rem;
		font-size: 0.7rem;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--muted);
		background: var(--sand);
		border: 1px solid var(--line);
	}

	.badge-live {
		color: #00296b;
		background: color-mix(in srgb, #1b75e0 18%, white);
		border-color: color-mix(in srgb, #1b75e0 35%, white);
	}

	/* Data Explorers: one full-width card per explorer, image beside the text */
	.explorer-list {
		display: grid;
		gap: 1rem;
	}

	.explorer-card {
		flex-direction: row;
	}

	.thumb-explorer {
		flex: 0 0 38%;
		/* Matches crop_water_estimate.webp so the whole boundary stays in frame */
		aspect-ratio: 1470 / 900;
	}

	.explorer-card .platform-body {
		justify-content: center;
		gap: 0.7rem;
		padding: 1.25rem 1.75rem;
	}

	.explorer-card h3 {
		font-size: 1.45rem;
		line-height: 1.2;
	}

	.explorer-card p {
		font-size: 0.95rem;
		line-height: 1.6;
	}

	.explorer-card .open-cta {
		margin-top: 0.4rem;
	}

	@media (max-width: 900px) {
		.explorer-card {
			flex-direction: column;
		}

		.thumb-explorer {
			flex-basis: auto;
			width: 100%;
		}

		.explorer-card .platform-body {
			padding: 0.9rem 1rem 1.1rem;
		}

		.explorer-card h3 {
			font-size: 1.15rem;
		}
	}

	.landing-foot {
		border-top: 1px solid var(--line);
		padding: 1.5rem 0 2rem;
	}

	.landing-foot-inner {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.75rem;
		color: var(--muted);
		font-size: 0.85rem;
	}

	.landing-foot a {
		color: var(--accent);
		font-weight: 600;
		text-decoration: none;
	}

	.landing-foot a:hover {
		color: var(--ink);
	}

	@media (max-width: 1100px) {
		.layer-card {
			flex-basis: calc((100% - 0.75rem) / 2.2);
			max-width: calc((100% - 0.75rem) / 2.2);
		}
	}

	@media (max-width: 720px) {
		.section-inner,
		.landing-foot-inner {
			width: calc(100% - 3.5rem);
		}

		.hero .hero-copy {
			padding-inline: 0.75rem;
		}

		.hero {
			min-height: auto;
			padding: 2.25rem 0 1.5rem;
		}

		.hero-title {
			max-width: none;
			font-size: clamp(1.85rem, 8vw, 2.4rem);
		}

		.hero-lead {
			margin-top: 1rem;
			font-size: 0.98rem;
		}

		.section {
			padding: 2.5rem 0;
		}

		.section-head {
			margin-bottom: 1.25rem;
		}

		.platform-grid {
			grid-template-columns: 1fr;
			gap: 0.85rem;
		}

		.platform-top {
			flex-wrap: wrap;
		}

		.platform-body {
			padding: 0.85rem 0.9rem 1rem;
		}

		.layer-card {
			flex-basis: 82%;
			max-width: 82%;
		}

		.layer-body {
			padding: 0.85rem 0.9rem 1rem;
		}

		.layer-body p,
		.platform-card p {
			font-size: 0.86rem;
		}

		.carousel-arrow {
			width: 2.4rem;
			height: 2.4rem;
			top: 32%;
		}

		.carousel-arrow-prev {
			left: 0.35rem;
		}

		.carousel-arrow-next {
			right: 0.35rem;
		}

		.landing-foot {
			padding: 1.25rem 0 1.75rem;
		}

		.landing-foot-inner {
			flex-direction: column;
			align-items: flex-start;
			gap: 0.5rem;
		}
	}

	@media (max-width: 420px) {
		.layer-card {
			flex-basis: 88%;
			max-width: 88%;
		}
	}
</style>

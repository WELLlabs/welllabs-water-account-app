<script lang="ts" module>
	export interface ScrollStep {
		title: string;
		text: string;
		/** URL of the recording, as an animated GIF so it has no player controls */
		src: string;
		alt: string;
	}
</script>

<script lang="ts">
	interface Props {
		title: string;
		lead?: string;
		steps: ScrollStep[];
	}

	/**
	 * Steps as a sideways carousel. The browser does the scrolling and snaps to each card, so a
	 * two-finger sideways swipe moves it smoothly, momentum included; nothing intercepts the wheel.
	 * Up and down scrolling goes to the page.
	 */
	let { title, lead, steps }: Props = $props();

	let track = $state<HTMLOListElement | null>(null);
	let active = $state(0);

	const cards = () => (track ? [...track.children] : []) as HTMLElement[];

	function goTo(i: number) {
		const list = cards();
		i = Math.max(0, Math.min(list.length - 1, i));
		if (!track || !list[i]) return;
		track.scrollTo({ left: list[i].offsetLeft - list[0].offsetLeft, behavior: 'smooth' });
	}

	// Which card is in view
	$effect(() => {
		const el = track;
		if (!el) return;
		const io = new IntersectionObserver(
			(entries) => {
				for (const en of entries)
					if (en.isIntersecting) active = cards().indexOf(en.target as HTMLElement);
			},
			{ root: el, threshold: 0.6 }
		);
		for (const c of cards()) io.observe(c);
		return () => {
			io.disconnect();
		};
	});
</script>

<section class="ss">
	<header class="ss-head">
		<div>
			<h2>{title}</h2>
			{#if lead}<p class="ss-lead">{lead}</p>{/if}
		</div>
		<div class="ss-nav">
			<button type="button" class="ss-arrow" aria-label="Previous step" disabled={active === 0} onclick={() => goTo(active - 1)}>
				‹
			</button>
			<ol class="ss-dots" aria-label="Steps">
				{#each steps as s, i (s.title)}
					<li>
						<button
							type="button"
							class:on={i === active}
							aria-current={i === active ? 'step' : undefined}
							aria-label="Step {i + 1}: {s.title}"
							onclick={() => goTo(i)}
						>
							{i + 1}
						</button>
					</li>
				{/each}
			</ol>
			<button
				type="button"
				class="ss-arrow"
				aria-label="Next step"
				disabled={active === steps.length - 1}
				onclick={() => goTo(active + 1)}
			>
				›
			</button>
		</div>
	</header>

	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<ol class="ss-track" bind:this={track} tabindex="0" aria-label="{title}: swipe sideways or use the arrow keys">
		{#each steps as s, i (s.title)}
			<li class="ss-card" aria-current={i === active ? 'step' : undefined}>
				<div class="ss-text">
					<span class="ss-num">{i + 1}</span>
					<h3>{s.title}</h3>
					<p>{s.text}</p>
				</div>
				<figure class="ss-shot">
					<img src={s.src} alt={s.alt} width="960" height="600" loading="lazy" draggable="false" />
				</figure>
			</li>
		{/each}
	</ol>
</section>

<style>
	.ss {
		margin-top: 5rem;
		padding-top: 3rem;
		border-top: 1px solid color-mix(in srgb, #00296b 8%, white);
	}

	.ss-head {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.75rem 2rem;
	}

	h2 {
		margin: 0;
		font-family: 'Josefin Sans', sans-serif;
		font-size: clamp(1.8rem, 3.2vw, 2.4rem);
	}

	.ss-lead {
		margin: 0.6rem 0 0;
		font-size: 1.05rem;
		line-height: 1.6;
		color: color-mix(in srgb, #00296b 70%, white);
	}

	.ss-nav {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.ss-dots {
		display: flex;
		gap: 0.35rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.ss-dots button,
	.ss-arrow {
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border: 1px solid color-mix(in srgb, #00296b 18%, white);
		border-radius: 50%;
		background: white;
		color: color-mix(in srgb, #00296b 70%, white);
		font: inherit;
		font-size: 0.78rem;
		font-weight: 700;
		cursor: pointer;
		transition:
			background 0.2s,
			color 0.2s,
			border-color 0.2s;
	}

	.ss-arrow {
		font-size: 1.3rem;
		line-height: 1;
		color: #00296b;
	}

	.ss-arrow:disabled {
		opacity: 0.35;
		cursor: default;
	}

	.ss-dots button:hover,
	.ss-arrow:not(:disabled):hover {
		border-color: #1b75e0;
		color: #1b75e0;
	}

	.ss-dots button.on {
		background: #00296b;
		border-color: #00296b;
		color: white;
	}

	/* The carousel: the browser scrolls it and snaps to each card */
	.ss-track {
		display: flex;
		gap: 1rem;
		/* Room for the cards' shadows inside the scroller */
		margin: 1.25rem -1rem 0;
		padding: 0.5rem 1rem 1.25rem;
		scroll-padding-inline: 1rem;
		list-style: none;
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scroll-snap-type: x mandatory;
		scrollbar-width: none;
	}

	.ss-track::-webkit-scrollbar {
		display: none;
	}

	.ss-track:focus-visible {
		outline: 2px solid #1b75e0;
		outline-offset: -2px;
		border-radius: 1rem;
	}

	.ss-card {
		/* The next card peeks in, so the row reads as swipeable */
		flex: 0 0 calc(100% - 3rem);
		scroll-snap-align: start;
		scroll-snap-stop: always;
		display: grid;
		grid-template-columns: 1fr;
		gap: 1rem;
		align-items: center;
		padding: 1rem;
		background: white;
		border: 1px solid color-mix(in srgb, #00296b 10%, white);
		border-radius: 1.1rem;
		box-shadow:
			0 1px 3px rgb(0 41 107 / 6%),
			0 10px 24px -12px rgb(0 41 107 / 18%);
		box-sizing: border-box;
	}

	@media (min-width: 761px) {
		.ss-card {
			grid-template-columns: minmax(0, 0.6fr) minmax(0, 1.4fr);
			gap: 2rem;
			padding: 1rem 1rem 1rem 2rem;
		}

		.ss-shot {
			justify-self: end;
			/* Keep the whole card on screen */
			width: min(100%, calc((100dvh - 12rem) * 1.6));
		}
	}

	.ss-num {
		display: grid;
		place-items: center;
		width: 2.2rem;
		height: 2.2rem;
		margin-bottom: 0.8rem;
		border-radius: 50%;
		background: #00296b;
		color: white;
		font-size: 0.9rem;
		font-weight: 700;
	}

	h3 {
		margin: 0 0 0.6rem;
		font-family: 'Josefin Sans', sans-serif;
		font-size: 1.75rem;
		line-height: 1.2;
	}

	.ss-text p {
		margin: 0;
		font-size: 1.05rem;
		line-height: 1.7;
		color: color-mix(in srgb, #00296b 75%, white);
	}

	/* Recordings, framed like a browser window */
	.ss-shot {
		margin: 0;
		border-radius: 0.7rem;
		overflow: hidden;
		border: 1px solid color-mix(in srgb, #00296b 12%, white);
		background: #f1f5f9;
		padding-top: 1.4rem;
		position: relative;
	}

	.ss-shot::before {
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

	.ss-shot img {
		display: block;
		width: 100%;
		height: auto;
		aspect-ratio: 960 / 600;
		background: white;
	}
</style>

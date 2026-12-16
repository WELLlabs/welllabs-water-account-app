<script lang="ts">
	/**
	 * Dense, very faint wave lines drifting slowly behind a page. Place it inside a positioned
	 * element; it fills that element from `top` down and fades in over its first 8rem.
	 *
	 * Lines sit 34px apart with a gently varying height and offset. Every line repeats every 720px,
	 * so sliding its group one period sideways loops without a seam. Lines are split over a few
	 * groups that drift at different speeds and directions, which keeps the moving layers few.
	 */
	interface Props {
		/** CSS length where the waves start */
		top?: string;
	}

	let { top = '0px' }: Props = $props();

	const GAP = 34;
	const GROUPS = [
		{ dur: 70, rev: false },
		{ dur: 95, rev: true },
		{ dur: 82, rev: false },
		{ dur: 110, rev: true }
	];
	const groups = GROUPS.map((g, gi) => {
		let d = '';
		for (let i = gi, y = 40 + gi * GAP; y < 8000; i += GROUPS.length, y += GAP * GROUPS.length) {
			const amp = 10 + 8 * Math.sin(i * 0.45);
			const x0 = -1440 + ((i * 130) % 720);
			d += `M${x0} ${y} Q${x0 + 180} ${(y - amp).toFixed(1)} ${x0 + 360} ${y}`;
			for (let x = x0 + 720; x <= 3600; x += 360) d += ` T${x} ${y}`;
		}
		return { ...g, d };
	});
</script>

<div class="waves" aria-hidden="true" style="top: {top}">
	<svg>
		{#each groups as g, i (i)}
			<path class="wave" class:rev={g.rev} style="animation-duration: {g.dur}s" d={g.d} />
		{/each}
	</svg>
</div>

<style>
	.waves {
		position: absolute;
		inset: 0;
		overflow: hidden;
		pointer-events: none;
		-webkit-mask-image: linear-gradient(to bottom, transparent, black 8rem);
		mask-image: linear-gradient(to bottom, transparent, black 8rem);
	}

	svg {
		display: block;
		width: 100%;
		height: 100%;
	}

	path {
		fill: none;
		stroke: #1b75e0;
		stroke-opacity: 0.075;
		stroke-width: 1;
	}

	.wave {
		animation: drift linear infinite;
	}

	.wave.rev {
		animation-direction: reverse;
	}

	@keyframes drift {
		from {
			transform: translateX(0);
		}
		to {
			transform: translateX(720px);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.wave {
			animation: none;
		}
	}
</style>

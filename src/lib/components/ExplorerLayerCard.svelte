<script lang="ts">
	import type { ExplorerLayer } from '$lib/explorerLayers';
	import DatasetAbout from './DatasetAbout.svelte';
	import type { LoadTask } from '$lib/explorerRegion.svelte';

	interface Props {
		layer: ExplorerLayer;
		/** Live progress on the loading screen; omit on the landing page */
		task?: LoadTask;
		/** Shorter card for the loading screen; without it, the wide card for the about page */
		compact?: boolean;
	}

	let { layer, task, compact = false }: Props = $props();

	const fraction = $derived(
		!task ? 0 : task.status === 'done' ? 1 : task.total ? Math.min(1, task.done / task.total) : 0
	);

	const status = $derived.by(() => {
		if (!task) return compact && layer.loads === 'on-demand' ? 'Loads when you turn it on' : null;
		if (task.status === 'done') return 'Loaded';
		if (task.status === 'error') return 'Failed';
		if (task.total && task.unit) return `${task.done.toLocaleString('en-IN')} / ${task.total.toLocaleString('en-IN')} ${task.unit}`;
		return 'Loading…';
	});
</script>

{#snippet sources()}
	{#each layer.sources as s (s.label)}
		<span class="lc-src">
			{#if s.href}
				<a href={s.href} target="_blank" rel="noopener noreferrer">{s.label}</a>
			{:else}
				{s.label}
			{/if}
		</span>
	{/each}
{/snippet}

{#if compact}
	<article class="lc compact" class:done={task?.status === 'done'} class:failed={task?.status === 'error'}>
		<header>
			<span class="lc-swatch" style:background={layer.color} aria-hidden="true"></span>
			<h3>{layer.title}</h3>
			{#if status}
				<span class="lc-status">{task?.status === 'done' ? `✓ ${status}` : status}</span>
			{/if}
		</header>
		{#if task}
			<div class="lc-bar" aria-hidden="true"><span style:width="{fraction * 100}%"></span></div>
		{/if}
		<p class="lc-summary">{layer.summary}</p>
		<dl class="lc-facts">
			<div><dt>Source</dt><dd>{@render sources()}</dd></div>
			{#if layer.about}<div><dt>About this dataset</dt><dd>{#each layer.about as a (a.url)}<DatasetAbout about={a} heading={false} />{/each}</dd></div>{/if}
			<div><dt>Resolution</dt><dd>{layer.resolution}</dd></div>
			<div><dt>Period</dt><dd>{layer.period}</dd></div>
		</dl>
		{#if task?.error}<p class="lc-error">{task.error}</p>{/if}
	</article>
{:else}
	<article class="lw">
		<div class="lw-thumb">
			<img
				src={layer.shot}
				alt="The {layer.title.toLowerCase()} layer for Arwal district, Bihar, in the explorer"
				width="649"
				height="295"
				loading="lazy"
			/>
		</div>
		<div class="lw-body">
			<h3>{layer.title}</h3>
			<p class="lw-summary">{layer.summary}</p>
			<div class="lw-block">
				<h4>Source</h4>
				<p class="lw-sources">{@render sources()}</p>
			</div>
			{#if layer.about}
				<div class="lw-block lw-about">
					<h4>About this dataset</h4>
					{#each layer.about as a (a.url)}<DatasetAbout about={a} heading={false} />{/each}
				</div>
			{/if}
		</div>
	</article>
{/if}

<style>
	.lc {
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
		padding: 1rem 1.1rem;
		background: white;
		border: 1px solid color-mix(in srgb, #00296b 10%, white);
		border-radius: 0.75rem;
		font-family: 'Montserrat', sans-serif;
		color: #00296b;
		text-align: left;
	}

	.lc.compact {
		padding: 0.8rem 0.9rem;
		gap: 0.4rem;
	}

	header {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.lc-swatch {
		flex-shrink: 0;
		width: 0.7rem;
		height: 0.7rem;
		border-radius: 0.2rem;
	}

	h3 {
		flex: 1;
		min-width: 0;
		margin: 0;
		font-size: 0.95rem;
		font-weight: 700;
	}

	.compact h3 {
		font-size: 0.82rem;
	}

	.lc-status {
		flex-shrink: 0;
		font-size: 0.68rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: color-mix(in srgb, #00296b 60%, white);
	}

	.done .lc-status {
		color: #16a34a;
	}

	.failed .lc-status,
	.lc-error {
		color: #b91c1c;
	}

	.lc-bar {
		height: 0.25rem;
		border-radius: 999px;
		background: color-mix(in srgb, #00296b 9%, white);
		overflow: hidden;
	}

	.lc-bar span {
		display: block;
		height: 100%;
		background: #1b75e0;
		transition: width 0.4s;
	}

	.done .lc-bar span {
		background: #16a34a;
	}

	.failed .lc-bar span {
		background: #dc2626;
	}

	.lc-summary {
		margin: 0;
		font-size: 0.82rem;
		line-height: 1.5;
		color: color-mix(in srgb, #00296b 80%, white);
	}

	.compact .lc-summary {
		font-size: 0.74rem;
	}


	.lc-facts {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		margin: 0.2rem 0 0;
		padding-top: 0.55rem;
		border-top: 1px solid color-mix(in srgb, #00296b 8%, white);
		font-size: 0.72rem;
		line-height: 1.45;
	}

	.compact .lc-facts {
		font-size: 0.68rem;
		padding-top: 0.4rem;
	}

	.lc-facts div {
		display: grid;
		grid-template-columns: 5.2rem minmax(0, 1fr);
		gap: 0.5rem;
	}

	.lc-facts dt {
		color: color-mix(in srgb, #00296b 55%, white);
	}

	.lc-facts dd {
		margin: 0;
	}

	.lc-src {
		display: block;
	}

	.lc-facts a {
		color: #1b75e0;
		text-decoration: none;
	}

	.lc-facts a:hover {
		text-decoration: underline;
	}

	.lc-error {
		margin: 0;
		font-size: 0.7rem;
	}

	/* Card on the about page, styled like the data layer cards on the home page */
	.lw {
		display: flex;
		flex-direction: column;
		min-width: 0;
		border: 1px solid color-mix(in srgb, #00296b 14%, white);
		border-radius: 0;
		background: white;
		overflow: hidden;
		font-family: 'Montserrat', sans-serif;
		color: #00296b;
		text-align: left;
		box-shadow: 0 1px 3px color-mix(in srgb, #00296b 8%, transparent);
	}

	.lw-thumb {
		aspect-ratio: 2.2 / 1;
		overflow: hidden;
		background: #1b75e0;
	}

	.lw-thumb img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.lw-body {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.55rem;
		padding: 1rem 1.05rem 1.15rem;
	}

	.lw-body h3 {
		flex: none;
		font-family: 'Josefin Sans', sans-serif;
		font-size: 1.2rem;
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.lw-summary {
		margin: 0;
		font-size: 0.95rem;
		line-height: 1.5;
		color: color-mix(in srgb, #00296b 55%, white);
	}

	.lw-block {
		padding-top: 0.55rem;
		border-top: 1px solid color-mix(in srgb, #00296b 8%, white);
	}

	.lw-block h4 {
		margin: 0 0 0.35rem;
		font-size: 0.7rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: color-mix(in srgb, #00296b 55%, white);
	}

	.lw-about {
		font-size: 0.78rem;
		color: color-mix(in srgb, #00296b 75%, white);
	}

	.lw-sources {
		margin: 0;
		font-size: 0.85rem;
		line-height: 1.5;
	}

	.lw-sources a {
		color: #1b75e0;
		text-decoration: none;
	}

	.lw-sources a:hover {
		text-decoration: underline;
	}


</style>

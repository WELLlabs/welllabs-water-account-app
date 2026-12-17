<script module lang="ts">
	export interface BoundaryItem {
		id: string;
		name: string;
		state: string;
		district: string;
		areaKm2: number;
		type?: string;
		status?: string;
		parts?: number;
		/** Command areas: which archive the boundary comes from */
		source?: string;
		sourceLabel?: string;
		/** The source in full, shown on hover */
		sourceName?: string;
		/** Culturable command area, hectares */
		ccaHa?: number;
		/** A short note from the source, e.g. the zone or the canal */
		detail?: string;
	}
</script>

<script lang="ts">
	import { onMount, tick } from 'svelte';

	interface Props {
		dataset: 'districts' | 'commands';
		placeholder: string;
		/** Area above which the explorer cannot query a boundary (S2 cell limit) */
		maxKm2: number;
		busy?: boolean;
		/** Choose a state first, then search its items */
		byState?: boolean;
		/** What the list holds, for its hints, e.g. 'districts' */
		noun?: string;
		/** The id of the item in use, marked in the list */
		selected?: string | null;
		/** Let the list grow to fill its container instead of a fixed height */
		fill?: boolean;
		onpick: (item: BoundaryItem, boundary: GeoJSON.FeatureCollection) => void | Promise<void>;
	}

	let { dataset, placeholder, maxKm2, busy = false, byState = false, noun = 'districts', selected = null, fill = false, onpick }: Props = $props();

	const LIMIT = 80;

	let items = $state.raw<BoundaryItem[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let query = $state('');
	let stateSel = $state('');
	let stateEl = $state<HTMLSelectElement | null>(null);
	/** With byState, nothing is listed or searchable until a state is chosen */
	const needState = $derived(byState && !stateSel);
	let active = $state(0);
	let picking = $state<string | null>(null);
	let listEl = $state<HTMLUListElement | null>(null);
	let inputEl = $state<HTMLInputElement | null>(null);

	const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\w\s]/g, ' ');
	const states = $derived([...new Set(items.map((i) => i.state).filter(Boolean))].sort((a, b) => a.localeCompare(b)));
	/** The items in the chosen state, or all of them */
	const pool = $derived(byState && stateSel ? items.filter((i) => i.state === stateSel) : items);
	const haystacks = $derived(pool.map((i) => norm(`${i.name} ${i.district} ${i.state} ${i.type ?? ''} ${i.detail ?? ''} ${i.sourceLabel ?? ''} ${i.id}`)));

	const matches = $derived.by(() => {
		const tokens = norm(query).split(/\s+/).filter(Boolean);
		if (!tokens.length) return byState && stateSel ? [...pool].sort((a, b) => a.name.localeCompare(b.name)) : pool;
		const out: BoundaryItem[] = [];
		// Names that start with the query first, then any match
		const starts: BoundaryItem[] = [];
		const q = norm(query).trim();
		for (let i = 0; i < pool.length; i++) {
			const h = haystacks[i];
			if (!tokens.every((t) => h.includes(t))) continue;
			(norm(pool[i].name).startsWith(q) ? starts : out).push(pool[i]);
		}
		return [...starts, ...out];
	});
	/** Every item of a chosen state fits; across India, the first LIMIT */
	const limit = $derived(byState && stateSel ? Infinity : LIMIT);
	const shown = $derived(matches.slice(0, limit));

	$effect(() => {
		void query;
		void stateSel;
		active = 0;
	});

	onMount(async () => {
		try {
			const res = await fetch(`/fwa-api/boundaries/${dataset}`);
			const body = await res.json().catch(() => null);
			if (!res.ok) throw new Error(body?.detail ?? `HTTP ${res.status}`);
			items = body.items;
		} catch (e) {
			error = `Could not load the list: ${e instanceof Error ? e.message : String(e)}`;
		} finally {
			loading = false;
			await tick();
			if (byState) stateEl?.focus();
			else inputEl?.focus();
		}
	});

	async function pick(item: BoundaryItem) {
		if (picking || busy) return;
		picking = item.id;
		error = null;
		try {
			const res = await fetch(`/fwa-api/boundaries/${dataset}/${encodeURIComponent(item.id)}`);
			const body = await res.json().catch(() => null);
			if (!res.ok) throw new Error(body?.detail ?? `HTTP ${res.status}`);
			await onpick(item, body as GeoJSON.FeatureCollection);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			picking = null;
		}
	}

	function onKey(e: KeyboardEvent) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const n = shown.length;
			if (!n) return;
			active = (active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
			listEl?.querySelectorAll('li')[active]?.scrollIntoView({ block: 'nearest' });
		} else if (e.key === 'Enter' && shown[active]) {
			e.preventDefault();
			void pick(shown[active]);
		}
	}

	function meta(i: BoundaryItem): string {
		const parts = [];
		if (i.district && i.district !== i.name) parts.push(i.district);
		if (i.state && !byState) parts.push(i.state);
		if (i.detail) parts.push(i.detail);
		if (i.type) parts.push(i.type);
		if (i.status) parts.push(i.status);
		if (i.parts && i.parts > 1) parts.push(`${i.parts} parts`);
		if (i.ccaHa) parts.push(`CCA ${i.ccaHa.toLocaleString('en-IN')} ha`);
		return parts.join(' · ');
	}

	const km2 = (v: number) => `${v.toLocaleString('en-IN', { maximumFractionDigits: v < 100 ? 1 : 0 })} km²`;
</script>

<div class="bp" class:fill>
	{#if byState}
		<label class="bp-state">
			<span>State</span>
			<select
				bind:this={stateEl}
				bind:value={stateSel}
				class:empty={!stateSel}
				disabled={loading}
				onchange={async () => {
					await tick();
					listEl?.scrollTo({ top: 0 });
					inputEl?.focus();
				}}
			>
				<option value="" disabled>Choose a state</option>
				{#each states as st (st)}
					<option value={st}>{st}</option>
				{/each}
			</select>
		</label>
	{/if}
	<input
		bind:this={inputEl}
		bind:value={query}
		type="search"
		placeholder={needState ? 'Choose a state first' : byState ? `Search the ${noun} of ${stateSel}` : placeholder}
		disabled={loading || needState}
		autocomplete="off"
		spellcheck="false"
		role="combobox"
		aria-expanded="true"
		aria-controls="bp-list-{dataset}"
		aria-activedescendant={shown[active] ? `bp-${dataset}-${shown[active].id}` : undefined}
		onkeydown={onKey}
	/>
	{#if loading}
		<p class="bp-note">Loading the list…</p>
	{:else if needState}
		<div class="bp-list bp-wait">Choose a state above to see its {noun}.</div>
	{:else}
		<ul class="bp-list" id="bp-list-{dataset}" role="listbox" bind:this={listEl}>
			{#each shown as item, i (item.id)}
				{@const big = item.areaKm2 > maxKm2}
				<li
					id="bp-{dataset}-{item.id}"
					role="option"
					aria-selected={i === active}
					class:active={i === active}
					class:big
					class:chosen={selected === item.id}
					onmousemove={() => (active = i)}
					onclick={() => pick(item)}
					onkeydown={() => {}}
				>
					<div class="bp-main">
						<strong>{item.name}</strong>
						<span>{meta(item)}</span>
						{#if item.sourceLabel}
							<span class="bp-src" title={`Source: ${item.sourceName || item.sourceLabel}`}>{item.sourceLabel}</span>
						{/if}
					</div>
					<div class="bp-area">
						{#if picking === item.id}
							Loading…
						{:else}
							{km2(item.areaKm2)}
							{#if big}<em>too large</em>{/if}
						{/if}
					</div>
				</li>
			{:else}
				<li class="bp-empty">No matches</li>
			{/each}
		</ul>
		<p class="bp-note">
			{#if matches.length > limit}
				Showing {limit} of {matches.length.toLocaleString('en-IN')}; type more to narrow it down.
			{:else}
				{matches.length.toLocaleString('en-IN')} of {pool.length.toLocaleString('en-IN')}{#if byState && stateSel}&nbsp;in {stateSel}{/if}
			{/if}
		</p>
	{/if}
	{#if error}<p class="bp-error">{error}</p>{/if}
</div>

<style>
	.bp {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		text-align: left;
	}

	.bp.fill {
		flex: 1;
		min-height: 0;
	}

	/* Start at 12rem and grow into spare height; the parent sizes itself from this */
	.bp.fill .bp-list {
		flex: 1 1 auto;
		height: 12rem;
		min-height: 12rem;
	}

	.bp-wait {
		display: grid;
		place-items: start center;
		padding: 2.5rem 1rem 1rem;
		text-align: center;
		font-size: 0.82rem;
		color: color-mix(in srgb, #00296b 55%, white);
		background: color-mix(in srgb, #00296b 3%, white);
	}

	select.empty {
		color: color-mix(in srgb, #00296b 55%, white);
	}

	input:disabled {
		background: color-mix(in srgb, #00296b 3%, white);
		cursor: not-allowed;
	}

	.bp-state {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		font-size: 0.7rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: color-mix(in srgb, #00296b 55%, white);
	}

	select {
		width: 100%;
		box-sizing: border-box;
		border: 1px solid color-mix(in srgb, #00296b 20%, white);
		border-radius: 0.5rem;
		padding: 0.6rem 0.7rem;
		background: white;
		font: inherit;
		font-size: 0.9rem;
		font-weight: 500;
		letter-spacing: normal;
		text-transform: none;
		color: #00296b;
	}

	select:focus {
		outline: 2px solid color-mix(in srgb, #1b75e0 40%, white);
		border-color: #1b75e0;
	}

	input {
		width: 100%;
		box-sizing: border-box;
		border: 1px solid color-mix(in srgb, #00296b 20%, white);
		border-radius: 0.5rem;
		padding: 0.65rem 0.8rem;
		font: inherit;
		font-size: 0.9rem;
		color: #00296b;
	}

	input:focus {
		outline: 2px solid color-mix(in srgb, #1b75e0 40%, white);
		border-color: #1b75e0;
	}

	.bp-list {
		list-style: none;
		margin: 0;
		padding: 0.25rem;
		height: 18rem;
		overflow-y: auto;
		border: 1px solid color-mix(in srgb, #00296b 10%, white);
		border-radius: 0.5rem;
	}

	.bp-list li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		padding: 0.45rem 0.6rem;
		border-radius: 0.4rem;
		cursor: pointer;
	}

	.bp-list li.active {
		background: color-mix(in srgb, #1b75e0 10%, white);
	}

	.bp-main {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.bp-main strong {
		font-size: 0.85rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.bp-main span {
		font-size: 0.7rem;
		color: color-mix(in srgb, #00296b 60%, white);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.bp-main .bp-src {
		align-self: flex-start;
		max-width: 100%;
		margin-top: 0.2rem;
		padding: 0.05rem 0.4rem;
		border-radius: 999px;
		background: color-mix(in srgb, #1b75e0 9%, white);
		font-size: 0.64rem;
		font-weight: 600;
		color: color-mix(in srgb, #1b75e0 80%, #00296b);
	}

	.bp-area {
		flex-shrink: 0;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		font-size: 0.72rem;
		font-variant-numeric: tabular-nums;
		color: color-mix(in srgb, #00296b 70%, white);
	}

	.bp-area em {
		font-style: normal;
		font-size: 0.65rem;
		font-weight: 700;
		color: #b45309;
	}

	.bp-list li.chosen {
		box-shadow: inset 3px 0 0 #1b75e0;
		background: color-mix(in srgb, #1b75e0 14%, white);
	}

	li.big strong {
		color: color-mix(in srgb, #00296b 60%, white);
	}

	.bp-empty {
		justify-content: center !important;
		cursor: default !important;
		font-size: 0.8rem;
		color: color-mix(in srgb, #00296b 55%, white);
	}

	.bp-note {
		margin: 0;
		font-size: 0.7rem;
		color: color-mix(in srgb, #00296b 55%, white);
	}

	.bp-error {
		margin: 0;
		font-size: 0.8rem;
		color: #b91c1c;
	}
</style>

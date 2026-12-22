<script lang="ts">
	import { cellHeading } from '$lib/tlab';
	import {
		AET_COLORS,
		CANAL_KINDS,
		CANAL_KIND_ORDER,
		REACH_CLASSES,
		REACH_GROUPS,
		REACH_GROUP_ORDER,
		canalKind,
		codeColor,
		fmtHa,
		groupColor,
		groupHa,
		mainGroup,
		fmt1,
		partLateral,
		reachFill,
		type CanalKind,
		type ReachCode,
		type ReachPartProps,
		type TLabReach
	} from '$lib/tlabReach.svelte';

	interface Props {
		reach: TLabReach;
		cellId: string | null;
		cellToken: string | null;
		plotId: string | null;
		onOpenCanal: (name: string | null) => void;
		onClearPlot?: () => void;
		onClose?: () => void;
	}

	let { reach, cellId, cellToken, plotId, onOpenCanal, onClearPlot, onClose }: Props = $props();

	const cell = $derived(cellId ? reach.cell(cellId) : null);
	const cellNow = $derived(cell ? (cell.y[reach.yearIdx] ?? null) : null);
	const cellMain = $derived(cellNow ? mainGroup(cellNow) : null);
	const plot = $derived(reach.plot(plotId));
	const plotYears = $derived(reach.plotYears(plotId));
	const canal = $derived(reach.canal);

	const haRows = (ha: number[] | null | undefined) => {
		if (!ha) return [];
		const g = groupHa(ha);
		return REACH_GROUP_ORDER.map((k, i) => ({ k, ha: g[i] })).filter((r) => r.ha >= 0.05);
	};

	/** Strip: one column per distributary along the main canal; blue shows how far down it the water went */
	const strip = $derived(
		reach.year
			? reach.canals.map((c) => {
					const stop = c.years[reach.year!];
					const kind = canalKind(stop);
					const f = !kind || kind === 'none' ? 0 : kind === 'end' ? 1 : Math.min(1, (stop?.stopKm ?? 0) / (stop?.lengthKm || 1));
					return { name: c.name, kind, f, stop };
				})
			: []
	);
	const count = (k: CanalKind) => strip.filter((r) => r.kind === k).length;

	/** Distributaries per answer, each season */
	const kindsPerYear = $derived(
		reach.years.map((y) => {
			const n: Record<CanalKind, number> = { end: 0, part: 0, none: 0 };
			for (const c of reach.canals) {
				const k = canalKind(c.years[y]);
				if (k) n[k]++;
			}
			return { year: y, n, total: n.end + n.part + n.none };
		})
	);

	/** The opened distributary's land parts, one row per lateral (or km stretch), its pieces in order */
	const laterals = $derived.by(() => {
		const fc = reach.parts;
		if (!fc) return [];
		const rows = new Map<
			string,
			{ name: string; from: number; to: number; pieces: { part: string; code: ReachCode; mm: number | null; v: number | null }[] }
		>();
		for (const f of fc.features) {
			const p = f.properties as ReachPartProps;
			const name = partLateral(p.part);
			const row = rows.get(name) ?? { name, from: p.from, to: p.to, pieces: [] };
			row.from = Math.min(row.from, p.from);
			row.to = Math.max(row.to, p.to);
			row.pieces.push({
				part: p.part,
				code: (p.s[reach.yearIdx] ?? '-') as ReachCode,
				mm: p.mm?.[reach.yearIdx] ?? null,
				v: p.v?.[reach.yearIdx] ?? null
			});
			rows.set(name, row);
		}
		return [...rows.values()].sort((a, b) => a.from - b.from || a.to - b.to);
	});

	// The strip is drawn at the panel's own width, so its labels stay their real size
	let stripBox = $state(0);
	const STRIP_W = $derived(Math.max(240, Math.round(stripBox) || 368) - 8);
</script>

<aside class="panel" aria-label="Canal water reach">
	<header>
		<div class="title">
			<span class="sw" style:background="linear-gradient(135deg, {CANAL_KINDS.end.color}, {CANAL_KINDS.part.color}, {CANAL_KINDS.none.color})"></span>
			<div>
				<h2>{canal ? `${canal.name} canal: where does the water stop?` : 'Where does the water stop?'}</h2>
				<p class="meta">
					{cellId ? cellHeading(cellToken) : 'Tungabhadra Left Bank Canal'} · rabi season (January to March) · {reach.year ?? '—'}
				</p>
			</div>
		</div>
		{#if onClose && (cellId || canal)}
			<button type="button" class="close" onclick={onClose} aria-label="Close canal water reach">×</button>
		{/if}
	</header>

	{#if reach.status === 'error'}
		<section><p class="muted">Canal reach unavailable: {reach.error}</p></section>
	{:else if reach.status !== 'done'}
		<section><p class="muted">Loading canal reach…</p></section>
	{:else}
		{#if reach.shut}
			<section class="shut">
				<p>The canal was shut in rabi {reach.year}: no canal water reached any distributary.</p>
			</section>
		{/if}

		{#if plot}
			<section>
				<div class="row-head">
					<h3>Selected farm field</h3>
					{#if onClearPlot}<button type="button" class="link" onclick={onClearPlot}>Clear</button>{/if}
				</div>
				<dl class="facts">
					<div><dt>Distributary</dt><dd>{plot.canal ?? '—'}</dd></div>
					<div><dt>Area</dt><dd>{fmtHa(plot.ha)} <small class="inline">ha</small></dd></div>
					<div class="wide"><dt>Land part</dt><dd class="small">{plot.part ?? 'Not in a land part of the water map'}</dd></div>
				</dl>
				<table class="tmt">
					<thead><tr><th>Rabi</th><th>Did canal water reach this field?</th></tr></thead>
					<tbody>
						{#each plotYears as py (py.year)}
							{@const c = REACH_CLASSES[py.code]}
							<tr class:sel={py.year === reach.year}>
								<td><button type="button" class="day" onclick={() => reach.setYear(py.year)}>{py.year}</button></td>
								<td>
									<span class="chip sm" style:background={codeColor(py.code)}></span>{REACH_GROUPS[c.group].label}
									{#if c.why !== REACH_GROUPS[c.group].label}<small class="why">{c.why}</small>{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</section>
		{/if}

		{#if cellId}
			<section>
				<h3>Selected cell</h3>
				{#if !cell || !cellNow}
					<p class="muted">No TLBC farm fields in this cell. The water map covers the land of the TLBC distributaries only.</p>
				{:else}
					<dl class="facts">
						<div class="wide">
							<dt>Most of this cell's farm land</dt>
							<dd class="big"><span class="chip" style:background={groupColor(cellMain)}></span>{cellMain ? REACH_GROUPS[cellMain].label : '—'}</dd>
						</div>
						<div><dt>Farm fields</dt><dd>{cell.plots.toLocaleString('en-IN')}</dd></div>
						<div><dt>Field area</dt><dd>{fmtHa(cell.ha)} <small class="inline">ha</small></dd></div>
					</dl>
					<ul class="split">
						{#each haRows(cellNow) as r (r.k)}
							<li>
								<span class="lbl"><span class="chip sm" style:background={REACH_GROUPS[r.k].color}></span>{REACH_GROUPS[r.k].label}</span>
								<span class="num">{fmtHa(r.ha)} ha</span>
							</li>
						{/each}
					</ul>
					<p class="muted">Click a farm field for every season.</p>
				{/if}
			</section>
		{/if}

		{#if canal && reach.year}
			{@const stop = canal.years[reach.year]}
			{@const kind = canalKind(stop)}
			<section>
				<div class="row-head">
					<h3>{canal.name} · rabi {reach.year}</h3>
					<button type="button" class="link" onclick={() => onOpenCanal(null)}>Every distributary</button>
				</div>
				<dl class="facts">
					<div class="wide">
						<dt>The water map's answer</dt>
						<dd class="big"><span class="chip" style:background={kind ? CANAL_KINDS[kind].color : '#e5e7eb'}></span>{kind ? CANAL_KINDS[kind].label : 'No answer'}</dd>
					</div>
					<div><dt>Water stops at</dt><dd>{kind === 'none' || stop?.stopKm == null ? '—' : `km ${stop.stopKm}`}</dd></div>
					<div><dt>Length</dt><dd>{stop?.lengthKm ?? '—'} <small class="inline">km</small></dd></div>
					<div class="wide"><dt>Last lateral (or km stretch) with water</dt><dd class="small">{stop?.last ?? '—'}</dd></div>
				</dl>
				{#if stop?.lengthKm}
					{@const f = kind === 'end' ? 1 : kind === 'part' ? Math.min(1, (stop.stopKm ?? 0) / stop.lengthKm) : 0}
					<div class="reachbar" title="How far down {canal.name} canal water went">
						<span class="wet" style:width="{f * 100}%" style:background={kind ? CANAL_KINDS[kind].color : '#e5e7eb'}></span>
						{#if kind === 'part'}<span class="pin" style:left="{f * 100}%"></span>{/if}
					</div>
					<div class="reachends"><span>km 0 · start</span><span>km {stop.lengthKm} · end</span></div>
				{/if}
			</section>

			<section>
				<h3>Every rabi season</h3>
				<table>
					<thead><tr><th>Rabi</th><th>Answer</th><th class="num">Stops at</th></tr></thead>
					<tbody>
						{#each reach.years as y, i (y)}
							{@const st = canal.years[y]}
							{@const k = canalKind(st)}
							<tr class:sel={i === reach.yearIdx}>
								<td><button type="button" class="day" onclick={() => (reach.yearIdx = i)}>{y}</button></td>
								<td>
									{#if k}<span class="chip sm" style:background={CANAL_KINDS[k].color}></span>{CANAL_KINDS[k].label}{:else}—{/if}
									{#if st?.open === false}<small class="why">Canal shut</small>{/if}
								</td>
								<td class="num">{k === 'part' && st?.stopKm != null ? `km ${st.stopKm}` : k === 'end' ? 'the end' : '—'}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</section>

			<section>
				<h3>Each lateral, rabi {reach.year}</h3>
				{#if reach.partsLoading}
					<p class="muted">Loading land parts…</p>
				{:else if reach.partsError}
					<p class="muted">Land parts unavailable: {reach.partsError}</p>
				{:else if laterals.length}
					<table>
						<thead><tr><th>Lateral</th><th class="num">Canal km</th><th>Parts</th></tr></thead>
						<tbody>
							{#each laterals as l (l.name)}
								<tr>
									<td>{l.name}</td>
									<td class="num">{l.from}–{l.to}</td>
									<td class="pieces">
										{#each l.pieces as pc (pc.part)}
											{@const fill = reachFill(pc.code, pc.mm)}
											<span
												class="piece"
												class:nc={!fill}
												style:background={fill ?? 'transparent'}
												title="{pc.part.replace(/ - /g, ' · ')}: {REACH_CLASSES[pc.code].why}{pc.v != null ? ` · ${pc.v}% of farmland wet` : ''}{pc.mm != null ? ` · water use ${fmt1(pc.mm)} mm per 8 days` : ''}"
											></span>
										{/each}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
					<p class="muted">
						Each square is one part of the lateral's land (start, middle, end · left, right), from the dam end, coloured
						by water use. Hover a square for the water map's answer. Click a grid cell on the map for its farm fields.
					</p>
					<div class="ramp">
						<b>Water used by crops, Jan–Mar {reach.year}</b>
						<span class="bar" style:background="linear-gradient(90deg, {AET_COLORS.join(', ')})"></span>
						<span class="ends"><span>0 · none</span><b>14+ mm per 8 days</b></span>
						<span class="muted">Wet line: {fmt1(stop?.lineMm ?? 7)} mm</span>
					</div>
				{/if}
			</section>

			{#if canal.plots}
				<section>
					<h3>Farm fields of {canal.name}</h3>
					<dl class="facts">
						<div><dt>Farm fields</dt><dd>{canal.plots.toLocaleString('en-IN')}</dd></div>
						<div><dt>Field area</dt><dd>{fmtHa(canal.ha)} <small class="inline">ha</small></dd></div>
					</dl>
					<ul class="split">
						{#each haRows(stop?.y) as r (r.k)}
							<li>
								<span class="lbl"><span class="chip sm" style:background={REACH_GROUPS[r.k].color}></span>{REACH_GROUPS[r.k].label}</span>
								<span class="num">{fmtHa(r.ha)} ha</span>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
		{:else if !cellId}
			<section>
				<h3>Every canal, from the dam end to the tail end</h3>
				<div bind:clientWidth={stripBox}><svg class="strip" viewBox="0 0 {STRIP_W + 8} 74" role="img" aria-label="How far canal water went down each distributary">
					{#each strip as r, i (r.name)}
						{@const cw = STRIP_W / strip.length}
						{@const x = 4 + i * cw}
						<g class="col" role="button" tabindex="-1" onclick={() => onOpenCanal(r.name)} onkeydown={() => {}}>
							<title>{r.name} · {r.kind ? CANAL_KINDS[r.kind].label : 'No answer'}{r.kind === 'part' ? ` · km ${r.stop?.stopKm} of ${r.stop?.lengthKm}` : ''}</title>
							<rect x={x.toFixed(1)} y="4" width={Math.max(cw - 1, 1).toFixed(1)} height="50" fill="#e5e7eb" />
							<rect
								x={x.toFixed(1)}
								y="4"
								width={Math.max(cw - 1, 1).toFixed(1)}
								height={(50 * r.f).toFixed(1)}
								fill={r.kind ? CANAL_KINDS[r.kind].color : CANAL_KINDS.none.color}
							/>
						</g>
					{/each}
					{#if strip.length}
						<text x="4" y="68">Dam end · {strip[0].name}</text>
						<text x={STRIP_W + 4} y="68" text-anchor="end">{strip[strip.length - 1].name} · tail end</text>
					{/if}
				</svg></div>
				<p class="muted lead">
					Rabi {reach.year}, in Raichur: {count('end')} canals get water to the end, {count('part')} stop partway, {count('none')} show
					no canal water. Each column is one canal; blue shows how far down it the water went. Click one to open it.
				</p>
				<ul class="key">
					{#each CANAL_KIND_ORDER as k (k)}
						<li><span class="chip sm" style:background={CANAL_KINDS[k].color}></span>{CANAL_KINDS[k].label}</li>
					{/each}
					<li><span class="chip sm dot"></span>Red dot: where the water stops</li>
				</ul>
			</section>

			{#if reach.flow.length}
				{@const maxFlow = Math.max(...reach.flow.map((f) => f.tlbc ?? 0), 1)}
				<section>
					<h3>Dam and canal flow</h3>
					<table class="flow">
						<thead>
							<tr><th>Rabi</th><th>Dam, % full</th><th class="num">TLBC flow (cusecs)</th><th class="num">Dam release to all its canals</th></tr>
						</thead>
						<tbody>
							{#each reach.flow as f (f.year)}
								{@const i = reach.years.indexOf(f.year)}
								<tr class:sel={f.year === reach.year} title={f.note ?? ''}>
									<td>
										{#if i >= 0}<button type="button" class="day" onclick={() => (reach.yearIdx = i)}>{f.year}</button>{:else}{f.year}{/if}
									</td>
									<td>
										<span class="fbar"><span style:width="{f.damPct ?? 0}%"></span></span>
										{f.damPct != null ? `${fmt1(f.damPct)}%` : '—'}
									</td>
									<td class="num">
										<span class="fbar orange"><span style:width="{((f.tlbc ?? 0) / maxFlow) * 100}%"></span></span>
										{f.tlbc != null ? Math.round(f.tlbc).toLocaleString('en-IN') : '—'}
									</td>
									<td class="num">{f.release != null ? Math.round(f.release).toLocaleString('en-IN') : '—'}</td>
								</tr>
							{/each}
						</tbody>
					</table>
					<p class="muted">
						January to March averages. Dam storage (out of 105.8 TMC) and TLBC flow: daily dam data from WELL Labs, up to
						September 2025. 2025-26 dam storage: Karnataka daily dam data; 2025-26 TLBC flow is not in the data yet.
						2025-26 is not on the map yet. Hover a row for its note.
					</p>
				</section>
			{/if}

			<section>
				<h3>Every rabi season</h3>
				<div class="years">
					{#each kindsPerYear as k, i (k.year)}
						<button
							type="button"
							class="year"
							class:on={i === reach.yearIdx}
							onclick={() => (reach.yearIdx = i)}
							title="Rabi {k.year}: {k.n.end} reach the end, {k.n.part} stop partway, {k.n.none} no canal water"
						>
							<span class="col">
								{#each CANAL_KIND_ORDER as kind (kind)}
									<span style:height="{k.total ? (k.n[kind] / k.total) * 100 : 0}%" style:background={CANAL_KINDS[kind].color}></span>
								{/each}
							</span>
							<span class="yl">{k.year.slice(2)}</span>
						</button>
					{/each}
				</div>
				<p class="muted">The distributaries in each season, by how far canal water went. Click a season to map it.</p>
			</section>

			<section>
				<h3>Where water stops · rabi {reach.year}</h3>
				<table>
					<thead>
						<tr><th>Distributary</th><th>Answer</th><th class="num">Stops at</th></tr>
					</thead>
					<tbody>
						{#each strip as c (c.name)}
							<tr class="pick" onclick={() => onOpenCanal(c.name)}>
								<td><button type="button" class="day">{c.name}</button></td>
								<td>
									{#if c.kind}<span class="chip sm" style:background={CANAL_KINDS[c.kind].color}></span>{CANAL_KINDS[c.kind].label}{:else}—{/if}
								</td>
								<td class="num">
									{#if c.kind === 'part' && c.stop?.stopKm != null}km {c.stop.stopKm} of {c.stop.lengthKm ?? '—'}{:else if c.stop?.lengthKm != null}{c.stop.lengthKm} km long{:else}—{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
				<p class="muted tmt">From the dam end to the tail end, in the order of the water map's sheet.</p>
			</section>
		{/if}

		<section>
			<p class="muted">
				From satellite pictures. Not checked on the ground. The stop may be water running out, or farmers growing dry
				crops on black soil. Each canal's answer is from water use (MODIS), January to March; D-54 and D-36 use their own
				answers. From the TLBC water map ({reach.source?.made ?? ''}). Only the {reach.canals.length} distributaries in
				Raichur are shown{reach.leftOut.length
					? `; ${reach.leftOut.length} upstream ones (${reach.leftOutRange}) are outside Raichur and left out`
					: ''}.
			</p>
		</section>
	{/if}
</aside>

<style>
	.panel {
		width: 23rem;
		flex-shrink: 0;
		overflow-y: auto;
		background: white;
		border-left: 1px solid color-mix(in srgb, #00296b 12%, white);
		font-family: 'Montserrat', sans-serif;
		color: #00296b;
	}

	header {
		position: sticky;
		top: 0;
		z-index: 1;
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 1rem 1rem 0.75rem;
		background: white;
		border-bottom: 1px solid #00296b12;
	}

	.title {
		display: flex;
		gap: 0.6rem;
		align-items: flex-start;
	}

	h2 {
		margin: 0;
		font-family: 'Josefin Sans', sans-serif;
		font-size: 1.1rem;
		font-weight: 700;
	}

	h3 {
		margin: 0 0 0.5rem;
		font-size: 0.85rem;
		font-weight: 700;
	}

	.meta {
		margin: 0.15rem 0 0;
		font-size: 0.75rem;
		color: #00296bcc;
	}


	.close {
		border: none;
		background: none;
		font-size: 1.5rem;
		line-height: 1;
		color: #00296b99;
		cursor: pointer;
		padding: 0 0.2rem;
	}

	.close:hover {
		color: #00296b;
	}

	section {
		padding: 0.9rem 1rem;
		border-bottom: 1px solid #00296b0d;
	}

	.shut {
		background: #fef2f2;
		font-size: 0.78rem;
		color: #991b1b;
	}

	.shut p {
		margin: 0;
	}

	.row-head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
	}

	.link {
		border: none;
		background: none;
		padding: 0;
		font: inherit;
		font-size: 0.72rem;
		color: #1b75e0;
		cursor: pointer;
	}

	.sw {
		display: inline-block;
		width: 0.9rem;
		height: 0.9rem;
		border-radius: 0.2rem;
		margin-top: 0.25rem;
		flex-shrink: 0;
	}

	.chip {
		display: inline-block;
		width: 0.8rem;
		height: 0.8rem;
		margin-right: 0.35rem;
		border-radius: 0.2rem;
		vertical-align: baseline;
	}

	.chip {
		box-shadow: inset 0 0 0 1px #00296b1a;
	}

	.chip.sm {
		width: 0.6rem;
		height: 0.6rem;
	}

	.muted {
		margin: 0.5rem 0 0;
		font-size: 0.72rem;
		color: #00296b99;
	}

	.tmt {
		margin-top: 0.75rem;
	}

	.facts {
		margin: 0;
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.75rem;
	}

	.facts .wide {
		grid-column: 1 / -1;
	}

	dt {
		font-size: 0.68rem;
		color: #00296b99;
	}

	dd {
		margin: 0.15rem 0 0;
		font-size: 0.9rem;
		font-weight: 700;
	}

	dd.big {
		font-size: 1.35rem;
	}

	dd.small {
		font-size: 0.78rem;
		font-weight: 600;
	}

	dd small.inline {
		font-size: 0.7rem;
		font-weight: 400;
		color: #00296b99;
	}

	.split {
		list-style: none;
		margin: 0.85rem 0 0;
		padding: 0;
		display: grid;
		gap: 0.45rem;
		font-size: 0.72rem;
	}

	.split li {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 0.15rem 0.5rem;
	}

	.why {
		display: block;
		margin-left: 0.95rem;
		font-size: 0.66rem;
		color: #00296b99;
	}

	.lead {
		margin: 0.4rem 0 0.5rem;
	}

	.strip {
		width: 100%;
		height: auto;
		display: block;
	}

	.strip .col {
		cursor: pointer;
	}

	.strip .col:hover rect:first-of-type {
		fill: #cbd5e1;
	}

	.strip text {
		font-size: 9px;
		fill: #5b6b86;
	}

	.key {
		list-style: none;
		margin: 0.5rem 0 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 0.8rem;
		font-size: 0.7rem;
	}

	.chip.dot {
		background: #c2412d;
		border-radius: 50%;
	}

	.reachbar {
		position: relative;
		margin-top: 0.85rem;
		height: 0.6rem;
		border-radius: 0.3rem;
		background: #e5e7eb;
	}

	.reachbar .wet {
		display: block;
		height: 100%;
		border-radius: 0.3rem;
	}

	.reachbar .pin {
		position: absolute;
		top: 50%;
		width: 0.7rem;
		height: 0.7rem;
		translate: -50% -50%;
		border-radius: 50%;
		background: #c2412d;
		border: 1.5px solid white;
	}

	.reachends {
		display: flex;
		justify-content: space-between;
		margin-top: 0.2rem;
		font-size: 0.65rem;
		color: #00296b99;
	}

	.piece.nc {
		box-shadow: inset 0 0 0 1px #64748b;
	}

	.ramp {
		display: grid;
		gap: 3px;
		margin-top: 0.6rem;
		font-size: 0.72rem;
	}

	.ramp .bar {
		display: block;
		width: 150px;
		height: 10px;
	}

	.ramp .ends {
		display: flex;
		justify-content: space-between;
		width: 150px;
		font-size: 0.68rem;
	}

	.ramp .muted {
		margin: 0;
	}

	.flow td {
		vertical-align: middle;
	}

	.fbar {
		display: inline-block;
		width: 2.6rem;
		height: 0.4rem;
		margin-right: 0.3rem;
		border-radius: 0.2rem;
		background: #00296b12;
		overflow: hidden;
		vertical-align: middle;
	}

	.fbar span {
		display: block;
		height: 100%;
		background: #1d4ed8;
	}

	.fbar.orange span {
		background: #d94801;
	}

	.pieces {
		display: flex;
		flex-wrap: wrap;
		gap: 2px;
	}

	.piece {
		width: 0.6rem;
		height: 0.6rem;
		border-radius: 0.1rem;
		box-shadow: inset 0 0 0 1px #00296b1a;
	}

	tr.pick {
		cursor: pointer;
	}

	tr.pick:hover td {
		background: #00296b08;
	}


	.years {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
		grid-auto-flow: column;
		gap: 0.35rem;
	}

	.year {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.15rem;
		padding: 0.25rem 0;
		border: 1px solid transparent;
		border-radius: 0.3rem;
		background: none;
		font: inherit;
		color: inherit;
		cursor: pointer;
	}

	.year:hover {
		background: #00296b08;
	}

	.year.on {
		border-color: #e11d48;
	}

	.year .col {
		display: flex;
		flex-direction: column-reverse;
		width: 1.1rem;
		height: 3.5rem;
		background: #00296b0d;
		border-radius: 0.15rem;
		overflow: hidden;
	}

	.year .col span {
		display: block;
		width: 100%;
	}

	.year .yl {
		font-size: 0.62rem;
		color: #00296b99;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.74rem;
	}

	th {
		text-align: left;
		font-weight: 600;
		color: #00296b99;
		padding: 0.3rem 0.3rem 0.3rem 0;
		border-bottom: 1px solid #00296b1a;
	}

	td {
		padding: 0.3rem 0.3rem 0.3rem 0;
		border-bottom: 1px solid #00296b0d;
	}

	tr.sel td {
		font-weight: 700;
	}

	.day {
		border: none;
		background: none;
		padding: 0;
		font: inherit;
		color: inherit;
		cursor: pointer;
		text-decoration: underline dotted #00296b66;
	}

	.num {
		text-align: right;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	@media (max-width: 768px) {
		.panel {
			width: 100%;
			border-left: none;
			border-top: 1px solid color-mix(in srgb, #00296b 12%, white);
		}
	}
</style>

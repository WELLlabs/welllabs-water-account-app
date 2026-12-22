/**
 * TLBC canal reach: how far canal water travelled down each distributary in a rabi season
 * (January to March), from the TLBC water map. Built by scripts/build_tlab_canal_reach.py.
 */

const REACH_URL = '/fwa-api/tlab/layers/reach';
const partsUrl = (version: string) => `/fwa-api/tlab/layers/reach-parts?v=${encodeURIComponent(version)}`;
const reachPlotsUrl = (cellId: string, version: string) =>
	`/fwa-api/tlab/layers/reach/${cellId}.json?v=${encodeURIComponent(version)}`;

/** One letter per answer on the water map, in the order of every hectare array */
export type ReachCode = 'W' | 'S' | 'D' | 'N' | 'B' | '-';
export const REACH_ORDER: ReachCode[] = ['W', 'S', 'D', 'N', 'B', '-'];

/** What the water map says about a piece of land, grouped like the map's own key */
export type ReachGroup = 'got' | 'some' | 'none' | 'nc';
export const REACH_GROUP_ORDER: ReachGroup[] = ['got', 'some', 'none', 'nc'];

export const REACH_GROUPS: Record<ReachGroup, { color: string; label: string }> = {
	got: { color: '#1d4ed8', label: 'Got water' },
	some: { color: '#7dd3fc', label: 'Some water, but less' },
	none: { color: '#9ca3af', label: 'No water' },
	nc: { color: '#ffffff', label: 'Not counted in this split' }
};

/** Each answer letter: its group, and the water map's reason in words */
export const REACH_CLASSES: Record<ReachCode, { group: ReachGroup; why: string }> = {
	W: { group: 'got', why: 'Got water' },
	S: { group: 'some', why: 'Some water, but less than half of the start' },
	D: { group: 'none', why: 'Dry here' },
	N: { group: 'none', why: 'No water' },
	B: { group: 'none', why: 'Some water here, but after the stop: probably not canal water (maybe a borewell)' },
	'-': { group: 'nc', why: 'Not in a land part of the water map' }
};

export const codeColor = (code: ReachCode) => REACH_GROUPS[REACH_CLASSES[code].group].color;

/** Hectares per group (REACH_GROUP_ORDER) from hectares per answer (REACH_ORDER) */
export function groupHa(ha: number[]): number[] {
	const out = REACH_GROUP_ORDER.map(() => 0);
	REACH_ORDER.forEach((code, i) => {
		out[REACH_GROUP_ORDER.indexOf(REACH_CLASSES[code].group)] += ha[i] ?? 0;
	});
	return out;
}

/** The group most of the farm land is in; counted land wins over not counted. Null when there is no land */
export function mainGroup(ha: number[]): ReachGroup | null {
	const g = groupHa(ha);
	let best: ReachGroup | null = null;
	let bestHa = 0;
	REACH_GROUP_ORDER.slice(0, 3).forEach((k, i) => {
		if (g[i] > bestHa) {
			best = k;
			bestHa = g[i];
		}
	});
	return best ?? (g[3] > 0 ? 'nc' : null);
}

/** The water map's water-use colours (MODIS AET, mm per 8 days), 0 to 14+, blended like its water-use picture */
export const AET_COLORS = ['#d8b365', '#c7e9b4', '#41b6c4', '#225ea8', '#081d58'];
export const AET_MAX = 14;

export function aetColor(mm: number): string {
	const n = AET_COLORS.length - 1;
	const t = Math.max(0, Math.min(1, mm / AET_MAX)) * n;
	const j = Math.min(Math.floor(t), n - 1);
	const f = t - j;
	const rgb = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
	const a = rgb(AET_COLORS[j]);
	const b = rgb(AET_COLORS[j + 1]);
	return `rgb(${a.map((x, k) => Math.round(x + (b[k] - x) * f)).join(',')})`;
}

export const fmt1 = (v: number) => v.toFixed(1);

export const REACH_EMPTY = '#ffffff00';
export const groupColor = (g: ReachGroup | null) => (g ? REACH_GROUPS[g].color : REACH_EMPTY);

/** How far down a distributary canal water went in a season, as the water map puts it */
export type CanalKind = 'end' | 'part' | 'none';
export const CANAL_KIND_ORDER: CanalKind[] = ['end', 'part', 'none'];
export const CANAL_KINDS: Record<CanalKind, { color: string; label: string }> = {
	end: { color: '#1d4ed8', label: 'Water reaches the end' },
	part: { color: '#7dd3fc', label: 'Water stops partway' },
	none: { color: '#9ca3af', label: 'No canal water seen' }
};

export function canalKind(stop: ReachYearStop | undefined | null): CanalKind | null {
	if (!stop) return null;
	const w = stop.words?.toLowerCase() ?? '';
	if (w.includes('end')) return 'end';
	if (w.includes('partway')) return 'part';
	if (w.includes('no canal water')) return 'none';
	if (stop.open === false) return 'none';
	if (stop.stopKm == null) return null;
	if (stop.stopKm <= 0) return 'none';
	if (stop.lengthKm != null && stop.stopKm >= stop.lengthKm - 0.05) return 'end';
	return 'part';
}

export interface ReachYearStop {
	open?: boolean;
	lengthKm?: number | null;
	stopKm?: number | null;
	last?: string | null;
	words?: string | null;
	/** The water map's wet line (mm per 8 days) and bar (% of farmland), and whether its parts have water use */
	lineMm?: number | null;
	bar?: number | null;
	unit?: string | null;
	mm?: boolean;
	/** Hectares of farm plots per answer (REACH_ORDER) */
	y: number[];
}

export interface ReachCanal {
	name: string;
	plots: number;
	ha: number;
	/** The distributary's land, its line from the main canal, and where it starts [lat, lng] */
	outline?: GeoJSON.Geometry | null;
	line?: GeoJSON.Geometry | null;
	start?: [number, number] | null;
	/** Per year, where water stops on the line [lat, lng]; null when no canal water */
	pins?: Record<string, [number, number] | null>;
	years: Record<string, ReachYearStop>;
}

export interface ReachPartProps {
	canal: string;
	part: string;
	from: number;
	to: number;
	/** One answer letter per year */
	s: string;
	/** Water use per year, mm per 8 days */
	mm?: (number | null)[] | null;
	/** % of the part's farmland wet, per year */
	v?: (number | null)[] | null;
}

export interface ReachFlow {
	year: string;
	damPct: number | null;
	damTmc: number | null;
	tlbc: number | null;
	days: number | null;
	release: number | null;
	note: string | null;
}

/** "36/1 - head - left" → lateral "36/1"; km stretches keep their name */
export const partLateral = (part: string) => part.split(' - ')[0];

interface ReachCell {
	id: string;
	plots: number;
	ha: number;
	/** Per year, hectares per answer */
	y: number[][];
}

interface ReachSnapshot {
	version: number;
	generatedAt: string;
	source: { map: string; made: string; split: string };
	years: string[];
	shut: string[];
	order: ReachCode[];
	totals: { plots: number; ha: number; y: number[][] };
	cells: ReachCell[];
	canals: ReachCanal[];
	flow?: ReachFlow[];
	/** Distributaries outside Raichur, left out */
	leftOut?: string[];
}

export interface ReachPlotProps {
	pid: string;
	canal: string | null;
	part: string | null;
	ha: number;
	/** One answer letter per year */
	s: string;
	/** Its land part's water use per year, mm per 8 days */
	m?: (number | null)[] | null;
}

/** A part or field colour as the water map draws it: water use where known, else the answer; null = not counted */
export function reachFill(code: ReachCode, mm: number | null | undefined): string | null {
	if (mm != null) return aetColor(mm);
	return code === '-' ? null : codeColor(code);
}

export const fmtHa = (v: number) =>
	v >= 100 ? Math.round(v).toLocaleString('en-IN') : v.toLocaleString('en-IN', { maximumFractionDigits: 1 });

export class TLabReach {
	status = $state<'idle' | 'loading' | 'done' | 'error'>('idle');
	error = $state<string | null>(null);
	private snapshot = $state.raw<ReachSnapshot | null>(null);
	private cellIdx = new Map<string, number>();

	/** Index into years; the latest season by default */
	yearIdx = $state(-1);

	years = $derived(this.snapshot?.years ?? []);
	year = $derived(this.years[this.yearIdx] ?? null);
	shut = $derived(this.year != null && (this.snapshot?.shut ?? []).includes(this.year));
	source = $derived(this.snapshot?.source ?? null);
	totals = $derived(this.snapshot?.totals ?? null);
	yearTotals = $derived(this.snapshot && this.yearIdx >= 0 ? this.snapshot.totals.y[this.yearIdx] : null);

	/** Distributaries in the sheet's order, from the dam end to the tail end */
	canals = $derived(this.snapshot?.canals ?? []);

	/** Distributaries outside Raichur, left out of the layer */
	leftOut = $derived(this.snapshot?.leftOut ?? []);
	/** "D-1 to D-30": the left-out ones, by number */
	leftOutRange = $derived.by(() => {
		const num = (n: string) => parseInt(n.replace(/\D+/g, ' ').trim().split(' ')[0] ?? '0', 10);
		const sorted = [...this.leftOut].sort((a, b) => num(a) - num(b) || a.localeCompare(b));
		return sorted.length ? `${sorted[0]} to ${sorted.at(-1)}` : '';
	});

	/** Dam storage and TLBC flow per rabi season */
	flow = $derived(this.snapshot?.flow ?? []);

	/** Each distributary's answer this season */
	kinds = $derived.by(() => {
		const out = new Map<string, CanalKind | null>();
		if (!this.year) return out;
		for (const c of this.canals) out.set(c.name, canalKind(c.years[this.year]));
		return out;
	});

	/** The distributaries' land as features (properties.canal), for the map */
	areas = $derived.by<GeoJSON.FeatureCollection | null>(() => {
		const snap = this.snapshot;
		if (!snap) return null;
		return {
			type: 'FeatureCollection',
			features: snap.canals
				.filter((c) => c.outline)
				.map((c) => ({ type: 'Feature', properties: { canal: c.name }, geometry: c.outline! }))
		};
	});

	/** Distributary lines (properties.canal) */
	lines = $derived.by<GeoJSON.FeatureCollection | null>(() => {
		const snap = this.snapshot;
		if (!snap) return null;
		return {
			type: 'FeatureCollection',
			features: snap.canals
				.filter((c) => c.line)
				.map((c) => ({ type: 'Feature', properties: { canal: c.name }, geometry: c.line! }))
		};
	});

	/** Red dots where water stops this season; none where no canal water was seen.
	 * With a distributary open, only its stop, labelled like the water map */
	pins = $derived.by(() => {
		const out: { canal: string; at: [number, number]; label?: string; end?: boolean }[] = [];
		if (!this.year) return out;
		for (const c of this.canals) {
			if (this.canalName && c.name !== this.canalName) continue;
			const at = c.pins?.[this.year];
			const kind = this.kinds.get(c.name);
			if (!at || kind === 'none') continue;
			if (!this.canalName) {
				out.push({ canal: c.name, at });
				continue;
			}
			const km = c.years[this.year]?.stopKm;
			const fmt = km != null ? km.toFixed(1) : '';
			out.push({
				canal: c.name,
				at,
				label: kind === 'end' ? `Water reaches the end · km ${fmt}` : `Water stops here · km ${fmt}`,
				end: kind === 'end'
			});
		}
		return out;
	});

	/** The opened distributary */
	canalName = $state<string | null>(null);
	canal = $derived(this.canals.find((c) => c.name === this.canalName) ?? null);

	selectCanal(name: string | null) {
		this.canalName = name;
		if (name) void this.loadParts();
	}

	/** Every distributary's land parts, loaded the first time one is opened */
	private allParts = $state.raw<GeoJSON.FeatureCollection | null>(null);
	partsLoading = $state(false);
	partsError = $state<string | null>(null);

	/** The opened distributary's land parts */
	parts = $derived.by<GeoJSON.FeatureCollection | null>(() => {
		if (!this.allParts || !this.canalName) return null;
		return {
			type: 'FeatureCollection',
			features: this.allParts.features.filter((f) => f.properties?.canal === this.canalName)
		};
	});

	async loadParts() {
		if (this.allParts || this.partsLoading || !this.snapshot) return;
		this.partsLoading = true;
		this.partsError = null;
		try {
			const res = await fetch(partsUrl(this.snapshot.generatedAt));
			const body = await res.json().catch(() => null);
			if (!res.ok || !body?.features) throw new Error(body?.detail ?? `Land parts returned HTTP ${res.status}.`);
			this.allParts = body as GeoJSON.FeatureCollection;
		} catch (e) {
			this.partsError = e instanceof Error ? e.message : String(e);
		} finally {
			this.partsLoading = false;
		}
	}

	canalTooltip(name: string): string | null {
		const c = this.canals.find((x) => x.name === name);
		if (!c || !this.year) return null;
		const stop = c.years[this.year];
		const k = canalKind(stop);
		const where =
			k === 'part' && stop?.stopKm != null
				? ` · km ${stop.stopKm} of ${stop.lengthKm ?? '—'}`
				: stop?.lengthKm != null
					? ` · ${stop.lengthKm} km long`
					: '';
		return `<strong>${c.name}</strong> · ${k ? CANAL_KINDS[k].label : 'No answer'}${where}<br><span style="color:#64748b">Rabi ${this.year} · click to open</span>`;
	}

	/** As the water map's popup: the answer, the share of farmland over the wet line, and the water use */
	partTooltip(p: ReachPartProps): string | null {
		const i = this.yearIdx;
		if (i < 0 || !this.year) return null;
		const code = (p.s[i] ?? '-') as ReachCode;
		const c = REACH_CLASSES[code];
		const why = c.why[0].toUpperCase() + c.why.slice(1);
		const col = REACH_GROUPS[c.group].color;
		const stop = this.canals.find((x) => x.name === p.canal)?.years[this.year];
		const v = p.v?.[i];
		const mm = p.mm?.[i];
		const line = stop?.lineMm ?? 7;
		const rows = [
			`<strong>${p.part.replace(/ - /g, ' · ')}</strong> · canal km ${p.from}–${p.to}`,
			`<span style="color:${c.group === 'nc' ? '#64748b' : col}">■</span> ${why}`
		];
		if (v != null) rows.push(`${v}% of farmland using over ${fmt1(line)} mm${stop?.bar != null ? ` · wet above ${stop.bar}%` : ''}`);
		if (mm != null) rows.push(`Water use ${fmt1(mm)} mm per 8 days`);
		rows.push('<span style="color:#64748b">Click to see its farm fields</span>');
		return rows.join('<br>');
	}

	fills = $derived.by(() => {
		const out = new Map<string, string>();
		const snap = this.snapshot;
		const i = this.yearIdx;
		if (!snap || i < 0) return out;
		for (const c of snap.cells) out.set(c.id, groupColor(mainGroup(c.y[i])));
		return out;
	});

	/** Farm fields of the selected cell */
	plots = $state.raw<GeoJSON.FeatureCollection | null>(null);
	plotsCell = $state<string | null>(null);
	plotsLoading = $state(false);
	plotsError = $state<string | null>(null);
	private plotProps = new Map<string, ReachPlotProps>();
	private plotsController: AbortController | null = null;

	plotFills = $derived.by(() => {
		const out = new Map<string, string>();
		const i = this.yearIdx;
		if (!this.plots || i < 0) return out;
		// Not counted: no fill, drawn as a white outline like the water map
		for (const [pid, p] of this.plotProps) {
			const fill = reachFill((p.s[i] ?? '-') as ReachCode, p.m?.[i]);
			if (fill) out.set(pid, fill);
		}
		return out;
	});

	async load() {
		if (this.status === 'loading' || this.status === 'done') return;
		this.status = 'loading';
		this.error = null;
		try {
			const res = await fetch(REACH_URL);
			const body = await res.json().catch(() => null);
			if (!res.ok || !body?.years) throw new Error(body?.detail ?? `Canal reach layer returned HTTP ${res.status}.`);
			const snap = body as ReachSnapshot;
			this.cellIdx = new Map(snap.cells.map((c, i) => [c.id, i]));
			this.snapshot = snap;
			this.yearIdx = snap.years.length - 1;
			this.status = 'done';
		} catch (e) {
			this.error = e instanceof Error ? e.message : String(e);
			this.status = 'error';
		}
	}

	setYear(year: string) {
		const i = this.years.indexOf(year);
		if (i >= 0) this.yearIdx = i;
	}

	step(delta: number) {
		this.yearIdx = Math.min(this.years.length - 1, Math.max(0, this.yearIdx + delta));
	}

	/** Whether the cell has TLBC farm fields */
	has(id: string): boolean {
		return this.cellIdx.has(id);
	}

	cell(id: string | null): ReachCell | null {
		if (!id || !this.snapshot) return null;
		const i = this.cellIdx.get(id);
		return i == null ? null : this.snapshot.cells[i];
	}

	/** The cell's hectares per answer for the selected year */
	cellYear(id: string | null): number[] | null {
		const c = this.cell(id);
		return c && this.yearIdx >= 0 ? c.y[this.yearIdx] : null;
	}

	tooltip(id: string): string | null {
		const ha = this.cellYear(id);
		if (!ha) return null;
		const main = mainGroup(ha);
		const head = main ? `Most farm land: <strong>${REACH_GROUPS[main].label}</strong>` : '<strong>No farm land</strong>';
		const g = groupHa(ha);
		const rows = REACH_GROUP_ORDER.map((k, i) => ({ k, ha: g[i] }))
			.filter((r) => r.ha > 0)
			.map((r) => `<span style="color:${REACH_GROUPS[r.k].color}">■</span> ${REACH_GROUPS[r.k].label}: ${fmtHa(r.ha)} ha`)
			.join('<br>');
		return `${head} · rabi ${this.year}<br>${rows}<br><span style="color:#64748b">Click for each plot</span>`;
	}

	async loadCell(id: string) {
		if (this.plotsCell === id && (this.plots || this.plotsLoading)) return;
		this.plotsController?.abort();
		this.clearCell();
		if (!this.snapshot || !this.has(id)) return;
		const ctrl = new AbortController();
		this.plotsController = ctrl;
		this.plotsCell = id;
		this.plotsLoading = true;
		try {
			const res = await fetch(reachPlotsUrl(id, this.snapshot.generatedAt), { signal: ctrl.signal });
			const body = await res.json().catch(() => null);
			if (!res.ok || !body?.features) throw new Error(body?.detail ?? `Farm plots returned HTTP ${res.status}.`);
			const fc = body as GeoJSON.FeatureCollection;
			this.plotProps = new Map(fc.features.map((f) => [String(f.properties?.pid), f.properties as ReachPlotProps]));
			this.plots = fc;
		} catch (e) {
			if (ctrl.signal.aborted) return;
			this.plotsError = e instanceof Error ? e.message : String(e);
		} finally {
			if (this.plotsController === ctrl) {
				this.plotsLoading = false;
				this.plotsController = null;
			}
		}
	}

	clearCell() {
		this.plotsController?.abort();
		this.plotsController = null;
		this.plots = null;
		this.plotsCell = null;
		this.plotsLoading = false;
		this.plotsError = null;
		this.plotProps = new Map();
	}

	plot(pid: string | null): ReachPlotProps | null {
		return pid ? (this.plotProps.get(pid) ?? null) : null;
	}

	/** Map hover on a plot: its answer for the selected year */
	plotTooltip(pid: string): string | null {
		const p = this.plotProps.get(pid);
		if (!p || this.yearIdx < 0) return null;
		const c = REACH_CLASSES[(p.s[this.yearIdx] ?? '-') as ReachCode];
		const grp = REACH_GROUPS[c.group];
		const why = c.why !== grp.label ? `<br><span style="color:#64748b">${c.why}</span>` : '';
		const mm = p.m?.[this.yearIdx];
		const use = mm != null ? `<br>Its land part: water use ${fmt1(mm)} mm per 8 days` : '';
		return `<strong style="color:${c.group === 'nc' ? '#64748b' : grp.color}">${grp.label}</strong> · rabi ${this.year}${why}${use}<br>${p.canal ?? 'No distributary'}${p.part ? ` · ${p.part}` : ''}<br>${fmtHa(p.ha)} ha · <span style="color:#64748b">click for every year</span>`;
	}

	/** Answer letter for a plot in each year */
	plotYears(pid: string | null): { year: string; code: ReachCode }[] {
		const p = this.plot(pid);
		if (!p) return [];
		return this.years.map((year, i) => ({ year, code: (p.s[i] ?? '-') as ReachCode }));
	}
}

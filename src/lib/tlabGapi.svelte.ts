import { cropColor, formatCropLabel } from './tlab';
import { coverageOpacity } from './tlabCrops.svelte';
import { streamRegion, type RegionCell, type SummaryRow } from './regionBudget';

const SNAP_URL = '/fwa-api/tlab/gapi-crops?v=2';
/** Prefer an identified crop, Unknown, or No prediction over these when colouring a cell. */
const IDLE = new Set(['Fallow', 'Harvested', 'Uncertain']);
const PINNED = new Set(['Unknown', 'No prediction']);
const SKIP = new Set(['Unknown', 'No prediction', 'Fallow', 'Harvested', 'Uncertain']);
const SEASON_RANK = ['Summer', 'Kharif', 'Rabi'];

export interface GapiCropHa {
	crop: string;
	ha: number;
}

export function gapiInsight(areas: GapiCropHa[]) {
	const named = areas.map((a) => ({ ...a, crop: formatCropLabel(a.crop) }));
	const farm = named.reduce((s, a) => s + a.ha, 0);
	const unknown = named.filter((a) => a.crop === 'Unknown').reduce((s, a) => s + a.ha, 0);
	const none = named.filter((a) => a.crop === 'No prediction').reduce((s, a) => s + a.ha, 0);
	const crops = named.filter((a) => !SKIP.has(a.crop));
	const identified = crops.reduce((s, a) => s + a.ha, 0);
	return { farm, identified, unknown, none, crops, areas: named };
}

function seasonRank(key: string): [number, number] {
	const [season, label = ''] = key.split(' ');
	const i = SEASON_RANK.indexOf(season);
	return [Number(label.slice(0, 4)) || 0, i < 0 ? 9 : i];
}

interface GapiSnapshot {
	version: number;
	generatedAt: string;
	cells: { id: string; seasons: Record<string, [string, number][]> }[];
}

function sortAreas(sums: Map<string, number>): GapiCropHa[] {
	return [...sums]
		.map(([crop, ha]) => ({ crop: formatCropLabel(crop), ha }))
		.sort((a, b) => b.ha - a.ha);
}

function addHa(sums: Map<string, number>, crop: string, ha: number) {
	const name = formatCropLabel(crop);
	sums.set(name, (sums.get(name) ?? 0) + ha);
}

export function foldRows(rows: SummaryRow[], farmSqM = 0): Map<string, GapiCropHa[]> {
	const bySeason = new Map<string, Map<string, number>>();
	for (const [key, , code, , , area] of rows) {
		let sums = bySeason.get(key);
		if (!sums) bySeason.set(key, (sums = new Map()));
		addHa(sums, code || 'NO_PREDICTION', area / 10_000);
	}
	const farmHa = farmSqM / 10_000;
	const out = new Map<string, GapiCropHa[]>();
	for (const [key, sums] of bySeason) {
		if (farmHa > 0) {
			const rest = farmHa - [...sums.values()].reduce((s, h) => s + h, 0);
			if (rest > 0.05) sums.set('No prediction', (sums.get('No prediction') ?? 0) + rest);
		}
		out.set(key, sortAreas(sums));
	}
	return out;
}

export function farmHaOf(seasons: Map<string, GapiCropHa[]>): number {
	let max = 0;
	for (const areas of seasons.values()) {
		const tot = areas.reduce((s, a) => s + a.ha, 0);
		if (tot > max) max = tot;
	}
	return max;
}

export function mainOf(areas: GapiCropHa[]): GapiCropHa | null {
	return areas.find((a) => !IDLE.has(a.crop)) ?? areas[0] ?? null;
}

/** Top crops, with Unknown and No prediction always kept when they have area. */
export function pinGapiLegend<T extends { crop: string }>(rows: T[], limit = 8): T[] {
	const idle = rows.filter((r) => PINNED.has(formatCropLabel(r.crop)));
	const rest = rows.filter((r) => {
		const label = formatCropLabel(r.crop);
		return !PINNED.has(label) && label !== 'Fallow' && label !== 'Harvested';
	});
	return [...rest.slice(0, Math.max(0, limit - idle.length)), ...idle];
}

/** District Google ALU crop mix per S2 cell, for Field landscape grid colour. */
export class TLabGapi {
	status = $state<'idle' | 'loading' | 'done' | 'error'>('idle');
	error = $state<string | null>(null);
	done = $state(0);
	total = $state(0);
	seasonKey = $state('');
	private byCell = $state.raw(new Map<string, Map<string, GapiCropHa[]>>());
	private controller: AbortController | null = null;
	private working = new Map<string, Map<string, GapiCropHa[]>>();

	fills = $derived.by(() => {
		const out = new Map<string, string>();
		const season = this.seasonKey;
		if (!season) return out;
		for (const [id, seasons] of this.byCell) {
			const m = mainOf(seasons.get(season) ?? []) ?? (seasons.size ? { crop: 'No prediction', ha: farmHaOf(seasons) } : null);
			if (!m) continue;
			out.set(id, cropColor(m.crop));
		}
		return out;
	});

	opacities = $derived.by(() => {
		const out = new Map<string, number>();
		const season = this.seasonKey;
		if (!season) return out;
		for (const [id, seasons] of this.byCell) {
			const m = mainOf(seasons.get(season) ?? []) ?? (seasons.size ? { crop: 'No prediction', ha: farmHaOf(seasons) } : null);
			if (!m) continue;
			out.set(id, coverageOpacity(m.ha));
		}
		return out;
	});

	/** season key → district crop mix, including Unknown / No prediction */
	allMix = $derived.by(() => {
		const keys = new Set<string>();
		for (const seasons of this.byCell.values()) for (const k of seasons.keys()) keys.add(k);
		const bySeason = new Map<string, Map<string, number>>();
		for (const k of keys) bySeason.set(k, new Map());
		for (const seasons of this.byCell.values()) {
			const farm = farmHaOf(seasons);
			for (const key of keys) {
				const sums = bySeason.get(key)!;
				const areas = seasons.get(key);
				if (areas?.length) {
					for (const a of areas) addHa(sums, a.crop, a.ha);
				} else if (farm) {
					addHa(sums, 'No prediction', farm);
				}
			}
		}
		const out = new Map<string, GapiCropHa[]>();
		for (const [k, sums] of bySeason) out.set(k, sortAreas(sums));
		return out;
	});

	seasonKeys = $derived(
		[...this.allMix.keys()].sort((a, b) => {
			const [ya, sa] = seasonRank(a);
			const [yb, sb] = seasonRank(b);
			return ya - yb || sa - sb;
		})
	);

	district = $derived(this.allMix.get(this.seasonKey) ?? []);
	insight = $derived(gapiInsight(this.district));
	cellCount = $derived(this.byCell.size);

	cell(id: string): GapiCropHa[] {
		return this.byCell.get(id)?.get(this.seasonKey) ?? [];
	}

	/** Crop hectares per cell for one season (cells with no crop that season are left out) */
	seasonCells(season: string): Map<string, GapiCropHa[]> {
		const out = new Map<string, GapiCropHa[]>();
		for (const [id, seasons] of this.byCell) {
			const areas = seasons.get(season);
			if (areas?.length) out.set(id, areas);
		}
		return out;
	}

	tooltip(id: string): string | null {
		const areas = this.cell(id);
		if (!areas.length || !this.seasonKey) return null;
		const m = mainOf(areas);
		const cover = m
			? `<br><span style="color:#64748b">${m.crop} covers ${Math.min(100, Math.round((m.ha / 125) * 100))}% of the cell</span>`
			: '';
		const rows = areas
			.slice(0, 4)
			.map((a) => `<span style="color:${cropColor(a.crop)}">■</span> ${a.crop} ${a.ha >= 10 ? a.ha.toFixed(0) : a.ha.toFixed(1)} ha`)
			.join('<br>');
		return `<strong>${this.seasonKey}</strong> · Google ALU<br>${rows}${cover}<br><span style="color:#64748b">Click for farm plots, wells and ponds</span>`;
	}

	abort() {
		this.controller?.abort();
		this.controller = null;
		if (this.status === 'loading') this.status = this.byCell.size ? 'done' : 'idle';
	}

	async load(boundary: GeoJSON.FeatureCollection): Promise<void> {
		if (this.status === 'loading' || this.status === 'done') return;
		this.status = 'loading';
		this.error = null;
		this.done = 0;
		this.total = 0;
		try {
			const cached = await fetch(SNAP_URL);
			if (cached.ok) {
				const snap = (await cached.json()) as GapiSnapshot;
				this.applySnapshot(snap);
				this.status = 'done';
				return;
			}
			await this.stream(boundary);
			this.status = 'done';
			void this.save();
		} catch (e) {
			if (e instanceof DOMException && e.name === 'AbortError') {
				this.status = this.byCell.size ? 'done' : 'idle';
				return;
			}
			this.error = e instanceof Error ? e.message : String(e);
			this.status = this.byCell.size ? 'done' : 'error';
		} finally {
			this.controller = null;
		}
	}

	/** Explorer: crop mix from region summary cells streamed by the page (no Raichur snapshot). */
	applyCells(cells: RegionCell[], loading: { done: number; total: number } | null = null) {
		this.controller?.abort();
		this.controller = null;
		const next = new Map<string, Map<string, GapiCropHa[]>>();
		for (const c of cells) next.set(c.id, foldRows(c.rows, c.area));
		this.working = next;
		this.byCell = next;
		this.error = null;
		this.done = loading?.done ?? next.size;
		this.total = loading?.total ?? next.size;
		this.status = loading ? 'loading' : 'done';
	}

	reset() {
		this.abort();
		this.working = new Map();
		this.byCell = new Map();
		this.status = 'idle';
		this.error = null;
		this.done = 0;
		this.total = 0;
	}

	private applySnapshot(snap: GapiSnapshot) {
		const next = new Map<string, Map<string, GapiCropHa[]>>();
		for (const c of snap.cells) {
			const seasons = new Map<string, GapiCropHa[]>();
			for (const [key, pairs] of Object.entries(c.seasons)) {
				const sums = new Map<string, number>();
				for (const [crop, ha] of pairs) addHa(sums, crop, ha);
				seasons.set(key, sortAreas(sums));
			}
			next.set(c.id, seasons);
		}
		this.working = next;
		this.byCell = next;
		this.total = next.size;
		this.done = next.size;
	}

	private async stream(boundary: GeoJSON.FeatureCollection): Promise<void> {
		this.controller?.abort();
		const ctrl = new AbortController();
		this.controller = ctrl;
		this.working = new Map();
		await streamRegion(
			'summary',
			boundary,
			(msg) => {
				if (msg.type === 'start') {
					this.total = msg.cells;
					return;
				}
				if (msg.type !== 'cell') return;
				this.done = msg.done;
				if (msg.rows && !msg.error) {
					this.working.set(msg.cellId, foldRows(msg.rows, msg.area ?? 0));
					if (msg.done === this.total || msg.done % 40 === 0) this.byCell = new Map(this.working);
				}
			},
			ctrl.signal
		);
		this.byCell = new Map(this.working);
	}

	private async save(): Promise<void> {
		const snap: GapiSnapshot = {
			version: 2,
			generatedAt: new Date().toISOString(),
			cells: [...this.byCell].map(([id, seasons]) => ({
				id,
				seasons: Object.fromEntries([...seasons].map(([key, areas]) => [key, areas.map((a) => [a.crop, Math.round(a.ha * 10) / 10] as [string, number])]))
			}))
		};
		try {
			await fetch(SNAP_URL, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(snap)
			});
		} catch {
			/* cache is optional */
		}
	}
}

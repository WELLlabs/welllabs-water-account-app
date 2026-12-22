import { explorerAuth as auth } from './auth.svelte';
import type { ExplorerRegion } from './explorerRegion.svelte';
import type { RegionCell } from './regionBudget';

/** A saved Data Explorer project, as listed (no boundary or data) */
export interface SavedAoi {
	/** UUID, also the project's URL */
	id: string;
	name: string;
	source: string;
	areaKm2: number;
	cellCount: number;
	createdAt: string | null;
	openedAt: string | null;
	updatedAt: string | null;
	bounds: [number, number, number, number];
	/** When the loaded data was last saved, or null if never */
	dataAt: string | null;
	dataBytes: number | null;
	/** Simplified boundary as an SVG path in EPSG:3857 (y = -northing), for the card thumbnail; list only */
	outline?: string | null;
}

export interface SavedAoiFull extends SavedAoi {
	boundary: GeoJSON.FeatureCollection;
}

/** Everything the explorer workspace needs, so a project reopens without new queries */
export interface ProjectData {
	version: 1;
	savedAt: string;
	region: Omit<ExplorerRegion, 'key'>;
	cells: RegionCell[];
	failedCells: number;
}

/** Thrown when the sign-in is missing or has expired, so the page can offer Sign in again */
export class SignInNeeded extends Error {}

/** Thrown when a project does not exist or belongs to someone else */
export class ProjectNotFound extends Error {}

const BASE = '/fwa-api/explorer/aois';

export function projectHref(id: string): string {
	return `/explorers/aquaharvest/app/${id}`;
}

async function request(path: string, init: RequestInit = {}, type = 'application/json'): Promise<Response> {
	if (!auth.user) throw new SignInNeeded('Sign in to view and save projects.');
	const token = await auth.freshToken();
	if (!token) throw new SignInNeeded('Your sign-in has expired. Sign in again to save.');
	const res = await fetch(BASE + path, {
		...init,
		headers: { ...(init.body ? { 'Content-Type': type } : {}), Authorization: `Bearer ${token}` }
	});
	if (res.ok) return res;
	const body = await res.json().catch(() => null);
	const detail = typeof body?.detail === 'string' ? body.detail : null;
	if (res.status === 401) throw new SignInNeeded(detail ?? 'Your sign-in has expired. Sign in again.');
	if (res.status === 404) throw new ProjectNotFound(detail ?? 'Project not found.');
	throw new Error(detail ?? `Request failed (HTTP ${res.status}).`);
}

const call = <T>(path: string, init: RequestInit = {}) => request(path, init).then((r) => r.json() as Promise<T>);

export const listAois = () => call<{ aois: SavedAoi[] }>('').then((r) => r.aois);
export const getAoi = (id: string) => call<SavedAoiFull>(`/${id}`);
export const deleteAoi = (id: string) => call<{ deleted: string }>(`/${id}`, { method: 'DELETE' });
export const renameAoi = (id: string, name: string) =>
	call<SavedAoi>(`/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
export const saveAoi = (a: { name: string; source: string; boundary: GeoJSON.FeatureCollection; cellCount: number }) =>
	call<SavedAoi>('', { method: 'POST', body: JSON.stringify(a) });

async function gzip(text: string): Promise<Blob> {
	const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
	return new Response(stream).blob();
}

async function gunzip(blob: Blob): Promise<string> {
	return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

/** Save the project's loaded data, replacing the older copy */
export async function putProjectData(id: string, data: ProjectData): Promise<SavedAoi> {
	const body = await gzip(JSON.stringify(data));
	const res = await request(`/${id}/data`, { method: 'PUT', body }, 'application/gzip');
	return res.json();
}

/** The project's saved data, or null when nothing has been saved for it yet */
export async function getProjectData(id: string): Promise<ProjectData | null> {
	try {
		const res = await request(`/${id}/data`);
		const data = JSON.parse(await gunzip(await res.blob())) as ProjectData;
		return data.version === 1 ? data : null;
	} catch (e) {
		if (e instanceof ProjectNotFound && /no saved data/i.test(e.message)) return null;
		throw e;
	}
}

/**
 * A boundary as the list's thumbnail outline: an SVG path in EPSG:3857 (y = -northing), thinned to
 * about 1/300 of the area's size, like the server's. Used when a project's list entry has none yet.
 */
export function outlinePath(fc: GeoJSON.FeatureCollection | GeoJSON.Geometry | null | undefined): string | null {
	if (!fc) return null;
	const R = 6378137;
	const rings: number[][][] = [];
	const add = (g: GeoJSON.Geometry | null) => {
		if (!g) return;
		if (g.type === 'Polygon') rings.push(...(g.coordinates as number[][][]));
		else if (g.type === 'MultiPolygon') for (const p of g.coordinates as number[][][][]) rings.push(...p);
		else if (g.type === 'GeometryCollection') g.geometries.forEach(add);
	};
	if (fc.type === 'FeatureCollection') fc.features.forEach((f) => add(f.geometry));
	else add(fc as GeoJSON.Geometry);
	if (!rings.length) return null;
	const proj = rings.map((ring) =>
		ring.map(([lon, lat]) => [
			(R * lon * Math.PI) / 180,
			-R * Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360))
		])
	);
	let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
	for (const ring of proj) for (const [x, y] of ring) {
		x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
	}
	const tol = Math.max(x1 - x0, y1 - y0) / 300;
	const parts: string[] = [];
	for (const ring of proj) {
		const kept: number[][] = [];
		for (const p of ring) {
			const last = kept[kept.length - 1];
			if (!last || Math.abs(p[0] - last[0]) > tol || Math.abs(p[1] - last[1]) > tol) kept.push(p);
		}
		if (kept.length < 3) continue;
		parts.push('M ' + kept.map(([x, y]) => `${x.toFixed(0)} ${y.toFixed(0)}`).join(' L ') + ' Z');
	}
	return parts.join(' ') || null;
}

/** The last project list seen on this device, so the cards show at once while it is refreshed */
const LIST_KEY = 'tlab.projects.v1';

export function cachedAois(): SavedAoi[] | null {
	try {
		const raw = localStorage.getItem(LIST_KEY);
		if (!raw) return null;
		const c = JSON.parse(raw) as { sub: string; aois: SavedAoi[] };
		return c.sub === auth.user?.profile.sub ? c.aois : null;
	} catch {
		return null;
	}
}

export function cacheAois(aois: SavedAoi[]) {
	try {
		const sub = auth.user?.profile.sub;
		if (sub) localStorage.setItem(LIST_KEY, JSON.stringify({ sub, aois }));
	} catch {
		/* storage full or blocked: the list is simply fetched next time */
	}
}

<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import TLabWorkspace from '$lib/components/TLabWorkspace.svelte';
	import ExplorerPreviewMap from '$lib/components/ExplorerPreviewMap.svelte';
		import { EXPLORER_LAYERS } from '$lib/explorerLayers';
	import BoundaryPicker, { type BoundaryItem } from '$lib/components/BoundaryPicker.svelte';
	import ProjectThumb from '$lib/components/ProjectThumb.svelte';
	import { collectDroppedFiles } from '$lib/shapefileImport';
	import { readBoundaryFiles } from '$lib/regionBudget';
	import { waporExtentParam } from '$lib/tlab';
	import { explorerAuth as auth } from '$lib/auth.svelte';
	import { cameFromLanding, markTlabEntry, TLAB_APP, TLAB_LANDING } from '$lib/tlabEntry';
	import { useBreadcrumbs, type Crumb } from '$lib/breadcrumbs.svelte';
	import {
		deleteAoi,
		getAoi,
		getProjectData,
		listAois,
		outlinePath,
		cachedAois,
		cacheAois,
		projectHref,
		putProjectData,
		renameAoi,
		saveAoi,
		SignInNeeded,
		type SavedAoi
	} from '$lib/explorerAois';
	import {
		ExplorerLoad,
		estimateLoadSeconds,
		fetchRegion,
		formatDuration,
		type ExplorerRegion,
		type LoadTask
	} from '$lib/explorerRegion.svelte';

	type Stage = 'start' | 'upload' | 'opening' | 'signin' | 'missing' | 'preview' | 'loading' | 'ready';
	type Source = 'districts' | 'commands' | 'upload';

	/** Matches MAX_SUMMARY_CELLS × 1.27 km² on the server */
	const MAX_KM2 = 15_000;
	const HOME = TLAB_APP;

	const SOURCES: { key: Source; title: string; short: string; text: string }[] = [
		{ key: 'districts', title: 'District', short: 'District', text: 'Choose a state, then search its districts.' },
		{
			key: 'commands',
			title: 'Canal command area',
			short: 'Canal command',
			text: 'Major and medium irrigation command areas from India-WRIS and state WRIS archives. Each shows its source.'
		},
		{ key: 'upload', title: 'Uploaded boundary', short: 'Upload', text: 'A shapefile, GeoJSON or GeoPackage of your own area.' }
	];

	let stage = $state<Stage>('start');
	let source = $state<Source>('districts');
	let region = $state.raw<ExplorerRegion | null>(null);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let dragging = $state(false);
	let input = $state<HTMLInputElement | null>(null);

	const load = new ExplorerLoad();
	onDestroy(() => load.cancel());

	// ── Projects (signed-in users only; the demo works without them) ──
	const SOURCE_LABEL: Record<string, string> = { districts: 'District', commands: 'Canal command', upload: 'Uploaded' };
	let aois = $state.raw<SavedAoi[] | null>(null);
	let aoisBusy = $state(false);
	let aoiError = $state<string | null>(null);
	let needSignIn = $state(false);
	/** Where the current boundary came from, saved with it */
	let pickedSource = $state<string>('districts');
	/** The list item behind the current region, marked in the picker */
	let pickedId = $state<string | null>(null);
	/** Which archive a picked canal command comes from, shown with it */
	let pickedFrom = $state<string | null>(null);
	/** The open project (its UUID is in the URL), or null for an unsaved boundary */
	let projectId = $state<string | null>(null);
	let project = $state.raw<SavedAoi | null>(null);
	let projectError = $state<string | null>(null);
	/** Region key whose loaded data was last saved to the project */
	let savedFor = $state<string | null>(null);
	let saveStatus = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	let saveError = $state<string | null>(null);

	const signedIn = $derived(auth.ready && auth.isLoggedIn);
	const routeId = $derived(page.params.project ?? null);
	const displayName = $derived(project?.name ?? region?.name ?? '');

	function failed(e: unknown) {
		if (e instanceof SignInNeeded) needSignIn = true;
		return e instanceof Error ? e.message : String(e);
	}

	/** Puts a project first in the list; keeps its card outline, which only the list endpoint sends */
	function upsert(a: SavedAoi, boundary?: GeoJSON.FeatureCollection | null) {
		const old = aois?.find((x) => x.id === a.id);
		const outline = a.outline ?? old?.outline ?? outlinePath(boundary);
		const { boundary: _b, ...entry } = a as SavedAoi & { boundary?: unknown };
		const item: SavedAoi = { ...entry, outline };
		aois = [item, ...(aois ?? []).filter((x) => x.id !== a.id)];
		cacheAois(aois);
		if (a.id === projectId) project = a;
	}

	async function refreshAois() {
		aoisBusy = true;
		aoiError = null;
		try {
			aois = await listAois();
			cacheAois(aois);
		} catch (e) {
			aoiError = failed(e);
		} finally {
			aoisBusy = false;
		}
	}

	$effect(() => {
		if (signedIn && aois === null && !aoisBusy && !aoiError) {
			// Show the last list seen on this device at once, then bring it up to date
			aois = cachedAois();
			void refreshAois();
		}
	});

	/**
	 * Who may see the app: signed-in visitors, anyone opening a project link, and visitors who came
	 * through the landing page. Anyone else opening /explorers/aquaharvest/app directly goes to the landing page.
	 */
	const toLanding = $derived(auth.ready && !signedIn && !routeId && !cameFromLanding());
	$effect(() => {
		if (toLanding) void goto(TLAB_LANDING, { replaceState: true });
		else if (auth.ready) markTlabEntry();
	});

	// Breadcrumbs: Aqua Harvest › Your projects › the open area
	useBreadcrumbs(() => {
		const trail: Crumb[] = [{ label: 'Aqua Harvest', href: TLAB_LANDING }];
		if (signedIn) trail.push({ label: 'Your projects', href: TLAB_APP, action: backToStart });
		if (stage === 'upload' || (stage === 'preview' && !projectId)) trail.push({ label: signedIn ? 'New project' : 'Choose an area' });
		else if (stage === 'opening' || stage === 'signin' || stage === 'missing') trail.push({ label: 'Project' });
		else if (stage !== 'start') trail.push({ label: displayName || 'Area' });
		return trail;
	});

	// There is no choice screen: visitors who are not signed in go straight to picking an area
	$effect(() => {
		if (auth.ready && !signedIn && stage === 'start') stage = 'upload';
	});

	/** Close the open project or boundary without leaving the page */
	function reset(next: Stage) {
		load.cancel();
		region = null;
		projectId = null;
		project = null;
		projectError = null;
		savedFor = null;
		saveStatus = 'idle';
		saveError = null;
		error = null;
		stage = next;
	}

	// The URL picks the project: /explorers/aquaharvest/app/<uuid> opens it, /explorers/aquaharvest/app is the start
	$effect(() => {
		const id = routeId;
		if (!auth.ready) return;
		const inAccount = signedIn;
		untrack(() => {
			if (id && id !== projectId) {
				if (inAccount) void openProject(id);
				else stage = 'signin';
			} else if (!id && (projectId || stage === 'signin' || stage === 'missing' || stage === 'opening')) {
				reset('start');
			}
		});
	});

	/** Opens a saved project from its stored data; nothing is queried again */
	async function openProject(id: string) {
		reset('opening');
		projectId = id;
		try {
			const [meta, data] = await Promise.all([getAoi(id), getProjectData(id)]);
			if (projectId !== id) return;
			project = meta;
			pickedSource = meta.source;
			upsert(meta, meta.boundary);
			if (data) {
				const r: ExplorerRegion = { ...data.region, name: meta.name, key: `${id}:${Date.now()}` };
				savedFor = r.key;
				saveStatus = 'saved';
				region = r;
				load.restore(r, r.bounds && !tooWide(r) ? waporExtentParam(r.bounds) : null, data.cells, data.failedCells);
				stage = 'ready';
			} else {
				region = await fetchRegion(meta.name, meta.boundary);
				if (projectId === id) stage = 'preview';
			}
		} catch (e) {
			if (projectId !== id) return;
			projectError = failed(e);
			stage = 'missing';
		}
	}

	async function removeSaved(a: SavedAoi) {
		if (!confirm(`Delete the project "${a.name}"? Its saved data goes too.`)) return;
		aoiError = null;
		try {
			await deleteAoi(a.id);
			aois = (aois ?? []).filter((x) => x.id !== a.id);
			cacheAois(aois);
		} catch (e) {
			aoiError = failed(e);
		}
	}

	async function renameProject() {
		const id = projectId;
		if (!id || !project) return;
		const name = prompt('Project name', project.name)?.trim();
		if (!name || name === project.name) return;
		try {
			upsert(await renameAoi(id, name));
		} catch (e) {
			saveError = failed(e);
		}
	}

	/** First save of a new boundary: makes the project and moves to its own URL */
	async function createProject(r: ExplorerRegion): Promise<void> {
		needSignIn = false;
		saveStatus = 'saving';
		saveError = null;
		try {
			const a = await saveAoi({ name: r.name, source: pickedSource, boundary: r.boundary, cellCount: r.cells });
			if (region !== r) return;
			projectId = a.id;
			project = a;
			upsert(a, r.boundary);
			saveStatus = 'idle';
			await goto(projectHref(a.id), { keepFocus: true, noScroll: true });
		} catch (e) {
			saveStatus = 'error';
			saveError = failed(e);
		}
	}

	/** Autosave: the loaded grid and per-cell results, so the project reopens without new queries */
	async function saveData(id: string, r: ExplorerRegion) {
		savedFor = r.key;
		needSignIn = false;
		saveStatus = 'saving';
		saveError = null;
		try {
			const { key: _key, ...rest } = r;
			const a = await putProjectData(id, {
				version: 1,
				savedAt: new Date().toISOString(),
				region: { ...rest, name: project?.name ?? r.name },
				cells: load.cells,
				failedCells: load.failedCells
			});
			upsert(a);
			if (savedFor === r.key) saveStatus = 'saved';
		} catch (e) {
			saveStatus = 'error';
			saveError = failed(e);
		}
	}

	$effect(() => {
		const r = region;
		const id = projectId;
		if (signedIn && r && id && load.core === 'done' && load.cells.length && savedFor !== r.key) {
			untrack(() => void saveData(id, r));
		}
	});

	function retrySave() {
		savedFor = null;
	}


	function tooWide(r: ExplorerRegion): boolean {
		return r.bounds[2] - r.bounds[0] > 2.9 || r.bounds[3] - r.bounds[1] > 2.9;
	}

	const estimate = $derived(region ? estimateLoadSeconds(region) : 0);
	/** WaPOR extents are capped at 3° a side on the server */
	const waporTooBig = $derived(region ? tooWide(region) : false);
	const errors = $derived(load.coreTasks.filter((t) => t.status === 'error'));
	const canOpen = $derived(load.cells.length > 0);
	const taskByKey = $derived(new Map(load.tasks.map((t) => [t.key, t])));

	// Open the workspace as soon as the Google crops and budgets are in; WaPOR keeps downloading
	// and each WaPOR section shows its own progress.
	$effect(() => {
		if (stage === 'loading' && load.core === 'done' && region) stage = 'ready';
	});

	/** A new boundary always starts outside any project, at /explorers/aquaharvest/app */
	async function useRegion(r: ExplorerRegion, src: string) {
		if (projectId || routeId) {
			reset('preview');
			await goto(HOME, { keepFocus: true, noScroll: true });
		}
		region = r;
		pickedSource = src;
		pickedFrom = null;
		savedFor = null;
		saveStatus = 'idle';
		saveError = null;
		stage = 'preview';
	}

	async function useFiles(files: File[]) {
		if (!files.length || busy) return;
		busy = true;
		error = null;
		try {
			const b = await readBoundaryFiles(files);
			const name = b.name.replace(/\.(geojson|json|gpkg|zip|shp)$/i, '') || b.name;
			await useRegion(await fetchRegion(name, b.featureCollection), 'upload');
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			busy = false;
			if (input) input.value = '';
		}
	}

	/** A district or canal command picked from the list; errors show in the picker */
	async function usePicked(item: BoundaryItem, boundary: GeoJSON.FeatureCollection) {
		busy = true;
		try {
			const name = source === 'districts' && item.state ? `${item.name}, ${item.state}` : item.name;
			await useRegion(await fetchRegion(name, boundary), source);
			pickedId = item.id;
			pickedFrom = item.sourceName ?? null;
		} finally {
			busy = false;
		}
	}

	async function onDrop(e: DragEvent) {
		e.preventDefault();
		dragging = false;
		if (e.dataTransfer) await useFiles(await collectDroppedFiles(e.dataTransfer));
	}

	/** Queries every layer; for a signed-in user this also creates (or refreshes) the project */
	async function queryLayers() {
		const r = region;
		if (!r) return;
		stage = 'loading';
		void load.run(r, waporExtentParam(r.bounds)!);
		savedFor = null;
		if (signedIn && !projectId) await createProject(r);
	}

	function cancelLoad() {
		load.cancel();
		stage = 'preview';
	}

	async function goHome(next: Stage) {
		reset(next);
		if (routeId) await goto(HOME, { keepFocus: true, noScroll: true });
	}

	const startOver = () => goHome('upload');
	const backToStart = () => goHome('start');

	/** Which layer cards are expanded on the loading page: all of them to start with */
	let openLayers = $state<Record<string, boolean>>(Object.fromEntries(EXPLORER_LAYERS.map((l) => [l.id, true])));

	/** What a layer's card says about its progress on the loading page */
	function layerStatus(layer: (typeof EXPLORER_LAYERS)[number], t: LoadTask | undefined): string {
		if (!t) return layer.loads === 'on-demand' ? 'When you turn it on' : 'Waiting';
		if (t.status === 'done') return '✓ Loaded';
		if (t.status === 'error') return 'Failed';
		if (t.status === 'waiting') return 'Waiting';
		if (t.total && t.unit) return `${t.done.toLocaleString('en-IN')} / ${t.total.toLocaleString('en-IN')} ${t.unit}`;
		return 'Loading…';
	}

	function taskFraction(t: { done: number; total: number; status: string }): number {
		if (t.status === 'done') return 1;
		return t.total ? Math.min(1, t.done / t.total) : 0;
	}

	/** The project whose ⋮ menu is open */
	let menuFor = $state<string | null>(null);

	async function renameSaved(a: SavedAoi) {
		menuFor = null;
		const name = prompt('Project name', a.name)?.trim();
		if (!name || name === a.name) return;
		aoiError = null;
		try {
			upsert(await renameAoi(a.id, name));
		} catch (e) {
			aoiError = failed(e);
		}
	}

	/** "8th December 2026" */
	function longDate(iso: string | null): string {
		if (!iso) return '';
		const d = new Date(iso);
		const n = d.getDate();
		const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
		return `${n}${suffix} ${d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}`;
	}

	function when(iso: string | null): string {
		if (!iso) return '';
		const d = new Date(iso);
		const today = d.toDateString() === new Date().toDateString();
		return today
			? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
			: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
	}
</script>

<svelte:window
	onclick={() => (menuFor = null)}
	onkeydown={(e) => {
		if (e.key === 'Escape') menuFor = null;
	}}
/>

<svelte:head>
	<title>{projectId && displayName ? `${displayName} · ` : ''}Aqua Harvest - Crop, Water, Revenue</title>
</svelte:head>

{#snippet saveStatusLine()}
	{#if signedIn}
		{#if projectId}
			{#if saveStatus === 'saving'}
				<span class="ex-saved busy">Saving…</span>
			{:else if saveStatus === 'error'}
				<span class="ex-save-error">Not saved: {saveError}</span>
				{#if needSignIn}
					<button type="button" class="ex-link" onclick={() => auth.signIn()}>Sign in again</button>
				{:else}
					<button type="button" class="ex-link" onclick={retrySave}>Try again</button>
				{/if}
			{:else if project?.dataAt}
				<span class="ex-saved">✓ Saved {when(project.dataAt)}</span>
			{:else}
				<span class="ex-saved">✓ Project saved · data saves when the layers finish loading</span>
			{/if}
		{:else if saveStatus === 'saving'}
			<span class="ex-saved busy">Saving…</span>
		{:else if saveStatus === 'error'}
			<span class="ex-save-error">Not saved: {saveError}</span>
			{#if needSignIn}
				<button type="button" class="ex-link" onclick={() => auth.signIn()}>Sign in again</button>
			{:else if region}
				{@const r = region}
				<button type="button" class="ex-link" onclick={() => createProject(r)}>Try again</button>
			{/if}
		{:else}
			<span class="ex-note">Saves to your projects when you query the layers.</span>
		{/if}
	{:else}
		<button type="button" class="ex-link" onclick={() => auth.signIn()}>Sign in to save this as a project</button>
	{/if}
{/snippet}

{#snippet regionPanel()}
	{#if region}
		<div class="side-block">
			<div class="ex-label">{projectId ? 'Project' : 'Region'}</div>
			<strong class="side-name" title={displayName}>{displayName}</strong>
			<span class="side-meta">
				{region.areaKm2.toLocaleString('en-IN', { maximumFractionDigits: 1 })} km² ·
				{region.cells.toLocaleString('en-IN')} grid cells
				{#if load.failedCells}· {load.failedCells.toLocaleString('en-IN')} without Google data{/if}
			</span>
			{@render saveStatusLine()}
			{#if projectId}
				<button type="button" class="ex-link" onclick={renameProject}>Rename</button>
				<button
					type="button"
					class="ex-link"
					title="Query Google again and replace the saved data"
					onclick={queryLayers}>Refresh data</button
				>
			{/if}
			<button type="button" class="ex-link" onclick={startOver}>New area</button>
			{#if signedIn}<button type="button" class="ex-link" onclick={backToStart}>Your projects</button>{/if}
		</div>
	{/if}
{/snippet}

{#if toLanding}
	<!-- Going to the landing page -->
{:else if stage === 'ready' && region}
	{#key region.key}
		<TLabWorkspace explorer {region} regionCells={load.cells} layerLoads={load.waporTasks} {regionPanel} />
	{/key}
{:else}
	<main class="ex">
		{#if stage === 'start'}
			<section class="ex-projects">
				<!-- The breadcrumb bar names the page -->
				<h1 class="sr-only">Your projects</h1>
				{#if !auth.ready || !signedIn}
					<p class="ex-pnote">Loading…</p>
				{:else}
					{#if aoiError}
						<p class="ex-error">
							{aoiError}
							{#if needSignIn}
								<button type="button" class="ex-link" onclick={() => auth.signIn()}>Sign in again</button>
							{:else}
								<button type="button" class="ex-link" onclick={refreshAois}>Try again</button>
							{/if}
						</p>
					{/if}
					<ul class="ex-pgrid">
						<li>
							<button type="button" class="ex-pcard ex-pnew" onclick={() => (stage = 'upload')}>
								<span class="ex-pnew-icon" aria-hidden="true">+</span>
								<strong>New project</strong>
								<span class="ex-pnew-text">Pick a district, canal command area or your own boundary and query its layers.</span>
								<span class="ex-pgo">Create <span aria-hidden="true">→</span></span>
							</button>
						</li>
						{#if aois === null && aoisBusy}
							<li class="ex-pnote">Loading your projects…</li>
						{/if}
						{#each aois ?? [] as a (a.id)}
							<li class="ex-pitem">
								<a class="ex-pcard" href={projectHref(a.id)}>
									<ProjectThumb bounds={a.bounds} outline={a.outline} />
									<span class="ex-pbody">
										<span class="ex-psource">{SOURCE_LABEL[a.source] ?? a.source}</span>
										<strong title={a.name}>{a.name}</strong>
										<span class="ex-pmeta">
											<span class="ex-pdate" class:pending={!a.dataAt}>
												<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
													<rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" />
												</svg>
												{a.dataAt ? longDate(a.dataAt) : 'Layers not loaded'}
											</span>
											<span class="ex-pchips">
												<span class="ex-pchip blue" title="{a.cellCount.toLocaleString('en-IN')} grid cells">
													<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
														<rect x="4" y="4" width="16" height="16" rx="1.5" /><path d="M4 9.33h16M4 14.67h16M9.33 4v16M14.67 4v16" />
													</svg>
													{a.cellCount.toLocaleString('en-IN')}
												</span>
												<span class="ex-pchip amber" title="{a.areaKm2.toLocaleString('en-IN', { maximumFractionDigits: 1 })} km²">
													<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
														<path d="M4 7l5-3 6 3 5-3v13l-5 3-6-3-5 3z" /><path d="M9 4v13M15 7v13" />
													</svg>
													{a.areaKm2.toLocaleString('en-IN', { maximumFractionDigits: 0 })} km²
												</span>
											</span>
										</span>
										<span class="ex-pgo">Open project <span aria-hidden="true">→</span></span>
									</span>
								</a>
								<div class="ex-pmenu">
									<button
										type="button"
										class="ex-pkebab"
										aria-label="Actions for {a.name}"
										aria-haspopup="menu"
										aria-expanded={menuFor === a.id}
										onclick={(e) => {
											e.stopPropagation();
											menuFor = menuFor === a.id ? null : a.id;
										}}
									>
										<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
											<circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" />
										</svg>
									</button>
									{#if menuFor === a.id}
										<div class="ex-pmenu-list" role="menu">
											<button type="button" role="menuitem" onclick={() => renameSaved(a)}>Rename</button>
											<button
												type="button"
												role="menuitem"
												class="danger"
												onclick={() => {
													menuFor = null;
													void removeSaved(a);
												}}
											>
												Delete
											</button>
										</div>
									{/if}
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{:else if stage === 'opening'}
			<section class="ex-card ex-upload">
				<h1>Opening project…</h1>
				<p class="ex-lead">Reading the saved grid and results.</p>
			</section>
		{:else if stage === 'signin'}
			<section class="ex-card ex-upload">
				<h1>Sign in to open this project</h1>
				<p class="ex-lead">Projects belong to the WELL Labs account that made them.</p>
				<div class="ex-actions center">
					<button type="button" class="ex-btn" onclick={() => auth.signIn()}>Sign in</button>
					<button type="button" class="ex-link" onclick={backToStart}>Try the demo instead</button>
				</div>
			</section>
		{:else if stage === 'missing'}
			<section class="ex-card ex-upload">
				<h1>Could not open this project</h1>
				<p class="ex-error">{projectError}</p>
				<p class="ex-note">A project opens only for the account that made it.</p>
				<div class="ex-actions center">
					{#if needSignIn}
						<button type="button" class="ex-btn" onclick={() => auth.signIn()}>Sign in again</button>
					{/if}
					<button type="button" class="ex-link" onclick={backToStart}>Your projects</button>
				</div>
			</section>
		{:else if stage === 'upload' || stage === 'preview'}
			<section class="np">
				<aside class="np-side" aria-label="Choose an area">
					<header class="np-head">
						<h1>{signedIn ? 'New project' : 'Choose an area'}</h1>
						<p>
							Pick a district, a canal command area or your own boundary.
							{#if !signedIn}<span class="ex-demo">Demo · sign in to save projects</span>{/if}
						</p>
					</header>
					<div class="np-tabs" role="tablist" aria-label="Area source">
						{#each SOURCES as s (s.key)}
							<button
								type="button"
								role="tab"
								class="np-tab"
								class:selected={source === s.key}
								aria-selected={source === s.key}
								title={s.text}
								disabled={busy}
								onclick={() => {
									source = s.key;
									error = null;
								}}
							>
								{s.short}
							</button>
						{/each}
					</div>
					<p class="np-hint">{SOURCES.find((s) => s.key === source)?.text}</p>
					<div class="np-pick">
						{#if source === 'districts'}
							{#key source}
								<BoundaryPicker
									dataset="districts"
									placeholder="Search districts"
									maxKm2={MAX_KM2}
									byState
									fill
									selected={pickedSource === 'districts' ? pickedId : null}
									{busy}
									onpick={usePicked}
								/>
							{/key}
						{:else if source === 'commands'}
							{#key source}
								<BoundaryPicker
									dataset="commands"
									placeholder="Search by project, district or state, e.g. Tungabhadra"
									maxKm2={MAX_KM2}
									byState
									noun="command areas"
									fill
									selected={pickedSource === 'commands' ? pickedId : null}
									{busy}
									onpick={usePicked}
								/>
							{/key}
						{:else}
							<div
								class="ex-drop"
								class:dragging
								role="button"
								tabindex="0"
								aria-label="Upload a boundary"
								ondragover={(e) => {
									e.preventDefault();
									dragging = true;
								}}
								ondragleave={() => (dragging = false)}
								ondrop={onDrop}
								onclick={() => input?.click()}
								onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && input?.click()}
							>
								{#if busy}
									<strong>Reading boundary…</strong>
								{:else}
									<strong>Drop a boundary here, or click to choose</strong>
									<span>Shapefile (.zip, or .shp with .dbf and .prj), GeoJSON or GeoPackage</span>
								{/if}
							</div>
							<input
								bind:this={input}
								type="file"
								multiple
								accept=".zip,.shp,.shx,.dbf,.prj,.cpg,.geojson,.json,.gpkg"
								hidden
								onchange={(e) => useFiles(Array.from(e.currentTarget.files ?? []))}
							/>
							{#if error}
								<p class="ex-error">{error}</p>
							{/if}
						{/if}
					</div>
					{#if region}
						<div class="np-chosen" aria-live="polite">
							<div class="ex-label">{projectId ? 'Project' : 'Selected area'}</div>
							<h2 title={displayName}>{displayName}</h2>
							<p class="np-facts">
								<span><strong>{region.areaKm2.toLocaleString('en-IN', { maximumFractionDigits: 1 })}</strong> km²</span>
								<span><strong>{region.cells.toLocaleString('en-IN')}</strong> grid cells</span>
							</p>
							{#if pickedFrom && !projectId}
								<p class="np-from">Source: {pickedFrom}</p>
							{/if}
							<p class="np-time">The map opens in {formatDuration(estimate)}.</p>
							{#if waporTooBig}
								<p class="ex-warn">This boundary is wider than 3°, so the WaPOR layers will not load for it.</p>
							{/if}
							<button type="button" class="ex-btn np-go" onclick={queryLayers}>Query layers →</button>
							<div class="np-save">{@render saveStatusLine()}</div>
						</div>
					{:else}
						<p class="ex-note">Up to about 15,000 km², and within 3° on a side for the WaPOR layers.</p>
					{/if}
				</aside>
				<div class="np-map">
					<ExplorerPreviewMap boundary={region?.boundary ?? null} />
					{#if busy && source !== 'upload'}
						<div class="np-overlay"><span class="np-spin" aria-hidden="true"></span>Building the grid for this area…</div>
					{:else if !region}
						<div class="np-overlay hint">Select an area on the left to preview it here</div>
					{/if}
				</div>
			</section>
		{:else if region}
			<section class="nq">
				<aside class="nq-side" aria-label="Loading the layers">
					<header class="nq-title">
						<div class="ex-label">{projectId ? 'Project' : 'Area'}</div>
						<h1 title={displayName}>{displayName}</h1>
						<p class="nq-meta">
							{region.areaKm2.toLocaleString('en-IN', { maximumFractionDigits: 1 })} km² ·
							{region.cells.toLocaleString('en-IN')} grid cells
							{#if pickedSource}· {SOURCES.find((s) => s.key === pickedSource)?.title ?? pickedSource}{/if}
						</p>
						<div class="np-save">{@render saveStatusLine()}</div>
					</header>

					<section class="nq-overall" aria-label="Overall progress">
						<div class="ex-overall-head">
							<span>
								{#if load.core === 'error'}Finished with errors{:else if load.core === 'done'}Done{:else}Loading crops and water budgets…{/if}
							</span>
							<strong>{Math.round(load.progress * 100)}%</strong>
						</div>
						<div class="ex-bar"><span style:width="{load.progress * 100}%"></span></div>
						{#if load.core === 'loading'}
							<p class="ex-note">
								This takes {formatDuration(estimate)}. The map opens when the crops are in; the satellite layers keep
								loading after that.
							</p>
						{/if}
						<div class="ex-actions">
							{#if load.core === 'loading'}
								<button type="button" class="ex-link" onclick={cancelLoad}>Cancel</button>
							{:else if load.core === 'error'}
								<button type="button" class="ex-btn" onclick={queryLayers}>Retry</button>
								{#if canOpen}
									<button type="button" class="ex-link" onclick={() => (stage = 'ready')}>
										Open without the {errors.length === 1 ? 'failed layer' : 'failed layers'}
									</button>
								{/if}
								<button type="button" class="ex-link" onclick={startOver}>Choose another boundary</button>
							{/if}
						</div>
					</section>

				</aside>
				<section class="nq-layers" aria-label="Layer by layer">
					<h2>Layer by layer</h2>
					{#each EXPLORER_LAYERS as layer (layer.id)}
						{@const t = layer.task ? taskByKey.get(layer.task) : undefined}
						{@const f = t ? taskFraction(t) : 0}
						<details class="nq-layer" class:done={t?.status === 'done'} class:failed={t?.status === 'error'} bind:open={openLayers[layer.id]}>
							<summary>
								<span class="nq-swatch" style:background={layer.color} aria-hidden="true"></span>
								<span class="nq-name">{layer.title}</span>
								<span class="nq-status">{layerStatus(layer, t)}</span>
								<svg class="nq-chev" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 8l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
								{#if t}
									<span class="nq-bar" aria-hidden="true"><span style:width="{f * 100}%" style:background={t.status === 'error' ? '#dc2626' : layer.color}></span></span>
								{/if}
							</summary>
							<div class="nq-body">
								<div class="nq-pics">
									<figure>
										<img src={layer.shot} alt="The {layer.title.toLowerCase()} layer on the map" width="649" height="295" loading="lazy" />
										<figcaption>On the map</figcaption>
									</figure>
									{#if layer.graph}
										<figure>
											<img src={layer.graph} alt="The {layer.title.toLowerCase()} chart in the side panel" loading="lazy" />
											<figcaption>Side panel chart</figcaption>
										</figure>
									{/if}
								</div>
								<div class="nq-text">
								<p class="nq-summary">{layer.summary}</p>
								{#if t?.error}<p class="ex-task-error">{t.error}</p>{/if}
								<dl class="nq-facts">
									<div>
										<dt>Source</dt>
										<dd>
											{#each layer.sources as s, j (s.label)}{j ? '; ' : ''}{#if s.href}<a href={s.href} target="_blank" rel="noopener noreferrer">{s.label}</a>{:else}{s.label}{/if}{/each}
										</dd>
									</div>
									<div><dt>Resolution</dt><dd>{layer.resolution}</dd></div>
									<div><dt>Period</dt><dd>{layer.period}</dd></div>
								</dl>
								</div>
							</div>
						</details>
					{/each}
				</section>
				<div class="np-map">
					<ExplorerPreviewMap boundary={region.boundary} />
				</div>
			</section>
		{/if}
	</main>
{/if}

<style>
	.ex {
		height: calc(100dvh - var(--app-nav-h, 3.6rem));
		background: #f8fafc;
		font-family: 'Montserrat', sans-serif;
		color: #00296b;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 1.5rem;
		box-sizing: border-box;
		overflow: auto;
	}

	.ex-demo {
		display: inline-block;
		margin-left: 0.4rem;
		padding: 0.1rem 0.5rem;
		border-radius: 999px;
		background: color-mix(in srgb, #1b75e0 10%, white);
		color: #1b75e0;
		font-size: 0.7rem;
		font-weight: 600;
	}

	/* Projects: the whole page, white, cards starting at the left edge in line with the nav's logo */
	.ex:has(.ex-projects) {
		display: block;
		padding: 0;
		background: white;
	}

	.ex-projects {
		box-sizing: border-box;
		width: 100%;
		min-height: 100%;
		text-align: left;
	}



	.ex-pgrid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 18rem), 1fr));
		gap: 1.5rem;
		margin: 0;
		padding: 1.5rem;
		list-style: none;
	}

	.ex-pitem {
		position: relative;
	}

	.ex-pcard {
		position: relative;
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
		border: 1px solid color-mix(in srgb, #00296b 10%, white);
		border-radius: 1.1rem;
		background: white;
		box-shadow: 0 4px 14px -8px rgb(0 41 107 / 16%);
		color: #00296b;
		text-decoration: none;
		transition:
			box-shadow 180ms ease,
			border-color 180ms ease,
			transform 180ms ease;
	}

	/* Hover: lifts, with a blue line along the top and a soft glow */
	.ex-pcard::before {
		content: '';
		position: absolute;
		inset: 0 0 auto;
		z-index: 1;
		height: 3px;
		background: linear-gradient(90deg, #1b75e0, color-mix(in srgb, #1b75e0 25%, white));
		opacity: 0;
		transition: opacity 180ms ease;
	}

	.ex-pcard:hover,
	.ex-pcard:focus-visible {
		border-color: color-mix(in srgb, #1b75e0 40%, white);
		box-shadow: 0 18px 36px -18px rgb(27 117 224 / 45%);
		transform: translateY(-3px);
	}

	.ex-pcard:hover::before,
	.ex-pcard:focus-visible::before {
		opacity: 1;
	}

	.ex-pbody {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.45rem;
		padding: 1.1rem 1.25rem 1.25rem;
	}

	.ex-psource {
		font-size: 0.68rem;
		font-weight: 700;
		letter-spacing: 0.07em;
		text-transform: uppercase;
		color: color-mix(in srgb, #00296b 50%, white);
	}

	.ex-pbody strong {
		font-family: 'Josefin Sans', sans-serif;
		font-size: 1.4rem;
		font-weight: 600;
		line-height: 1.2;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ex-pmeta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 0.75rem;
		margin-top: 0.35rem;
	}

	.ex-pdate {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
		font-size: 0.78rem;
		color: color-mix(in srgb, #00296b 70%, white);
	}

	.ex-pdate.pending {
		color: #b54708;
	}

	.ex-pdate svg {
		width: 1rem;
		height: 1rem;
		flex: none;
	}

	.ex-pchips {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
	}

	.ex-pchip {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.25rem 0.5rem 0.25rem 0.3rem;
		border-radius: 0.5rem;
		font-size: 0.8rem;
		font-weight: 700;
		color: #00296b;
		white-space: nowrap;
	}

	.ex-pchip svg {
		width: 1.4rem;
		height: 1.4rem;
		padding: 0.2rem;
		border-radius: 0.35rem;
		box-sizing: border-box;
	}

	.ex-pchip.blue svg {
		background: color-mix(in srgb, #1b75e0 14%, white);
		color: #1b75e0;
	}

	.ex-pchip.amber svg {
		background: #fdf3d7;
		color: #c99a06;
	}

	.ex-pgo {
		margin-top: auto;
		padding-top: 0.6rem;
		font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
		font-size: 0.85rem;
		color: #1b75e0;
	}

	.ex-pnew {
		width: 100%;
		align-items: flex-start;
		gap: 0.8rem;
		min-height: 17rem;
		padding: 1.75rem 1.5rem;
		border: 1.5px dashed color-mix(in srgb, #1b75e0 45%, white);
		background: color-mix(in srgb, #1b75e0 4%, white);
		box-shadow: none;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.ex-pnew strong {
		margin-top: 0.5rem;
		font-family: 'Josefin Sans', sans-serif;
		font-size: 1.4rem;
		font-weight: 600;
	}

	.ex-pnew-text {
		font-size: 0.88rem;
		line-height: 1.55;
		color: color-mix(in srgb, #00296b 70%, white);
	}

	.ex-pnew-icon {
		display: grid;
		place-items: center;
		width: 3rem;
		height: 3rem;
		border: 1.5px dashed color-mix(in srgb, #1b75e0 45%, white);
		border-radius: 0.75rem;
		background: color-mix(in srgb, #1b75e0 10%, white);
		color: #1b75e0;
		font-size: 1.5rem;
		line-height: 1;
	}

	.ex-pnew .ex-pgo {
		margin-top: auto;
	}

	/* ⋮ menu over the thumbnail's corner */
	.ex-pmenu {
		position: absolute;
		top: 0.65rem;
		right: 0.65rem;
		z-index: 2;
	}

	.ex-pkebab {
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border: 0;
		border-radius: 50%;
		background: rgb(255 255 255 / 92%);
		color: #00296b;
		cursor: pointer;
		box-shadow: 0 1px 4px rgb(0 0 0 / 20%);
	}

	.ex-pkebab:hover,
	.ex-pkebab[aria-expanded='true'] {
		background: white;
		color: #1b75e0;
	}

	.ex-pkebab svg {
		width: 1.1rem;
		height: 1.1rem;
	}

	.ex-pmenu-list {
		position: absolute;
		top: calc(100% + 0.35rem);
		right: 0;
		display: flex;
		flex-direction: column;
		min-width: 9rem;
		padding: 0.3rem;
		border: 1px solid color-mix(in srgb, #00296b 12%, white);
		border-radius: 0.6rem;
		background: white;
		box-shadow: 0 10px 24px -10px rgb(0 41 107 / 30%);
	}

	.ex-pmenu-list button {
		padding: 0.5rem 0.75rem;
		border: 0;
		border-radius: 0.4rem;
		background: none;
		font: inherit;
		font-size: 0.85rem;
		color: #00296b;
		text-align: left;
		cursor: pointer;
	}

	.ex-pmenu-list button:hover {
		background: color-mix(in srgb, #1b75e0 8%, white);
	}

	.ex-pmenu-list button.danger {
		color: #b42318;
	}

	.ex-pnote {
		margin: 0;
		padding: 1.5rem;
		align-self: center;
		font-size: 0.85rem;
		color: color-mix(in srgb, #00296b 60%, white);
	}










	.ex-saved {
		font-size: 0.8rem;
		font-weight: 600;
		color: #067647;
	}

	.ex-saved.busy {
		color: color-mix(in srgb, #00296b 60%, white);
	}

	.ex-save-error {
		font-size: 0.78rem;
		color: #b42318;
	}

	.ex-actions.center {
		justify-content: center;
	}



	.ex-card {
		background: white;
		border: 1px solid color-mix(in srgb, #00296b 10%, white);
		border-radius: 0.8rem;
		box-shadow: 0 1px 3px rgb(0 41 107 / 6%);
	}


	h1 {
		margin: 0 0 0.5rem;
		font-family: 'Josefin Sans', sans-serif;
		font-size: 1.8rem;
	}

	h2 {
		margin: 0 0 0.8rem;
		font-family: 'Josefin Sans', sans-serif;
		font-size: 1.3rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}










	.ex-drop {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		align-items: center;
		justify-content: center;
		min-height: 10rem;
		border: 2px dashed color-mix(in srgb, #1b75e0 45%, white);
		border-radius: 0.7rem;
		background: color-mix(in srgb, #1b75e0 4%, white);
		padding: 1.5rem;
		font-size: 0.95rem;
		cursor: pointer;
		transition: background 0.15s, border-color 0.15s;
	}

	.ex-drop span {
		font-size: 0.78rem;
		color: color-mix(in srgb, #00296b 65%, white);
	}

	.ex-drop.dragging,
	.ex-drop:hover {
		border-color: #1b75e0;
		background: color-mix(in srgb, #1b75e0 10%, white);
	}










	/* New project and query pages: a sidebar beside a full-height map */
	.ex:has(.np),
	.ex:has(.nq) {
		display: block;
		padding: 0;
		background: white;
		overflow: hidden;
	}

	.np,
	.nq {
		display: grid;
		grid-template-columns: minmax(20rem, 1fr) 3fr;
		height: 100%;
		text-align: left;
	}

	/* Query page: progress | layer by layer | map, a third each */
	.nq {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}

	.np-side,
	.nq-side {
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
		min-height: 0;
		padding: 1.25rem 1.25rem 1.5rem;
		overflow-y: auto;
		border-right: 1px solid color-mix(in srgb, #00296b 10%, white);
		background: white;
	}

	.np-head h1,
	.nq-title h1 {
		margin: 0 0 0.3rem;
		font-family: 'Josefin Sans', sans-serif;
		font-size: 1.6rem;
		line-height: 1.2;
	}

	.np-head p {
		margin: 0;
		font-size: 0.82rem;
		line-height: 1.5;
		color: color-mix(in srgb, #00296b 70%, white);
	}

	.np-tabs {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.25rem;
		padding: 0.25rem;
		border-radius: 0.6rem;
		background: color-mix(in srgb, #00296b 6%, white);
	}

	.np-tab {
		padding: 0.5rem 0.3rem;
		border: 0;
		border-radius: 0.45rem;
		background: transparent;
		font: inherit;
		font-size: 0.78rem;
		font-weight: 600;
		color: color-mix(in srgb, #00296b 70%, white);
		cursor: pointer;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.np-tab:hover:not(:disabled) {
		color: #00296b;
	}

	.np-tab.selected {
		background: white;
		color: #1b75e0;
		box-shadow: 0 1px 3px rgb(0 41 107 / 14%);
	}

	.np-hint {
		margin: -0.35rem 0 0;
		font-size: 0.75rem;
		color: color-mix(in srgb, #00296b 60%, white);
	}

	/* Grow into spare height, but never shrink below the state, search and list
	   (else the list spills over the selected-area card when the sidebar scrolls) */
	.np-pick {
		display: flex;
		flex-direction: column;
		flex: 1 0 auto;
	}

	.np-chosen {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		padding: 1rem;
		border: 1px solid color-mix(in srgb, #1b75e0 35%, white);
		border-radius: 0.8rem;
		background: color-mix(in srgb, #1b75e0 4%, white);
	}

	.np-chosen h2 {
		margin: 0;
		font-size: 1.2rem;
		overflow-wrap: anywhere;
	}

	.np-facts {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 1rem;
		margin: 0;
		font-size: 0.85rem;
		color: color-mix(in srgb, #00296b 70%, white);
	}

	.np-facts strong {
		font-size: 1.05rem;
		color: #00296b;
	}

	.np-from {
		margin: 0;
		font-size: 0.75rem;
		line-height: 1.4;
		color: color-mix(in srgb, #1b75e0 75%, #00296b);
	}

	.np-time {
		margin: 0;
		font-size: 0.78rem;
		color: color-mix(in srgb, #00296b 65%, white);
	}

	.np-go {
		width: 100%;
		padding: 0.7rem 1rem;
		font-size: 0.92rem;
	}

	.np-save {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 0.6rem;
		align-items: center;
		font-size: 0.78rem;
	}

	.np-map {
		position: relative;
		min-height: 0;
		background: #0b1d33;
	}

	.np-map :global(.preview-map) {
		position: absolute;
		inset: 0;
		height: auto;
	}

	.np-overlay {
		position: absolute;
		top: 1rem;
		left: 50%;
		z-index: 500;
		transform: translateX(-50%);
		display: inline-flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.6rem 1rem;
		border-radius: 999px;
		background: white;
		box-shadow: 0 6px 20px -8px rgb(0 0 0 / 40%);
		font-size: 0.85rem;
		font-weight: 600;
		color: #00296b;
		white-space: nowrap;
		pointer-events: none;
	}

	.np-overlay.hint {
		background: rgb(255 255 255 / 92%);
	}

	.np-spin {
		width: 0.9rem;
		height: 0.9rem;
		border: 2px solid color-mix(in srgb, #1b75e0 25%, white);
		border-top-color: #1b75e0;
		border-radius: 50%;
		animation: np-spin 0.8s linear infinite;
	}

	@keyframes np-spin {
		to {
			transform: rotate(360deg);
		}
	}

	.nq-title {
		padding-bottom: 0.9rem;
		border-bottom: 1px solid color-mix(in srgb, #00296b 8%, white);
	}

	.nq-title h1 {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.nq-meta {
		margin: 0 0 0.4rem;
		font-size: 0.82rem;
		color: color-mix(in srgb, #00296b 70%, white);
	}

	.nq-overall {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding: 1rem;
		border-radius: 0.8rem;
		background: color-mix(in srgb, #1b75e0 5%, white);
	}

	.nq-overall .ex-note {
		margin: 0;
	}

	.nq-overall .ex-actions:empty {
		display: none;
	}

	.nq-layers {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-height: 0;
		padding: 1.25rem 1.25rem 1.5rem;
		overflow-y: auto;
		border-right: 1px solid color-mix(in srgb, #00296b 10%, white);
		background: color-mix(in srgb, #00296b 2%, white);
	}

	.nq-layers > :global(*) {
		flex-shrink: 0;
	}

	.nq-layers h2 {
		margin: 0 0 0.3rem;
		font-size: 1.05rem;
	}

	.nq-layer {
		border: 1px solid color-mix(in srgb, #00296b 10%, white);
		border-radius: 0.7rem;
		background: white;
		overflow: hidden;
	}

	.nq-layer[open] {
		border-color: color-mix(in srgb, #1b75e0 30%, white);
		box-shadow: 0 6px 18px -12px rgb(0 41 107 / 35%);
	}

	.nq-layer summary {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto auto;
		align-items: center;
		gap: 0.3rem 0.6rem;
		padding: 0.7rem 0.8rem;
		cursor: pointer;
		list-style: none;
	}

	.nq-layer summary::-webkit-details-marker {
		display: none;
	}

	.nq-layer summary:hover {
		background: color-mix(in srgb, #1b75e0 4%, white);
	}

	.nq-swatch {
		width: 0.75rem;
		height: 0.75rem;
		border-radius: 0.2rem;
	}

	.nq-name {
		font-size: 0.88rem;
		font-weight: 700;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.nq-status {
		font-size: 0.72rem;
		font-variant-numeric: tabular-nums;
		color: color-mix(in srgb, #00296b 60%, white);
		white-space: nowrap;
	}

	.nq-layer.done .nq-status {
		color: #15803d;
		font-weight: 600;
	}

	.nq-layer.failed .nq-status {
		color: #b91c1c;
		font-weight: 600;
	}

	.nq-chev {
		width: 1rem;
		height: 1rem;
		color: color-mix(in srgb, #00296b 50%, white);
		transition: transform 0.15s;
	}

	.nq-layer[open] .nq-chev {
		transform: rotate(180deg);
	}

	.nq-bar {
		grid-column: 1 / -1;
		height: 4px;
		border-radius: 999px;
		background: color-mix(in srgb, #00296b 8%, white);
		overflow: hidden;
	}

	.nq-bar span {
		display: block;
		height: 100%;
		border-radius: inherit;
		transition: width 0.3s;
	}

	/* Small pictures on the left, the description on the right */
	.nq-body {
		display: grid;
		grid-template-columns: 7.5rem minmax(0, 1fr);
		align-items: start;
		gap: 0.75rem;
		padding: 0 0.8rem 0.9rem;
	}

	.nq-pics,
	.nq-text {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-width: 0;
	}

	.nq-summary {
		margin: 0;
		font-size: 0.82rem;
		line-height: 1.5;
	}

	.nq-body figure {
		margin: 0;
	}

	.nq-body img {
		display: block;
		width: 100%;
		height: auto;
		border: 1px solid color-mix(in srgb, #00296b 10%, white);
		border-radius: 0.5rem;
	}

	.nq-body figcaption {
		margin: 0.2rem 0 0;
		font-size: 0.65rem;
		color: color-mix(in srgb, #00296b 55%, white);
	}

	.nq-facts {
		display: grid;
		gap: 0.35rem;
		margin: 0;
		font-size: 0.75rem;
	}

	.nq-facts div {
		display: grid;
		grid-template-columns: 4.5rem minmax(0, 1fr);
		gap: 0.5rem;
	}

	.nq-facts dt {
		font-weight: 700;
		color: color-mix(in srgb, #00296b 55%, white);
	}

	.nq-facts dd {
		margin: 0;
		line-height: 1.45;
	}

	.nq-facts a {
		color: #1b75e0;
	}

	@media (max-width: 860px) {
		.ex {
			height: auto;
			min-height: calc(100dvh - var(--app-nav-h, 3.6rem));
		}
		.ex:has(.np),
		.ex:has(.nq) {
			overflow: visible;
		}
		.np,
		.nq {
			/* minmax(0, …) so a long area name cannot widen the page past the screen */
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: 22rem auto auto;
			height: auto;
		}
		.np-side,
		.nq-side,
		.nq-layers {
			overflow: visible;
			border-right: 0;
		}
		.np-map {
			order: -1;
			min-height: 22rem;
		}
	}

	.ex-label {
		font-size: 0.68rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: color-mix(in srgb, #00296b 60%, white);
	}








	.ex-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.8rem;
		margin-top: 0.2rem;
	}

	.ex-btn {
		border: 0;
		border-radius: 0.5rem;
		background: #00296b;
		color: white;
		font: inherit;
		font-size: 0.85rem;
		font-weight: 600;
		padding: 0.6rem 1.1rem;
		cursor: pointer;
	}

	.ex-btn:hover {
		background: #1b75e0;
	}

	.ex-link {
		border: 0;
		background: none;
		padding: 0;
		font: inherit;
		font-size: 0.78rem;
		font-weight: 600;
		color: #1b75e0;
		cursor: pointer;
		text-align: left;
	}

	.ex-link:hover {
		text-decoration: underline;
	}

	.ex-overall-head {
		display: flex;
		justify-content: space-between;
		font-size: 0.85rem;
		margin-bottom: 0.4rem;
	}

	.ex-bar {
		height: 0.55rem;
		border-radius: 999px;
		background: color-mix(in srgb, #00296b 9%, white);
		overflow: hidden;
	}


	.ex-bar span {
		display: block;
		height: 100%;
		background: #1b75e0;
		transition: width 0.4s;
	}







	.ex-task-error,
	.ex-error {
		color: #b91c1c;
	}

	.ex-task-error {
		margin: 0.25rem 0 0;
		font-size: 0.7rem;
	}

	.ex-error {
		margin: 0.9rem 0 0;
		font-size: 0.82rem;
	}

	.ex-warn {
		margin: 0;
		font-size: 0.75rem;
		color: #b45309;
	}

	.ex-note {
		margin: 0.9rem 0 0;
		font-size: 0.72rem;
		line-height: 1.5;
		color: color-mix(in srgb, #00296b 55%, white);
	}


	.side-block {
		background: white;
		border: 1px solid color-mix(in srgb, #00296b 10%, white);
		border-radius: 0.6rem;
		padding: 0.85rem;
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		font-family: 'Montserrat', sans-serif;
		color: #00296b;
		font-size: 0.8rem;
	}

	.side-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.side-meta {
		font-size: 0.72rem;
		color: color-mix(in srgb, #00296b 65%, white);
	}

	.side-block .ex-link {
		margin-top: 0.3rem;
	}
</style>

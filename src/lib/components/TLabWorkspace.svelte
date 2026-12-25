<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';
	import TLabMap from '$lib/components/TLabMap.svelte';
	import TLabFeaturePanel from '$lib/components/TLabFeaturePanel.svelte';
	import TLabSection from '$lib/components/TLabSection.svelte';
	import TLabWaterPanel from '$lib/components/TLabWaterPanel.svelte';
	import TLabEtPanel from '$lib/components/TLabEtPanel.svelte';
	import TLabSmPanel from '$lib/components/TLabSmPanel.svelte';
	import TLabReachPanel from '$lib/components/TLabReachPanel.svelte';
	import { AET_COLORS, CANAL_KINDS, CANAL_KIND_ORDER, REACH_GROUPS, REACH_GROUP_ORDER, TLabReach, canalKind, fmt1, fmtHa as fmtReachHa, groupColor, groupHa, mainGroup, reachFill, type ReachCode } from '$lib/tlabReach.svelte';
	import TLabCropPanel from '$lib/components/TLabCropPanel.svelte';
	import TLabGapiPanel from '$lib/components/TLabGapiPanel.svelte';
	import TLabWaterDistrictPanel from '$lib/components/TLabWaterDistrictPanel.svelte';
	import TLabRevenuePanel from '$lib/components/TLabRevenuePanel.svelte';
	import TLabRevenueCellPanel from '$lib/components/TLabRevenueCellPanel.svelte';
	import { REVENUE_EMPTY, REVENUE_PALETTE, TLabMarket, compactRupees, formatRupees } from '$lib/tlabMarket.svelte';
	import TLabCropStage from '$lib/components/TLabCropStage.svelte';
	import { stageContext } from '$lib/tlabStage';
	import TLabWaterControls, { type WaterCropSource } from '$lib/components/TLabWaterControls.svelte';
	import TLabMapHud from '$lib/components/TLabMapHud.svelte';
	import { fmt, fmtAcres } from '$lib/components/cropcalc/format';
	import { TLabWater, WATER_PALETTE, seasonParts } from '$lib/tlabWater.svelte';
	import { SM_BREAKS, SM_LUT, SM_PALETTE, TLabSoil, smColor, smFromByte } from '$lib/tlabSoil.svelte';
	import { FOCUS_BREAKS, TLabCrops, coverageOpacity, cropText, fmtHa, focusRamp, primaryKn } from '$lib/tlabCrops.svelte';
	import { TLabGapi, pinGapiLegend } from '$lib/tlabGapi.svelte';
	import {
		LAYERS,
		DPRVI_BASE,
		CANAL_TYPES,
		ET_COLORS,
		PCP_COLORS,
		NPP_COLORS,
		TBP_COLORS,
		GBWP_COLORS,
		cropColor,
		fieldSeasonCrop,
		formatAcres,
		formatCropLabel,
		geometryCenter,
		monthRange,
		AREA_CELL,
		AREA_TOKEN,
		fitsAreaView,
		pointInGeometry,
		type EtPoint,
		type AgriCellResponse,
		type AgriFeature,
		type AluType
	} from '$lib/tlab';
	import { TLabWaporLayer } from '$lib/tlabWapor.svelte';
	import type { Snippet } from 'svelte';
	import { waporExtentParam } from '$lib/tlab';
	import { regionSlug, waterSnapshotFromCells, type ExplorerRegion, type LoadTask } from '$lib/explorerRegion.svelte';
	import type { RegionCell } from '$lib/regionBudget';

	interface Props {
		/**
		 * Explorer mode: an uploaded boundary anywhere in India instead of Raichur. The crop survey,
		 * soil moisture, villages and canals (Raichur-only data) are left out.
		 */
		explorer?: boolean;
		/** Explorer region; null until a boundary is uploaded */
		region?: ExplorerRegion | null;
		/** Explorer: boundary upload controls at the top of the sidebar */
		regionPanel?: Snippet;
		/** Explorer: Google ALU crop totals per cell, fetched before the workspace opens */
		regionCells?: RegionCell[];
		/** Explorer: WaPOR downloads still running after the workspace opens, keyed by product */
		layerLoads?: LoadTask[];
	}

	let { explorer = false, region = null, regionPanel, regionCells = [], layerLoads = [] }: Props = $props();

	/** Section header progress for a WaPOR product that is still downloading for the explorer region */
	function layerProgress(product: string): { label: string; fraction: number } | null {
		const t = layerLoads.find((l) => l.key === product);
		if (!t || t.status !== 'loading') return null;
		if (!t.total) return { label: 'Preparing download…', fraction: 0 };
		return {
			label: `Downloading ${t.done.toLocaleString('en-IN')} / ${t.total.toLocaleString('en-IN')} ${t.unit}, newest first`,
			fraction: t.done / t.total
		};
	}
	const regionName = $derived(explorer ? (region?.name ?? 'Uploaded region') : 'Raichur district');

	let grid = $state.raw<GeoJSON.FeatureCollection | null>(null);
	let boundary = $state.raw<GeoJSON.FeatureCollection | null>(null);
	let geometryError = $state<string | null>(null);

	let selectedCellId = $state<string | null>(null);
	/** Explorer: a small area shown as its farm plots, with the whole area as the selection */
	const areaMode = $derived(selectedCellId === AREA_CELL);
	/** Explorer: whether this area is small enough for the plot view (see fitsAreaView) */
	const areaFits = $derived(explorer && fitsAreaView(regionCells));
	/** Centre and bounding ring of the region, standing in for a cell's in the whole-area view */
	const areaCenter = $derived.by(() => {
		if (!region) return null;
		const [w, s, e, n] = region.bounds;
		return { lat: (s + n) / 2, lng: (w + e) / 2 };
	});
	const areaRing = $derived.by((): [number, number][] | null => {
		if (!region) return null;
		const [w, s, e, n] = region.bounds;
		return [[w, s], [e, s], [e, n], [w, n], [w, s]];
	});
	let data = $state.raw<AgriCellResponse | null>(null);
	let loading = $state(false);
	let fetchError = $state<string | null>(null);
	let includeNonAg = $state(true);

	let visible = $state<Record<AluType, boolean>>({
		field: true,
		dug_well: true,
		farm_pond: true,
		other_water: true,
		trees: true
	});
	let showBoundary = $state(true);
	let showGrid = $state(true);
	let canals = $state.raw<GeoJSON.FeatureCollection | null>(null);
	let showCanals = $state(true);

	let openSec = $state({
		water: true,
		revenue: false,
		landscape: false,
		et: false,
		etWapor: false,
		pcp: false,
		npp: false,
		tbp: false,
		gbwp: false,
		sm: false,
		reach: false,
		crops: false,
		boundaries: false,
		villages: false,
		canals: false,
		grid: false
	});


	let selectedFeature = $state.raw<AgriFeature | null>(null);

	let wucs = $state.raw<GeoJSON.FeatureCollection | null>(null);
	let showWucs = $state(true);

	const CANAL_KEY = [1, 3, 4, 5].map((t) => CANAL_TYPES[t]);

	const boundariesOn = $derived(showBoundary || (wucs != null && showWucs));
	function setBoundaries(on: boolean) {
		showBoundary = on;
		showWucs = on;
	}

	type LayerSource = { label: string; href?: string };
	const AGRI_SOURCE: LayerSource = {
		label: 'Google Agricultural Understanding API',
		href: 'https://developers.google.com/agricultural-understanding/api'
	};
	const SOURCES: Record<string, LayerSource[]> = {
		water: [AGRI_SOURCE, { label: 'WELL Labs crop water budgets (CSV)', href: '/total_water_needed.csv' }],
		landscape: [AGRI_SOURCE],
		revenue: [
			AGRI_SOURCE,
			{ label: 'Agmarknet mandi prices (data.gov.in)', href: 'https://www.data.gov.in/resource/variety-wise-daily-market-prices-data-commodity' },
			{ label: 'DES district crop yields', href: 'https://desagri.gov.in/' }
		],
		et: [
			{
				label: 'NRSC/ISRO Bhuvan NHP actual evapotranspiration (SNPP-VIIRS)',
				href: 'https://bhuvan.nrsc.gov.in/nhpgs/nhp_evapotranspiration/wms'
			}
		],
		etWapor: [
			{
				label: 'FAO WaPOR v3 Level 1 actual evapotranspiration and interception (L1-AETI-M)',
				href: 'https://www.fao.org/in-action/remote-sensing-for-water-productivity/wapor/en'
			}
		],
		pcp: [
			{
				label: 'FAO WaPOR v3 Level 1 precipitation (L1-PCP-M, CHIRPS)',
				href: 'https://www.fao.org/in-action/remote-sensing-for-water-productivity/wapor/en'
			},
			{ label: 'CHIRPS (Climate Hazards Center)', href: 'https://www.chc.ucsb.edu/data/chirps' }
		],
		npp: [
			{
				label: 'FAO WaPOR v3 Level 1 net primary production (L1-NPP-M)',
				href: 'https://www.fao.org/in-action/remote-sensing-for-water-productivity/wapor/en'
			}
		],
		tbp: [
			{
				label: 'FAO WaPOR v3 Level 1 total biomass production (L1-TBP-A)',
				href: 'https://www.fao.org/in-action/remote-sensing-for-water-productivity/wapor/en'
			}
		],
		gbwp: [
			{
				label: 'FAO WaPOR v3 Level 1 gross biomass water productivity (L1-GBWP-A)',
				href: 'https://www.fao.org/in-action/remote-sensing-for-water-productivity/wapor/en'
			}
		],
		sm: [
			{
				label: 'Sentinel-1 RTC (10 m) on Microsoft Planetary Computer',
				href: 'https://planetarycomputer.microsoft.com/dataset/sentinel-1-rtc'
			},
			{ label: 'WELL Labs relative soil moisture (change detection); not published as a public product' }
		],
		reach: [
			{ label: 'WELL Labs TLBC water map (11 Dec 2026)', href: 'https://d54-water-map.vercel.app' },
			{ label: 'MODIS plant water use and Sentinel-2 greenness, rabi (Jan–Mar) 2019-20 to 2024-25' },
			{ label: 'Farm field outlines: Google Agricultural Understanding API, through T-Lab' },
			{ label: 'Distributary lines: India-WRIS', href: 'https://indiawris.gov.in/wris/' }
		],
		crops: [
			{ label: 'Karnataka crop survey (Dept. of Agriculture)', href: 'https://cropsurvey.karnataka.gov.in/' },
			{ label: 'WELL Labs Raichur FRUITS scrape (raichur_raw on S3); not a public catalog' },
			{ label: 'KGIS cadastral maps (KSRSAC)', href: 'https://kgis.ksrsac.in/kgismaps2/rest/services/CadastralData_Admin/Dynamic_CadastralData_Admin/MapServer' }
		],
		villages: [
			{ label: 'KGIS village boundaries (KSRSAC)', href: 'https://kgis.ksrsac.in/kgismaps2/rest/services/CadastralData_Admin/Dynamic_CadastralData_Admin/MapServer/4' }
		],
		boundaries: [{ label: 'WELL Labs project files (Raichur_DT.geojson, TLBC D-95 WUCS boundary); not published online' }],
		canals: [
			{ label: 'WELL Labs project file (Raichur_Canal.gpkg); not published online' },
			{ label: 'canal types per India-WRIS', href: 'https://indiawris.gov.in/wris/' }
		],
		grid: [{ label: 'S2 Geometry, level 13 (the Google API’s cell grid)', href: 'https://s2geometry.io/devguide/s2cell_hierarchy' }]
	};
	const RESOLUTION: Record<string, string> = {
		water: 'S2 level 13 (~1.3 km); plot outlines from Google ALU',
		landscape: 'Field polygons in the selected S2 level-13 cell',
		revenue: 'Per S2 level-13 cell (~1.3 km) and per plot; prices per mandi, yields per district',
		et: '750 m, monthly (SNPP-VIIRS energy balance)',
		etWapor: '300 m, monthly (WaPOR v3 L1-AETI-M)',
		pcp: '~5 km, monthly (WaPOR v3 L1-PCP-M / CHIRPS)',
		npp: '300 m, monthly (WaPOR v3 L1-NPP-M)',
		tbp: '300 m, annual (WaPOR v3 L1-TBP-A)',
		gbwp: '300 m, annual (WaPOR v3 L1-GBWP-A)',
		sm: '250 m (from 10 m Sentinel-1 RTC)',
		reach: 'Distributary land parts (laterals or km stretches); farm fields after a cell click',
		crops: 'Survey-number extents from raichur_raw on S3; parcels after a cell click',
		boundaries: 'Vector (district / WUCS)',
		villages: 'KGIS village polygons',
		canals: 'Vector (India-WRIS canal types)',
		grid: 'S2 level 13 (~1.3 km)'
	};

	const water = new TLabWater();
	const market = new TLabMarket();
	const npp = new TLabWaporLayer('npp', 'month');
	const tbp = new TLabWaporLayer('tbp', 'year');
	const gbwp = new TLabWaporLayer('gbwp', 'year');
	onDestroy(() => {
		water.destroy();
		market.destroy();
		etSeriesController?.abort();
		waporSeriesController?.abort();
		pcpSeriesController?.abort();
		npp.abort();
		tbp.abort();
		gbwp.abort();
	});
	let waterPanelHidden = $state(false);
	let revenuePanelHidden = $state(false);
	let waterCropSource = $state<WaterCropSource>('gapi');
	onMount(() => {
		if (!explorer) void water.load();
	});

	/** Data layers colour the whole district, so only one is shown at a time */
	/** Flip to restore the NRSC Bhuvan ET sidebar layer (API still lives in api/hydro.py). */
	const SHOW_NRSC_ET = false;
	type DataLayer = 'water' | 'revenue' | 'landscape' | 'et' | 'etWapor' | 'pcp' | 'npp' | 'tbp' | 'gbwp' | 'sm' | 'reach' | 'crops';
	let dataLayer = $state<DataLayer | null>('landscape');
	const showWater = $derived(dataLayer === 'water');
	const showRevenue = $derived(dataLayer === 'revenue');
	const showLandscape = $derived(dataLayer === 'landscape');
	const showEt = $derived(dataLayer === 'et');
	const showEtWapor = $derived(dataLayer === 'etWapor');
	const showPcp = $derived(dataLayer === 'pcp');
	const showNpp = $derived(dataLayer === 'npp');
	const showTbp = $derived(dataLayer === 'tbp');
	const showGbwp = $derived(dataLayer === 'gbwp');
	const showSm = $derived(dataLayer === 'sm');
	const showReach = $derived(dataLayer === 'reach');
	const showCrops = $derived(dataLayer === 'crops');
	const hydroLayers = ['et', 'etWapor', 'pcp', 'npp', 'tbp', 'gbwp'] as const;

	function setDataLayer(layer: DataLayer, on: boolean) {
		dataLayer = on ? layer : dataLayer === layer ? null : dataLayer;
		if (dataLayer !== 'landscape') selectedFeature = null;
		if (!on) return;
		for (const k of ['water', 'revenue', 'landscape', 'et', 'etWapor', 'pcp', 'npp', 'tbp', 'gbwp', 'sm', 'reach', 'crops'] as const)
			openSec[k] = k === layer;
		if ((hydroLayers as readonly string[]).includes(layer)) etPanelHidden = false;
		if (layer === 'water') waterPanelHidden = false;
		if (layer === 'revenue') revenuePanelHidden = false;
		if (layer === 'sm') smPanelHidden = false;
		if (layer === 'reach') reachPanelHidden = false;
		if (layer === 'crops') cropPanelHidden = false;
		if (layer === 'water' && water.status === 'error' && !explorer) void water.load();
	}

	const waterFromGapi = $derived(showWater && waterCropSource === 'gapi');
	const waterFromSurvey = $derived(showWater && waterCropSource === 'survey');
	const waterFills = $derived(waterFromGapi && water.totals ? water.fills : null);
	const waterCellShown = $derived(waterFromGapi && selectedCellId != null && water.cellId === selectedCellId);
	const revenueCellShown = $derived(showRevenue && selectedCellId != null && water.cellId === selectedCellId);
	const revenuePlots = $derived(revenueCellShown && water.processed ? market.plotRevenue(water.plots) : null);
	const revenuePlotColors = $derived(
		revenuePlots ? market.plotColors(revenuePlots, water.viewMode, water.cropColors) : new Map<string, string>()
	);
	/** Map legend for the clicked cell's plots, following the panel's Crop level / Overall / Individual plots tab */
	const revenueCellLegend = $derived.by(() => {
		if (!revenuePlots) return null;
		if (water.viewMode === 'plot') {
			const b = market.plotBreaks(revenuePlots);
			return { items: [], ramp: REVENUE_PALETTE, ticks: b.map((v) => compactRupees(v)), note: 'Plots by gross revenue, ₹. Grey: no priced crop.' };
		}
		if (water.viewMode === 'overall') {
			return {
				items: [
					{ color: REVENUE_PALETTE[2], label: 'Plot with revenue', count: formatRupees(revenuePlots.reduce((s, p) => s + p.revenue, 0)) },
					{ color: REVENUE_EMPTY, label: 'No priced crop', count: String(revenuePlots.filter((p) => !p.priced).length) }
				],
				ramp: [],
				ticks: [],
				note: 'Cell total across all plots.'
			};
		}
		const byCrop = new Map<string, number>();
		for (const p of revenuePlots) byCrop.set(p.crop, (byCrop.get(p.crop) ?? 0) + p.revenue);
		return {
			items: [...byCrop]
				.sort((a, b) => b[1] - a[1])
				.map(([crop, rs]) => ({ color: water.cropColors.get(crop) ?? REVENUE_EMPTY, label: crop, count: rs > 0 ? formatRupees(rs) : 'no price' })),
			ramp: [],
			ticks: [],
			note: 'Plots by crop; click a crop or plot for its revenue.'
		};
	});
	const waterPlots = $derived(waterCellShown || revenueCellShown ? water.processed : null);
	const mapVisible = $derived.by(() => {
		const out = { ...visible };
		for (const l of LAYERS) out[l.type] = showLandscape && visible[l.type];
		return out;
	});
	$effect(() => {
		const id = selectedCellId;
		if (!(waterFromGapi || showRevenue) || !id || !boundary || !(id === AREA_CELL || water.cellIds.has(id))) return;
		untrack(() => {
			if (water.cellId === id) return;
			waterPanelHidden = false;
			revenuePanelHidden = false;
			void water.loadCell(id, boundary!);
		});
	});

	function waterTooltip(id: string): string | null {
		const m3 = water.byCell.get(id);
		if (m3 == null) return null;
		return `<strong>${fmt(m3)} m³</strong> · ${water.seasonKey}<br><span style="color:#64748b">Click for plot-level water budget</span>`;
	}

	/** Map click on a plot: its crop group in Crop level view, otherwise the plot itself */
	function selectWaterPlot(id: string) {
		selectedFeature = null;
		waterPanelHidden = false;
		revenuePanelHidden = false;
		if (water.viewMode === 'group') {
			const crop = water.plots.find((p) => p.id === id)?.crop ?? null;
			water.selectedCrop = water.selectedCrop === crop ? null : crop;
			return;
		}
		water.viewMode = 'plot';
		water.selectedCrop = null;
		water.selectedPlot = id;
	}

	function runWaterExport(task: () => void) {
		try {
			task();
		} catch (e) {
			reportError(e instanceof Error ? e.message : 'Export failed.');
		}
	}


	function formatDay(iso: string): string {
		return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', {
			day: 'numeric',
			month: 'short',
			year: 'numeric'
		});
	}

	let etRange = $state<{ first: string; latest: string } | null>(null);
	let etRangeError = $state<string | null>(null);
	let etIdx = $state(0);
	let etOpacity = $state(0.7);
	const etMonths = $derived(etRange ? monthRange(etRange.first, etRange.latest) : []);
	const etMonth = $derived(etMonths[etIdx] ?? null);

	let etSeries = $state.raw<EtPoint[] | null>(null);
	let etSeriesLoading = $state(false);
	let etSeriesError = $state<string | null>(null);
	let etSeriesKey = '';
	let etSeriesController: AbortController | null = null;

	const soil = new TLabSoil();
	let smPanelHidden = $state(false);
	let smOpacity = $state(0.85);
	/** Slider position while dragging; the map pass is committed on release */
	let smIdx = $state(0);
	$effect(() => {
		smIdx = soil.idx;
	});

	function formatMonth(ym: string): string {
		return new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
	}

	function formatPeriod(period: string): string {
		return period.length === 4 ? period : formatMonth(period);
	}

	function fmtTbp(v: number): string {
		return Math.round(v).toLocaleString('en-IN');
	}

	function stepEt(delta: number) {
		etIdx = Math.min(etMonths.length - 1, Math.max(0, etIdx + delta));
	}

	let waporRange = $state<{ first: string; latest: string } | null>(null);
	let waporRangeError = $state<string | null>(null);
	let waporIdx = $state(0);
	let waporOpacity = $state(0.7);
	const waporMonths = $derived(waporRange ? monthRange(waporRange.first, waporRange.latest) : []);
	const waporMonth = $derived(waporMonths[waporIdx] ?? null);

	let waporSeries = $state.raw<EtPoint[] | null>(null);
	let waporSeriesLoading = $state(false);
	let waporSeriesError = $state<string | null>(null);
	let waporSeriesKey = '';
	let waporSeriesController: AbortController | null = null;

	function stepWapor(delta: number) {
		waporIdx = Math.min(waporMonths.length - 1, Math.max(0, waporIdx + delta));
	}

	let pcpRange = $state<{ first: string; latest: string } | null>(null);
	let pcpRangeError = $state<string | null>(null);
	let pcpIdx = $state(0);
	let pcpOpacity = $state(0.7);
	const pcpMonths = $derived(pcpRange ? monthRange(pcpRange.first, pcpRange.latest) : []);
	const pcpMonth = $derived(pcpMonths[pcpIdx] ?? null);

	let pcpSeries = $state.raw<EtPoint[] | null>(null);
	let pcpSeriesLoading = $state(false);
	let pcpSeriesError = $state<string | null>(null);
	let pcpSeriesKey = '';
	let pcpSeriesController: AbortController | null = null;

	function stepPcp(delta: number) {
		pcpIdx = Math.min(pcpMonths.length - 1, Math.max(0, pcpIdx + delta));
	}

	function setSmIdx(i: number) {
		soil.idx = Math.min(soil.passes.length - 1, Math.max(0, i));
	}

	const cellCenter = $derived.by(() => {
		if (areaMode) return areaCenter;
		if (!selectedCellId || !grid) return null;
		const f = grid.features.find((g) => g.properties?.cellId === selectedCellId);
		const c = f ? geometryCenter(f.geometry) : null;
		return c ? { lat: c[0], lng: c[1] } : null;
	});

	async function loadEtSeries(lat: number, lng: number, first: string, latest: string) {
		etSeriesController?.abort();
		const ctrl = new AbortController();
		etSeriesController = ctrl;
		etSeriesLoading = true;
		etSeriesError = null;
		etSeries = null;
		try {
			const params = new URLSearchParams({
				lat: lat.toFixed(5),
				lng: lng.toFixed(5),
				start: first,
				end: latest
			});
			const res = await fetch(`/fwa-api/hydro/et/series?${params}`, { signal: ctrl.signal, cache: 'no-store' });
			const body = await res.json().catch(() => null);
			if (!res.ok) throw new Error(errorMessage(res.status, body));
			if (etSeriesController !== ctrl) return;
			const series = body.series as EtPoint[];
			etSeries = series;
			if (etIdx === etMonths.length - 1) {
				const lastOk = [...series].reverse().find((p) => p.value != null);
				const idx = lastOk ? etMonths.indexOf(lastOk.month) : -1;
				if (idx >= 0) etIdx = idx;
			}
		} catch (e) {
			if (ctrl.signal.aborted) return;
			etSeriesError = e instanceof Error ? e.message : String(e);
			etSeriesKey = '';
		} finally {
			if (etSeriesController === ctrl) etSeriesLoading = false;
		}
	}

	$effect(() => {
		if (!cellCenter) {
			etSeriesController?.abort();
			etSeriesKey = '';
			etSeries = null;
			etSeriesLoading = false;
			return;
		}
		if (!showEt || !etRange) return;
		const { lat, lng } = cellCenter;
		const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
		if (key === etSeriesKey) return;
		etSeriesKey = key;
		void loadEtSeries(lat, lng, etRange.first, etRange.latest);
	});

	async function loadWaporSeries(lat: number, lng: number, first: string, latest: string) {
		waporSeriesController?.abort();
		const ctrl = new AbortController();
		waporSeriesController = ctrl;
		waporSeriesLoading = true;
		waporSeriesError = null;
		waporSeries = null;
		try {
			const params = new URLSearchParams({
				lat: lat.toFixed(5),
				lng: lng.toFixed(5),
				start: first,
				end: latest
			});
			if (waporExtent) params.set('extent', waporExtent);
			while (!ctrl.signal.aborted) {
				const res = await fetch(`/fwa-api/hydro/wapor/series?${params}`, {
					signal: ctrl.signal,
					cache: 'no-store'
				});
				const body = await res.json().catch(() => null);
				if (!res.ok) throw new Error(errorMessage(res.status, body));
				if (waporSeriesController !== ctrl) return;
				const series = body.series as EtPoint[];
				waporSeries = series;
				if (waporIdx === waporMonths.length - 1) {
					const lastOk = [...series].reverse().find((p) => p.value != null);
					const idx = lastOk ? waporMonths.indexOf(lastOk.month) : -1;
					if (idx >= 0) waporIdx = idx;
				}
				if (body.complete) break;
				await new Promise<void>((resolve, reject) => {
					const t = setTimeout(resolve, 2000);
					ctrl.signal.addEventListener(
						'abort',
						() => {
							clearTimeout(t);
							reject(new DOMException('Aborted', 'AbortError'));
						},
						{ once: true }
					);
				});
			}
		} catch (e) {
			if (ctrl.signal.aborted) return;
			waporSeriesError = e instanceof Error ? e.message : String(e);
			waporSeriesKey = '';
		} finally {
			if (waporSeriesController === ctrl) waporSeriesLoading = false;
		}
	}

	$effect(() => {
		if (!cellCenter) {
			waporSeriesController?.abort();
			waporSeriesKey = '';
			waporSeries = null;
			waporSeriesLoading = false;
			return;
		}
		if (!showEtWapor || !waporRange) {
			waporSeriesController?.abort();
			if (!showEtWapor) waporSeriesKey = '';
			return;
		}
		const { lat, lng } = cellCenter;
		const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
		if (key === waporSeriesKey) return;
		waporSeriesKey = key;
		void loadWaporSeries(lat, lng, waporRange.first, waporRange.latest);
	});

	async function loadPcpSeries(lat: number, lng: number, first: string, latest: string) {
		pcpSeriesController?.abort();
		const ctrl = new AbortController();
		pcpSeriesController = ctrl;
		pcpSeriesLoading = true;
		pcpSeriesError = null;
		pcpSeries = null;
		try {
			const params = new URLSearchParams({
				product: 'pcp',
				lat: lat.toFixed(5),
				lng: lng.toFixed(5),
				start: first,
				end: latest
			});
			if (waporExtent) params.set('extent', waporExtent);
			while (!ctrl.signal.aborted) {
				const res = await fetch(`/fwa-api/hydro/wapor/series?${params}`, {
					signal: ctrl.signal,
					cache: 'no-store'
				});
				const body = await res.json().catch(() => null);
				if (!res.ok) throw new Error(errorMessage(res.status, body));
				if (pcpSeriesController !== ctrl) return;
				const series = body.series as EtPoint[];
				pcpSeries = series;
				if (pcpIdx === pcpMonths.length - 1) {
					const lastOk = [...series].reverse().find((p) => p.value != null);
					const idx = lastOk ? pcpMonths.indexOf(lastOk.month) : -1;
					if (idx >= 0) pcpIdx = idx;
				}
				if (body.complete) break;
				await new Promise<void>((resolve, reject) => {
					const t = setTimeout(resolve, 2000);
					ctrl.signal.addEventListener(
						'abort',
						() => {
							clearTimeout(t);
							reject(new DOMException('Aborted', 'AbortError'));
						},
						{ once: true }
					);
				});
			}
		} catch (e) {
			if (ctrl.signal.aborted) return;
			pcpSeriesError = e instanceof Error ? e.message : String(e);
			pcpSeriesKey = '';
		} finally {
			if (pcpSeriesController === ctrl) pcpSeriesLoading = false;
		}
	}

	$effect(() => {
		if (!cellCenter) {
			pcpSeriesController?.abort();
			pcpSeriesKey = '';
			pcpSeries = null;
			pcpSeriesLoading = false;
			return;
		}
		if (!showPcp || !pcpRange) {
			pcpSeriesController?.abort();
			if (!showPcp) pcpSeriesKey = '';
			return;
		}
		const { lat, lng } = cellCenter;
		const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
		if (key === pcpSeriesKey) return;
		pcpSeriesKey = key;
		void loadPcpSeries(lat, lng, pcpRange.first, pcpRange.latest);
	});

	$effect(() => {
		if (!cellCenter) {
			npp.stopSeries();
			return;
		}
		if (!showNpp || !npp.range) {
			npp.stopSeries(!showNpp);
			return;
		}
		npp.startSeries(cellCenter.lat, cellCenter.lng);
	});

	$effect(() => {
		if (!cellCenter) {
			tbp.stopSeries();
			return;
		}
		if (!showTbp || !tbp.range) {
			tbp.stopSeries(!showTbp);
			return;
		}
		tbp.startSeries(cellCenter.lat, cellCenter.lng);
	});

	$effect(() => {
		if (!cellCenter) {
			gbwp.stopSeries();
			return;
		}
		if (!showGbwp || !gbwp.range) {
			gbwp.stopSeries(!showGbwp);
			return;
		}
		gbwp.startSeries(cellCenter.lat, cellCenter.lng);
	});

	$effect(() => {
		if (showSm) untrack(() => void soil.load());
	});

	function smLabel(byte: number): string | null {
		const v = smFromByte(byte);
		return v == null ? null : `Soil wetness <strong>${v}%</strong>`;
	}

	const reach = new TLabReach();
	const REACH_NO_FILLS = new Map<string, string>();
	onDestroy(() => reach.clearCell());
	let reachPanelHidden = $state(false);
	let selectedReachPlot = $state<string | null>(null);
	$effect(() => {
		if (showReach) untrack(() => void reach.load());
	});
	// The selected cell's farm fields, once the layer and the cell are both in
	$effect(() => {
		const id = selectedCellId;
		const ready = showReach && reach.status === 'done';
		untrack(() => {
			if (ready && id && id !== AREA_CELL && reach.has(id)) void reach.loadCell(id);
			else if (!id || (ready && !reach.has(id))) reach.clearCell();
		});
	});
	$effect(() => {
		if (!showReach) {
			selectedReachPlot = null;
			untrack(() => reach.selectCanal(null));
		}
	});

	function openReachCanal(name: string | null) {
		reach.selectCanal(name);
		reachPanelHidden = false;
		const c = name ? reach.canals.find((x) => x.name === name) : null;
		if (c?.outline) mapRef?.zoomToGeo(c.outline, 14);
	}

	/** Distributary land: its answer this season; faded behind the opened one */
	function reachAreaStyle(canal: string) {
		const k = reach.kinds.get(canal) ?? null;
		const fill = k ? CANAL_KINDS[k].color : '#e5e7eb';
		// With a distributary open, clicks go through to the grid cells underneath
		const interactive = reach.canalName == null;
		if (reach.canalName === canal) return { color: '#00296b', weight: 2.5, opacity: 1, fillColor: fill, fillOpacity: 0, interactive };
		const faded = !interactive;
		return { color: '#ffffff', weight: 1, opacity: faded ? 0.5 : 0.8, fillColor: fill, fillOpacity: faded ? 0.2 : 0.6, interactive };
	}

	function reachPartStyle(props: Record<string, unknown>) {
		const code = (String(props.s ?? '')[reach.yearIdx] ?? '-') as ReachCode;
		// As on the water map: coloured by water use, at 0.6, nearly clear once the farm fields show
		const mm = (props.mm as (number | null)[] | null | undefined)?.[reach.yearIdx];
		const fill = reachFill(code, mm);
		return {
			color: '#ffffff',
			weight: 1,
			opacity: 0.7,
			fillColor: fill ?? '#ffffff',
			fillOpacity: fill ? (reachPlots ? 0.06 : 0.6) : 0,
			// The grid cells underneath take hover and clicks
			interactive: false
		};
	}
	const reachPlots = $derived(showReach && selectedCellId && reach.plotsCell === selectedCellId ? reach.plots : null);
	const reachCellHa = $derived(showReach && selectedCellId ? reach.cellYear(selectedCellId) : null);

	const smCellValue = $derived(
		showSm && selectedCellId && soil.status === 'done' ? soil.cellValue(selectedCellId) : null
	);
	const crops = new TLabCrops();
	let cropPanelHidden = $state(false);
	$effect(() => {
		if (showCrops || waterFromSurvey) untrack(() => void crops.load());
	});
	const gapi = new TLabGapi();
	onDestroy(() => gapi.abort());
	$effect(() => {
		gapi.seasonKey = water.seasonKey;
	});
	$effect(() => {
		const on = showLandscape || showRevenue;
		const b = boundary;
		if (on && b && !explorer) untrack(() => void gapi.load(b));
	});
	// Market revenue: crop hectares for the selected season, priced once per boundary
	$effect(() => {
		market.seasonKey = water.seasonKey;
		market.cells = water.seasonKey ? gapi.seasonCells(water.seasonKey) : new Map();
	});
	$effect(() => {
		const b = boundary;
		if (showRevenue && b) untrack(() => void market.load(b));
	});
	const cropFocus = $derived(crops.focus != null ? crops.groups[crops.focus] : null);
	/** Season picker: years, then the seasons that year has */
	const cropYears = $derived([...new Set(crops.seasons.map((s) => s.year))].sort((a, b) => b - a));
	const cropYearSeasons = $derived(crops.seasons.filter((s) => s.year === crops.season?.year));
	function setCropYear(year: number) {
		const same = crops.seasons.find((s) => s.year === year && s.kind === crops.season?.kind);
		crops.seasonKey = (same ?? crops.seasons.find((s) => s.year === year))?.key ?? crops.seasonKey;
	}
	function cropSeasonMatchingWater(key: string): string | null {
		const { season, year } = seasonParts(key);
		return (
			crops.seasons.find((s) => s.year === year && s.kind === season)?.key ??
			crops.seasons.find((s) => s.year === year)?.key ??
			null
		);
	}
	function waterSeasonMatchingCrop(year: number, kind: string): string | null {
		return water.seasons.find((s) => {
			const p = seasonParts(s.key);
			return p.year === year && p.season === kind;
		})?.key ?? null;
	}
	function setWaterCropSource(next: WaterCropSource) {
		waterCropSource = next;
		if (next === 'survey' && water.seasonKey) {
			const key = cropSeasonMatchingWater(water.seasonKey);
			if (key) crops.seasonKey = key;
		} else if (next === 'gapi' && crops.season) {
			const key = waterSeasonMatchingCrop(crops.season.year, crops.season.kind);
			if (key) water.setSeason(key);
		}
	}
	function setSurveyYear(year: number) {
		setCropYear(year);
		if (water.years.includes(year)) water.setYear(year);
	}
	function setSurveySeason(key: string) {
		crops.seasonKey = key;
		const s = crops.seasons.find((x) => x.key === key);
		if (!s) return;
		const match = waterSeasonMatchingCrop(s.year, s.kind);
		if (match) water.setSeason(match);
	}
	const surveyHudSeasons = $derived(cropYearSeasons.map((s) => ({ key: s.key, label: s.kind })));
	const surveyHudLegend = $derived(
		crops.district
			.filter((a) => !a.group.idle)
			.slice(0, 10)
			.map((a) => ({
				color: a.group.color,
				label: cropText(a.group),
				count: `${fmtHa(a.ha)} ha`
			}))
	);
	const landscapeYear = $derived(water.seasonKey ? seasonParts(water.seasonKey).year : null);
	const landscapeSeasons = $derived(
		(landscapeYear != null ? water.seasonsForYear(landscapeYear) : []).map((s) => {
			const p = seasonParts(s.key);
			return { key: s.key, label: `${p.season} · ${p.range}` };
		})
	);

	let villages = $state.raw<GeoJSON.FeatureCollection | null>(null);
	let showVillages = $state(true);
	$effect(() => {
		const g = grid;
		const v = villages;
		if (g && v) untrack(() => crops.bindCells(g, v));
	});
	const villageBoxes = $derived.by(() => {
		const out: [string, number, number, number, number][] = [];
		for (const f of villages?.features ?? []) {
			let [s, w, n, e] = [90, 180, -90, -180];
			const walk = (c: unknown): void => {
				if (typeof (c as number[])[0] !== 'number') {
					for (const d of c as unknown[]) walk(d);
					return;
				}
				const [x, y] = c as number[];
				[s, w, n, e] = [Math.min(s, y), Math.min(w, x), Math.max(n, y), Math.max(e, x)];
			};
			walk((f.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon).coordinates);
			out.push([String(f.properties?.code), s, w, n, e]);
		}
		return out;
	});
	const selectedCellRing = $derived.by(() => {
		if (areaMode) return areaRing;
		if (!selectedCellId || !grid) return null;
		const f = grid.features.find((g) => g.properties?.cellId === selectedCellId);
		const geom = f?.geometry;
		if (geom?.type === 'Polygon') return geom.coordinates[0] as [number, number][];
		if (geom?.type === 'MultiPolygon') return (geom.coordinates[0]?.[0] as [number, number][]) ?? null;
		return null;
	});
	const plotCodeKey = $derived.by(() => {
		if ((!showCrops && !waterFromSurvey) || crops.status !== 'done' || !selectedCellRing) return '';
		let s = 90,
			w = 180,
			n = -90,
			e = -180;
		for (const [x, y] of selectedCellRing) {
			s = Math.min(s, y);
			n = Math.max(n, y);
			w = Math.min(w, x);
			e = Math.max(e, x);
		}
		return villageBoxes
			.filter(([, vs, vw, vn, ve]) => vs <= n && vn >= s && vw <= e && ve >= w)
			.map(([code]) => code)
			.join(',');
	});
	const plotCodes = $derived(plotCodeKey ? plotCodeKey.split(',') : []);
	$effect(() => {
		const codes = plotCodes;
		if (codes.length) untrack(() => crops.loadPlots(codes));
	});
	const cropPlotsOn = $derived(
		Boolean(selectedCellId) && plotCodes.length > 0 && (showCrops || waterFromSurvey)
	);
	const cropPlots = $derived(cropPlotsOn ? crops.plotCollection(plotCodes, selectedCellRing) : null);
	const cropPlotFills = $derived(cropPlotsOn ? crops.plotFills(plotCodes) : new Map<string, string>());
	let selectedCropPlot = $state<string | null>(null);
	$effect(() => {
		if (!showCrops && !waterFromSurvey) selectedCropPlot = null;
	});
	const surveyHudNote = $derived(
		cropPlotsOn
			? 'Parcels take the colour of their largest crop.'
			: 'Colour is the largest crop; stronger fill where it covers more of the cell.'
	);

	const cellFills = $derived(
		showRevenue
			? market.status === 'done'
				? market.fills
				: null
			: showReach
			? // An open distributary: cells unfilled but live, so they hover and select
				reach.canalName
				? REACH_NO_FILLS
				: null
			: waterFromGapi
			? waterFills
			: showLandscape
				? landscapeFills
				: (showCrops || waterFromSurvey) && crops.status === 'done' && crops.fills.size
					? crops.fills
					: null
	);
	const cellTooltip = (id: string) =>
		showRevenue
			? market.tooltip(id)
			: showReach
			? reach.tooltip(id)
			: showCrops || waterFromSurvey ? crops.tooltip(id) : showLandscape ? landscapeTooltip(id) : waterTooltip(id);
	const smRaster = $derived(showSm ? soil.frame : null);
	let etPanelHidden = $state(false);
	const etCellValue = $derived(etMonth ? (etSeries?.find((p) => p.month === etMonth) ?? null) : null);
	const waporCellValue = $derived(
		waporMonth ? (waporSeries?.find((p) => p.month === waporMonth) ?? null) : null
	);
	const pcpCellValue = $derived(
		pcpMonth ? (pcpSeries?.find((p) => p.month === pcpMonth) ?? null) : null
	);
	$effect(() => {
		const f = selectedFeature;
		if (f && !visible[f.properties?.alu_type as AluType]) selectedFeature = null;
	});

	let mapRef = $state<TLabMap | null>(null);
	let controller: AbortController | null = null;
	let datesController: AbortController | null = null;

	let dates = $state<string[] | null>(null);
	let datesError = $state<string | null>(null);
	// index into `dates`; dates.length means the default consolidated map
	let snapIdx = $state(0);
	let loadedDate = $state<string | null>(null);

	const isLatest = $derived(!dates || snapIdx >= dates.length);
	const snapDate = $derived(isLatest ? null : dates![snapIdx]);

	function formatSnapDate(iso: string): string {
		return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', {
			day: 'numeric',
			month: 'short',
			year: 'numeric'
		});
	}

	const selectedToken = $derived.by(() => {
		if (areaMode) return AREA_TOKEN;
		if (!selectedCellId || !grid) return null;
		const f = grid.features.find((g) => g.properties?.cellId === selectedCellId);
		return (f?.properties?.id as string | undefined) ?? null;
	});

	const counts = $derived.by(() => {
		const out: Record<string, number> = {};
		for (const f of data?.features ?? []) {
			const t = f.properties?.alu_type;
			out[t] = (out[t] ?? 0) + 1;
		}
		return out;
	});

	const summary = $derived.by(() => {
		if (!data) return null;
		let fieldArea = 0;
		let withHistory = 0;
		for (const f of data.features) {
			if (f.properties?.alu_type !== 'field') continue;
			fieldArea += f.properties.area_sq_m ?? 0;
			if (f.properties.monitoring_prediction?.length) withHistory++;
		}
		return {
			fieldArea,
			fields: counts.field ?? 0,
			withHistory,
			wells: counts.dug_well ?? 0,
			ponds: counts.farm_pond ?? 0,
			total: data.features.length
		};
	});

	const landscapeCrops = $derived.by(() => {
		if (!data) return [];
		const counts = new Map<string, number>();
		for (const f of data.features) {
			if (f.properties?.alu_type !== 'field') continue;
			const crop = fieldSeasonCrop(f.properties.monitoring_prediction, water.seasonKey) ?? 'NO_PREDICTION';
			counts.set(crop, (counts.get(crop) ?? 0) + 1);
		}
		return [...counts]
			.sort((a, b) => b[1] - a[1])
			.map(([crop, n]) => ({ crop, n, label: formatCropLabel(crop), color: cropColor(crop) }));
	});
	/** Google ALU prominent class in the selected cell, hectares of farm plots. */
	const landscapeMain = $derived.by(() => {
		if (!data) return null;
		const sums = new Map<string, number>();
		for (const f of data.features) {
			if (f.properties?.alu_type !== 'field') continue;
			const crop = fieldSeasonCrop(f.properties.monitoring_prediction, water.seasonKey) ?? 'NO_PREDICTION';
			sums.set(crop, (sums.get(crop) ?? 0) + (f.properties.area_sq_m ?? 0) / 10_000);
		}
		let crop = '';
		let ha = 0;
		for (const [c, a] of sums) {
			if (a > ha) {
				crop = c;
				ha = a;
			}
		}
		return crop ? { crop, ha } : null;
	});
	const landscapeFills = $derived.by(() => {
		if (!showLandscape) return null;
		const out = gapi.fills.size ? new Map(gapi.fills) : new Map<string, string>();
		if (selectedCellId && !areaMode && landscapeMain) out.set(selectedCellId, cropColor(landscapeMain.crop));
		return out.size ? out : null;
	});
	const landscapeOpacities = $derived.by(() => {
		if (!showLandscape) return null;
		const out = gapi.opacities.size ? new Map(gapi.opacities) : new Map<string, number>();
		if (selectedCellId && !areaMode && landscapeMain) out.set(selectedCellId, coverageOpacity(landscapeMain.ha));
		return out.size ? out : null;
	});
	function landscapeTooltip(id: string): string | null {
		if (id === selectedCellId && landscapeMain) {
			const pct = Math.min(100, Math.round((landscapeMain.ha / 125) * 100));
			return `<strong>${formatCropLabel(landscapeMain.crop)}</strong> · Google ALU<br><span style="color:#64748b">${formatCropLabel(landscapeMain.crop)} covers ${pct}% of the cell</span><br><span style="color:#64748b">Click a farm plot, well or pond</span>`;
		}
		return gapi.tooltip(id);
	}
	const landscapeHudLegend = $derived(
		landscapeCrops.length
			? pinGapiLegend(landscapeCrops).map((r) => ({
					color: r.color,
					label: r.label,
					count: r.n.toLocaleString('en-IN')
				}))
			: pinGapiLegend(gapi.district).map((a) => ({
					color: cropColor(a.crop),
					label: a.crop,
					count: `${fmtHa(a.ha)} ha`
				}))
	);

	onMount(async () => {
		if (explorer) return;
		try {
			const [g, b] = await Promise.all([
				fetch('/tlab/raichur_s2_l13.geojson').then((r) => {
					if (!r.ok) throw new Error(`grid ${r.status}`);
					return r.json();
				}),
				fetch('/fwa-api/tlab/layers/boundary').then((r) => {
					if (!r.ok) throw new Error(`boundary ${r.status}`);
					return r.json();
				})
			]);
			grid = g;
			boundary = b;
		} catch (e) {
			geometryError = `Could not load the district grid (${e instanceof Error ? e.message : e}).`;
		}
	});

	onMount(async () => {
		if (explorer) return;
		fetch('/fwa-api/tlab/layers/canals')
			.then((r) => (r.ok ? r.json() : null))
			.then((c) => (canals = c))
			.catch(() => {});
		fetch('/fwa-api/tlab/layers/villages')
			.then((r) => (r.ok ? r.json() : null))
			.then((v) => (villages = v))
			.catch(() => {});
		wucs = await fetch(`${DPRVI_BASE}/wucs_boundary.geojson`)
			.then((r) => (r.ok ? r.json() : null))
			.catch(() => null);
	});

	/** WaPOR extent for the explorer region; null keeps the server's Raichur extract */
	const waporExtent = $derived(explorer && region ? waporExtentParam(region.bounds) : null);
	$effect(() => {
		npp.extent = tbp.extent = gbwp.extent = waporExtent;
	});

	/** The region and its prefetched data: grid, boundary, crop mix and water need */
	$effect(() => {
		if (!explorer) return;
		const r = region;
		const cells = regionCells;
		untrack(() => {
			clearCell();
			gapi.reset();
			market.reset();
			water.applyRegion(null);
			water.exportName = r ? regionSlug(r) : 'region';
			market.exportName = water.exportName;
			grid = r?.grid ?? null;
			boundary = r?.boundary ?? null;
			showGrid = true;
			if (r && cells.length) void applyRegionCells(cells);
		});
	});

	async function applyRegionCells(cells: RegionCell[]) {
		gapi.applyCells(cells);
		// A small area opens as its farm plots; larger ones keep the grid
		if (fitsAreaView(cells)) selectCell(AREA_CELL);
		try {
			const csv = await water.loadBudget();
			const snap = waterSnapshotFromCells(cells, csv);
			water.applyRegion(snap.seasons.length ? snap : null);
		} catch (e) {
			water.error = e instanceof Error ? e.message : String(e);
			water.status = 'error';
		}
	}

	let pageErrors = $state<string[]>([]);

	function reportError(message: string) {
		if (pageErrors.includes(message)) return;
		pageErrors = [...pageErrors, message].slice(-3);
		void fetch('/fwa-api/client-error', { method: 'POST', body: message }).catch(() => {});
	}

	onMount(() => {
		const onError = (e: ErrorEvent) => reportError(e.error?.stack ?? e.message);
		const onRejection = (e: PromiseRejectionEvent) =>
			reportError(e.reason instanceof Error ? (e.reason.stack ?? e.reason.message) : String(e.reason));
		window.addEventListener('error', onError);
		window.addEventListener('unhandledrejection', onRejection);
		return () => {
			window.removeEventListener('error', onError);
			window.removeEventListener('unhandledrejection', onRejection);
		};
	});

	onMount(async () => {
		if (SHOW_NRSC_ET) {
			try {
				const res = await fetch('/fwa-api/hydro/et/latest', { cache: 'no-store' });
				const body = await res.json().catch(() => null);
				if (!res.ok) throw new Error(errorMessage(res.status, body));
				etRange = body;
				etIdx = monthRange(body.first, body.latest).length - 1;
			} catch (e) {
				etRangeError = e instanceof Error ? e.message : String(e);
			}
		}
		try {
			const res = await fetch('/fwa-api/hydro/wapor/latest', { cache: 'no-store' });
			const body = await res.json().catch(() => null);
			if (!res.ok) throw new Error(errorMessage(res.status, body));
			waporRange = body;
			waporIdx = monthRange(body.first, body.latest).length - 1;
		} catch (e) {
			waporRangeError = e instanceof Error ? e.message : String(e);
		}
		try {
			const res = await fetch('/fwa-api/hydro/wapor/latest?product=pcp', { cache: 'no-store' });
			const body = await res.json().catch(() => null);
			if (!res.ok) throw new Error(errorMessage(res.status, body));
			pcpRange = body;
			pcpIdx = monthRange(body.first, body.latest).length - 1;
		} catch (e) {
			pcpRangeError = e instanceof Error ? e.message : String(e);
		}
		void npp.loadLatest();
		void tbp.loadLatest();
		void gbwp.loadLatest();
	});

	function errorMessage(status: number, body: unknown): string {
		const detail = (body as { detail?: unknown })?.detail;
		if (detail && typeof detail === 'object') {
			const d = detail as { status?: number; message?: string };
			if (d.status === 429) return 'Google API rate limit reached — try again in a minute.';
			return d.message ?? `Upstream error (${d.status ?? status})`;
		}
		if (typeof detail === 'string') return detail;
		return `Request failed (${status})`;
	}

	async function loadCell(cellId: string, date: string | null = null) {
		controller?.abort();
		const ctrl = new AbortController();
		controller = ctrl;
		const keepId = selectedFeature?.id != null ? String(selectedFeature.id) : null;
		loading = true;
		fetchError = null;
		data = null;
		selectedFeature = null;
		try {
			const params = new URLSearchParams({ nonAg: String(includeNonAg) });
			if (date) params.set('date', date);
			const body = cellId === AREA_CELL ? await fetchArea(params, ctrl.signal) : await fetchCell(cellId, params, ctrl.signal);
			if (controller !== ctrl) return;
			data = body;
			loadedDate = date;
			if (keepId) selectedFeature = data.features.find((f) => String(f.id) === keepId) ?? null;
		} catch (e) {
			if (ctrl.signal.aborted) return;
			fetchError = e instanceof Error ? e.message : String(e);
		} finally {
			if (controller === ctrl) loading = false;
		}
	}

	async function fetchCell(cellId: string, params: URLSearchParams, signal: AbortSignal): Promise<AgriCellResponse> {
		const res = await fetch(`/fwa-api/agri/cell/${cellId}?${params}`, { signal, cache: 'no-store' });
		const body = await res.json().catch(() => null);
		if (!res.ok) throw new Error(errorMessage(res.status, body));
		return body as AgriCellResponse;
	}

	/**
	 * The whole-area view: every cell of the area fetched at once and merged, keeping each plot,
	 * well or pond once and only those inside the boundary.
	 */
	async function fetchArea(params: URLSearchParams, signal: AbortSignal): Promise<AgriCellResponse> {
		const ids = regionCells.map((c) => c.id);
		const parts = await Promise.allSettled(ids.map((id) => fetchCell(id, params, signal)));
		const ok = parts.flatMap((p) => (p.status === 'fulfilled' ? [p.value] : []));
		if (!ok.length) {
			const first = parts.find((p) => p.status === 'rejected') as PromiseRejectedResult | undefined;
			throw first?.reason instanceof Error ? first.reason : new Error('Could not load the plots for this area.');
		}
		const shapes = (boundary?.features ?? []).map((f) => f.geometry).filter(Boolean);
		const inside = (f: AgriFeature) => {
			const c = geometryCenter(f.geometry);
			return !c || !shapes.length || shapes.some((g) => pointInGeometry([c[1], c[0]], g));
		};
		const seen = new Set<string>();
		const features: AgriFeature[] = [];
		for (const r of ok) {
			for (const f of r.features) {
				const key = f.id != null ? String(f.id) : JSON.stringify(f.geometry).slice(0, 200);
				if (seen.has(key) || !inside(f)) continue;
				seen.add(key);
				features.push(f);
			}
		}
		const failed = parts.length - ok.length;
		const warnings = [...new Set(ok.flatMap((r) => r.warnings))];
		if (failed) warnings.push(`${failed} of ${parts.length} cells could not be loaded; their plots are missing.`);
		return { ...ok[0], cellId: AREA_CELL, warnings, features };
	}

	async function loadDates(cellId: string) {
		// The whole area takes its snapshot dates from its first cell; captures cover whole tiles
		if (cellId === AREA_CELL) cellId = regionCells[0]?.id ?? cellId;
		datesController?.abort();
		const ctrl = new AbortController();
		datesController = ctrl;
		dates = null;
		datesError = null;
		snapIdx = 0;
		try {
			const res = await fetch(`/fwa-api/agri/cell/${cellId}/dates`, {
				signal: ctrl.signal,
				cache: 'no-store'
			});
			const body = await res.json().catch(() => null);
			if (!res.ok) throw new Error(errorMessage(res.status, body));
			if (datesController !== ctrl) return;
			dates = (body?.dates as string[]) ?? [];
			snapIdx = dates.length;
		} catch (e) {
			if (ctrl.signal.aborted) return;
			datesError = e instanceof Error ? e.message : String(e);
		}
	}

	function selectCell(cellId: string) {
		if (cellId === selectedCellId && (data || loading)) return;
		// In the whole-area view the plots take the clicks; a click between them does nothing
		if (areaMode && cellId !== AREA_CELL) return;
		selectedCellId = cellId;
		selectedCropPlot = null;
		etPanelHidden = false;
		smPanelHidden = false;
		reachPanelHidden = false;
		selectedReachPlot = null;
		cropPanelHidden = false;
		loadedDate = null;
		void loadCell(cellId);
		void loadDates(cellId);
	}

	function clearCell() {
		controller?.abort();
		controller = null;
		datesController?.abort();
		datesController = null;
		selectedCellId = null;
		data = null;
		dates = null;
		datesError = null;
		loadedDate = null;
		selectedFeature = null;
		selectedCropPlot = null;
		selectedReachPlot = null;
		loading = false;
		fetchError = null;
		water.clearCell();
		reach.clearCell();
		mapRef?.zoomToDistrict();
	}

	function toggleNonAg() {
		includeNonAg = !includeNonAg;
		if (selectedCellId) void loadCell(selectedCellId, snapDate);
	}

	function commitSnapshot() {
		if (!selectedCellId || snapDate === loadedDate) return;
		void loadCell(selectedCellId, snapDate);
	}

	function stepSnapshot(delta: number) {
		if (!dates) return;
		const next = Math.min(dates.length, Math.max(0, snapIdx + delta));
		if (next === snapIdx) return;
		snapIdx = next;
		commitSnapshot();
	}
</script>

{#snippet sources(key: string)}
	<div class="tlab-cite">
		<p class="tlab-source">
			<span>Resolution</span>
			<span>{RESOLUTION[key]}</span>
		</p>
		<p class="tlab-source">
			<span>Source</span>
			{#each SOURCES[key] as s, i}
				{#if i}<span aria-hidden="true">·</span>{/if}
				{#if s.href}
					<a href={s.href} target="_blank" rel="noopener noreferrer">{s.label}</a>
				{:else}
					<span>{s.label}</span>
				{/if}
			{/each}
		</p>
	</div>
{/snippet}

<div class="tlab">
	<aside class="tlab-side">
		{#if explorer}
			<div class="tlab-block">
				<h1>Aqua Harvest - Crop, Water, Revenue</h1>
				<p class="tlab-muted">
					The Aqua Harvest layers for your boundary. Every layer below was fetched for this region only.
				</p>
			</div>
			{@render regionPanel?.()}
		{:else}
			<div class="tlab-block">
				<h1>T-Lab · Raichur</h1>
				<p class="tlab-muted">
					Field-level landscape, crop, irrigation and water-balance layers. Select a grid cell to load
					its plots live.
				</p>
			</div>
		{/if}

		<div class="tlab-block">
			<div class="tlab-label">{areaMode ? 'Whole area' : 'Selected cell'}</div>
			{#if areaMode}
				<div class="tlab-cell">
					<div>
						<div class="tlab-cell-id">All farm plots</div>
						<div class="tlab-muted tlab-xs">
							{regionCells.length} grid {regionCells.length === 1 ? 'cell' : 'cells'}, shown as plots
						</div>
					</div>
					<button type="button" class="tlab-link" onclick={clearCell}>Show grid</button>
				</div>
			{:else if selectedCellId}
				<div class="tlab-cell">
					<div>
						<div class="tlab-cell-id">{selectedToken ?? selectedCellId}</div>
						<div class="tlab-muted tlab-xs">S2 level 13 · {selectedCellId}</div>
					</div>
					<button type="button" class="tlab-link" onclick={clearCell}>Clear</button>
				</div>
			{:else}
				<p class="tlab-muted">
					{#if explorer && !region}Upload a boundary to get its grid.{:else}No cell selected. Zoom in and click any square inside the {explorer ? 'region' : 'district'}.{/if}
				</p>
				{#if areaFits}
					<button type="button" class="tlab-link" onclick={() => selectCell(AREA_CELL)}>Show all farm plots instead</button>
				{/if}
			{/if}

			{#if loading}
				<p class="tlab-status">{areaMode ? 'Loading the farm plots…' : 'Loading cell data…'}</p>
			{:else if fetchError}
				<p class="tlab-status tlab-error">{fetchError}</p>
			{/if}
			{#each data?.warnings ?? [] as w}
				<p class="tlab-status tlab-warn">{w}</p>
			{/each}

			{#if summary}
				<dl class="tlab-summary tlab-mt">
					<div><dt>Farm plots</dt><dd>{summary.fields.toLocaleString('en-IN')}</dd></div>
					<div><dt>Farmed area</dt><dd>{formatAcres(summary.fieldArea)}</dd></div>
					<div><dt>With crop history</dt><dd>{summary.withHistory.toLocaleString('en-IN')}</dd></div>
					<div><dt>Wells · ponds</dt><dd>{summary.wells} · {summary.ponds}</dd></div>
				</dl>
			{/if}

			{#if selectedCellId}
				<div class="tlab-snap">
					<div class="tlab-snap-head">
						<span class="tlab-snap-title">Boundary snapshot</span>
						<strong>
							{#if !dates}…{:else if isLatest}Latest (combined){:else}{formatSnapDate(snapDate!)}{/if}
						</strong>
					</div>
					{#if datesError}
						<p class="tlab-muted tlab-xs">Snapshot dates unavailable: {datesError}</p>
					{:else if dates && dates.length}
						<div class="tlab-snap-row">
							<button
								type="button"
								class="tlab-step"
								aria-label="Previous snapshot"
								disabled={snapIdx <= 0}
								onclick={() => stepSnapshot(-1)}>‹</button
							>
							<input
								type="range"
								min="0"
								max={dates.length}
								step="1"
								aria-label="Boundary snapshot date"
								bind:value={snapIdx}
								onchange={commitSnapshot}
							/>
							<button
								type="button"
								class="tlab-step"
								aria-label="Next snapshot"
								disabled={snapIdx >= dates.length}
								onclick={() => stepSnapshot(1)}>›</button
							>
						</div>
						<div class="tlab-snap-ends tlab-xs tlab-muted">
							<span>{dates[0].slice(0, 4)}</span>
							<span>{dates.length} snapshots</span>
							<span>Latest</span>
						</div>
						<p class="tlab-muted tlab-xs tlab-mt">
							{#if isLatest}
								Combined map built from all snapshots. Drag back to see the landscape on a single
								capture date.
							{:else}
								Outlines as captured on this date. Crop history is shown for plots whose outline
								still matches today's.
							{/if}
						</p>
					{:else if dates}
						<p class="tlab-muted tlab-xs">No historical snapshots for this cell.</p>
					{/if}
				</div>
			{/if}

			<label class="tlab-check tlab-mt">
				<input type="checkbox" checked={includeNonAg} onchange={toggleNonAg} />
				<span>Include non-agricultural areas</span>
			</label>
		</div>

		<div class="tlab-group-label">Data layers <span class="tlab-group-hint">one at a time</span></div>

		<TLabSection
			title="Google ALU AMED"
			subtitle="Google crop map and AMED crop calendar · selected cell"
			swatch={LAYERS[0].color}
			exclusive
			on={showLandscape}
			onToggle={(v) => setDataLayer('landscape', v)}
			bind:open={openSec.landscape}
		>
			{#if !selectedCellId}
				<p class="tlab-muted tlab-xs">Click a cell to load its farm plots, wells, ponds and trees with crop history.</p>
			{/if}
			<ul class="tlab-layers">
				{#each LAYERS as layer}
					{@const n = counts[layer.type] ?? 0}
					<li>
						<input
							type="checkbox"
							aria-label={`Show ${layer.label}`}
							bind:checked={visible[layer.type]}
						/>
						<span class="tlab-swatch-lg" style:background={layer.color}></span>
						<button
							type="button"
							class="tlab-layer-name"
							disabled={!n || !showLandscape}
							title={n ? `Zoom to ${layer.label.toLowerCase()}` : undefined}
							onclick={() => mapRef?.zoomToType(layer.type)}
						>
							{layer.label}
						</button>
						<span class="tlab-count">{data ? n.toLocaleString('en-IN') : '–'}</span>
					</li>
				{/each}
			</ul>
			<p class="tlab-muted tlab-xs tlab-mt">
				{#if gapi.status === 'loading' && gapi.total}
					Loading Google ALU crops… {gapi.done.toLocaleString('en-IN')} of {gapi.total.toLocaleString('en-IN')} cells.
				{:else if data}
					Farm plots take Google's predicted crop. Grid colour is the largest Google ALU crop in the cell; stronger fill
					where it covers more of the cell.
				{:else}
					Each cell takes the colour of its largest Google ALU crop. Stronger fill means that crop covers more of the
					cell (~125 ha). Click a cell for farm plots, wells and ponds.
				{/if}
			</p>
			{@render sources('landscape')}
		</TLabSection>

		<TLabSection
			title="Water budget"
			subtitle="Crop water need per grid cell · whole {explorer ? 'region' : 'district'}"
			swatch="linear-gradient(135deg, {WATER_PALETTE[1]}, {WATER_PALETTE[4]})"
			exclusive
			on={showWater}
			onToggle={(v) => setDataLayer('water', v)}
			bind:open={openSec.water}
		>
			{#if explorer && water.status === 'idle'}
				<p class="tlab-muted tlab-xs">
					No Google crop data came back for this region, so there is no water budget.
				</p>
			{:else if water.status === 'loading'}
				<p class="tlab-muted tlab-xs">Loading…</p>
			{:else if water.status === 'error'}
				<p class="tlab-status tlab-error">
					{water.error}
					<button type="button" class="tlab-link" onclick={() => water.load()}>Try again</button>
				</p>
			{:else if water.generatedAt}
				<p class="tlab-muted tlab-xs">
					Crops detected on {new Date(water.generatedAt).toLocaleDateString('en-IN', {
						day: 'numeric',
						month: 'short',
						year: 'numeric'
					})}, totalled with the crop water budgets. Pick year, season and crop source on the map; click a cell for its plots.
				</p>
			{/if}
			{#if water.failedCells > 0}
				<p class="tlab-status tlab-warn">{fmt(water.failedCells)} cells had no data at that time and are left uncoloured.</p>
			{/if}

			{#if water.totals}
				<div class="tlab-water-exports tlab-mt">
					<span class="tlab-xs tlab-muted">Export</span>
					<button type="button" class="tlab-link" onclick={() => runWaterExport(() => water.downloadCellsCsv())}>Cells CSV</button>
				</div>

				<div class="tlab-subcard">
					<div class="tlab-subcard-title">Selected cell</div>
					{#if !selectedCellId}
						<p class="tlab-muted tlab-xs">Click a cell to see its plots by crop, overall and individual plot.</p>
					{:else if !showWater}
						<p class="tlab-muted tlab-xs">Select this layer to see this cell's water budget.</p>
					{:else if waterFromSurvey}
						<p class="tlab-muted tlab-xs">
							Grid colouring uses the crop survey. Click a cell for cadastral parcels; switch to Google ALU for water need in m³.
						</p>
					{:else if !areaMode && !water.cellIds.has(selectedCellId)}
						<p class="tlab-muted tlab-xs">No water budget for this cell.</p>
					{:else if water.cellLoading}
						<p class="tlab-muted tlab-xs">Loading plots…</p>
					{:else}
						<dl class="tlab-summary">
							<div><dt>Water needed</dt><dd>{fmt(areaMode ? (water.cellTotals?.m3 ?? 0) : (water.byCell.get(selectedCellId) ?? 0))} <span class="tlab-unit">m³</span></dd></div>
							{#if water.cellTotals}
								<div><dt>Farm area</dt><dd>{fmtAcres(water.cellTotals.acres)} <span class="tlab-unit">ac</span></dd></div>
							{/if}
						</dl>
						{#if waterPanelHidden || selectedFeature}
							<button type="button" class="tlab-link tlab-mt" onclick={() => { waterPanelHidden = false; selectedFeature = null; }}>
								Open plot-level water budget
							</button>
						{/if}
					{/if}
				</div>
			{/if}
			{@render sources('water')}
		</TLabSection>

		<TLabSection
			title="Market revenue"
			subtitle="Crop area × yield × mandi price · per cell and plot"
			swatch="linear-gradient(135deg, {REVENUE_PALETTE[1]}, {REVENUE_PALETTE[4]})"
			exclusive
			on={showRevenue}
			onToggle={(v) => setDataLayer('revenue', v)}
			bind:open={openSec.revenue}
		>
			{#if explorer && gapi.status === 'idle'}
				<p class="tlab-muted tlab-xs">No Google crop data came back for this region, so there is no revenue estimate.</p>
			{:else if market.status === 'loading'}
				<p class="tlab-muted tlab-xs">Fetching 30-day mandi prices from data.gov.in… this can take a minute.</p>
			{:else if market.status === 'error'}
				<p class="tlab-status tlab-error">
					{market.error}
					<button type="button" class="tlab-link" onclick={() => boundary && market.retry(boundary)}>Try again</button>
				</p>
			{:else if market.status === 'done'}
				<p class="tlab-muted tlab-xs">
					Google ALU crop hectares × DES district yield × median Agmarknet mandi price (last
					{market.data?.windowDays} days). Gross revenue before costs. Click a cell for its plots.
				</p>
				<div class="tlab-water-exports tlab-mt">
					<span class="tlab-xs tlab-muted">Export</span>
					<button type="button" class="tlab-link" onclick={() => market.downloadCellsCsv()}>Cells CSV</button>
				</div>
			{:else}
				<p class="tlab-muted tlab-xs">Turn this layer on to fetch mandi prices for the {explorer ? 'region' : 'district'}.</p>
			{/if}
			{@render sources('revenue')}
		</TLabSection>



		{#if SHOW_NRSC_ET}
		<TLabSection
			title="Evapotranspiration"
			subtitle="NRSC Bhuvan NHP · monthly actual ET, 750 m"
			swatch="linear-gradient(135deg, #ffffa0, #47de31, #203a77)"
			exclusive
			on={showEt}
			onToggle={(v) => setDataLayer('et', v)}
			bind:open={openSec.et}
		>
			{#if etRangeError}
				<p class="tlab-status tlab-error">ET service unavailable: {etRangeError}</p>
			{:else if !etRange || !etMonth}
				<p class="tlab-muted tlab-xs">Checking latest ET layer…</p>
			{:else}
				<div class="tlab-snap-head">
					<span class="tlab-snap-title">Month</span>
					<strong>{formatMonth(etMonth)}</strong>
				</div>
				<div class="tlab-snap-row">
					<button
						type="button"
						class="tlab-step"
						aria-label="Previous ET month"
						disabled={etIdx <= 0}
						onclick={() => stepEt(-1)}>‹</button
					>
					<input
						type="range"
						min="0"
						max={etMonths.length - 1}
						step="1"
						aria-label="ET month"
						bind:value={etIdx}
					/>
					<button
						type="button"
						class="tlab-step"
						aria-label="Next ET month"
						disabled={etIdx >= etMonths.length - 1}
						onclick={() => stepEt(1)}>›</button
					>
				</div>
				<div class="tlab-snap-ends tlab-xs tlab-muted">
					<span>{etRange.first.slice(0, 4)}</span>
					<span>{etRange.latest.slice(0, 4)}</span>
				</div>

				<div class="tlab-legend tlab-mt">
					<div class="tlab-classes">
						{#each ET_COLORS as c}<span style:background={c}></span>{/each}
					</div>
					<div class="tlab-legend-ticks tlab-xs tlab-muted">
						<span>0</span><span>5</span><span>10 mm/day</span>
					</div>
				</div>
				<label class="tlab-opacity tlab-mt">
					<span class="tlab-xs tlab-muted">Opacity</span>
					<input type="range" min="0.1" max="1" step="0.05" bind:value={etOpacity} />
				</label>

				<div class="tlab-subcard">
					<div class="tlab-subcard-title">Selected cell</div>
					{#if !selectedCellId}
						<p class="tlab-muted tlab-xs">Click a cell for its ET value and monthly history.</p>
					{:else if !showEt}
						<p class="tlab-muted tlab-xs">Select this layer to load this cell's ET.</p>
					{:else if etSeriesLoading}
						<p class="tlab-muted tlab-xs">Loading ET history for this cell…</p>
					{:else if etSeriesError}
						<p class="tlab-status tlab-error">{etSeriesError}</p>
					{:else if etSeries}
						<dl class="tlab-summary">
							<div>
								<dt>Cell ET</dt>
								<dd>
									{#if etCellValue?.value != null}
										{etCellValue.value.toFixed(2)} <span class="tlab-unit">mm/day</span>
									{:else}
										<span class="tlab-unit">{etCellValue?.status === 'cloud' ? 'Cloud' : 'No data'}</span>
									{/if}
								</dd>
							</div>
						</dl>
						{#if etPanelHidden}
							<button type="button" class="tlab-link tlab-mt" onclick={() => (etPanelHidden = false)}>
								Open ET stats and time series
							</button>
						{/if}
					{/if}
				</div>
				<p class="tlab-muted tlab-xs tlab-mt">
					NRSC Bhuvan National Hydrology Project actual ET (SNPP-VIIRS energy balance), monthly mean of
					daily AET at 750 m.
				</p>
			{/if}
			{@render sources('et')}
		</TLabSection>
		{/if}

		<TLabSection
			title="Evapotranspiration"
			subtitle="FAO WaPOR v3 · monthly AETI, 300 m"
			swatch="linear-gradient(135deg, #ffffa0, #47de31, #203a77)"
			exclusive
			on={showEtWapor}
			onToggle={(v) => setDataLayer('etWapor', v)}
			bind:open={openSec.etWapor}
			progress={layerProgress('aeti')}
		>
			{#if waporRangeError}
				<p class="tlab-status tlab-error">WaPOR ET unavailable: {waporRangeError}</p>
			{:else if !waporRange || !waporMonth}
				<p class="tlab-muted tlab-xs">Checking latest WaPOR layer…</p>
			{:else}
				<div class="tlab-snap-head">
					<span class="tlab-snap-title">Month</span>
					<strong>{formatMonth(waporMonth)}</strong>
				</div>
				<div class="tlab-snap-row">
					<button
						type="button"
						class="tlab-step"
						aria-label="Previous WaPOR ET month"
						disabled={waporIdx <= 0}
						onclick={() => stepWapor(-1)}>‹</button
					>
					<input
						type="range"
						min="0"
						max={waporMonths.length - 1}
						step="1"
						aria-label="WaPOR ET month"
						bind:value={waporIdx}
					/>
					<button
						type="button"
						class="tlab-step"
						aria-label="Next WaPOR ET month"
						disabled={waporIdx >= waporMonths.length - 1}
						onclick={() => stepWapor(1)}>›</button
					>
				</div>
				<div class="tlab-snap-ends tlab-xs tlab-muted">
					<span>{waporRange.first.slice(0, 4)}</span>
					<span>{waporRange.latest.slice(0, 4)}</span>
				</div>

				<div class="tlab-legend tlab-mt">
					<div class="tlab-classes">
						{#each ET_COLORS as c}<span style:background={c}></span>{/each}
					</div>
					<div class="tlab-legend-ticks tlab-xs tlab-muted">
						<span>0</span><span>5</span><span>10 mm/day</span>
					</div>
				</div>
				<label class="tlab-opacity tlab-mt">
					<span class="tlab-xs tlab-muted">Opacity</span>
					<input type="range" min="0.1" max="1" step="0.05" bind:value={waporOpacity} />
				</label>

				<div class="tlab-subcard">
					<div class="tlab-subcard-title">Selected cell</div>
					{#if !selectedCellId}
						<p class="tlab-muted tlab-xs">Click a cell for its ET value and monthly history.</p>
					{:else if !showEtWapor}
						<p class="tlab-muted tlab-xs">Select this layer to load this cell's WaPOR ET.</p>
					{:else if waporSeriesLoading && !waporSeries}
						<p class="tlab-muted tlab-xs">Loading WaPOR ET history for this cell…</p>
					{:else if waporSeriesError}
						<p class="tlab-status tlab-error">{waporSeriesError}</p>
					{:else if waporSeries}
						<dl class="tlab-summary">
							<div>
								<dt>Cell ET</dt>
								<dd>
									{#if waporCellValue?.value != null}
										{waporCellValue.value.toFixed(2)} <span class="tlab-unit">mm/day</span>
									{:else}
										<span class="tlab-unit">{waporCellValue?.status === 'cloud' ? 'Cloud' : 'No data'}</span>
									{/if}
								</dd>
							</div>
						</dl>
						{#if waporSeriesLoading}
							<p class="tlab-muted tlab-xs tlab-mt">Filling older months from WaPOR…</p>
						{/if}
						{#if etPanelHidden}
							<button type="button" class="tlab-link tlab-mt" onclick={() => (etPanelHidden = false)}>
								Open ET stats and time series
							</button>
						{/if}
					{/if}
				</div>
				<p class="tlab-muted tlab-xs tlab-mt">
					FAO WaPOR v3 Level 1 actual evapotranspiration and interception (L1-AETI-M), 300 m, monthly
					total converted to mm/day. India is not in the 100 m Level 2 countries.
				</p>
			{/if}
			{@render sources('etWapor')}
		</TLabSection>

		<TLabSection
			title="Precipitation"
			subtitle="FAO WaPOR v3 · monthly CHIRPS, ~5 km"
			swatch="linear-gradient(135deg, {PCP_COLORS[1]}, {PCP_COLORS[5]}, {PCP_COLORS[9]})"
			exclusive
			on={showPcp}
			onToggle={(v) => setDataLayer('pcp', v)}
			bind:open={openSec.pcp}
			progress={layerProgress('pcp')}
		>
			{#if pcpRangeError}
				<p class="tlab-status tlab-error">WaPOR rainfall unavailable: {pcpRangeError}</p>
			{:else if !pcpRange || !pcpMonth}
				<p class="tlab-muted tlab-xs">Checking latest rainfall layer…</p>
			{:else}
				<div class="tlab-snap-head">
					<span class="tlab-snap-title">Month</span>
					<strong>{formatMonth(pcpMonth)}</strong>
				</div>
				<div class="tlab-snap-row">
					<button
						type="button"
						class="tlab-step"
						aria-label="Previous rainfall month"
						disabled={pcpIdx <= 0}
						onclick={() => stepPcp(-1)}>‹</button
					>
					<input
						type="range"
						min="0"
						max={pcpMonths.length - 1}
						step="1"
						aria-label="Rainfall month"
						bind:value={pcpIdx}
					/>
					<button
						type="button"
						class="tlab-step"
						aria-label="Next rainfall month"
						disabled={pcpIdx >= pcpMonths.length - 1}
						onclick={() => stepPcp(1)}>›</button
					>
				</div>
				<div class="tlab-snap-ends tlab-xs tlab-muted">
					<span>{pcpRange.first.slice(0, 4)}</span>
					<span>{pcpRange.latest.slice(0, 4)}</span>
				</div>

				<div class="tlab-legend tlab-mt">
					<div class="tlab-classes">
						{#each PCP_COLORS as c}<span style:background={c}></span>{/each}
					</div>
					<div class="tlab-legend-ticks tlab-xs tlab-muted">
						<span>0</span><span>100</span><span>300 mm</span>
					</div>
				</div>
				<label class="tlab-opacity tlab-mt">
					<span class="tlab-xs tlab-muted">Opacity</span>
					<input type="range" min="0.1" max="1" step="0.05" bind:value={pcpOpacity} />
				</label>

				<div class="tlab-subcard">
					<div class="tlab-subcard-title">Selected cell</div>
					{#if !selectedCellId}
						<p class="tlab-muted tlab-xs">Click a cell for its rainfall and monthly history.</p>
					{:else if !showPcp}
						<p class="tlab-muted tlab-xs">Select this layer to load this cell's rainfall.</p>
					{:else if pcpSeriesLoading && !pcpSeries}
						<p class="tlab-muted tlab-xs">Loading rainfall history for this cell…</p>
					{:else if pcpSeriesError}
						<p class="tlab-status tlab-error">{pcpSeriesError}</p>
					{:else if pcpSeries}
						<dl class="tlab-summary">
							<div>
								<dt>Cell rainfall</dt>
								<dd>
									{#if pcpCellValue?.value != null}
										{pcpCellValue.value.toFixed(0)} <span class="tlab-unit">mm</span>
									{:else}
										<span class="tlab-unit">No data</span>
									{/if}
								</dd>
							</div>
						</dl>
						{#if pcpSeriesLoading}
							<p class="tlab-muted tlab-xs tlab-mt">Filling older months from WaPOR…</p>
						{/if}
						{#if etPanelHidden}
							<button type="button" class="tlab-link tlab-mt" onclick={() => (etPanelHidden = false)}>
								Open rainfall stats and time series
							</button>
						{/if}
					{/if}
				</div>
				<p class="tlab-muted tlab-xs tlab-mt">
					FAO WaPOR v3 Level 1 precipitation (L1-PCP-M), monthly CHIRPS totals at about 5 km. Coarser
					than the 300 m ET layer.
				</p>
			{/if}
			{@render sources('pcp')}
		</TLabSection>

		<TLabSection
			title="Net primary production"
			subtitle="FAO WaPOR v3 · monthly NPP, 300 m"
			swatch="linear-gradient(135deg, {NPP_COLORS[1]}, {NPP_COLORS[5]}, {NPP_COLORS[9]})"
			exclusive
			on={showNpp}
			onToggle={(v) => setDataLayer('npp', v)}
			bind:open={openSec.npp}
			progress={layerProgress('npp')}
		>
			{#if npp.rangeError}
				<p class="tlab-status tlab-error">WaPOR NPP unavailable: {npp.rangeError}</p>
			{:else if !npp.range || !npp.period}
				<p class="tlab-muted tlab-xs">Checking latest NPP layer…</p>
			{:else}
				<div class="tlab-snap-head">
					<span class="tlab-snap-title">Month</span>
					<strong>{formatPeriod(npp.period)}</strong>
				</div>
				<div class="tlab-snap-row">
					<button
						type="button"
						class="tlab-step"
						aria-label="Previous NPP month"
						disabled={npp.idx <= 0}
						onclick={() => npp.step(-1)}>‹</button
					>
					<input
						type="range"
						min="0"
						max={npp.periods.length - 1}
						step="1"
						aria-label="NPP month"
						bind:value={npp.idx}
					/>
					<button
						type="button"
						class="tlab-step"
						aria-label="Next NPP month"
						disabled={npp.idx >= npp.periods.length - 1}
						onclick={() => npp.step(1)}>›</button
					>
				</div>
				<div class="tlab-snap-ends tlab-xs tlab-muted">
					<span>{npp.range.first.slice(0, 4)}</span>
					<span>{npp.range.latest.slice(0, 4)}</span>
				</div>

				<div class="tlab-legend tlab-mt">
					<div class="tlab-classes">
						{#each NPP_COLORS as c}<span style:background={c}></span>{/each}
					</div>
					<div class="tlab-legend-ticks tlab-xs tlab-muted">
						<span>0</span><span>100</span><span>250 gC/m²</span>
					</div>
				</div>
				<label class="tlab-opacity tlab-mt">
					<span class="tlab-xs tlab-muted">Opacity</span>
					<input type="range" min="0.1" max="1" step="0.05" bind:value={npp.opacity} />
				</label>

				<div class="tlab-subcard">
					<div class="tlab-subcard-title">Selected cell</div>
					{#if !selectedCellId}
						<p class="tlab-muted tlab-xs">Click a cell for its NPP and monthly history.</p>
					{:else if !showNpp}
						<p class="tlab-muted tlab-xs">Select this layer to load this cell's NPP.</p>
					{:else if npp.seriesLoading && !npp.series}
						<p class="tlab-muted tlab-xs">Loading NPP history for this cell…</p>
					{:else if npp.seriesError}
						<p class="tlab-status tlab-error">{npp.seriesError}</p>
					{:else if npp.series}
						<dl class="tlab-summary">
							<div>
								<dt>Cell NPP</dt>
								<dd>
									{#if npp.cellValue?.value != null}
										{npp.cellValue.value.toFixed(1)} <span class="tlab-unit">gC/m²</span>
									{:else}
										<span class="tlab-unit">No data</span>
									{/if}
								</dd>
							</div>
						</dl>
						{#if npp.seriesLoading}
							<p class="tlab-muted tlab-xs tlab-mt">Filling older months from WaPOR…</p>
						{/if}
						{#if etPanelHidden}
							<button type="button" class="tlab-link tlab-mt" onclick={() => (etPanelHidden = false)}>
								Open NPP stats and time series
							</button>
						{/if}
					{/if}
				</div>
				<p class="tlab-muted tlab-xs tlab-mt">
					FAO WaPOR v3 Level 1 net primary production (L1-NPP-M), 300 m, monthly total in grams of carbon
					per square metre.
				</p>
			{/if}
			{@render sources('npp')}
		</TLabSection>

		<TLabSection
			title="Biomass"
			subtitle="FAO WaPOR v3 · annual TBP, 300 m"
			swatch="linear-gradient(135deg, {TBP_COLORS[1]}, {TBP_COLORS[5]}, {TBP_COLORS[9]})"
			exclusive
			on={showTbp}
			onToggle={(v) => setDataLayer('tbp', v)}
			bind:open={openSec.tbp}
			progress={layerProgress('tbp')}
		>
			{#if tbp.rangeError}
				<p class="tlab-status tlab-error">WaPOR biomass unavailable: {tbp.rangeError}</p>
			{:else if !tbp.range || !tbp.period}
				<p class="tlab-muted tlab-xs">Checking latest biomass layer…</p>
			{:else}
				<div class="tlab-snap-head">
					<span class="tlab-snap-title">Year</span>
					<strong>{formatPeriod(tbp.period)}</strong>
				</div>
				<div class="tlab-snap-row">
					<button
						type="button"
						class="tlab-step"
						aria-label="Previous biomass year"
						disabled={tbp.idx <= 0}
						onclick={() => tbp.step(-1)}>‹</button
					>
					<input
						type="range"
						min="0"
						max={tbp.periods.length - 1}
						step="1"
						aria-label="Biomass year"
						bind:value={tbp.idx}
					/>
					<button
						type="button"
						class="tlab-step"
						aria-label="Next biomass year"
						disabled={tbp.idx >= tbp.periods.length - 1}
						onclick={() => tbp.step(1)}>›</button
					>
				</div>
				<div class="tlab-snap-ends tlab-xs tlab-muted">
					<span>{tbp.range.first}</span>
					<span>{tbp.range.latest}</span>
				</div>

				<div class="tlab-legend tlab-mt">
					<div class="tlab-classes">
						{#each TBP_COLORS as c}<span style:background={c}></span>{/each}
					</div>
					<div class="tlab-legend-ticks tlab-xs tlab-muted">
						<span>0</span><span>10k</span><span>35k kg/ha</span>
					</div>
				</div>
				<label class="tlab-opacity tlab-mt">
					<span class="tlab-xs tlab-muted">Opacity</span>
					<input type="range" min="0.1" max="1" step="0.05" bind:value={tbp.opacity} />
				</label>

				<div class="tlab-subcard">
					<div class="tlab-subcard-title">Selected cell</div>
					{#if !selectedCellId}
						<p class="tlab-muted tlab-xs">Click a cell for its annual biomass and yearly history.</p>
					{:else if !showTbp}
						<p class="tlab-muted tlab-xs">Select this layer to load this cell's biomass.</p>
					{:else if tbp.seriesLoading && !tbp.series}
						<p class="tlab-muted tlab-xs">Loading biomass history for this cell…</p>
					{:else if tbp.seriesError}
						<p class="tlab-status tlab-error">{tbp.seriesError}</p>
					{:else if tbp.series}
						<dl class="tlab-summary">
							<div>
								<dt>Cell biomass</dt>
								<dd>
									{#if tbp.cellValue?.value != null}
										{fmtTbp(tbp.cellValue.value)} <span class="tlab-unit">kg/ha</span>
									{:else}
										<span class="tlab-unit">No data</span>
									{/if}
								</dd>
							</div>
						</dl>
						{#if tbp.seriesLoading}
							<p class="tlab-muted tlab-xs tlab-mt">Filling older years from WaPOR…</p>
						{/if}
						{#if etPanelHidden}
							<button type="button" class="tlab-link tlab-mt" onclick={() => (etPanelHidden = false)}>
								Open biomass stats and time series
							</button>
						{/if}
					{/if}
				</div>
				<p class="tlab-muted tlab-xs tlab-mt">
					FAO WaPOR v3 Level 1 total biomass production (L1-TBP-A), 300 m, dry matter for the calendar
					year. WaPOR does not publish a monthly TBP layer.
				</p>
			{/if}
			{@render sources('tbp')}
		</TLabSection>

		<TLabSection
			title="Water productivity"
			subtitle="FAO WaPOR v3 · annual GBWP, 300 m"
			swatch="linear-gradient(135deg, {GBWP_COLORS[1]}, {GBWP_COLORS[5]}, {GBWP_COLORS[9]})"
			exclusive
			on={showGbwp}
			onToggle={(v) => setDataLayer('gbwp', v)}
			bind:open={openSec.gbwp}
			progress={layerProgress('gbwp')}
		>
			{#if gbwp.rangeError}
				<p class="tlab-status tlab-error">WaPOR productivity unavailable: {gbwp.rangeError}</p>
			{:else if !gbwp.range || !gbwp.period}
				<p class="tlab-muted tlab-xs">Checking latest productivity layer…</p>
			{:else}
				<div class="tlab-snap-head">
					<span class="tlab-snap-title">Year</span>
					<strong>{formatPeriod(gbwp.period)}</strong>
				</div>
				<div class="tlab-snap-row">
					<button
						type="button"
						class="tlab-step"
						aria-label="Previous productivity year"
						disabled={gbwp.idx <= 0}
						onclick={() => gbwp.step(-1)}>‹</button
					>
					<input
						type="range"
						min="0"
						max={gbwp.periods.length - 1}
						step="1"
						aria-label="Productivity year"
						bind:value={gbwp.idx}
					/>
					<button
						type="button"
						class="tlab-step"
						aria-label="Next productivity year"
						disabled={gbwp.idx >= gbwp.periods.length - 1}
						onclick={() => gbwp.step(1)}>›</button
					>
				</div>
				<div class="tlab-snap-ends tlab-xs tlab-muted">
					<span>{gbwp.range.first}</span>
					<span>{gbwp.range.latest}</span>
				</div>

				<div class="tlab-legend tlab-mt">
					<div class="tlab-classes">
						{#each GBWP_COLORS as c}<span style:background={c}></span>{/each}
					</div>
					<div class="tlab-legend-ticks tlab-xs tlab-muted">
						<span>0</span><span>1.5</span><span>4 kg/m³</span>
					</div>
				</div>
				<label class="tlab-opacity tlab-mt">
					<span class="tlab-xs tlab-muted">Opacity</span>
					<input type="range" min="0.1" max="1" step="0.05" bind:value={gbwp.opacity} />
				</label>

				<div class="tlab-subcard">
					<div class="tlab-subcard-title">Selected cell</div>
					{#if !selectedCellId}
						<p class="tlab-muted tlab-xs">Click a cell for its water productivity and yearly history.</p>
					{:else if !showGbwp}
						<p class="tlab-muted tlab-xs">Select this layer to load this cell's productivity.</p>
					{:else if gbwp.seriesLoading && !gbwp.series}
						<p class="tlab-muted tlab-xs">Loading productivity history for this cell…</p>
					{:else if gbwp.seriesError}
						<p class="tlab-status tlab-error">{gbwp.seriesError}</p>
					{:else if gbwp.series}
						<dl class="tlab-summary">
							<div>
								<dt>Cell GBWP</dt>
								<dd>
									{#if gbwp.cellValue?.value != null}
										{gbwp.cellValue.value.toFixed(2)} <span class="tlab-unit">kg/m³</span>
									{:else}
										<span class="tlab-unit">No data</span>
									{/if}
								</dd>
							</div>
						</dl>
						{#if gbwp.seriesLoading}
							<p class="tlab-muted tlab-xs tlab-mt">Filling older years from WaPOR…</p>
						{/if}
						{#if etPanelHidden}
							<button type="button" class="tlab-link tlab-mt" onclick={() => (etPanelHidden = false)}>
								Open productivity stats and time series
							</button>
						{/if}
					{/if}
				</div>
				<p class="tlab-muted tlab-xs tlab-mt">
					FAO WaPOR v3 Level 1 gross biomass water productivity (L1-GBWP-A), 300 m: kilograms of biomass
					per cubic metre of water consumed (AETI) over the year. Higher is more productive.
				</p>
			{/if}
			{@render sources('gbwp')}
		</TLabSection>

		{#if !explorer}
		<TLabSection
			title="Relative soil moisture"
			subtitle="Sentinel-1 radar · 250 m · every 6–12 days{soil.latest ? ` · to ${formatDay(soil.latest)}` : ''}"
			swatch="linear-gradient(135deg, {SM_PALETTE[1]}, {SM_PALETTE[4]}, {SM_PALETTE[7]})"
			exclusive
			on={showSm}
			onToggle={(v) => setDataLayer('sm', v)}
			bind:open={openSec.sm}
		>
			{#if soil.status === 'error'}
				<p class="tlab-status tlab-error">
					Relative soil moisture layer unavailable: {soil.error}
					<button type="button" class="tlab-link" onclick={() => soil.load()}>Try again</button>
				</p>
			{:else if soil.status !== 'done' || !soil.pass}
				<p class="tlab-muted tlab-xs">{showSm ? 'Loading Sentinel-1 relative soil moisture…' : 'Select this layer to load relative soil moisture.'}</p>
			{:else}
				<div class="tlab-snap-head">
					<span class="tlab-snap-title">Satellite pass</span>
					<input
						type="date"
						class="tlab-date"
						min={soil.first}
						max={soil.latest}
						value={soil.date}
						onchange={(e) => e.currentTarget.value && soil.setDate(e.currentTarget.value)}
					/>
				</div>
				<div class="tlab-snap-row">
					<button
						type="button"
						class="tlab-step"
						aria-label="Previous satellite pass"
						disabled={soil.idx <= 0}
						onclick={() => setSmIdx(soil.idx - 1)}>‹</button
					>
					<input
						type="range"
						min="0"
						max={soil.passes.length - 1}
						step="1"
						aria-label="Satellite pass"
						bind:value={smIdx}
						onchange={() => setSmIdx(smIdx)}
					/>
					<button
						type="button"
						class="tlab-step"
						aria-label="Next satellite pass"
						disabled={soil.idx >= soil.passes.length - 1}
						onclick={() => setSmIdx(soil.idx + 1)}>›</button
					>
				</div>
				<div class="tlab-snap-ends tlab-xs tlab-muted">
					<span>{soil.first?.slice(0, 4)}</span>
					<span>{soil.passes.length} passes</span>
					<span>{soil.latest?.slice(0, 4)}</span>
				</div>
				<p class="tlab-muted tlab-xs tlab-mt">
					This pass saw {Math.round(soil.pass.cover * 100)}% of the district; the rest shows the latest pass in the
					{soil.maxAgeDays} days before.
					{#if soil.pass.mean != null}District average <strong>{soil.pass.mean.toFixed(0)}%</strong>.{/if}
				</p>

				<div class="tlab-legend tlab-mt">
					<div class="tlab-classes">
						{#each SM_PALETTE as c}<span style:background={c}></span>{/each}
					</div>
					<div class="tlab-water-ticks tlab-xs tlab-muted">
						{#each SM_BREAKS as b, i}<span style:left="{((i + 1) / SM_PALETTE.length) * 100}%">{b}%</span>{/each}
					</div>
					<p class="tlab-muted tlab-xs">
						Relative surface wetness (top ~5 cm): 0% is the driest and 100% the wettest each spot has been since
						{soil.first?.slice(0, 4)}. Blank: towns, rock, open water.
					</p>
				</div>
				<label class="tlab-opacity tlab-mt">
					<span class="tlab-xs tlab-muted">Opacity</span>
					<input type="range" min="0.1" max="1" step="0.05" bind:value={smOpacity} />
				</label>

				<div class="tlab-subcard">
					<div class="tlab-subcard-title">Selected cell</div>
					{#if !selectedCellId}
						<p class="tlab-muted tlab-xs">Click a cell for its relative soil moisture stats and history.</p>
					{:else}
						<dl class="tlab-summary">
							<div>
								<dt>Cell soil wetness</dt>
								<dd>
									{#if smCellValue}
										<span class="tlab-sm-chip" style:background={smColor(smCellValue.value)}></span>
										{smCellValue.value}<span class="tlab-unit">%</span>
										{#if smCellValue.date !== soil.date}<span class="tlab-unit"> · {formatDay(smCellValue.date)}</span>{/if}
									{:else}<span class="tlab-unit">No data</span>{/if}
								</dd>
							</div>
						</dl>
						{#if smPanelHidden}
							<button type="button" class="tlab-link tlab-mt" onclick={() => (smPanelHidden = false)}>
								Open relative soil moisture stats and time series
							</button>
						{/if}
					{/if}
				</div>
				<p class="tlab-muted tlab-xs tlab-mt">
					Change detection on Sentinel-1 VV backscatter (10 m RTC from Planetary Computer, averaged to
					250 m). Wetness is relative to each spot's own dry–wet range, not a volumetric reading; crop
					canopy and flooded paddies also change the signal.
				</p>
			{/if}
			{@render sources('sm')}
		</TLabSection>

		<TLabSection
			title="Canal water reach"
			subtitle="TLBC distributaries · how far canal water travels · rabi{reach.years.length ? ` ${reach.years[0]} to ${reach.years.at(-1)}` : ''}"
			swatch="linear-gradient(135deg, {REACH_GROUPS.got.color}, {REACH_GROUPS.some.color}, {REACH_GROUPS.none.color})"
			exclusive
			on={showReach}
			onToggle={(v) => setDataLayer('reach', v)}
			bind:open={openSec.reach}
		>
			{#if reach.status === 'error'}
				<p class="tlab-status tlab-error">
					Canal reach layer unavailable: {reach.error}
					<button type="button" class="tlab-link" onclick={() => reach.load()}>Try again</button>
				</p>
			{:else if reach.status !== 'done' || !reach.year}
				<p class="tlab-muted tlab-xs">{showReach ? 'Loading canal reach…' : 'Select this layer to see where canal water reaches.'}</p>
			{:else}
				<div class="tlab-snap-head">
					<span class="tlab-snap-title">Rabi season (Jan–Mar)</span>
					<strong>{reach.year}</strong>
				</div>
				<div class="tlab-snap-row">
					<button type="button" class="tlab-step" aria-label="Previous rabi season" disabled={reach.yearIdx <= 0} onclick={() => reach.step(-1)}>‹</button>
					<input type="range" min="0" max={reach.years.length - 1} step="1" aria-label="Rabi season" bind:value={reach.yearIdx} />
					<button type="button" class="tlab-step" aria-label="Next rabi season" disabled={reach.yearIdx >= reach.years.length - 1} onclick={() => reach.step(1)}>›</button>
				</div>
				<div class="tlab-snap-ends tlab-xs tlab-muted">
					<span>{reach.years[0]}</span>
					<span>{reach.years.at(-1)}</span>
				</div>
				{#if reach.shut}
					<p class="tlab-status tlab-error tlab-xs">The canal was shut this season.</p>
				{/if}

				<div class="tlab-legend tlab-mt">
					<div class="tlab-subcard-title">Every TLBC canal in Raichur, rabi {reach.year}</div>
					<ul class="tlab-crop-key tlab-xs">
						{#each CANAL_KIND_ORDER as k, i (k)}
							<li>
								<span class="tlab-layer-name"><span class="tlab-sm-chip" style:background={CANAL_KINDS[k].color}></span>{CANAL_KINDS[k].label}</span>
							</li>
						{/each}
						<li>
							<span class="tlab-layer-name"><span class="tlab-sm-chip tlab-reach-dot"></span>Red dot: where the water stops</span>
						</li>
					</ul>
					<p class="tlab-muted tlab-xs">Click a canal to open it</p>
				</div>

				<div class="tlab-subcard">
					<div class="tlab-subcard-title">Opened distributary</div>
					{#if !reach.canal}
						<p class="tlab-muted tlab-xs">None. Its land parts and farm fields show once you open one.</p>
					{:else}
						{@const stop = reach.canal.years[reach.year]}
						{@const k = canalKind(stop)}
						<dl class="tlab-summary tlab-summary-one">
							<div>
								<dt>{reach.canal.name}</dt>
								<dd><span class="tlab-sm-chip" style:background={k ? CANAL_KINDS[k].color : '#e5e7eb'}></span>{k ? CANAL_KINDS[k].label : 'No answer'}</dd>
							</div>
							<div>
								<dt>{k === 'part' ? 'Water stops at' : 'Length'}</dt>
								<dd>{k === 'part' ? `km ${stop?.stopKm} of ${stop?.lengthKm ?? '—'}` : `${stop?.lengthKm ?? '—'} km`}</dd>
							</div>
						</dl>
						<div class="tlab-reach-legend tlab-mt">
							<b class="tlab-xs">Water used by crops, Jan–Mar {reach.year}</b>
							<span class="tlab-reach-ramp" style:background="linear-gradient(90deg, {AET_COLORS.join(', ')})"></span>
							<span class="tlab-reach-ramp-ends"><span>0 · none</span><b>14+ mm per 8 days</b></span>
							<span class="tlab-reach-why">Wet line: {fmt1(stop?.lineMm ?? 7)} mm</span>
						</div>
						<p class="tlab-muted tlab-xs">
							{#if reach.partsLoading}Loading its land parts…{:else if reach.partsError}Land parts unavailable: {reach.partsError}{:else}Land parts and farm fields coloured by water use, as on the water map. Click a grid cell for its farm fields.{/if}
						</p>
						<button type="button" class="tlab-link tlab-mt" onclick={() => openReachCanal(null)}>Back to every distributary</button>
					{/if}
				</div>

				<div class="tlab-subcard">
					<div class="tlab-subcard-title">Selected cell</div>
					{#if !selectedCellId}
						<p class="tlab-muted tlab-xs">Open a distributary, then click a grid cell to see whether canal water reached each farm field.</p>
					{:else if !reachCellHa}
						<p class="tlab-muted tlab-xs">No TLBC farm plots in this cell.</p>
					{:else}
						{@const main = mainGroup(reachCellHa)}
						{@const gha = groupHa(reachCellHa)}
						<dl class="tlab-summary">
							<div>
								<dt>Most of its farm land</dt>
								<dd>
									<span class="tlab-sm-chip" style:background={groupColor(main)}></span>
									{main ? REACH_GROUPS[main].label : '—'}
								</dd>
							</div>
						</dl>
						<ul class="tlab-crop-key tlab-xs">
							{#each REACH_GROUP_ORDER as k, i (k)}
								{#if gha[i] >= 0.05}
									<li>
										<span class="tlab-layer-name"><span class="tlab-sm-chip" style:background={REACH_GROUPS[k].color}></span>{REACH_GROUPS[k].label}</span>
										<span class="tlab-count">{fmtReachHa(gha[i])} ha</span>
									</li>
								{/if}
							{/each}
						</ul>
						<p class="tlab-muted tlab-xs tlab-mt">
							{#if reach.plotsLoading}
								Loading this cell's farm plots…
							{:else if reach.plotsError}
								Farm plots unavailable: {reach.plotsError}
							{:else if reachPlots}
								{reachPlots.features.length.toLocaleString('en-IN')} farm plots, coloured by whether canal water reached them. Click one for every season.
							{/if}
						</p>
						{#if reachPanelHidden}
							<button type="button" class="tlab-link tlab-mt" onclick={() => (reachPanelHidden = false)}>Open canal reach details</button>
						{/if}
					{/if}
				</div>
				<p class="tlab-muted tlab-xs tlab-mt">
					Where canal water stopped on each of the {reach.canals.length} TLBC distributaries in Raichur, judged from MODIS
					plant water use and Sentinel-2 greenness. From satellite pictures. Not checked on the ground. The stop may
					be water running out, or farmers growing dry crops on black soil.
				</p>
			{/if}
			{@render sources('reach')}
		</TLabSection>

		<TLabSection
			title="Crop survey"
			subtitle="Karnataka crop survey · crop area per cell and parcel{crops.seasons.length ? ` · ${crops.seasons[0].label} to ${crops.seasons.at(-1)?.label}` : ''}"
			swatch="linear-gradient(135deg, #b45309, #db2777, #2563eb)"
			exclusive
			on={showCrops}
			onToggle={(v) => setDataLayer('crops', v)}
			bind:open={openSec.crops}
		>
			{#if crops.status === 'error'}
				<p class="tlab-status tlab-error">
					Crop survey layer unavailable: {crops.error}
					<button type="button" class="tlab-link" onclick={() => crops.load()}>Try again</button>
				</p>
			{:else if crops.status !== 'done' || !crops.season}
				<p class="tlab-muted tlab-xs">{showCrops ? 'Loading crop survey…' : 'Select this layer to load the crop survey.'}</p>
			{:else}
				<p class="tlab-muted tlab-xs">
					{#if crops.season.villages.total}
						{crops.season.villages.withData} of {crops.season.villages.total} villages ·
						{fmtHa(crops.districtTotal)} ha surveyed{#if crops.collecting}{' '}·
							still collecting{/if}
					{:else}
						Parcel records from the Raichur crop survey scrape. Click a cell to load them.
					{/if}
					Year, season and legend are on the map.
				</p>

				<div class="tlab-snap-head tlab-mt">
					<span class="tlab-snap-title">Colour cells by</span>
					<select
						class="tlab-date"
						aria-label="Colour cells by"
						value={crops.focus ?? ''}
						onchange={(e) => (crops.focus = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
					>
						<option value="">Main crop</option>
						{#each crops.district.filter((a) => !a.group.idle) as a (a.group.id)}<option value={a.group.id}>{cropText(a.group)} area</option>{/each}
					</select>
				</div>

				{#if cropFocus}
					<div class="tlab-legend">
						<div class="tlab-classes">
							{#each focusRamp(cropFocus.color) as c}<span style:background={c}></span>{/each}
						</div>
						<div class="tlab-water-ticks tlab-xs tlab-muted">
							{#each FOCUS_BREAKS.slice(0, -1) as b, i}<span style:left="{((i + 1) / FOCUS_BREAKS.length) * 100}%">{b}</span>{/each}
						</div>
						<p class="tlab-muted tlab-xs">
							{#if cropPlotsOn}{cropText(cropFocus)} share of each parcel, lightest under 20% to darkest over 80%.{:else}{cropText(cropFocus)}, hectares per cell (about 1.3 km²).{/if}
						</p>
					</div>
				{:else}
					<ul class="tlab-crop-key tlab-xs">
						{#each crops.district.filter((a) => !a.group.idle).slice(0, 10) as a (a.group.id)}
							{@const kn = primaryKn(a.group)}
							<li>
								<button type="button" class="tlab-layer-name" onclick={() => (crops.focus = a.group.id)} title="Map {cropText(a.group)} area">
									<span class="tlab-swatch-lg" style:background={a.group.color}></span>
									<span class="tlab-crop-label">
										{#if kn}<span class="tlab-kn">{kn}</span>{/if}
										<span class="tlab-en">{a.group.name}</span>
									</span>
								</button>
								<span class="tlab-count">{fmtHa(a.ha)} ha</span>
							</li>
						{/each}
					</ul>
					<p class="tlab-muted tlab-xs">
						{#if cropPlotsOn}
							Each parcel takes the colour of its largest crop; click a crop to map its share.
						{:else}
							Each cell takes the colour of its largest crop. Stronger fill means that crop covers more of the
							cell (~125 ha). Click a cell to colour its parcels.
						{/if}
					</p>
				{/if}

				<p class="tlab-muted tlab-xs tlab-mt">
					{#if !selectedCellId}
						Click a grid cell to load its cadastral parcels and crop survey records.
					{:else if !plotCodes.length}
						No village cadastral map overlaps this cell.
					{:else if !crops.plotsLoaded(plotCodes)}
						Loading cadastral parcels and crop survey rows for this cell…
					{:else}
						Showing {cropPlots?.features.length.toLocaleString('en-IN') ?? 0} parcels in this cell.
						Click a parcel for its crops and year-by-year trend.
					{/if}
				</p>

				<div class="tlab-subcard">
					<div class="tlab-subcard-title">Selected cell</div>
					{#if !selectedCellId}
						<p class="tlab-muted tlab-xs">Click a cell for its crops this season and across every season.</p>
					{:else}
						{@const cellAreas =
							crops.plotsLoaded(plotCodes) && selectedCellRing
								? crops.plotCellAreas(plotCodes, selectedCellRing)
								: []}
						{@const main = crops.main(cellAreas)}
						<dl class="tlab-summary">
							<div>
								<dt>Main crop</dt>
								<dd>{#if main}<span class="tlab-sm-chip" style:background={main.group.color}></span>{cropText(main.group)}{:else}<span class="tlab-unit">No records</span>{/if}</dd>
							</div>
							<div>
								<dt>Surveyed</dt>
								<dd>{fmtHa(cellAreas.reduce((s, a) => s + a.ha, 0))} <span class="tlab-unit">ha</span></dd>
							</div>
						</dl>
					{/if}
				</div>
				{#if cropPanelHidden}
					<button type="button" class="tlab-link tlab-mt" onclick={() => (cropPanelHidden = false)}>Open crop survey stats</button>
				{/if}
				<p class="tlab-muted tlab-xs tlab-mt">
					Crops are the Raichur FRUITS scrape (raichur_raw on S3). Outlines are KGIS cadastral parcels.
					Pick a year and season on the map. Owner names are not kept.
				</p>
			{/if}
			{@render sources('crops')}
		</TLabSection>
		{/if}

		<div class="tlab-group-label">Overlays</div>

		<TLabSection
			title="Boundaries"
			subtitle="{explorer ? 'Region' : 'District'} outline{wucs ? ' · WUCS boundaries' : ''}"
			on={boundariesOn}
			onToggle={setBoundaries}
			bind:open={openSec.boundaries}
		>
			<label class="tlab-check">
				<input type="checkbox" bind:checked={showBoundary} />
				<span class="tlab-swatch-lg tlab-swatch-outline"></span>
				<span>{explorer ? 'Region boundary' : 'District boundary'}</span>
			</label>
			{#if wucs}
				<label class="tlab-check">
					<input type="checkbox" bind:checked={showWucs} />
					<span class="tlab-swatch-lg tlab-swatch-wucs"></span>
					<span>TLBC D-95 WUCS boundaries</span>
				</label>
			{/if}
			{#if !explorer}{@render sources('boundaries')}{/if}
		</TLabSection>

		{#if !explorer}
		<TLabSection
			title="Villages"
			subtitle="Village boundaries{villages ? ` · ${villages.features.length.toLocaleString('en-IN')}` : ''}"
			swatch="#e2e8f0"
			on={showVillages}
			onToggle={(v) => (showVillages = v)}
			bind:open={openSec.villages}
		>
			<p class="tlab-muted tlab-xs">
				{villages ? 'Revenue village outlines; names appear when zoomed in.' : 'Loading village boundaries…'}
			</p>
			{@render sources('villages')}
		</TLabSection>

		<TLabSection
			title="Canals"
			subtitle="Canal network{canals ? ` · ${canals.features.length.toLocaleString('en-IN')} segments` : ''}"
			on={showCanals}
			onToggle={(v) => (showCanals = v)}
			bind:open={openSec.canals}
		>
			{#if canals}
				<ul class="tlab-canal-key tlab-xs tlab-muted">
					{#each CANAL_KEY as k}
						<li><span style:height="{k.weight}px" style:background={k.color}></span>{k.label}</li>
					{/each}
				</ul>
			{:else}
				<p class="tlab-muted tlab-xs">Loading canals…</p>
			{/if}
			{@render sources('canals')}
		</TLabSection>
		{/if}

		<TLabSection
			title="Grid"
			subtitle="S2 level-13 cells{grid ? ` · ${grid.features.length.toLocaleString('en-IN')}` : ''}"
			on={showGrid}
			onToggle={(v) => (showGrid = v)}
			bind:open={openSec.grid}
		>
			<p class="tlab-muted tlab-xs">Cell outlines. Cells stay clickable when the grid is hidden.</p>
			{@render sources('grid')}
		</TLabSection>

		{#if geometryError}
			<p class="tlab-status tlab-error">{geometryError}</p>
		{/if}
	</aside>

	<div class="tlab-map-wrap">
		<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
		{#key explorer ? (region?.key ?? '') : 'raichur'}
		<TLabMap
			bind:this={mapRef}
			{waporExtent}
			initialView={explorer ? { center: [22.5, 80.5], zoom: 5 } : undefined}
			{grid}
			{boundary}
			{data}
			{selectedCellId}
			visible={mapVisible}
			{showBoundary}
			{showGrid}
			{wucs}
			{showWucs}
			{canals}
			{showCanals}
			etMonth={showEt
				? etMonth
				: showEtWapor
					? waporMonth
					: showPcp
						? pcpMonth
						: showNpp
							? npp.period
							: showTbp
								? tbp.period
								: showGbwp
									? gbwp.period
									: null}
			etKind={showEt
				? 'nrsc'
				: showEtWapor
					? 'wapor'
					: showPcp
						? 'pcp'
						: showNpp
							? 'npp'
							: showTbp
								? 'tbp'
								: showGbwp
									? 'gbwp'
									: null}
			etOpacity={showEt
				? etOpacity
				: showEtWapor
					? waporOpacity
					: showPcp
						? pcpOpacity
						: showNpp
							? npp.opacity
							: showTbp
								? tbp.opacity
								: gbwp.opacity}
			{cellFills}
			cellFillOpacity={
				showLandscape
					? landscapeOpacities
					: (showCrops || waterFromSurvey) && crops.status === 'done' && !crops.focus
						? crops.fillOpacities
						: null
			}
			{cellTooltip}
			raster={smRaster}
			rasterLut={SM_LUT}
			rasterLabel={smLabel}
			rasterOpacity={smOpacity}
			{waterPlots}
			focusCover={showLandscape}
			waterPlotColors={showRevenue ? revenuePlotColors : water.plotColors}
			waterSelectedPlot={waterPlots ? water.selectedPlot : null}
			waterSelectedCrop={waterPlots && water.viewMode === 'group' ? water.selectedCrop : null}
			onWaterPlotSelect={selectWaterPlot}
			selectedFeatureId={selectedFeature?.id != null ? String(selectedFeature.id) : null}
			onCellSelect={selectCell}
			onFeatureSelect={(f) => (selectedFeature = f)}
			{villages}
			{showVillages}
			reachAreas={showReach ? reach.areas : null}
			{reachAreaStyle}
			reachAreaTooltip={(c) => reach.canalTooltip(c)}
			onReachArea={openReachCanal}
			reachLines={showReach ? reach.lines : null}
			reachParts={showReach ? reach.parts : null}
			{reachPartStyle}
			reachPartTooltip={(p) => reach.partTooltip(p as never)}
			reachPins={showReach ? reach.pins : []}
			reachPlotLook={showReach}
			reachKey="{reach.year}|{reach.canalName}|{reachPlots ? 'fields' : ''}"
			cropPlots={showReach ? reachPlots : cropPlots}
			cropPlotFills={showReach ? reach.plotFills : cropPlotFills}
			cropPlotTooltip={(pid) => (showReach ? reach.plotTooltip(pid) : crops.plotTooltip(pid))}
			selectedCropPlot={showReach ? selectedReachPlot : selectedCropPlot}
			fieldCropSeason={showLandscape ? water.seasonKey || null : null}
			onCropPlotSelect={(pid) => {
				if (showReach) {
					selectedReachPlot = pid;
					reachPanelHidden = false;
					return;
				}
				selectedCropPlot = pid;
				cropPanelHidden = false;
				if (showCrops) openSec.crops = true;
			}}
		/>
		{/key}
			{#snippet failed(error, reset)}
				<div class="tlab-map-failed">
					<p>The map hit an error and stopped updating.</p>
					<pre class="tlab-map-failed-msg">{error instanceof Error ? error.message : String(error)}</pre>
					<button type="button" class="tlab-link" onclick={reset}>Reload map</button>
				</div>
			{/snippet}
		</svelte:boundary>
		{#if pageErrors.length}
			<div class="tlab-page-errors" role="alert">
				<div class="tlab-page-errors-head">
					<strong>Something went wrong in the page</strong>
					<button type="button" class="tlab-link" onclick={() => (pageErrors = [])}>Dismiss</button>
				</div>
				{#each pageErrors as msg}
					<pre>{msg}</pre>
				{/each}
			</div>
		{/if}
		{#if showRevenue && water.status === 'done'}
			<TLabMapHud
				title="Market revenue"
				years={water.years}
				year={landscapeYear}
				onYear={(y) => water.setYear(y)}
				seasons={landscapeSeasons}
				seasonKey={water.seasonKey || null}
				onSeason={(k) => water.setSeason(k)}
				legendItems={revenueCellLegend?.items ?? []}
				rampColors={revenueCellLegend ? revenueCellLegend.ramp : REVENUE_PALETTE}
				rampTicks={revenueCellLegend ? revenueCellLegend.ticks : market.breaks.map((b) => compactRupees(b))}
				legendNote={market.status === 'done'
					? revenueCellLegend
						? `${revenueCellLegend.note}${water.seasonKey ? ` · ${water.seasonKey}` : ''}`
						: `₹ gross revenue per cell${water.seasonKey ? ` · ${water.seasonKey}` : ''}. Grey: no priced crop. Click a cell for its plots.`
					: market.status === 'error'
						? `Mandi prices unavailable: ${market.error}`
						: 'Fetching mandi prices…'}
			/>
		{:else if showWater && water.status === 'done'}
			<TLabWaterControls
				{water}
				source={waterCropSource}
				onSource={setWaterCropSource}
				surveyYears={cropYears}
				surveyYear={crops.season?.year ?? null}
				onSurveyYear={setSurveyYear}
				surveySeasons={surveyHudSeasons}
				surveySeasonKey={crops.seasonKey}
				onSurveySeason={setSurveySeason}
				surveyLegend={surveyHudLegend}
				surveyNote={surveyHudNote}
				surveyReady={crops.status === 'done'}
				allowSurvey={!explorer}
			/>
		{:else if showLandscape && water.status === 'done'}
			<TLabMapHud
				title="Google ALU AMED"
				years={water.years}
				year={landscapeYear}
				onYear={(y) => water.setYear(y)}
				seasons={landscapeSeasons}
				seasonKey={water.seasonKey || null}
				onSeason={(k) => water.setSeason(k)}
				legendItems={landscapeHudLegend}
				legendNote={gapi.status === 'loading' && gapi.total
					? `Loading Google ALU crops… ${gapi.done.toLocaleString('en-IN')} of ${gapi.total.toLocaleString('en-IN')} cells.`
					: gapi.status === 'error'
						? `Google ALU crops unavailable: ${gapi.error}`
						: data
							? `Farm plots coloured by Google's predicted crop${water.seasonKey ? ` · ${water.seasonKey}` : ''}. Unknown: ALU could not name the crop. No prediction: no crop call this season (not fallow).`
							: 'Colour is the largest Google ALU class, including Unknown and No prediction. Unknown: ALU could not name the crop. No prediction: no crop call this season (not fallow).'}
			/>
		{:else if showReach && reach.status === 'done' && reach.year}
			{#snippet reachWaterLegend()}
				{@const stop = reach.canal?.years[reach.year ?? '']}
				{@const line = stop?.lineMm ?? 7}
				<div class="tlab-reach-legend">
					<b>Water used by crops, Jan–Mar {reach.year}</b>
					<span class="tlab-reach-ramp" style:background="linear-gradient(90deg, {AET_COLORS.join(', ')})"></span>
					<span class="tlab-reach-ramp-ends"><span>0 · none</span><b>14+ mm per 8 days</b></span>
					<span class="tlab-reach-why">Wet line: {fmt1(line)} mm</span>
					<span class="tlab-reach-why">
						Same colours as the water-use picture. Red pin: where the water stops.{stop?.bar != null
							? ` A part counts as wet if more than ${stop.bar}% of its farmland uses over ${fmt1(line)} mm.`
							: ''}
					</span>
					{#if reach.shut}<span class="tlab-reach-why">The canal was shut in rabi {reach.year}.</span>{/if}
				</div>
			{/snippet}
			<TLabMapHud
				title={reach.canal || reachPlots ? 'Canal water reach' : `Every TLBC canal in Raichur, rabi ${reach.year}`}
				years={[]}
				year={null}
				onYear={() => {}}
				seasons={[]}
				seasonKey={null}
				onSeason={() => {}}
				legendItems={[
					...CANAL_KIND_ORDER.map((k) => ({ color: CANAL_KINDS[k].color, label: CANAL_KINDS[k].label })),
					{ color: '#c2412d', label: 'Red dot: where the water stops' }
				]}
				legendNote={reach.shut ? `The canal was shut in rabi ${reach.year}.` : 'Click a canal to open it'}
				legend={reach.canal || reachPlots ? reachWaterLegend : undefined}
			>
				{#snippet extra()}
					<label class="grow">
						<span>Rabi season</span>
						<select value={reach.year} onchange={(e) => reach.setYear(e.currentTarget.value)}>
							{#each reach.years as y (y)}<option value={y}>{y}{reach.shut && y === reach.year ? ' (canal shut)' : ''}</option>{/each}
						</select>
					</label>
					<label class="grow">
						<span>Distributary</span>
						<select value={reach.canalName ?? ''} onchange={(e) => openReachCanal(e.currentTarget.value || null)}>
							<option value="">Every distributary</option>
							{#each reach.canals as c (c.name)}<option value={c.name}>{c.name}</option>{/each}
						</select>
					</label>
				{/snippet}
			</TLabMapHud>
		{:else if showCrops && crops.status === 'done' && crops.season}
			<TLabMapHud
				title="Crop survey"
				years={cropYears}
				year={crops.season.year}
				onYear={setCropYear}
				seasons={surveyHudSeasons}
				seasonKey={crops.seasonKey}
				onSeason={(k) => (crops.seasonKey = k)}
				legendItems={cropFocus ? [] : surveyHudLegend}
				rampColors={cropFocus ? focusRamp(cropFocus.color) : []}
				rampTicks={cropFocus ? FOCUS_BREAKS.slice(0, -1).map(String) : []}
				legendNote={cropFocus
					? cropPlotsOn
						? `${cropText(cropFocus)} share of each parcel.`
						: `${cropText(cropFocus)}, hectares per cell.`
					: surveyHudNote}
			>
				{#snippet extra()}
					<label class="grow">
						<span>Colour by</span>
						<select
							value={crops.focus ?? ''}
							onchange={(e) => (crops.focus = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
						>
							<option value="">Main crop</option>
							{#each crops.district.filter((a) => !a.group.idle) as a (a.group.id)}
								<option value={a.group.id}>{cropText(a.group)} area</option>
							{/each}
						</select>
					</label>
				{/snippet}
			</TLabMapHud>
		{/if}
		{#if loading}
			<div class="tlab-map-loading">Fetching live data…</div>
		{:else if showLandscape && data && !selectedFeature}
			<div class="tlab-map-loading tlab-map-hint">Click a plot, well or pond for details</div>
		{/if}
	</div>

	{#if selectedFeature}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabFeaturePanel
					feature={selectedFeature}
					cellToken={selectedToken}
					seasonKey={water.seasonKey || null}
					stageCtx={data ? stageContext(data.features) : null}
					onSeason={(k) => {
						if (water.seasons.some((s) => s.key === k)) water.setSeason(k);
					}}
					onClose={() => (selectedFeature = null)}
				/>
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show this feature's details.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{:else if showLandscape && (!explorer || gapi.status !== 'idle')}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabGapiPanel
					{gapi}
					{regionName}
					seasons={water.seasons.map((s) => s.key)}
					onSeason={(k) => water.setSeason(k)}
					wide={Boolean(data && selectedCellId)}
				>
					{#if data && selectedCellId}
						<TLabCropStage features={data.features} seasonKey={water.seasonKey || null} cellToken={selectedToken} />
					{/if}
				</TLabGapiPanel>
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show Google ALU district insights.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{:else if showRevenue && revenueCellShown && !revenuePanelHidden}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabRevenueCellPanel
					{market}
					{water}
					cellToken={selectedToken}
					onClose={() => (revenuePanelHidden = true)}
					onZoomPlot={(id) => mapRef?.zoomToWaterPlot(id)}
					onZoomCrop={(crop) => mapRef?.zoomToWaterCrop(crop)}
				/>
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show this cell's revenue.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{:else if showRevenue}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabRevenuePanel
					{market}
					{regionName}
					cellId={selectedCellId}
					cellToken={selectedCellId ? selectedToken : null}
					plotsLoading={showRevenue && water.cellLoading}
					plotsError={revenueCellShown ? water.cellError : null}
					onRetry={() => boundary && market.retry(boundary)}
					onOpenCell={revenueCellShown ? () => (revenuePanelHidden = false) : undefined}
					seasonMix={gapi.allMix}
					waterSeasons={water.seasons}
					onSeason={(k) => water.setSeason(k)}
				/>
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show market revenue.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{:else if showWater && waterFromGapi && waterCellShown && !waterPanelHidden}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabWaterPanel
					{water}
					cellToken={selectedToken}
					onClose={() => (waterPanelHidden = true)}
					onZoomPlot={(id) => mapRef?.zoomToWaterPlot(id)}
					onZoomCrop={(crop) => mapRef?.zoomToWaterCrop(crop)}
				/>
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show this cell's water budget.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{:else if showWater && waterFromGapi && (!explorer || water.status !== 'idle')}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabWaterDistrictPanel {water} {regionName} onSeason={(k) => water.setSeason(k)} />
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show district water budget insights.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{:else if SHOW_NRSC_ET && showEt && etRange}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabEtPanel
					{regionName}
					cellToken={selectedCellId && !etPanelHidden ? selectedToken : null}
					months={etMonths}
					series={selectedCellId && !etPanelHidden ? etSeries : null}
					loading={etSeriesLoading}
					error={selectedCellId && !etPanelHidden ? etSeriesError : null}
					bind:idx={etIdx}
					onClose={() => (etPanelHidden = true)}
				/>
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show ET insights.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{:else if showPcp && pcpRange}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabEtPanel
					{regionName}
					cellToken={selectedCellId && !etPanelHidden ? selectedToken : null}
					months={pcpMonths}
					series={selectedCellId && !etPanelHidden ? pcpSeries : null}
					loading={pcpSeriesLoading}
					error={selectedCellId && !etPanelHidden ? pcpSeriesError : null}
					bind:idx={pcpIdx}
					mode="rain"
					sourceNote="FAO WaPOR v3 L1-PCP-M (~5 km CHIRPS), monthly rainfall."
					onClose={() => (etPanelHidden = true)}
				/>
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show rainfall insights.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{:else if showEtWapor && waporRange}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabEtPanel
					{regionName}
					cellToken={selectedCellId && !etPanelHidden ? selectedToken : null}
					months={waporMonths}
					series={selectedCellId && !etPanelHidden ? waporSeries : null}
					loading={waporSeriesLoading}
					error={selectedCellId && !etPanelHidden ? waporSeriesError : null}
					bind:idx={waporIdx}
					sourceNote="FAO WaPOR v3 L1-AETI-M (300 m), monthly AETI converted to mm/day."
					onClose={() => (etPanelHidden = true)}
				/>
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show WaPOR ET insights.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{:else if showNpp && npp.range}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabEtPanel
					{regionName}
					cellToken={selectedCellId && !etPanelHidden ? selectedToken : null}
					months={npp.periods}
					series={selectedCellId && !etPanelHidden ? npp.series : null}
					loading={npp.seriesLoading}
					error={selectedCellId && !etPanelHidden ? npp.seriesError : null}
					bind:idx={npp.idx}
					mode="npp"
					sourceNote="FAO WaPOR v3 L1-NPP-M (300 m), monthly net primary production in gC/m²."
					onClose={() => (etPanelHidden = true)}
				/>
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show NPP insights.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{:else if showTbp && tbp.range}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabEtPanel
					{regionName}
					cellToken={selectedCellId && !etPanelHidden ? selectedToken : null}
					months={tbp.periods}
					series={selectedCellId && !etPanelHidden ? tbp.series : null}
					loading={tbp.seriesLoading}
					error={selectedCellId && !etPanelHidden ? tbp.seriesError : null}
					bind:idx={tbp.idx}
					mode="biomass"
					sourceNote="FAO WaPOR v3 L1-TBP-A (300 m), annual total biomass production in kg dry matter per hectare."
					onClose={() => (etPanelHidden = true)}
				/>
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show biomass insights.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{:else if showGbwp && gbwp.range}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabEtPanel
					{regionName}
					cellToken={selectedCellId && !etPanelHidden ? selectedToken : null}
					months={gbwp.periods}
					series={selectedCellId && !etPanelHidden ? gbwp.series : null}
					loading={gbwp.seriesLoading}
					error={selectedCellId && !etPanelHidden ? gbwp.seriesError : null}
					bind:idx={gbwp.idx}
					mode="wp"
					sourceNote="FAO WaPOR v3 L1-GBWP-A (300 m), annual gross biomass water productivity in kg/m³."
					onClose={() => (etPanelHidden = true)}
				/>
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show water productivity insights.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{:else if showReach}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabReachPanel
					{reach}
					cellId={selectedCellId && !reachPanelHidden ? selectedCellId : null}
					cellToken={selectedCellId && !reachPanelHidden ? selectedToken : null}
					plotId={reachPanelHidden ? null : selectedReachPlot}
					onOpenCanal={openReachCanal}
					onClearPlot={() => (selectedReachPlot = null)}
					onClose={() => {
						if (selectedCellId && !reachPanelHidden) reachPanelHidden = true;
						else openReachCanal(null);
					}}
				/>
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show canal reach insights.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{:else if showSm}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabSmPanel
					{soil}
					cellId={selectedCellId && !smPanelHidden ? selectedCellId : null}
					cellToken={selectedCellId && !smPanelHidden ? selectedToken : null}
					onClose={() => (smPanelHidden = true)}
				/>
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show relative soil moisture insights.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{:else if (showCrops || waterFromSurvey) && crops.status === 'done' && crops.season}
		<div class="tlab-panel-wrap">
			<svelte:boundary onerror={(e) => reportError(e instanceof Error ? (e.stack ?? e.message) : String(e))}>
				<TLabCropPanel
					{crops}
					cellId={selectedCellId && !cropPanelHidden ? selectedCellId : null}
					cellToken={selectedCellId && !cropPanelHidden ? selectedToken : null}
					plotId={cropPanelHidden ? null : selectedCropPlot}
					plotCodes={cropPanelHidden ? [] : plotCodes}
					cellRing={cropPanelHidden ? null : selectedCellRing}
					onClearPlot={() => (selectedCropPlot = null)}
					onClose={selectedCellId && !cropPanelHidden ? () => (cropPanelHidden = true) : undefined}
				/>
				{#snippet failed()}
					<p class="tlab-status tlab-error">Could not show the crop survey statistics.</p>
				{/snippet}
			</svelte:boundary>
		</div>
	{/if}
</div>

<style>
	.tlab {
		display: flex;
		height: calc(100dvh - var(--app-nav-h, 3.6rem));
		font-family: 'Montserrat', sans-serif;
		color: #00296b;
	}

	.tlab-side {
		width: 19.5rem;
		flex-shrink: 1;
		min-width: 15rem;
		overflow-y: auto;
		border-right: 1px solid color-mix(in srgb, #00296b 12%, white);
		background: #f8fafc;
		padding: 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
	}

	.tlab-block {
		background: white;
		border: 1px solid color-mix(in srgb, #00296b 10%, white);
		border-radius: 0.6rem;
		padding: 0.85rem;
	}

	h1 {
		margin: 0 0 0.35rem;
		font-family: 'Josefin Sans', sans-serif;
		font-size: 1.3rem;
		font-weight: 700;
	}

	.tlab-muted {
		margin: 0;
		font-size: 0.8rem;
		line-height: 1.5;
		color: color-mix(in srgb, #00296b 65%, white);
	}

	.tlab-xs {
		font-size: 0.7rem;
	}

	.tlab-mt {
		margin-top: 0.6rem;
	}

	.tlab-label {
		font-size: 0.68rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: color-mix(in srgb, #00296b 55%, white);
		margin-bottom: 0.5rem;
	}

	.tlab-cell {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.tlab-cell-id {
		font-weight: 700;
		font-size: 0.95rem;
		word-break: break-all;
	}

	.tlab-link {
		font-size: 0.78rem;
		font-weight: 600;
		color: #1b75e0;
		background: none;
		border: none;
		cursor: pointer;
		padding: 0;
	}

	.tlab-link:hover {
		text-decoration: underline;
	}

	.tlab-snap {
		margin-top: 0.75rem;
		padding-top: 0.7rem;
		border-top: 1px solid color-mix(in srgb, #00296b 10%, white);
	}

	.tlab-snap-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
		font-size: 0.82rem;
		margin-bottom: 0.35rem;
	}

	.tlab-snap-title {
		font-size: 0.75rem;
		color: color-mix(in srgb, #00296b 65%, white);
	}

	.tlab-snap-row {
		display: flex;
		align-items: center;
		gap: 0.35rem;
	}

	.tlab-snap-row input[type='range'] {
		flex: 1;
		min-width: 0;
		accent-color: #1b75e0;
		cursor: pointer;
	}

	.tlab-step {
		width: 1.6rem;
		height: 1.6rem;
		flex-shrink: 0;
		border-radius: 0.35rem;
		border: 1px solid color-mix(in srgb, #00296b 15%, white);
		background: white;
		color: #00296b;
		font-size: 1rem;
		line-height: 1;
		cursor: pointer;
	}

	.tlab-step:disabled {
		opacity: 0.35;
		cursor: default;
	}

	.tlab-step:not(:disabled):hover {
		border-color: #1b75e0;
		color: #1b75e0;
	}

	.tlab-snap-ends {
		display: flex;
		justify-content: space-between;
		margin: 0.15rem 1.95rem 0;
	}


	.tlab-swatch-wucs {
		border: 2px dashed #fb923c;
		background: transparent;
	}

	.tlab-group-label {
		font-size: 0.68rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: color-mix(in srgb, #00296b 55%, white);
		margin: 0.25rem 0.2rem -0.35rem;
		flex-shrink: 0;
	}

	.tlab-group-hint {
		font-weight: 500;
		letter-spacing: 0;
		text-transform: none;
		margin-left: 0.3rem;
	}

	.tlab-cite {
		margin: 0.7rem 0 0;
		padding-top: 0.5rem;
		border-top: 1px dashed #00296b1a;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}

	.tlab-source {
		display: flex;
		flex-wrap: wrap;
		gap: 0.15rem 0.3rem;
		margin: 0;
		font-size: 0.66rem;
		line-height: 1.4;
		color: #00296b99;
	}

	.tlab-source > span:first-child {
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}

	.tlab-source a {
		color: #1b75e0;
		text-decoration: none;
	}

	.tlab-source a:hover {
		text-decoration: underline;
	}


	.tlab-water-exports {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.3rem 0.75rem;
	}

	.tlab-water-ticks {
		position: relative;
		height: 1rem;
		margin-top: 0.2rem;
	}

	.tlab-water-ticks span {
		position: absolute;
		translate: -50% 0;
	}

	.tlab-canal-key {
		list-style: none;
		margin: 0.1rem 0 0.4rem 1.6rem;
		padding: 0;
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.2rem 0.6rem;
	}

	.tlab-canal-key li {
		display: flex;
		align-items: center;
		gap: 0.35rem;
	}

	.tlab-canal-key li span {
		width: 1.1rem;
		border-radius: 999px;
		flex-shrink: 0;
	}

	.tlab-subcard {
		margin-top: 0.75rem;
		padding: 0.6rem 0.65rem;
		border-radius: 0.45rem;
		background: #f8fafc;
		border: 1px solid color-mix(in srgb, #00296b 8%, white);
	}

	.tlab-subcard-title {
		font-size: 0.66rem;
		font-weight: 700;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: color-mix(in srgb, #00296b 55%, white);
		margin-bottom: 0.4rem;
	}

	.tlab-classes {
		display: flex;
		height: 0.55rem;
		border-radius: 999px;
		overflow: hidden;
	}

	.tlab-classes span {
		flex: 1;
	}

	.tlab-unit {
		font-size: 0.72rem;
		font-weight: 500;
		color: color-mix(in srgb, #00296b 60%, white);
	}

	.tlab-reach-legend {
		display: grid;
		gap: 4px;
		font-size: 0.78rem;
	}

	.tlab-reach-ramp {
		display: block;
		width: 150px;
		height: 10px;
	}

	.tlab-reach-ramp-ends {
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
		width: 150px;
		font-size: 0.72rem;
		white-space: nowrap;
	}

	.tlab-reach-why {
		font-size: 0.72rem;
		color: #5b6b86;
	}

	.tlab-sm-chip.tlab-reach-dot {
		background: #c2412d;
		border-radius: 50%;
	}

	.tlab-sm-chip {
		display: inline-block;
		width: 0.7rem;
		height: 0.7rem;
		border-radius: 0.15rem;
		box-shadow: inset 0 0 0 1px #cbd5e1;
		margin-right: 0.2rem;
		vertical-align: -0.05rem;
	}

	.tlab-crop-pick {
		display: flex;
		gap: 0.3rem;
	}

	.tlab-crop-key {
		list-style: none;
		margin: 0.4rem 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}

	.tlab-crop-key li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.tlab-crop-key .tlab-swatch-lg {
		margin-right: 0.4rem;
		align-self: flex-start;
		margin-top: 0.2rem;
	}

	.tlab-crop-label {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		line-height: 1.2;
		min-width: 0;
	}

	.tlab-kn {
		font-weight: 600;
	}

	.tlab-en {
		font-size: 0.68rem;
		font-weight: 500;
		color: color-mix(in srgb, #00296b 55%, white);
	}

	.tlab-crop-key .tlab-layer-name {
		display: flex;
		align-items: flex-start;
	}

	.tlab-date {
		font: inherit;
		font-size: 0.78rem;
		color: #00296b;
		border: 1px solid color-mix(in srgb, #00296b 15%, white);
		border-radius: 0.3rem;
		padding: 0.1rem 0.3rem;
	}

	.tlab-legend-ticks {
		display: flex;
		justify-content: space-between;
		margin-top: 0.2rem;
	}

	.tlab-opacity {
		display: flex;
		align-items: center;
		gap: 0.6rem;
	}

	.tlab-opacity input {
		flex: 1;
		accent-color: #1b75e0;
	}

	.tlab-check {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.82rem;
		cursor: pointer;
		padding: 0.2rem 0;
	}

	.tlab-status {
		margin: 0.6rem 0 0;
		font-size: 0.78rem;
		padding: 0.45rem 0.6rem;
		border-radius: 0.4rem;
		background: color-mix(in srgb, #1b75e0 10%, white);
	}

	.tlab-error {
		background: #fef2f2;
		color: #b91c1c;
	}

	.tlab-warn {
		background: #fffbeb;
		color: #92400e;
	}

	.tlab-layers {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}

	.tlab-layers li {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.25rem 0;
	}

	.tlab-swatch-lg {
		display: inline-block;
		width: 0.9rem;
		height: 0.9rem;
		border-radius: 0.2rem;
		flex-shrink: 0;
	}

	.tlab-swatch-outline {
		border: 2.5px solid #fde047;
		background: transparent;
	}

	.tlab-layer-name {
		flex: 1;
		text-align: left;
		font-size: 0.85rem;
		font-weight: 500;
		color: inherit;
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
	}

	.tlab-layer-name:not(:disabled):hover {
		color: #1b75e0;
		text-decoration: underline;
	}

	.tlab-layer-name:disabled {
		cursor: default;
	}

	.tlab-count {
		font-size: 0.78rem;
		font-variant-numeric: tabular-nums;
		color: color-mix(in srgb, #00296b 60%, white);
	}


	.tlab-summary {
		margin: 0;
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.6rem;
	}

	.tlab-summary-one {
		grid-template-columns: 1fr;
	}

	.tlab-summary dt {
		font-size: 0.7rem;
		color: color-mix(in srgb, #00296b 60%, white);
	}

	.tlab-summary dd {
		margin: 0.1rem 0 0;
		font-weight: 700;
		font-size: 0.95rem;
	}

	.tlab-map-wrap {
		position: relative;
		flex: 1;
		min-width: min(24rem, 36vw);
	}

	.tlab-map-loading {
		position: absolute;
		top: 0.75rem;
		left: 50%;
		translate: -50% 0;
		z-index: 1000;
		background: white;
		color: #00296b;
		font-size: 0.8rem;
		font-weight: 600;
		padding: 0.4rem 0.85rem;
		border-radius: 999px;
		box-shadow: 0 2px 10px rgb(0 0 0 / 0.2);
	}

	.tlab-map-hint {
		font-weight: 500;
		color: color-mix(in srgb, #00296b 75%, white);
		pointer-events: none;
	}

	.tlab-panel-wrap {
		display: flex;
		min-height: 0;
		min-width: 0;
		flex-shrink: 1;
	}

	.tlab-panel-wrap > :global(aside) {
		max-width: 100%;
	}

	/* Every layer's insights panel is as wide as the Google ALU AMED one */
	@media (min-width: 769px) {
		.tlab-panel-wrap > :global(aside) {
			width: clamp(26rem, 36vw, 38rem);
		}
	}

	.tlab-map-failed {
		position: absolute;
		inset: 0;
		display: grid;
		place-content: center;
		gap: 0.5rem;
		text-align: center;
		background: #f8fafc;
		font-size: 0.85rem;
	}

	.tlab-map-failed-msg {
		margin: 0;
		max-width: 32rem;
		white-space: pre-wrap;
		font-size: 0.75rem;
		color: #991b1b;
	}

	.tlab-page-errors {
		position: absolute;
		left: 0.75rem;
		right: 0.75rem;
		bottom: 2rem;
		z-index: 1100;
		max-height: 40%;
		overflow: auto;
		background: #fef2f2;
		color: #991b1b;
		border: 1px solid #fecaca;
		border-radius: 0.5rem;
		padding: 0.6rem 0.75rem;
		font-size: 0.78rem;
		box-shadow: 0 4px 16px rgb(0 0 0 / 0.2);
	}

	.tlab-page-errors-head {
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.tlab-page-errors pre {
		margin: 0.4rem 0 0;
		white-space: pre-wrap;
		word-break: break-word;
		font-size: 0.7rem;
	}

	@media (max-width: 768px) {
		.tlab {
			flex-direction: column;
			height: auto;
		}

		.tlab-side {
			order: 3;
			width: 100%;
			border-right: none;
			border-top: 1px solid color-mix(in srgb, #00296b 12%, white);
		}

		.tlab-map-wrap {
			order: 1;
			height: 65dvh;
			flex: none;
		}

		.tlab-panel-wrap {
			order: 2;
		}
	}
</style>

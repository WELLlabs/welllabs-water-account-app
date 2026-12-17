<script lang="ts">
	import { onMount } from 'svelte';
	import {
		calculateWaterSchedule,
		cropTotalM3PerAcre,
		parseWaterBudgetCsv,
		type WaterBudgetRow
	} from '$lib/waterBudget';
	import { dateLabel, monthLabel, placeName, t } from '$lib/i18n.svelte';
	import PlannerIncome, { type IncomeCrop, type IncomeReport } from './PlannerIncome.svelte';
	import type { ScenarioReport, Table } from '$lib/scenarioPdf';
	import { PlannerMarket, districtLabel } from '$lib/plannerMarket.svelte';

	const CROP_COLORS = [
		'#0ea5e9',
		'#f97316',
		'#a855f7',
		'#ef4444',
		'#14b8a6',
		'#d97706',
		'#78716c',
		'#e11d48',
		'#6366f1',
		'#84cc16',
		'#7c3aed',
		'#0891b2',
		'#db2777',
		'#65a30d',
		'#ea580c',
		'#4f46e5',
		'#059669',
		'#b45309',
		'#9333ea',
		'#0284c7'
	];

	interface CropDef {
		id: string;
		name: string;
		row: WaterBudgetRow;
		color: string;
	}

	interface Allocation {
		cropId: string;
		pct: number;
	}

	let budgetRows = $state<WaterBudgetRow[]>([]);
	let cropDefs = $state<CropDef[]>([]);
	let loadError = $state<string | null>(null);
	let totalAcreage = $state(100);
	let startDate = $state(defaultStartDate());
	let allocations = $state<Allocation[]>([]);

	function defaultStartDate(): string {
		const d = new Date();
		const y = d.getFullYear();
		const m = String(d.getMonth() + 1).padStart(2, '0');
		const day = String(d.getDate()).padStart(2, '0');
		return `${y}-${m}-${day}`;
	}

	const market = new PlannerMarket();

	onMount(async () => {
		void market.init();
		try {
			const res = await fetch('/total_water_needed.csv');
			if (!res.ok) throw new Error(t('Could not load the crop water table.'));
			const text = await res.text();
			const rows = parseWaterBudgetCsv(text);
			budgetRows = rows;
			cropDefs = [
				...rows.map((row, i) => ({
					id: row.crop.toLowerCase().replace(/\s+/g, '-'),
					name: row.crop,
					row,
					color: CROP_COLORS[i % CROP_COLORS.length]
				})),
				{
					id: 'fallow',
					name: 'Fallow',
					row: { crop: 'Fallow', monthM3PerAcre: [] },
					color: '#94a3b8'
				}
			];
		} catch (e) {
			loadError = e instanceof Error ? e.message : t('Could not load the crop water table.');
		}
	});

	let totalPct = $derived(allocations.reduce((s, a) => s + a.pct, 0));
	let remaining = $derived(Math.max(0, 100 - totalPct));
	let isValid = $derived(Math.abs(totalPct - 100) < 0.1);

	function getCrop(id: string): CropDef {
		return cropDefs.find((c) => c.id === id) ?? cropDefs[0];
	}

	function fmt(m3: number): string {
		return Math.round(m3).toLocaleString('en-IN');
	}

	function cropSeasonalM3(alloc: Allocation): number {
		const crop = getCrop(alloc.cropId);
		if (crop.id === 'fallow') return 0;
		const acres = (totalAcreage * alloc.pct) / 100;
		return cropTotalM3PerAcre(crop.row) * acres;
	}

	function cropMonthNeeds(alloc: Allocation) {
		const crop = getCrop(alloc.cropId);
		if (crop.id === 'fallow') return [];
		const acres = (totalAcreage * alloc.pct) / 100;
		const schedule = calculateWaterSchedule(crop.name, startDate, budgetRows, acres);
		return schedule.matchedBudget ? schedule.monthlyNeeds : [];
	}

	let totalSeasonalM3 = $derived(allocations.reduce((s, a) => s + cropSeasonalM3(a), 0));

	/** Overall month-wise totals across all allocations */
	let overallMonths = $derived.by(() => {
		const map = new Map<
			string,
			{ calendarMonth: number; calendarYear: number; waterM3: number; byCrop: Map<string, number> }
		>();

		for (const alloc of allocations) {
			for (const need of cropMonthNeeds(alloc)) {
				const key = `${need.calendarYear}-${need.calendarMonth}`;
				let row = map.get(key);
				if (!row) {
					row = {
						calendarMonth: need.calendarMonth,
						calendarYear: need.calendarYear,
						waterM3: 0,
						byCrop: new Map()
					};
					map.set(key, row);
				}
				row.waterM3 += need.waterM3;
				row.byCrop.set(alloc.cropId, (row.byCrop.get(alloc.cropId) ?? 0) + need.waterM3);
			}
		}

		return Array.from(map.values()).sort(
			(a, b) => a.calendarYear * 100 + a.calendarMonth - (b.calendarYear * 100 + b.calendarMonth)
		);
	});

	let peakMonthM3 = $derived(
		overallMonths.length > 0 ? Math.max(...overallMonths.map((m) => m.waterM3)) : 0
	);

	let irrigatedAllocations = $derived(allocations.filter((a) => getCrop(a.cropId).id !== 'fallow'));

	let incomeCrops = $derived<IncomeCrop[]>(
		irrigatedAllocations.map((a) => {
			const crop = getCrop(a.cropId);
			return {
				id: crop.id,
				name: crop.name,
				color: crop.color,
				acres: (totalAcreage * a.pct) / 100,
				waterM3: cropSeasonalM3(a)
			};
		})
	);

	function addCrop(cropId: string) {
		if (allocations.find((a) => a.cropId === cropId)) return;
		const next = [...allocations, { cropId, pct: 0 }];
		const even = +(100 / next.length).toFixed(1);
		const sumRest = even * (next.length - 1);
		allocations = next.map((a, i) => ({
			...a,
			pct: i === next.length - 1 ? +(100 - sumRest).toFixed(1) : even
		}));
	}

	function removeCrop(cropId: string) {
		const next = allocations.filter((a) => a.cropId !== cropId);
		if (next.length === 0) {
			allocations = [];
			return;
		}
		const even = +(100 / next.length).toFixed(1);
		const sumRest = even * (next.length - 1);
		allocations = next.map((a, i) => ({
			...a,
			pct: i === next.length - 1 ? +(100 - sumRest).toFixed(1) : even
		}));
	}

	function updatePct(cropId: string, raw: number) {
		const pct = Math.max(0, Math.min(100, isNaN(raw) ? 0 : raw));
		allocations = allocations.map((a) => (a.cropId === cropId ? { ...a, pct } : a));
	}

	function distributeEvenly() {
		if (allocations.length === 0) return;
		const even = +(100 / allocations.length).toFixed(1);
		const sumRest = even * (allocations.length - 1);
		allocations = allocations.map((a, i) => ({
			...a,
			pct: i === allocations.length - 1 ? +(100 - sumRest).toFixed(1) : even
		}));
	}

	function clearAll() {
		allocations = [];
	}

	let draggingCropId = $state<string | null>(null);
	let isDragOver = $state(false);

	function onPaletteDragStart(e: DragEvent, cropId: string) {
		draggingCropId = cropId;
		e.dataTransfer!.effectAllowed = 'copy';
		e.dataTransfer!.setData('text/plain', cropId);
	}
	function onBarDragOver(e: DragEvent) {
		e.preventDefault();
		e.dataTransfer!.dropEffect = 'copy';
		isDragOver = true;
	}
	function onBarDragLeave() {
		isDragOver = false;
	}
	function onBarDrop(e: DragEvent) {
		e.preventDefault();
		isDragOver = false;
		const cropId = e.dataTransfer?.getData('text/plain') ?? draggingCropId;
		if (cropId) addCrop(cropId);
		draggingCropId = null;
	}

	let barEl = $state<HTMLElement | null>(null);
	interface ResizeState {
		idx: number;
		startX: number;
		startPcts: number[];
		barWidth: number;
	}
	let resizing = $state<ResizeState | null>(null);

	/** Mouse, pen or finger: the divider follows the pointer until it is released */
	function onDividerPointerDown(e: PointerEvent, idx: number) {
		if (!barEl) return;
		e.preventDefault();
		resizing = {
			idx,
			startX: e.clientX,
			startPcts: allocations.map((a) => a.pct),
			barWidth: barEl.getBoundingClientRect().width
		};
	}
	function onWindowPointerMove(e: PointerEvent) {
		if (!resizing) return;
		const dpct = ((e.clientX - resizing.startX) / resizing.barWidth) * 100;
		const combined = resizing.startPcts[resizing.idx] + resizing.startPcts[resizing.idx + 1];
		const newLeft = Math.max(1, Math.min(combined - 1, resizing.startPcts[resizing.idx] + dpct));
		const newRight = combined - newLeft;
		allocations = allocations.map((a, i) => {
			if (i === resizing!.idx) return { ...a, pct: newLeft };
			if (i === resizing!.idx + 1) return { ...a, pct: newRight };
			return a;
		});
	}
	function onWindowPointerUp() {
		if (resizing) {
			allocations = allocations.map((a) => ({ ...a, pct: Math.round(a.pct * 10) / 10 }));
			resizing = null;
		}
	}

	// PDF export of the scenario, in the page's language
	let incomeReport = $state<IncomeReport | null>(null);
	let exporting = $state(false);
	let exportError = $state<string | null>(null);

	function rupees(v: number): string {
		if (v >= 1e7) return t('₹{n} Cr', { n: (v / 1e7).toFixed(2) });
		if (v >= 1e5) return t('₹{n} L', { n: (v / 1e5).toFixed(2) });
		return `₹${Math.round(v).toLocaleString('en-IN')}`;
	}

	function buildReport(): ScenarioReport {
		const dash = '—';
		const irrigated = irrigatedAllocations.map((a) => getCrop(a.cropId));
		const crops: Table = {
			columns: [
				{ label: t('Crop') },
				{ label: t('Share'), width: 18 },
				{ label: t('Acres'), width: 20 },
				{ label: t('Months'), width: 22 },
				{ label: t('m³ per acre'), width: 26 },
				{ label: t('Water (m³)'), width: 30 }
			],
			rows: allocations.map((a) => {
				const crop = getCrop(a.cropId);
				const fallow = crop.id === 'fallow';
				const months = crop.row.monthM3PerAcre.filter((v) => v !== null).length;
				return {
					color: crop.color,
					cells: [
						t(crop.name),
						`${a.pct.toFixed(1)}%`,
						((totalAcreage * a.pct) / 100).toFixed(1),
						fallow ? dash : String(months),
						fallow ? dash : fmt(cropTotalM3PerAcre(crop.row)),
						fallow ? dash : fmt(cropSeasonalM3(a))
					]
				};
			}),
			totalRow: {
				cells: [t('Total'), `${totalPct.toFixed(1)}%`, ((totalAcreage * totalPct) / 100).toFixed(1), '', '', fmt(totalSeasonalM3)]
			}
		};

		const peak = overallMonths.find((m) => m.waterM3 === peakMonthM3);
		const report: ScenarioReport = {
			fileName: `crop-water-scenario-${startDate}.pdf`,
			title: t('Crop water scenario'),
			subtitle: `${t('Crop Water Calculator')} · ${t('Created {date}', { date: dateLabel(defaultStartDate()) })}`,
			inputs: [
				[t('Start / sowing date'), dateLabel(startDate)],
				[t('Total acreage'), t('{n} acres', { n: totalAcreage })],
				[t('District (prices & yields)'), market.district ? `${placeName(market.district.name)}, ${placeName(market.district.state)}` : t('Not chosen')]
			],
			sharesTitle: t('Crop shares'),
			shares: allocations.map((a) => ({ name: t(getCrop(a.cropId).name), color: getCrop(a.cropId).color, pct: a.pct })),
			cropsTitle: t('Crops and water'),
			crops,
			summary: [
				[t('Total water need'), `${fmt(totalSeasonalM3)} m³`],
				[t('Peak month'), peak ? `${monthLabel(peak.calendarMonth, peak.calendarYear)} · ${fmt(peak.waterM3)} m³` : dash]
			],
			warning: !isValid && totalPct > 0.1
				? totalPct < 100
					? t('{pct}% unallocated: the water estimate covers the allocated area only.', { pct: remaining.toFixed(1) })
					: t('The total is over 100%. Adjust the percentages above.')
				: undefined,
			footer: `${t('Estimates only; income is gross, before costs.')} · WELL Labs · ai.welllabs.org`,
			pageLabel: (n, total) => t('Page {n} of {total}', { n, total })
		};

		if (overallMonths.length && irrigated.length) {
			report.months = {
				title: t('Month-wise water requirement (m³)'),
				subtitle: t('Each crop month is 30 days from the sowing date ({date}), split across the calendar months it covers. Values are cubic metres (m³).', { date: dateLabel(startDate) }),
				table: {
					columns: [{ label: t('Month'), width: 34 }, ...irrigated.map((c) => ({ label: t(c.name) })), { label: t('Total'), width: 24 }],
					rows: overallMonths.map((m) => ({
						cells: [
							monthLabel(m.calendarMonth, m.calendarYear),
							...irrigated.map((c) => {
								const v = m.byCrop.get(c.id);
								return v ? fmt(v) : dash;
							}),
							fmt(m.waterM3)
						]
					})),
					totalRow: { cells: [t('Season total'), ...irrigatedAllocations.map((a) => fmt(cropSeasonalM3(a))), fmt(totalSeasonalM3)] }
				}
			};
		}

		const inc = incomeReport;
		if (inc && inc.rows.length) {
			const own = inc.rows.some((r) => r.ownYield || r.ownPrice);
			report.income = {
				title: t('Income at mandi prices'),
				subtitle: `${t('Prices and yields for')} ${inc.district}. ${t('Income = acres × yield (q/acre) × mandi price (₹/q). Gross, before costs.')}`,
				table: {
					columns: [
						{ label: t('Crop') },
						{ label: t('Acres'), width: 18 },
						{ label: t('Yield (q/acre)'), width: 26 },
						{ label: t('Price (₹/q)'), width: 24 },
						{ label: t('Income'), width: 26 },
						{ label: t('₹ per acre'), width: 24 }
					],
					rows: inc.rows.map((r) => ({
						color: r.color,
						cells: [
							r.name,
							r.acres.toFixed(1),
							r.yieldQac != null ? `${r.yieldQac.toFixed(2)}${r.ownYield ? '*' : ''}` : dash,
							r.price != null ? `${Math.round(r.price).toLocaleString('en-IN')}${r.ownPrice ? '*' : ''}` : dash,
							r.income != null ? rupees(r.income) : dash,
							r.income != null && r.acres > 0 ? `₹${Math.round(r.income / r.acres).toLocaleString('en-IN')}` : dash
						]
					})),
					totalRow: {
						cells: [
							t('Total'),
							inc.total.acres.toFixed(1),
							'',
							'',
							rupees(inc.total.income),
							inc.total.acres > 0 ? `₹${Math.round(inc.total.income / inc.total.acres).toLocaleString('en-IN')}` : dash
						]
					}
				},
				notes: [
					...(inc.total.water > 0 ? [t('{amount} per m³ of water', { amount: `₹${Math.round(inc.total.income / inc.total.water).toLocaleString('en-IN')}` })] : []),
					...(own ? [t('* your figure')] : []),
					...(inc.total.unpriced ? [inc.total.unpriced === 1 ? t('1 crop without a price or yield.') : t('{n} crops without a price or yield.', { n: inc.total.unpriced })] : []),
					t('Price: median Agmarknet modal price of the last {n} days, district else state else India. Yield: DES median over recent years (kapas for cotton, paddy for rice). Edit either to use your own figure.', { n: 30 })
				]
			};
		} else if (irrigated.length) {
			report.incomeMissing = { title: t('Income at mandi prices'), text: t('Pick a district at the top to price this crop mix.') };
		}
		return report;
	}

	async function downloadPdf() {
		exporting = true;
		exportError = null;
		try {
			const { exportScenarioPdf } = await import('$lib/scenarioPdf');
			await exportScenarioPdf(buildReport());
		} catch (e) {
			console.error(e);
			exportError = t('Could not make the PDF.');
		} finally {
			exporting = false;
		}
	}

	function cumulativePct(upToIdx: number): number {
		return allocations.slice(0, upToIdx + 1).reduce((s, a) => s + a.pct, 0);
	}
</script>

<svelte:window onpointermove={onWindowPointerMove} onpointerup={onWindowPointerUp} onpointercancel={onWindowPointerUp} />

<div>
	<div class="border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
		<div class="mx-auto flex max-w-7xl flex-col gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-4">
			<p class="text-sm text-slate-500">
				{t('Allocate acreage and estimate water from the sowing start date, month by month.')}
			</p>
			<div class="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end sm:gap-5">
				<div class="flex min-w-0 flex-col gap-1">
					<label for="start-date" class="text-xs font-medium text-slate-500">{t('Start / sowing date')}</label>
					<input
						id="start-date"
						type="date"
						bind:value={startDate}
						class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 sm:py-1.5"
					/>
				</div>

				<div class="flex min-w-0 flex-col gap-1 sm:order-last">
					<label for="acreage" class="text-xs font-medium text-slate-500">{t('Total acreage')}</label>
					<div class="flex items-center gap-1.5">
						<input
							id="acreage"
							type="number"
							inputmode="decimal"
							min="0"
							step="1"
							bind:value={totalAcreage}
							class="w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-right text-sm font-medium focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 sm:w-28 sm:py-1.5"
						/>
						<span class="text-sm text-slate-500">{t('acres')}</span>
					</div>
				</div>

				<div class="col-span-2 flex min-w-0 flex-col gap-1">
					<label for="income-district" class="text-xs font-medium text-slate-500">{t('District (prices & yields)')}</label>
					<input
						id="income-district"
						list="cropcalc-districts"
						value={market.query}
						oninput={(e) => market.setQuery(e.currentTarget.value)}
						placeholder={t('Search a district…')}
						class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 sm:w-64 sm:py-1.5"
					/>
					<datalist id="cropcalc-districts">
						<!-- The value stays English (it is what the list matches); the label adds the Kannada name when known -->
						{#each market.districts as d (d.id)}<option value={districtLabel(d)}>{placeName(d.name) !== d.name ? `${placeName(d.name)}, ${placeName(d.state)}` : ''}</option>{/each}
					</datalist>
				</div>
			</div>
		</div>
	</div>

	<div class="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-6">
		{#if loadError}
			<div class="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
				{loadError}
			</div>
		{:else if cropDefs.length === 0}
			<p class="text-sm text-slate-500">{t('Loading crop water data…')}</p>
		{:else}
			<div class="flex flex-col gap-5 lg:flex-row lg:gap-6">
				<aside class="lg:w-48 lg:shrink-0">
					<h2 class="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500 lg:mb-3">{t('Crops')}</h2>
					<p class="mb-3 text-xs leading-relaxed text-slate-400">
						{t('Tap a crop to add it, or drag it onto the bar.')}
					</p>

					<div class="flex flex-wrap gap-1.5 lg:flex-col lg:flex-nowrap">
						{#each cropDefs as crop}
							{@const added = allocations.some((a) => a.cropId === crop.id)}
							<button
								type="button"
								draggable="true"
								ondragstart={(e) => onPaletteDragStart(e, crop.id)}
								onclick={() => (added ? removeCrop(crop.id) : addCrop(crop.id))}
								aria-pressed={added}
								title={added ? t('Remove {crop}', { crop: t(crop.name) }) : t('Add {crop}', { crop: t(crop.name) })}
								class="flex select-none items-center gap-2 rounded-full border px-3 py-1.5 text-left transition-all lg:w-full lg:cursor-grab lg:gap-2.5 lg:rounded-lg lg:py-2 lg:active:cursor-grabbing
								{added
									? 'border-emerald-200 bg-emerald-50 lg:border-slate-100 lg:bg-slate-50 lg:opacity-50'
									: 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'}"
							>
								<span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background-color: {crop.color}"></span>
								<span class="min-w-0 flex-1">
									<span class="block text-xs font-medium text-slate-800 lg:truncate">{t(crop.name)}</span>
									<span class="hidden text-xs text-slate-400 lg:block">
										{#if crop.id === 'fallow'}
											{t('No water needed')}
										{:else}
											{t('{n} months', { n: crop.row.monthM3PerAcre.filter((v) => v !== null).length })} ·
											{t('{n} m³/ac', { n: fmt(cropTotalM3PerAcre(crop.row)) })}
										{/if}
									</span>
								</span>
								{#if added}
									<svg class="h-3 w-3 shrink-0 text-emerald-500" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
										<path
											fill-rule="evenodd"
											d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
											clip-rule="evenodd"
										/>
									</svg>
								{/if}
							</button>
						{/each}
					</div>
				</aside>

				<div class="min-w-0 flex-1">
					<div class="mb-2 flex flex-wrap items-center justify-between gap-2">
						<div class="flex flex-wrap items-center gap-2">
							<span class="text-sm font-medium text-slate-700">{t('Allocation bar')}</span>
							{#if totalPct > 0.01}
								<span
									class="rounded-full px-2 py-0.5 text-xs font-medium
									{isValid
										? 'bg-emerald-50 text-emerald-700'
										: totalPct > 100
											? 'bg-red-50 text-red-700'
											: 'bg-amber-50 text-amber-700'}"
								>
									{t('{pct}% allocated', { pct: totalPct.toFixed(1) })}{#if !isValid && remaining > 0.05}
										· {t('{pct}% free', { pct: remaining.toFixed(1) })}{/if}
								</span>
							{/if}
						</div>
						{#if allocations.length > 0}
							<div class="flex gap-2">
								<button
									type="button"
									onclick={distributeEvenly}
									class="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 sm:py-1"
								>
									{t('Distribute evenly')}
								</button>
								<button
									type="button"
									onclick={clearAll}
									class="rounded-md border border-red-100 bg-white px-2.5 py-1.5 text-xs font-medium text-red-500 hover:bg-red-50 sm:py-1"
								>
									{t('Clear all')}
								</button>
							</div>
						{/if}
					</div>

					<div
						bind:this={barEl}
						role="region"
						aria-label={t('Crop allocation drop zone')}
						ondragover={onBarDragOver}
						ondragleave={onBarDragLeave}
						ondrop={onBarDrop}
						class="relative flex h-16 w-full overflow-hidden rounded-2xl border-2 transition-colors duration-150 sm:h-20
						{isDragOver
							? 'border-blue-400 bg-blue-50'
							: allocations.length === 0
								? 'border-dashed border-slate-300 bg-slate-100'
								: 'border-transparent'}"
					>
						{#if allocations.length === 0}
							<div class="flex w-full items-center justify-center px-3 text-center">
								<p class="text-sm text-slate-400">
									{isDragOver ? t('Drop to add') : t('Add crops to start planning')}
								</p>
							</div>
						{:else}
							{#each allocations as alloc}
								{@const crop = getCrop(alloc.cropId)}
								<div
									class="relative flex h-full shrink-0 items-center justify-center overflow-hidden"
									style="width: {alloc.pct}%; background-color: {crop.color}; transition: width {resizing
										? '0ms'
										: '120ms'} ease;"
								>
									{#if alloc.pct > 9}
										<div class="pointer-events-none min-w-0 select-none text-center">
											<div class="truncate px-1 text-xs font-semibold leading-tight text-white/95">
												{t(crop.name)}
											</div>
											<div class="text-xs text-white/75">{alloc.pct.toFixed(1)}%</div>
										</div>
									{/if}
								</div>
							{/each}

							{#if remaining > 0.5}
								<div class="flex h-full shrink-0 items-center justify-center bg-slate-200" style="width: {remaining}%">
									{#if remaining > 12}
										<span class="text-xs text-slate-500">{t('{pct}% free', { pct: remaining.toFixed(1) })}</span>
									{/if}
								</div>
							{/if}

							{#each allocations as _, i}
								{#if i < allocations.length - 1}
									<div
										role="separator"
										aria-label={t('Resize handle')}
										class="absolute top-0 z-10 h-full w-5 -translate-x-1/2 cursor-col-resize touch-none hover:bg-white/20 sm:w-2"
										style="left: {cumulativePct(i)}%"
										onpointerdown={(e) => onDividerPointerDown(e, i)}
									>
										<div class="absolute left-1/2 top-2 h-[calc(100%-1rem)] w-0.5 -translate-x-1/2 rounded-full bg-white/70"></div>
									</div>
								{/if}
							{/each}
						{/if}
					</div>

					{#if allocations.length > 1}
						<p class="mt-1.5 text-xs text-slate-400">
							{t('Drag the dividers in the bar to resize, or edit the percentages below.')}
						</p>
					{/if}

					{#if allocations.length > 0}
						<div class="mt-5 space-y-2">
							{#each allocations as alloc}
								{@const crop = getCrop(alloc.cropId)}
								{@const acres = (totalAcreage * alloc.pct) / 100}
								{@const waterM3 = cropSeasonalM3(alloc)}
								<div class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-slate-200 bg-white px-3 py-3 sm:flex-nowrap sm:gap-4 sm:px-4">
									<span class="h-4 w-4 shrink-0 rounded-full" style="background-color: {crop.color}"></span>

									<div class="min-w-0 flex-1">
										<div class="text-sm font-medium text-slate-900">{t(crop.name)}</div>
										<div class="text-xs text-slate-400">
											{#if crop.id === 'fallow'}
												{t('No irrigation requirement')}
											{:else}
												{t('From {date}', { date: dateLabel(startDate) })} ·
												{t('{n} months', { n: crop.row.monthM3PerAcre.filter((v) => v !== null).length })}
											{/if}
										</div>
									</div>

									<div class="order-1 flex w-full items-center justify-between gap-3 pl-7 sm:order-none sm:w-auto sm:justify-end sm:gap-4 sm:pl-0">
										<div class="flex items-center gap-1">
											<input
												type="number"
												inputmode="decimal"
												min="0"
												max="100"
												step="0.1"
												value={alloc.pct}
												aria-label={t('Share of {crop}, percent', { crop: t(crop.name) })}
												onchange={(e) => updatePct(alloc.cropId, parseFloat((e.target as HTMLInputElement).value))}
												oninput={(e) => updatePct(alloc.cropId, parseFloat((e.target as HTMLInputElement).value))}
												class="w-16 rounded-md border border-slate-300 px-2 py-1.5 text-center text-sm font-medium focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 sm:py-1"
											/>
											<span class="text-sm text-slate-400">%</span>
										</div>

										<div class="text-right sm:w-20">
											<div class="text-sm font-semibold text-slate-800">{acres.toFixed(1)}</div>
											<div class="text-xs text-slate-400">{t('acres')}</div>
										</div>

										<div class="text-right sm:w-32">
											{#if crop.id !== 'fallow'}
												<div class="text-sm font-semibold text-sky-700">{fmt(waterM3)} m³</div>
												<div class="text-xs text-slate-400">{t('{n} m³/ac', { n: fmt(cropTotalM3PerAcre(crop.row)) })}</div>
											{:else}
												<div class="text-sm text-slate-400">—</div>
												<div class="text-xs text-slate-400">{t('No water needed')}</div>
											{/if}
										</div>
									</div>

									<button
										type="button"
										onclick={() => removeCrop(alloc.cropId)}
										aria-label={t('Remove {crop}', { crop: t(crop.name) })}
										class="rounded p-1 text-slate-300 transition-colors hover:text-red-500 sm:ml-1 sm:p-0.5"
									>
										<svg class="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
											<path
												fill-rule="evenodd"
												d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
												clip-rule="evenodd"
											/>
										</svg>
									</button>
								</div>
							{/each}
						</div>

						<div class="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-4 sm:px-5">
							<div class="flex flex-wrap items-center justify-between gap-4">
								<div>
									<div class="text-sm font-semibold text-slate-900">{t('Total')}</div>
									<div class="mt-0.5 text-xs text-slate-400">
										{allocations.length === 1 ? t('1 crop') : t('{n} crops', { n: allocations.length })} ·
										{t('{n} acres', { n: totalAcreage })} · {t('start {date}', { date: dateLabel(startDate) })}
									</div>
								</div>
								<div class="flex gap-6 sm:gap-8">
									<div class="text-right">
										<div class="text-lg font-bold text-slate-800">{t('{n} ac', { n: totalAcreage.toFixed(0) })}</div>
										<div class="text-xs text-slate-400">{t('{pct}% allocated', { pct: totalPct.toFixed(1) })}</div>
									</div>
									<div class="text-right">
										<div class="text-lg font-bold text-sky-600">{fmt(totalSeasonalM3)} m³</div>
										<div class="text-xs text-slate-400">{t('total water need')}</div>
									</div>
								</div>
							</div>

							<div class="mt-3 flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-3">
								{#if exportError}<span class="text-xs text-red-600">{exportError}</span>{/if}
								<button
									type="button"
									onclick={downloadPdf}
									disabled={exporting}
									class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
								>
									<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
										<path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" stroke-linecap="round" stroke-linejoin="round" />
									</svg>
									{exporting ? t('Preparing PDF…') : t('Download PDF')}
								</button>
							</div>

							{#if !isValid && totalPct > 0.1}
								<div class="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
									{totalPct < 100
										? t('{pct}% unallocated: the water estimate covers the allocated area only.', { pct: remaining.toFixed(1) })
										: t('The total is over 100%. Adjust the percentages above.')}
								</div>
							{/if}
						</div>

						<PlannerIncome crops={incomeCrops} {market} bind:report={incomeReport} />

						{#if overallMonths.length > 0}
							<div class="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
								<div class="border-b border-slate-100 px-4 py-3 sm:px-5">
									<h3 class="text-sm font-semibold text-slate-800">{t('Month-wise water requirement (m³)')}</h3>
									<p class="mt-0.5 text-xs text-slate-400">
										{t('Each crop month is 30 days from the sowing date ({date}), split across the calendar months it covers. Values are cubic metres (m³).', { date: dateLabel(startDate) })}
									</p>
								</div>

								<div class="overflow-x-auto">
									<table class="w-full text-xs">
										<thead>
											<tr class="border-b border-slate-100 bg-slate-50">
												<th class="sticky left-0 z-[1] bg-slate-50 px-3 py-2.5 text-left font-semibold text-slate-600 sm:px-4">{t('Month')}</th>
												{#each irrigatedAllocations as alloc}
													{@const crop = getCrop(alloc.cropId)}
													<th class="whitespace-nowrap px-3 py-2.5 text-right font-semibold" style="color: {crop.color}">
														{t(crop.name)}
													</th>
												{/each}
												<th class="px-3 py-2.5 text-right font-semibold text-slate-700 sm:px-4">{t('Total')}</th>
											</tr>
										</thead>
										<tbody>
											{#each overallMonths as month}
												{@const barWidth = peakMonthM3 > 0 ? (month.waterM3 / peakMonthM3) * 100 : 0}
												<tr class="border-b border-slate-50 hover:bg-slate-50/60">
													<td class="sticky left-0 z-[1] whitespace-nowrap bg-white px-3 py-2.5 font-medium text-slate-700 sm:px-4">
														{monthLabel(month.calendarMonth, month.calendarYear)}
													</td>
													{#each irrigatedAllocations as alloc}
														{@const m3 = month.byCrop.get(alloc.cropId) ?? 0}
														<td class="px-3 py-2.5 text-right tabular-nums text-slate-600">
															{m3 > 0 ? fmt(m3) : '—'}
														</td>
													{/each}
													<td class="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-800 sm:px-4">
														<div class="flex items-center justify-end gap-2">
															<div class="hidden h-1.5 w-20 overflow-hidden rounded-full bg-slate-100 sm:block">
																<div class="h-full rounded-full bg-sky-500" style="width: {barWidth.toFixed(1)}%"></div>
															</div>
															{fmt(month.waterM3)}
														</div>
													</td>
												</tr>
											{/each}
											<tr class="border-t-2 border-slate-200 bg-slate-50 font-semibold">
												<td class="sticky left-0 z-[1] whitespace-nowrap bg-slate-50 px-3 py-3 text-slate-800 sm:px-4">{t('Season total')}</td>
												{#each irrigatedAllocations as alloc}
													{@const crop = getCrop(alloc.cropId)}
													<td class="px-3 py-3 text-right tabular-nums" style="color: {crop.color}">
														{fmt(cropSeasonalM3(alloc))}
													</td>
												{/each}
												<td class="px-3 py-3 text-right tabular-nums text-slate-900 sm:px-4">
													{fmt(totalSeasonalM3)}
												</td>
											</tr>
										</tbody>
									</table>
								</div>
							</div>
						{/if}
					{/if}
				</div>
			</div>
		{/if}
	</div>
</div>

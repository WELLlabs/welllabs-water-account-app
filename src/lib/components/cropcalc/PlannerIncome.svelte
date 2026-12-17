<script lang="ts" module>
	export interface IncomeCrop {
		id: string;
		name: string;
		color: string;
		acres: number;
		waterM3: number;
	}

	/** What the income panel shows, already translated, for the PDF */
	export interface IncomeReport {
		district: string;
		rows: { name: string; color: string; acres: number; yieldQac: number | null; price: number | null; income: number | null; ownYield: boolean; ownPrice: boolean }[];
		total: { income: number; acres: number; water: number; unpriced: number };
	}
</script>

<script lang="ts">
	import type { PlannerMarket } from '$lib/plannerMarket.svelte';
	import { placeName, t } from '$lib/i18n.svelte';

	interface Props {
		crops: IncomeCrop[];
		market: PlannerMarket;
		/** Filled in for the PDF export; null until a district's prices are loaded */
		report?: IncomeReport | null;
	}

	let { crops, market, report = $bindable(null) }: Props = $props();

	const HA_PER_ACRE = 0.40468564224;

	/** Planner crop → mandi / yield crops it can be priced as; the first is the default */
	const MARKET_OPTIONS: Record<string, { key: string; label: string }[]> = {
		paddy: [{ key: 'Rice', label: 'Paddy' }],
		cotton: [{ key: 'Cotton', label: 'Cotton (kapas)' }],
		groundnut: [{ key: 'Groundnut', label: 'Groundnut' }],
		pulses: [
			{ key: 'Tur', label: 'Tur (red gram)' },
			{ key: 'Gram', label: 'Bengal gram' }
		],
		millets: [
			{ key: 'Sorghum', label: 'Jowar' },
			{ key: 'Ragi', label: 'Ragi' },
			{ key: 'Bajra', label: 'Bajra' }
		],
		sunflower: [{ key: 'Sunflower', label: 'Sunflower' }],
		seasame: [{ key: 'Sesame', label: 'Sesame' }],
		sesame: [{ key: 'Sesame', label: 'Sesame' }],
		chilli: [{ key: 'Chilli', label: 'Dry chilli' }],
		'bajra-(pearl-millet)': [{ key: 'Bajra', label: 'Bajra' }],
		'onion-(dry-bulb)': [{ key: 'Onion', label: 'Onion' }],
		'brinjal-(eggplant)': [{ key: 'Brinjal', label: 'Brinjal' }],
		'ridge-gourd': [{ key: 'Ridge gourd', label: 'Ridge gourd' }],
		'bitter-gourd': [{ key: 'Bitter gourd', label: 'Bitter gourd' }],
		tomato: [{ key: 'Tomato', label: 'Tomato' }],
		cucumber: [{ key: 'Cucumber', label: 'Cucumber' }],
		'okra-(bhendi)': [{ key: 'Okra', label: 'Okra (bhindi)' }],
		'coriander-(leaf/seed)': [{ key: 'Coriander', label: 'Coriander leaves' }],
		'fenugreek-(leaf/seed)': [{ key: 'Fenugreek', label: 'Methi leaves' }]
	};

	const data = $derived(market.data);
	const overrides = $derived(market.overrides);
	const setOverride = (id: string, patch: Parameters<PlannerMarket['setOverride']>[1]) => market.setOverride(id, patch);

	function options(c: IncomeCrop) {
		return MARKET_OPTIONS[c.id] ?? MARKET_OPTIONS[c.name.toLowerCase()] ?? [{ key: c.name, label: c.name }];
	}

	function num(v: string): number | undefined {
		const n = Number.parseFloat(v);
		return Number.isFinite(n) && n > 0 ? n : undefined;
	}

	const LEVEL = { district: 'district', state: 'state', india: 'India' } as const;
	const lvl = (k: keyof typeof LEVEL) => t(LEVEL[k]);

	const rows = $derived(
		crops.map((c) => {
			const opts = options(c);
			const o = overrides[c.id] ?? {};
			const market = opts.find((x) => x.key === o.market) ?? opts[0];
			const m = data?.crops[market.key] ?? null;
			const defYield = m?.yield ? m.yield.value * HA_PER_ACRE : null;
			const defPrice = m?.price?.value ?? null;
			const yieldQac = o.yieldQac ?? defYield;
			const price = o.price ?? defPrice;
			const income = yieldQac && price ? c.acres * yieldQac * price : null;
			return { c, opts, market, m, defYield, defPrice, yieldQac, price, income, o };
		})
	);

	const totals = $derived.by(() => {
		let income = 0;
		let acres = 0;
		let water = 0;
		let unpriced = 0;
		for (const r of rows) {
			if (r.income == null) {
				unpriced++;
				continue;
			}
			income += r.income;
			acres += r.c.acres;
			water += r.c.waterM3;
		}
		return { income, acres, water, unpriced };
	});

	$effect(() => {
		report = market.district && data
			? {
					district: `${placeName(market.district.name)}, ${placeName(market.district.state)}`,
					rows: rows.map((r) => ({
						name: r.opts.length > 1 ? `${t(r.c.name)} (${t(r.market.label)})` : t(r.c.name),
						color: r.c.color,
						acres: r.c.acres,
						yieldQac: r.yieldQac,
						price: r.price,
						income: r.income,
						ownYield: r.o.yieldQac != null,
						ownPrice: r.o.price != null
					})),
					total: totals
				}
			: null;
	});

	function rupees(v: number): string {
		if (v >= 1e7) return t('₹{n} Cr', { n: (v / 1e7).toFixed(2) });
		if (v >= 1e5) return t('₹{n} L', { n: (v / 1e5).toFixed(2) });
		return `₹${Math.round(v).toLocaleString('en-IN')}`;
	}

	function yieldSource(r: (typeof rows)[number]): string {
		const y = r.m?.yield;
		if (!y) return t('no DES yield; type one');
		const yrs = (y.series ?? []).map((s) => s[0]);
		const vars = { place: placeName(y.place), level: lvl(y.level), value: y.value, from: yrs[0], to: yrs[yrs.length - 1] };
		if (yrs.length > 1) return t('{place} {level} median {from} to {to}, {value} q/ha', vars);
		if (yrs.length) return t('{place} {level} median {from}, {value} q/ha', vars);
		return t('{place} {level} median, {value} q/ha', vars);
	}

	function priceSource(r: (typeof rows)[number]): string {
		const p = r.m?.price;
		if (!p) return t('no mandi report in 30 days; type one');
		return t('{place} {level} median of {n} reports', { place: placeName(p.place), level: lvl(p.level), n: p.reports });
	}
</script>

{#snippet cropName(r: (typeof rows)[number])}
	<div class="flex items-center gap-2 font-medium text-slate-800">
		<span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background-color: {r.c.color}"></span>
		{t(r.c.name)}
	</div>
	{#if r.opts.length > 1}
		<select
			value={r.market.key}
			onchange={(e) => setOverride(r.c.id, { market: e.currentTarget.value })}
			class="mt-1 max-w-full rounded border border-slate-200 px-1 py-0.5 text-xs text-slate-600"
			aria-label={t('Price {crop} as', { crop: t(r.c.name) })}
		>
			{#each r.opts as o (o.key)}<option value={o.key}>{t(o.label)}</option>{/each}
		</select>
	{/if}
{/snippet}

{#snippet yieldInput(r: (typeof rows)[number], cls: string)}
	<input
		type="number"
		inputmode="decimal"
		min="0"
		step="0.1"
		value={r.yieldQac != null ? +r.yieldQac.toFixed(2) : ''}
		placeholder={t('q/acre')}
		aria-label={t('Yield of {crop}, quintals per acre', { crop: t(r.c.name) })}
		onchange={(e) => setOverride(r.c.id, { yieldQac: num(e.currentTarget.value) })}
		class="{cls} rounded-md border px-2 py-1 text-right tabular-nums {r.o.yieldQac != null
			? 'border-amber-400 bg-amber-50'
			: 'border-slate-300'}"
	/>
	<div class="mt-0.5 text-[10px] leading-tight text-slate-400">
		{r.o.yieldQac != null ? t('your figure') : yieldSource(r)}
	</div>
{/snippet}

{#snippet priceInput(r: (typeof rows)[number], cls: string)}
	<input
		type="number"
		inputmode="decimal"
		min="0"
		step="10"
		value={r.price != null ? Math.round(r.price) : ''}
		placeholder="₹/q"
		aria-label={t('Price of {crop}, rupees per quintal', { crop: t(r.c.name) })}
		onchange={(e) => setOverride(r.c.id, { price: num(e.currentTarget.value) })}
		class="{cls} rounded-md border px-2 py-1 text-right tabular-nums {r.o.price != null
			? 'border-amber-400 bg-amber-50'
			: 'border-slate-300'}"
	/>
	<div class="mt-0.5 text-[10px] leading-tight text-slate-400">
		{r.o.price != null ? t('your figure') : priceSource(r)}
	</div>
{/snippet}

<div class="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
	<div class="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
		<div>
			<h3 class="text-sm font-semibold text-slate-800">{t('Income at mandi prices')}</h3>
			<p class="mt-0.5 text-xs text-slate-400">
				{t('Income = acres × yield (q/acre) × mandi price (₹/q). Gross, before costs.')}
			</p>
		</div>
		{#if market.district}
			<span class="text-xs text-slate-500">{t('Prices and yields for')} <strong class="text-slate-700">{placeName(market.district.name)}, {placeName(market.district.state)}</strong></span>
		{/if}
	</div>

	{#if market.status === 'idle'}
		<p class="px-4 py-4 text-xs text-slate-500 sm:px-5">{t('Pick a district at the top to price this crop mix.')}</p>
	{:else if market.status === 'loading'}
		<p class="px-4 py-4 text-xs text-slate-500 sm:px-5">{t('Loading mandi prices and yields for {district}…', { district: placeName(market.district?.name ?? '') })}</p>
	{:else if market.status === 'error'}
		<p class="px-4 py-4 text-xs text-red-600 sm:px-5">
			{market.error}
			{#if market.district}<button class="ml-2 font-semibold underline" onclick={() => market.retry()}>{t('Retry')}</button>{/if}
		</p>
	{:else if crops.length === 0}
		<p class="px-4 py-4 text-xs text-slate-500 sm:px-5">{t('Add a crop to see its income.')}</p>
	{:else}
		<!-- Phones: one card per crop -->
		<div class="divide-y divide-slate-100 sm:hidden">
			{#each rows as r (r.c.id)}
				<div class="space-y-2 px-4 py-3 text-xs">
					<div class="flex items-start justify-between gap-3">
						<div class="min-w-0">{@render cropName(r)}</div>
						<div class="shrink-0 text-right">
							<div class="font-semibold tabular-nums text-emerald-700">{r.income != null ? rupees(r.income) : '—'}</div>
							<div class="text-slate-400">{t('{n} acres', { n: r.c.acres.toFixed(1) })}</div>
						</div>
					</div>
					<div class="grid grid-cols-2 gap-3">
						<label class="block">
							<span class="mb-1 block text-slate-500">{t('Yield (q/acre)')}</span>
							{@render yieldInput(r, 'w-full py-1.5')}
						</label>
						<label class="block">
							<span class="mb-1 block text-slate-500">{t('Price (₹/q)')}</span>
							{@render priceInput(r, 'w-full py-1.5')}
						</label>
					</div>
					{#if r.income != null && r.c.acres > 0}
						<div class="text-slate-500">{t('{amount} per acre', { amount: rupees(r.income / r.c.acres) })}</div>
					{/if}
				</div>
			{/each}
			<div class="flex items-start justify-between gap-3 bg-slate-50 px-4 py-3 text-xs font-semibold">
				<div>
					<div class="text-slate-800">{t('Total')}</div>
					<div class="font-normal text-slate-500">
						{t('{n} acres', { n: totals.acres.toFixed(1) })}{#if totals.water > 0} · {t('{amount} per m³ of water', { amount: rupees(totals.income / totals.water) })}{/if}
					</div>
				</div>
				<div class="text-right">
					<div class="tabular-nums text-emerald-700">{rupees(totals.income)}</div>
					<div class="font-normal text-slate-500">{totals.acres > 0 ? t('{amount} per acre', { amount: rupees(totals.income / totals.acres) }) : ''}</div>
				</div>
			</div>
		</div>

		<!-- Wider screens: a table -->
		<div class="hidden overflow-x-auto sm:block">
			<table class="w-full text-xs">
				<thead>
					<tr class="border-b border-slate-100 bg-slate-50 text-slate-600">
						<th class="px-4 py-2.5 text-left font-semibold">{t('Crop')}</th>
						<th class="px-3 py-2.5 text-right font-semibold">{t('Acres')}</th>
						<th class="px-3 py-2.5 text-right font-semibold">{t('Yield (q/acre)')}</th>
						<th class="px-3 py-2.5 text-right font-semibold">{t('Price (₹/q)')}</th>
						<th class="px-3 py-2.5 text-right font-semibold">{t('Income')}</th>
						<th class="px-4 py-2.5 text-right font-semibold">{t('₹ per acre')}</th>
					</tr>
				</thead>
				<tbody>
					{#each rows as r (r.c.id)}
						<tr class="border-b border-slate-50 align-top">
							<td class="px-4 py-2.5">{@render cropName(r)}</td>
							<td class="px-3 py-2.5 text-right tabular-nums text-slate-600">{r.c.acres.toFixed(1)}</td>
							<td class="px-3 py-2.5 text-right">{@render yieldInput(r, 'w-20')}</td>
							<td class="px-3 py-2.5 text-right">{@render priceInput(r, 'w-24')}</td>
							<td class="px-3 py-2.5 text-right font-semibold tabular-nums text-emerald-700">
								{r.income != null ? rupees(r.income) : '—'}
							</td>
							<td class="px-4 py-2.5 text-right tabular-nums text-slate-600">
								{r.income != null && r.c.acres > 0 ? rupees(r.income / r.c.acres) : '—'}
							</td>
						</tr>
					{/each}
					<tr class="border-t-2 border-slate-200 bg-slate-50 font-semibold">
						<td class="px-4 py-3 text-slate-800">{t('Total')}</td>
						<td class="px-3 py-3 text-right tabular-nums text-slate-700">{totals.acres.toFixed(1)}</td>
						<td colspan="2" class="px-3 py-3 text-right text-[11px] font-normal text-slate-500">
							{totals.water > 0 ? t('{amount} per m³ of water', { amount: rupees(totals.income / totals.water) }) : ''}
						</td>
						<td class="px-3 py-3 text-right tabular-nums text-emerald-700">{rupees(totals.income)}</td>
						<td class="px-4 py-3 text-right tabular-nums text-slate-700">
							{totals.acres > 0 ? rupees(totals.income / totals.acres) : '—'}
						</td>
					</tr>
				</tbody>
			</table>
		</div>
		<div class="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[11px] text-slate-400 sm:px-5">
			<span>
				{t('Price: median Agmarknet modal price of the last {n} days, district else state else India. Yield: DES median over recent years (kapas for cotton, paddy for rice). Edit either to use your own figure.', { n: data?.windowDays ?? 30 })}
				{#if totals.unpriced}<strong class="text-amber-600">{totals.unpriced === 1 ? t('1 crop without a price or yield.') : t('{n} crops without a price or yield.', { n: totals.unpriced })}</strong>{/if}
			</span>
			{#if Object.keys(overrides).length}
				<button class="font-semibold text-blue-600 hover:underline" onclick={() => market.resetOverrides()}>{t('Reset to defaults')}</button>
			{/if}
		</div>
	{/if}
</div>

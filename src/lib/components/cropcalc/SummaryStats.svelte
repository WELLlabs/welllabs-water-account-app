<script lang="ts">
	import { monthLabel, t } from '$lib/i18n.svelte';
	import { NO_PREDICTION, UNCERTAIN, type SummaryTotals } from '$lib/regionBudget';
	import { fmt, fmtAcres } from './format';

	let { totals, seasonKey }: { totals: SummaryTotals; seasonKey: string } = $props();
</script>

<div class="mb-4 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
	<div class="rounded-xl border border-slate-200 bg-white px-3 py-3 sm:px-4">
		<div class="text-xs font-medium text-slate-500">{t('Total water need')}</div>
		<div class="mt-1 text-lg font-bold text-sky-700 sm:text-xl">{fmt(totals.m3)} m³</div>
		<div class="text-xs text-slate-400">{t('{n} million m³', { n: (totals.m3 / 1e6).toFixed(2) })} · {seasonKey}</div>
	</div>
	<div class="rounded-xl border border-slate-200 bg-white px-3 py-3 sm:px-4">
		<div class="text-xs font-medium text-slate-500">{t('Area with a water budget')}</div>
		<div class="mt-1 text-lg font-bold text-slate-800 sm:text-xl">{t('{n} ac', { n: fmtAcres(totals.matchedAcres) })}</div>
		<div class="text-xs text-slate-400">{t('of {n} ac of farm plots', { n: fmtAcres(totals.acres) })}</div>
	</div>
	<div class="rounded-xl border border-slate-200 bg-white px-3 py-3 sm:px-4">
		<div class="text-xs font-medium text-slate-500">{t('Plots')}</div>
		<div class="mt-1 text-lg font-bold text-slate-800 sm:text-xl">{fmt(totals.plots)}</div>
		<div class="text-xs text-slate-400">{t('{n} with a budgeted crop', { n: fmt(totals.matchedPlots) })}</div>
	</div>
	<div class="rounded-xl border border-slate-200 bg-white px-3 py-3 sm:px-4">
		<div class="text-xs font-medium text-slate-500">{t('Peak month')}</div>
		<div class="mt-1 text-lg font-bold text-slate-800 sm:text-xl">
			{totals.peak ? monthLabel(totals.peak.calendarMonth, totals.peak.calendarYear) : '—'}
		</div>
		<div class="text-xs text-slate-400">{totals.peak ? `${fmt(totals.peak.m3)} m³` : t('no budgeted crops')}</div>
	</div>
</div>

{#if totals.unmatched.length}
	<div class="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
		<span class="font-semibold text-slate-700">{t('Not in the total:')}</span>
		{#each totals.unmatched as r, i}
			{i ? ' · ' : ' '}{t(r.crop)} ({t('{n} plots', { n: fmt(r.plots) })}, {fmtAcres(r.acres)} ac)
		{/each}.
		<span class="text-slate-400">
			{#if totals.unmatched.some((r) => r.crop !== NO_PREDICTION && r.crop !== UNCERTAIN && r.crop !== 'Unknown')}
				{t('Add these crops to the crop water table to include them.')}
			{:else}
				{t('These plots have no confident crop for this season.')}
			{/if}
		</span>
	</div>
{/if}

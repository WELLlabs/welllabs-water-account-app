<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import ScenarioPlanner from '$lib/components/cropcalc/ScenarioPlanner.svelte';
	import RegionWaterBudget from '$lib/components/cropcalc/RegionWaterBudget.svelte';
	import LanguagePicker from '$lib/components/LanguagePicker.svelte';
	import { t } from '$lib/i18n.svelte';

	type Mode = 'planner' | 'budget';

	const TABS: { id: Mode; label: string; hint: string }[] = [
		{ id: 'planner', label: 'Scenario planner', hint: 'Plan a crop mix and its water need' },
		{ id: 'budget', label: 'Water budget estimation', hint: 'Upload a boundary, detect crops, total the water' }
	];

	const mode = $derived<Mode>(page.url.searchParams.get('mode') === 'budget' ? 'budget' : 'planner');
	let budgetVisited = $state(false);
	$effect(() => {
		if (mode === 'budget') budgetVisited = true;
	});

	function select(next: Mode) {
		const url = new URL(page.url);
		if (next === 'planner') url.searchParams.delete('mode');
		else url.searchParams.set('mode', next);
		goto(url, { replaceState: true, keepFocus: true, noScroll: true });
	}
</script>

<div class="min-h-screen bg-slate-50">
	<div class="border-b border-slate-200 bg-white px-4 pt-4 sm:px-6 sm:pt-5">
		<div class="mx-auto max-w-7xl">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<h1 class="text-xl font-semibold text-slate-900 sm:text-2xl">{t('Crop Water Calculator')}</h1>
				<LanguagePicker />
			</div>
			<div class="mt-3 flex gap-1 sm:mt-4" role="tablist" aria-label={t('Crop calculator mode')}>
				{#each TABS as tab}
					<button
						type="button"
						role="tab"
						aria-selected={mode === tab.id}
						title={t(tab.hint)}
						onclick={() => select(tab.id)}
						class="-mb-px flex-1 border-b-2 px-2 py-2.5 text-sm font-semibold transition-colors sm:flex-none sm:px-4
						{mode === tab.id
							? 'border-blue-600 text-blue-700'
							: 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700'}"
					>
						{t(tab.label)}
					</button>
				{/each}
			</div>
		</div>
	</div>

	<div class:hidden={mode !== 'planner'}>
		<ScenarioPlanner />
	</div>
	{#if budgetVisited}
		<div class:hidden={mode !== 'budget'}>
			<RegionWaterBudget />
		</div>
	{/if}
</div>

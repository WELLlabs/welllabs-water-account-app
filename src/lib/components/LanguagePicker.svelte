<script lang="ts">
	import { onMount } from 'svelte';
	import { i18n, t } from '$lib/i18n.svelte';

	onMount(() => {
		void i18n.init();
		document.documentElement.lang = i18n.lang;
		// Pages without the picker are in English
		return () => (document.documentElement.lang = 'en');
	});
</script>

{#if i18n.enabled}
	<div class="flex items-center gap-2">
		<label class="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-700 focus-within:border-blue-500 focus-within:ring-1 focus-within:ring-blue-500">
			<svg class="h-4 w-4 shrink-0 text-slate-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
				<circle cx="12" cy="12" r="9" />
				<path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
			</svg>
			<span class="sr-only">{t('Language')}</span>
			<select
				value={i18n.lang}
				onchange={(e) => i18n.setLang(e.currentTarget.value)}
				class="cursor-pointer bg-transparent pr-1 font-medium focus:outline-none"
				aria-label={t('Language')}
			>
				{#each i18n.languages as l (l.code)}
					<option value={l.code}>{l.name}</option>
				{/each}
			</select>
		</label>
		{#if i18n.pending > 0}
			<span class="text-xs text-slate-400" aria-live="polite">{t('Translating…')}</span>
		{:else if i18n.error}
			<span class="text-xs text-amber-600" title={i18n.error}>{t('Some text is still in English')}</span>
		{/if}
	</div>
{/if}

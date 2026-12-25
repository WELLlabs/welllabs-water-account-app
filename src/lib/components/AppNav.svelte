<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { afterNavigate } from '$app/navigation';
	import { explorerAuth as auth } from '$lib/auth.svelte';
	import BrandAiMark from '$lib/components/BrandAiMark.svelte';
	import { breadcrumbs } from '$lib/breadcrumbs.svelte';
	import { TLAB_APP, TLAB_DOCS, TLAB_LANDING, tlabHome } from '$lib/tlabEntry';

	interface NavLink {
		href: string;
		label: string;
	}

	// Sign-in belongs to the Data Explorers; the farm water tools do not use it
	onMount(async () => {
		if (section === 'explorers') await auth.init();
	});

	interface NavGroup {
		id: string;
		label: string;
		/** The group's own page, opened by clicking its name */
		href: string;
		links: NavLink[];
	}

	interface Props {
		/** Which part of the site this nav serves; each shows only its own menu */
		section: 'fwa' | 'explorers';
	}

	let { section }: Props = $props();

	const allGroups: NavGroup[] = [
		{
			id: 'fwa',
			label: 'Farm Water Accounting Tools',
			href: '/fwa',
			links: [
				{ href: '/fwa/create', label: 'Form Creator' },
				{ href: '/fwa/visualize', label: 'Visualization' },
				{ href: '/fwa/calculate', label: 'Crop Calc' },
				{ href: '/fwa/tlab', label: 'T-Lab' }
			]
		}
	];
	// The Data Explorers nav has no menu: just the logo and sign-in
	const groups = $derived(allGroups.filter((g) => g.id === section));


	let openGroup = $state<string | null>(null);
	let navEl = $state<HTMLElement | null>(null);
	let navHeight = $state(0);

	// Full-height pages size themselves below the nav
	$effect(() => {
		if (navHeight) document.documentElement.style.setProperty('--app-nav-h', `${navHeight}px`);
	});

	afterNavigate(() => (openGroup = null));

	/** The Aqua Harvest app pages are full-width, so the nav spans the window there and lines up with them */
	const fullWidth = $derived(/^\/explorers\/aquaharvest\/app(\/|$)/.test($page.url.pathname));

	/** Signing in from the Aqua Harvest landing page goes on to Your projects; elsewhere it comes back to the page */
	const onLanding = $derived(($page.url.pathname.replace(/\/$/, '') || '/') === TLAB_LANDING);

	function isActive(href: string, exact = false): boolean {
		const path = $page.url.pathname.replace(/\/$/, '') || '/';
		const target = href.replace(/\/$/, '') || '/';
		if (exact) return path === target;
		return path === target || path.startsWith(target + '/');
	}

	function onWindowClick(e: MouseEvent) {
		if (openGroup && navEl && !navEl.contains(e.target as Node)) openGroup = null;
	}

	function onWindowKey(e: KeyboardEvent) {
		if (e.key === 'Escape' && openGroup) {
			const id = openGroup;
			openGroup = null;
			navEl?.querySelector<HTMLButtonElement>(`[data-group="${id}"]`)?.focus();
		}
	}

	const linkBase = 'text-sm font-medium transition-colors';
	const idle = 'text-[#00296b]/80 hover:bg-[#1b75e0]/10 hover:text-[#00296b]';
	const on = 'bg-[#1b75e0] text-white';
</script>

<svelte:window onclick={onWindowClick} onkeydown={onWindowKey} />

<nav class="border-b border-[color-mix(in_srgb,#00296b_12%,white)] bg-white" bind:this={navEl} bind:offsetHeight={navHeight}>
	<div class="mx-auto flex {fullWidth ? '' : 'max-w-7xl'} flex-wrap items-center justify-between gap-4 px-6 py-3">
		{#if section === 'explorers'}
			<!-- WELL Labs logo, then the tool's name, as on the Water Security Toolbox -->
			<div class="flex min-w-0 items-center gap-3">
				<a href="/" class="block shrink-0" aria-label="WELL Labs AI — Home">
					<img src="/well-labs-logo.png" alt="WELL Labs" class="block h-8 w-auto" />
				</a>
				<svg class="h-4 w-4 shrink-0 text-[#1b75e0]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
					<path d="M12 1.6 14.1 9.1 21.6 11.2 14.1 13.3 12 20.8 9.9 13.3 2.4 11.2 9.9 9.1 12 1.6Z" />
				</svg>
				<a
					href={tlabHome(auth.ready && auth.isLoggedIn)}
					class="truncate text-lg font-semibold text-[#1b75e0] no-underline hover:text-[#00296b] sm:text-xl"
					style="font-family: 'Montserrat', sans-serif"
				>
					Aqua Harvest
				</a>
			</div>
		{:else}
			<BrandAiMark heightRem={2} maxWidthPx={200} ariaLabel="WELL Labs AI — Home" />
		{/if}
		<div class="flex flex-wrap items-center gap-1" style="font-family: 'Montserrat', sans-serif">
			<!-- Data Explorers pages go home through the logo only -->
			{#if section !== 'explorers'}
				<a href="/" class="rounded-lg px-3 py-1.5 {linkBase} {isActive('/', true) ? on : idle}">Home</a>
			{/if}

			{#each groups as group, gi (group.id)}
				{@const active = isActive(group.href)}
				{@const open = openGroup === group.id}
				<div class="relative flex items-center">
					<a
						href={group.href}
						aria-current={isActive(group.href, true) ? 'page' : undefined}
						class="rounded-l-lg py-1.5 pr-1.5 pl-3 {linkBase} {active ? on : idle}"
					>
						{group.label}
					</a>
					<button
						type="button"
						data-group={group.id}
						aria-haspopup="true"
						aria-expanded={open}
						aria-controls="nav-menu-{group.id}"
						aria-label="{open ? 'Close' : 'Open'} {group.label} menu"
						onclick={() => (openGroup = open ? null : group.id)}
						class="self-stretch rounded-r-lg px-1.5 {linkBase} {active
							? on
							: open
								? 'bg-[#1b75e0]/10 text-[#00296b]'
								: idle}"
					>
						<svg
							class="h-3 w-3 transition-transform {open ? 'rotate-180' : ''}"
							viewBox="0 0 12 12"
							fill="none"
							stroke="currentColor"
							stroke-width="1.8"
							aria-hidden="true"
						>
							<path d="M3 4.5l3 3 3-3" stroke-linecap="round" stroke-linejoin="round" />
						</svg>
					</button>
					{#if open}
						<div
							id="nav-menu-{group.id}"
							class="absolute top-full z-[1100] mt-1 min-w-[12rem] rounded-lg border border-[color-mix(in_srgb,#00296b_12%,white)] bg-white p-1 shadow-lg {gi ===
							groups.length - 1
								? 'right-0'
								: 'left-0'}"
						>
							{#each group.links as link (link.href)}
								{@const current = isActive(link.href)}
								<a
									href={link.href}
									aria-current={current ? 'page' : undefined}
									class="block rounded-md px-3 py-2 text-sm whitespace-nowrap transition-colors {current
										? 'bg-[#1b75e0]/10 font-semibold text-[#1b75e0]'
										: 'text-[#00296b]/85 hover:bg-[#1b75e0]/10 hover:text-[#00296b]'}"
								>
									{link.label}
								</a>
							{/each}
						</div>
					{/if}
				</div>
			{/each}

			{#if section === 'explorers'}
				<a
					href={TLAB_DOCS}
					aria-current={isActive(TLAB_DOCS) ? 'page' : undefined}
					class="mr-1 rounded-lg border px-3.5 py-1.5 no-underline {linkBase} {isActive(TLAB_DOCS)
						? 'border-[#1b75e0] bg-[#1b75e0]/10 text-[#1b75e0]'
						: 'border-[color-mix(in_srgb,#00296b_18%,white)] text-[#00296b] hover:border-[#1b75e0] hover:text-[#1b75e0]'}"
				>
					How it works
				</a>
			{/if}

			<!-- Sign-in is optional and offered only in the Data Explorers; every tool works without it -->
			{#if section === 'explorers' && auth.configured && auth.ready}
				<div class="flex items-center gap-2">
					{#if auth.isLoggedIn}
						<span class="text-sm font-medium text-slate-700">{auth.name || auth.email}</span>
						<button
							type="button"
							onclick={() => auth.signOut()}
							class="rounded-lg px-3 py-1.5 {linkBase} {idle}"
						>
							Sign out
						</button>
					{:else}
						<button
							type="button"
							onclick={() => auth.signIn(onLanding ? TLAB_APP : undefined)}
							class="rounded-lg border border-[#1b75e0]/40 px-3 py-1.5 {linkBase} text-[#1b75e0] hover:bg-[#1b75e0]/10"
						>
							Sign in
						</button>
					{/if}
				</div>
			{/if}
		</div>
	</div>
	{#if section === 'explorers' && breadcrumbs.trail.length}
		<div class="border-t border-[color-mix(in_srgb,#00296b_8%,white)] bg-[#f4f7fb]">
			<ol
				aria-label="Breadcrumb"
				class="mx-auto flex {fullWidth ? '' : 'max-w-7xl'} min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-6 py-2.5 text-sm"
				style="font-family: 'Montserrat', sans-serif"
			>
				{#each breadcrumbs.trail as c, i (i)}
					<li class="flex min-w-0 items-center gap-2">
						{#if i > 0}<span class="text-[color-mix(in_srgb,#00296b_35%,white)]" aria-hidden="true">›</span>{/if}
						{#if c.href && i < breadcrumbs.trail.length - 1}
							<a
								href={c.href}
								class="truncate font-medium text-[#1b75e0] no-underline hover:underline"
								onclick={(e) => {
									if (c.action) {
										e.preventDefault();
										c.action();
									}
								}}>{c.label}</a
							>
						{:else}
							<span class="truncate font-bold text-[#00296b]" aria-current="page">{c.label}</span>
						{/if}
					</li>
				{/each}
			</ol>
		</div>
	{/if}
</nav>
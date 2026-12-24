<script lang="ts">
	import { EXPLORER_LAYERS, type ExplorerLayer } from '$lib/explorerLayers';
	import { useBreadcrumbs } from '$lib/breadcrumbs.svelte';
	import { TLAB_LANDING } from '$lib/tlabEntry';
	import DatasetAbout from '$lib/components/DatasetAbout.svelte';
	import { GODL, SOURCE_GROUPS } from '$lib/attribution';


	const D = '/docs';
	const layer = (id: string) => EXPLORER_LAYERS.find((l) => l.id === id) as ExplorerLayer;

	const toc = [
		{ id: 'overview', label: 'Overview' },
		{ id: 'start', label: 'Getting started' },
		{ id: 'workspace', label: 'The workspace' },
		{ id: 'grid', label: 'Grid cells' },
		{ id: 'crops', label: 'Crops and farm landscape', sub: true },
		{ id: 'water', label: 'Crop water budget', sub: true },
		{ id: 'revenue', label: 'Market revenue', sub: true },
		{ id: 'wapor', label: 'Satellite layers (WaPOR)', sub: true },
		{ id: 'aeti', label: 'Evapotranspiration', sub: true },
		{ id: 'pcp', label: 'Precipitation', sub: true },
		{ id: 'npp', label: 'Net primary production', sub: true },
		{ id: 'tbp', label: 'Biomass', sub: true },
		{ id: 'gbwp', label: 'Water productivity', sub: true },
		{ id: 'projects', label: 'Projects and saving' },
		{ id: 'sources', label: 'Sources' },
		{ id: 'units', label: 'Units and terms' }
	];

	/** One section at a time; the URL hash names it, so each page has its own link */
	let active = $state('overview');
	const index = $derived(toc.findIndex((t) => t.id === active));

	useBreadcrumbs(() => [
		{ label: 'Aqua Harvest', href: TLAB_LANDING },
		{ label: 'How it works', href: '#overview' },
		...(active === 'overview' ? [] : [{ label: toc[index]?.label ?? '' }])
	]);
	const prev = $derived(index > 0 ? toc[index - 1] : null);
	const next = $derived(index < toc.length - 1 ? toc[index + 1] : null);

	function fromHash() {
		const id = location.hash.slice(1);
		active = toc.some((t) => t.id === id) ? id : 'overview';
	}

	$effect(() => {
		fromHash();
		addEventListener('hashchange', fromHash);
		return () => removeEventListener('hashchange', fromHash);
	});

	// Each page starts at the top
	$effect(() => {
		void active;
		scrollTo({ top: 0 });
	});

	function go(id: string | undefined) {
		if (id) location.hash = id;
	}

	/** ← and → turn the pages, unless typing */
	function onKey(e: KeyboardEvent) {
		if (e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement)?.closest('input, textarea, select')) return;
		if (e.key === 'ArrowLeft') go(prev?.id);
		else if (e.key === 'ArrowRight') go(next?.id);
	}
</script>

<svelte:window onkeydown={onKey} />

<svelte:head>
	<title>How it works · Aqua Harvest - Crop, Water, Revenue</title>
	<meta
		name="description"
		content="How Aqua Harvest works: each data layer, what it shows, how it is calculated, its charts and exports."
	/>
</svelte:head>

{#snippet glance(l: ExplorerLayer, unit: string)}
	<dl class="glance">
		<div>
			<dt>Source</dt>
			<dd>
				{#each l.sources as s, i (s.label)}{#if i}<br />{/if}{#if s.href}<a href={s.href} target="_blank" rel="noopener noreferrer"
							>{s.label}</a
						>{:else}{s.label}{/if}{/each}
			</dd>
		</div>
		<div><dt>Resolution</dt><dd>{l.resolution}</dd></div>
		<div><dt>Period</dt><dd>{l.period}</dd></div>
		<div><dt>Unit</dt><dd>{unit}</dd></div>
		{#if l.about}
			<div class="glance-about">
				<dt>About this dataset</dt>
				<dd>
					{#each l.about as a (a.url)}<DatasetAbout about={a} heading={false} />{/each}
					<a class="glance-more" href="#sources">All sources →</a>
				</dd>
			</div>
		{/if}
	</dl>
{/snippet}

{#snippet shot(src: string, caption: string)}
	<figure class="shot">
		<a href={src} target="_blank" rel="noopener noreferrer" title="Open full size">
			<img {src} alt={caption} width="1800" height="1125" loading="lazy" />
		</a>
		<figcaption>{caption}</figcaption>
	</figure>
{/snippet}

<div class="docs-page">
<div class="docs">
	<nav class="toc" aria-label="On this page">
		<p class="toc-title">On this page</p>
		<ol>
			{#each toc as t (t.id)}
				<li class:sub={t.sub}>
					<a href="#{t.id}" class:on={active === t.id} aria-current={active === t.id ? 'location' : undefined}>{t.label}</a>
				</li>
			{/each}
		</ol>
	</nav>

	<article class="doc">
		<header id="overview" class="doc-head" class:off={active !== 'overview'}>
			<p class="eyebrow">Aqua Harvest · How it works</p>
			<h1>Crop, Water, Revenue for any area in India</h1>
			<p class="lead">
				Aqua Harvest brings you data from Google's ALU and AMED APIs to help farmers, researchers, district
				administrators and policymakers understand cropping, water demand and income potential in any rural region of
				India. Boundaries for districts and canal command areas are already loaded; for any other region, you can
				upload your own boundary file. Every layer is fetched for your boundary only, at the moment you
				query it, and summarised on a grid of ~1.3 km cells so you can compare places inside the area.
			</p>
			<p>
				This page explains each data layer: where it comes from, how it is calculated, what you see on the map and in
				the side panel, what you get when you click a grid cell, and what to keep in mind when reading it. The
				screenshots are of Arwal district, Bihar (640 km², 558 grid cells).
			</p>
			<a class="pdf" href="/docs/aquaharvest-how-it-works.pdf" download="Aqua Harvest - How it works.pdf">
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
					<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z" /><path d="M14 3v5h5M12 11v6M9.5 14.5 12 17l2.5-2.5" />
				</svg>
				<span>
					<strong>Download How it works</strong>
					<small>PDF · every section of this page, with screenshots</small>
				</span>
			</a>
		</header>

		<!-- ───────────────────────── Getting started ───────────────────────── -->
		<section id="start" class:off={active !== 'start'}>
			<h2>Getting started</h2>
			<ol class="steps">
				<li>
					<strong>Choose an area.</strong> Pick a state, then one of its districts or a major or medium canal command
					area (where each comes from is in <a href="#sources">Sources</a>). Or upload your own boundary as a Shapefile (zip or its parts), GeoJSON or GeoPackage. Areas
					up to about 15,000 km² can be queried, and up to about 3° on a side for the satellite layers.
				</li>
				<li>
					<strong>Check the boundary.</strong> The boundary is drawn on satellite imagery with its area. How long it
					takes to load depends on the number of grid cells it covers.
				</li>
				<li>
					<strong>Query the layers.</strong> Crops and water budgets load first; the map opens as soon as they are loaded.
					The satellite layers keep loading in the background, each showing its progress.
				</li>
			</ol>
			<div class="shots-2">
				{@render shot(`${D}/pick.jpg`, 'Choosing an area: districts, canal command areas or an uploaded boundary.')}
				{@render shot(`${D}/preview.jpg`, 'The boundary on satellite imagery, with its area, grid cells and estimated load time.')}
			</div>
			{@render shot(
				`${D}/loading.jpg`,
				'Querying the layers: overall progress, and a card per layer with its source, resolution, period and status.'
			)}
			<p class="note">
				No sign-in is needed. Signing in with your WELL Labs account saves each area as a project that reopens with
				its data; see <a href="#projects">Projects and saving</a>.
			</p>
		</section>

		<!-- ───────────────────────── Workspace ───────────────────────── -->
		<section id="workspace" class:off={active !== 'workspace'}>
			<h2>The workspace</h2>
			<p>Once loaded, the explorer has three parts.</p>
			<dl class="parts">
				<div>
					<dt>Left sidebar</dt>
					<dd>
						The region (name, area, grid cells), the selected cell, and the list of <strong>data layers</strong>. One
						data layer is shown at a time; select it with the radio button beside its name. Expanding a layer shows its
						description, resolution, source, and exports. Under <em>Overlays</em> you can turn the region boundary and
						the grid on or off.
					</dd>
				</div>
				<div>
					<dt>Map</dt>
					<dd>
						The map shows satellite imagery by default; you can switch to street maps with the layers button, top
						right. Hover over a grid cell for its value; click it to open the cell. A box on the map holds the layer's legend and its
						controls: year and season for crop layers, a month or year slider and opacity for satellite layers. Hide
						it to see more of the map.
					</dd>
				</div>
				<div>
					<dt>Right panel</dt>
					<dd>
						Totals and charts for the whole region, or for the selected cell once you click one. To leave the
						plot-level details, close the cell (×). To return to the landscape-level view, press <em>Clear</em> under
						<em>Selected cell</em> in the sidebar.
					</dd>
				</div>
			</dl>
		</section>

		<section id="grid" class:off={active !== 'grid'}>
			<h2>Grid cells</h2>
			<p>
				The boundary is covered with S2 level-13 cells, each about 1.3 km across (~1.27 km²). Every layer is summed or
				averaged per cell, which makes large areas manageable and lets you compare one part of the area with another. Cells
				on the edge are clipped to the boundary. Click a cell to load its individual farm plots and its full time
				series.
			</p>
			<p>
				Selecting a cell also shows, in the sidebar, its farm plots and farmed area, how many plots have a crop
				history, wells and ponds, and a <em>boundary snapshot</em> slider that steps through the field boundaries
				Google has mapped since 2010.
			</p>
		</section>

		<!-- ───────────────────────── Crops ───────────────────────── -->
		<section id="crops" class="layer" class:off={active !== 'crops'}>
			<p class="kicker">Data layer 1</p>
			<h2>Crops and farm landscape</h2>
			<p class="lead">{layer('landscape').summary}</p>
			{@render glance(layer('landscape'), 'Hectares (ha), share of farm plots')}

			<h3>What it shows</h3>
			<p>
				Google's Agricultural Landscape Understanding (ALU) maps every farm plot's boundary, and its crop calendar
				(AMED) predicts the crop grown in it each season, with sowing and harvest dates. The app colours each grid cell
				by its main crop for the chosen season (Kharif, Rabi or Summer). For individual plots, the prediction's
				confidence score is shown in the right panel.
			</p>

			<h3>Crops classified</h3>
			<p>
				For India, 18 crops are classified: Bajra, Castor, Chilli, Coconut, Corn, Cotton, Gram (Bengal gram and
				chickpeas), Groundnut, Mango, Mustard, Onions, Potatoes, Rice, Sorghum, Soybeans, Sugarcane, Turmeric and Wheat.
			</p>

			<h3>How it is calculated</h3>
			<ul>
				<li>Each plot's predicted crop for the season is taken from Google with its confidence.</li>
				<li>Plot areas are added up per crop, per cell and for the whole region.</li>
				<li>
					<strong>Identified crop</strong> is the area Google named by crop; <strong>Unknown</strong> refers to cropped
					land it could not name; <strong>No prediction</strong> is plot area with no crop call that season.
				</li>
			</ul>

			<h3>On the map</h3>
			<p>
				Each cell is coloured by its largest Google ALU class. Pick the year and season in the map box; its legend
				lists the classes with their area. Hovering over a cell lists its crops in hectares and the main crop's share.
			</p>

			<h3>In the panel</h3>
			<ul>
				<li><strong>Headline figures:</strong> identified crop, unknown, no prediction and total farm plot area.</li>
				<li><strong>By crop table:</strong> each crop's area and share for the season, with a bar.</li>
				<li>
					<strong>Every season chart:</strong> cropped area for each season, stacked by crop (K Kharif, R Rabi, S
					Summer). No prediction is left out, so taller columns mean more land under a crop. Click a column to show
					that season on the map. A second view adds Kharif, Rabi and Summer into gross cropped area per agricultural
					year (complete years only).
				</li>
			</ul>
			{@render shot(`${D}/crops-region.jpg`, 'Crops for Arwal, Kharif 2026: the map by main crop, and the by-crop table and season chart.')}

			<h3>Clicking a cell</h3>
			<p>
				The map zooms to the cell and draws its farm plots coloured by crop, along with wells, ponds and tree cover.
				The panel shows the <strong>crop stage</strong> of the plots on today's date (for example, maturity, due for
				harvest, harvested, or no crop this season),
				a <strong>sowing to harvest</strong> chart of each crop's growth stages over the season, and a table of crops
				with their sowing date, stage and area. Click any plot, well, or pond for its details.
			</p>
			{@render shot(`${D}/crops-cell.jpg`, 'One grid cell: farm plots by crop, crop stages and the sowing-to-harvest chart.')}

			<h3>Keep in mind</h3>
			<ul>
				<li>Crop calls are predictions with a confidence; small crops and mixed plots are the least certain.</li>
				<li>A season appears only once Google has published predictions for it.</li>
				<li>
					<em>Include non-agricultural areas</em> (sidebar, on by default) decides whether a selected cell also loads
					Google's non-farm features, such as tree cover and water bodies. It does not change the crop totals.
				</li>
			</ul>
		</section>

		<!-- ───────────────────────── Water ───────────────────────── -->
		<section id="water" class="layer" class:off={active !== 'water'}>
			<p class="kicker">Data layer 2</p>
			<h2>Crop water budget</h2>
			<p class="lead">{layer('water').summary}</p>
			{@render glance(layer('water'), 'Cubic metres (m³); 1 million m³ = 1 MCM')}

			<h3>What it shows</h3>
			<p>
				How much water the crops grown in each cell need over the season, and in which month the need peaks. It
				turns the crop map into water demand.
			</p>

			<h3>How it is calculated</h3>
			<p>
				WELL Labs' crop water budgets give, for 18 crops, the depth of water a crop needs in each month after sowing
				(month 1 is the month it is sown in). For each plot with a budgeted crop:
			</p>
			<p class="formula">water need (m³) in a month = budget depth for that crop month (mm) ÷ 1000 × plot area (m²)</p>
			<p>The budgets are based on crop water requirements published by TNAU, so the estimated demand is approximate.</p>
			<ul>
				<li>The sowing month comes from Google's crop calendar for the plot.</li>
				<li>Monthly needs are added up per plot, per cell and for the region.</li>
				<li>The <strong>peak month</strong> is the calendar month with the largest total need.</li>
				<li>
					Crops without a budget (and Unknown, No prediction) are left out of the totals and shown as "no budget".
				</li>
			</ul>

			<h3>On the map</h3>
			<p>
				Cells are shaded in five equal-count classes of water need, light to dark blue; grey cells have no budgeted
				crop. The map box picks year and season and shows the region's water need, plots with a crop and the peak
				month. Hovering over a cell gives its need in m³.
			</p>

			<h3>In the panel</h3>
			<ul>
				<li>
					<strong>Headline figures:</strong> water needed (m³ and million m³), plots with a crop, cells with water need,
					peak month and the highest cell.
				</li>
				<li><strong>Map classes:</strong> the class ranges with how many cells fall in each.</li>
				<li>
					<strong>Every season chart:</strong> the district's crop water need for each season; click a column to map
					it. A second view adds all seasons per agricultural year.
				</li>
				<li><strong>Most water-consuming crops:</strong> crops ranked by their total need.</li>
			</ul>
			{@render shot(`${D}/water-region.jpg`, 'Water budget for Arwal: cells in equal-count classes, totals, peak month and the season chart.')}

			<h3>Clicking a cell</h3>
			<p>
				The cell's plots are drawn coloured by water need. Tabs show the need <strong>by crop</strong> (plots, acres,
				m³), the cell <strong>overall</strong> month by month, and <strong>individual plots</strong>. Click a crop or a
				plot for its monthly schedule.
			</p>
			{@render shot(`${D}/water-cell.jpg`, 'One grid cell: plots and the water need by crop, with exports.')}

			<h3>Exports</h3>
			<ul>
				<li><strong>Cells CSV</strong> (sidebar): each cell's water need for the season.</li>
				<li>
					<strong>Crop summary CSV</strong>, <strong>Plots CSV</strong> and <strong>Crop level PDF</strong> for a
					selected cell.
				</li>
			</ul>

			<h3>Keep in mind</h3>
			<ul>
				<li>
					The budgets are crop water requirements, not measured irrigation, and are approximations based on
					published average water use. Compare with <a href="#pcp">Precipitation</a> and <a href="#aeti">Evapotranspiration</a>.
				</li>
				<li>Only crops in the budget table are counted, so the totals are a lower bound where other crops are grown.</li>
				<li>Unknown crops are left out of the totals; no water need is worked out for them.</li>
			</ul>
		</section>

		<!-- ───────────────────────── Revenue ───────────────────────── -->
		<section id="revenue" class="layer" class:off={active !== 'revenue'}>
			<p class="kicker">Data layer 3</p>
			<h2>Market revenue</h2>
			<p class="lead">{layer('revenue').summary}</p>
			{@render glance(layer('revenue'), 'Rupees (₹); L = lakh, Cr = crore')}

			<h3>What it shows</h3>
			<p>
				The gross revenue the crops grown in each cell could bring if sold at today's mandi prices, and which crops
				earn the most for the water they need. It loads when you first select the layer, which can take a minute.
			</p>

			<h3>How it is calculated</h3>
			<p class="formula">revenue (₹) = crop area (ha) × yield (quintals/ha) × mandi price (₹/quintal)</p>
			<ul>
				<li><strong>Area</strong> is the crop's area from the crop layer, per plot and cell.</li>
				<li>
					<strong>Price</strong> is the median modal price reported by Agmarknet mandis over the last 30 days: from
					the region's districts if they have at least 3 reports, else its state, else all of India.
				</li>
				<li>
					<strong>Yield</strong> is the median of yearly production ÷ area from DES district crop statistics, for
					the region's main district, else its state, else India. You can type your own yield for a crop; it is
					editable in your browser.
				</li>
				<li>
					<strong>Value for water</strong> is revenue divided by the crop's water need (₹ per m³), over all seasons.
				</li>
				<li>Unknown and No prediction areas, and crops with no mapped mandi commodity, earn nothing.</li>
			</ul>

			<h3>On the map</h3>
			<p>
				Cells are shaded light to dark gold by gross revenue; grey cells have no priced crop. Hovering a cell shows
				its revenue and its crops' shares.
			</p>

			<h3>In the panel</h3>
			<ul>
				<li>
					<strong>Headline figures:</strong> gross crop revenue, priced crop area, revenue per priced hectare, cells
					with revenue and the highest cell.
				</li>
				<li>
					<strong>Most revenue:</strong> a line chart of each crop's revenue per agricultural year, with a note on the
					top crop and the fastest grower.
				</li>
				<li>
					<strong>Most value for water:</strong> crops ranked by ₹ per m³ of water need, with their revenue and water.
				</li>
				<li>
					<strong>How revenue is worked out:</strong> the formula and a worked example for a crop you pick, down to the
					yearly production and area behind its yield.
				</li>
				<li><strong>Sources:</strong> which mandis, dates and yield statistics were used for each crop.</li>
			</ul>
			{@render shot(`${D}/revenue-region.jpg`, 'Market revenue for Arwal: gross revenue by cell, the yearly trend and value for water.')}

			<h3>Clicking a cell</h3>
			<p>
				Plots are drawn by revenue; tabs show the cell's revenue by crop, overall and by plot, with CSV exports.
			</p>
			{@render shot(`${D}/revenue-cell.jpg`, 'One grid cell: revenue by crop, with exports.')}

			<h3>Keep in mind</h3>
			<ul>
				<li>This is gross revenue before any costs, at current prices, not what farmers actually received.</li>
				<li>Prices resting on few mandi reports are flagged in Sources; treat them with care.</li>
				<li>Farmers may sell directly to middlemen and receive less than these figures.</li>
			</ul>
		</section>

		<!-- ───────────────────────── WaPOR ───────────────────────── -->
		<section id="wapor" class:off={active !== 'wapor'}>
			<h2>Satellite layers (FAO WaPOR)</h2>
			<p>
				The next five layers come from FAO's Water Productivity Open-access portal (WaPOR v3, Level 1), derived from
				satellite imagery. They are fetched for your area's extent and work the same way:
			</p>
			<ul>
				<li>
					<strong>On the map:</strong> the raster is drawn over the region with a colour scale in the map box. Use the
					slider (or the arrows) to step through months or years, and the opacity slider to see the ground beneath.
				</li>
				<li>
					<strong>In the panel (region):</strong> the period on the map, how many periods are available, and the unit.
				</li>
				<li>
					<strong>Clicking a cell:</strong> its value for the period, compared with the long-term average for that
					month or year; a bar chart of its full time series (click a bar to map that period; grey means no data);
					a summary of the long-term mean, average year, highest and lowest periods and the latest value; and for
					monthly layers, the average by calendar month and a table by year.
				</li>
			</ul>
			<p class="note">
				Values in a cell are read at the cell's centre. Yearly totals only add months with data, so years with fewer
				than 12 months (shown in grey) undercount.
			</p>
		</section>

		<section id="aeti" class="layer" class:off={active !== 'aeti'}>
			<p class="kicker">Data layer 4</p>
			<h2>Evapotranspiration</h2>
			<p class="lead">{layer('aeti').summary}</p>
			{@render glance(layer('aeti'), 'mm/day (monthly average); mm per month')}
			<h3>What it shows and how</h3>
			<p>
				Actual evapotranspiration and interception (AETI): the water that evaporates from soil and open water,
				transpires from crops and other plants, and evaporates off leaves after rain. WaPOR estimates it from
				satellite surface temperature, vegetation cover and weather data. Aqua Harvest shows each month as an average daily
				rate (mm/day); the month total is that rate × days in the month.
			</p>
			<p>
				It is the water crops actually consumed, from rain and irrigation together, so it is the counterpart of the
				<a href="#water">crop water budget</a>.
			</p>
			<div class="shots-2">
				{@render shot(`${D}/aeti-region.jpg`, 'Evapotranspiration over Arwal for one month.')}
				{@render shot(`${D}/aeti-cell.jpg`, 'One cell: this month against its average, the monthly time series and summary.')}
			</div>
		</section>

		<section id="pcp" class="layer" class:off={active !== 'pcp'}>
			<p class="kicker">Data layer 5</p>
			<h2>Precipitation</h2>
			<p class="lead">{layer('pcp').summary}</p>
			{@render glance(layer('pcp'), 'mm per month (or mm/day)')}
			<h3>What it shows and how</h3>
			<p>
				Monthly rainfall from CHIRPS, a blend of satellite estimates and rain gauge records, as published in WaPOR. It
				is much coarser (~5 km) than the other satellite layers, so neighbouring cells often share a value. Compare
				it with evapotranspiration to see which months crops depend on stored water or irrigation.
			</p>
			{@render shot(`${D}/pcp-region.jpg`, 'Precipitation over Arwal for one month.')}
		</section>

		<section id="npp" class="layer" class:off={active !== 'npp'}>
			<p class="kicker">Data layer 6</p>
			<h2>Net primary production</h2>
			<p class="lead">{layer('npp').summary}</p>
			{@render glance(layer('npp'), 'grams of carbon per m² per month (gC/m²)')}
			<h3>What it shows and how</h3>
			<p>
				The carbon plants take up by photosynthesis, less what they respire, each month. WaPOR derives it from
				absorbed sunlight, vegetation greenness and weather. High values mark actively growing crops; following it
				through the year shows when each season's crops grow fastest and which parts of the area stay green longest.
			</p>
			{@render shot(`${D}/npp-region.jpg`, 'Net primary production over Arwal for one month.')}
		</section>

		<section id="tbp" class="layer" class:off={active !== 'tbp'}>
			<p class="kicker">Data layer 7</p>
			<h2>Biomass</h2>
			<p class="lead">{layer('tbp').summary}</p>
			{@render glance(layer('tbp'), 'kilograms of dry matter per hectare per year (kg/ha)')}
			<h3>What it shows and how</h3>
			<p>
				Total biomass production (TBP): the dry above-ground matter produced over a year, computed by WaPOR from net
				primary production. It sums all crops and vegetation in the year, so double-cropped land shows higher values.
				It is annual only; WaPOR does not publish monthly biomass.
			</p>
			{@render shot(`${D}/tbp-region.jpg`, 'Annual biomass over Arwal.')}
		</section>

		<section id="gbwp" class="layer" class:off={active !== 'gbwp'}>
			<p class="kicker">Data layer 8</p>
			<h2>Water productivity</h2>
			<p class="lead">{layer('gbwp').summary}</p>
			{@render glance(layer('gbwp'), 'kilograms of biomass per m³ of water (kg/m³)')}
			<h3>What it shows and how</h3>
			<p class="formula">gross biomass water productivity (kg/m³) = annual biomass ÷ annual evapotranspiration</p>
			<p>
				How much biomass each cubic metre of water consumed produces in a year. Higher values mean water is turned
				into more growth; low values flag places where water is consumed with little to show for it, such as
				riverbeds, fallow land or stressed crops.
			</p>
			<div class="shots-2">
				{@render shot(`${D}/gbwp-region.jpg`, 'Water productivity over Arwal for one year.')}
				{@render shot(`${D}/gbwp-cell.jpg`, 'One cell: its yearly water productivity and summary.')}
			</div>
		</section>

		<!-- ───────────────────────── Projects ───────────────────────── -->
		<section id="projects" class:off={active !== 'projects'}>
			<h2>Projects and saving</h2>
			<p>
				Sign in with your WELL Labs account to keep your areas. Each area becomes a <strong>project</strong> with its own
				link the first time you query its layers, and the loaded data is saved with it, so it reopens instantly
				without querying again.
			</p>
			<ul>
				<li><strong>Your projects</strong> are listed as cards with a thumbnail of the boundary, its type, area and grid cells, and when its data was saved.</li>
				<li>Use a card's ⋮ menu to rename or delete it. Deleting removes its saved data too.</li>
				<li>A project opens only for the account that made it.</li>
			</ul>
			<p>Without signing in, the explorer works the same but nothing is saved.</p>
		</section>

		<section id="sources" class:off={active !== 'sources'}>
			<h2>Sources</h2>
			<p class="lead">Every dataset Aqua Harvest draws on, by type, with what the explorer uses it for.</p>

			{#each SOURCE_GROUPS as g (g.id)}
				<div class="src-group" id={g.id}>
					<h3>{g.type}</h3>
					<p>{g.use}</p>
					{#each g.items as item (item.about.url)}
						<div class="src-item">
							{#if item.use}<p class="src-use">{item.use}</p>{/if}
							<div class="godl src-cite"><DatasetAbout about={item.about} heading={false} /></div>
						</div>
					{/each}
				</div>
			{/each}


			<p class="src-method">
				Each source is cited in the order the
				<a href={GODL.url} target="_blank" rel="noopener noreferrer">{GODL.name}</a> sets: provider, year, name of the
				data, repository, version or date of publication (dd/mm), link, then the licence. Data from data.gov.in is
				published under GODL; every other source names the licence its publisher gives.
			</p>
		</section>

		<section id="units" class:off={active !== 'units'}>
			<h2>Units and terms</h2>
			<dl class="terms">
				<div><dt>ha</dt><dd>Hectare, 10,000 m² (about 2.47 acres).</dd></div>
				<div><dt>m³, MCM</dt><dd>Cubic metre of water; MCM is a million cubic metres.</dd></div>
				<div><dt>mm of water</dt><dd>Depth over an area: 1 mm over 1 ha is 10 m³.</dd></div>
				<div><dt>₹ L, ₹ Cr</dt><dd>Lakh (1,00,000) and crore (1,00,00,000) rupees.</dd></div>
				<div><dt>Quintal (q)</dt><dd>100 kg, the unit of mandi prices and DES yields.</dd></div>
				<div><dt>Kharif, Rabi, Summer</dt><dd>The monsoon (about Jun–Oct), winter (about Nov–Mar) and summer (about Mar–Jun) seasons.</dd></div>
				<div><dt>Agricultural year</dt><dd>A Kharif season with the Rabi and Summer seasons that follow it.</dd></div>
				<div><dt>Grid cell</dt><dd>An S2 level-13 cell, about 1.3 km across, that every layer is summarised on.</dd></div>
				<div><dt>Equal-count classes</dt><dd>Map classes holding about the same number of cells each.</dd></div>
			</dl>
		</section>
		<nav class="pager" aria-label="How it works pages">
			{#if prev}
				<a class="pager-link" href="#{prev.id}">
					<span class="pager-dir">← Previous</span>
					<span class="pager-label">{prev.label}</span>
				</a>
			{:else}<span></span>{/if}
			<span class="pager-count">{index + 1} / {toc.length}</span>
			{#if next}
				<a class="pager-link next" href="#{next.id}">
					<span class="pager-dir">Next →</span>
					<span class="pager-label">{next.label}</span>
				</a>
			{:else}<span></span>{/if}
		</nav>
	</article>
</div>
</div>

<style>
	.docs-page {
		background: white;
	}

	/* Centred, the same width as the nav (max-w-7xl) */
	.docs {
		display: grid;
		grid-template-columns: 15rem minmax(0, 1fr);
		gap: 3rem;
		box-sizing: border-box;
		max-width: 80rem;
		margin: 0 auto;
		padding: 2rem 1.5rem 4rem;
		background: white;
		font-family: 'Montserrat', sans-serif;
		color: #00296b;
	}

	/* Contents, kept in view while reading */
	.toc {
		position: sticky;
		top: 1.5rem;
		align-self: start;
		max-height: calc(100dvh - 3rem);
		overflow: auto;
	}

	.toc-title {
		margin: 0 0 0.6rem;
		font-size: 0.7rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: color-mix(in srgb, #00296b 50%, white);
	}

	.toc ol {
		margin: 0;
		padding: 0;
		list-style: none;
		border-left: 1px solid color-mix(in srgb, #00296b 12%, white);
	}

	.toc a {
		display: block;
		margin-left: -1px;
		padding: 0.32rem 0.75rem;
		border-left: 2px solid transparent;
		font-size: 0.85rem;
		color: color-mix(in srgb, #00296b 75%, white);
		text-decoration: none;
	}

	.toc li.sub a {
		padding-left: 1.5rem;
		font-size: 0.8rem;
	}

	.toc a:hover {
		color: #1b75e0;
	}

	.toc a.on {
		border-left-color: #1b75e0;
		color: #1b75e0;
		font-weight: 600;
	}

	.doc {
		max-width: 56rem;
		min-width: 0;
		line-height: 1.7;
	}

	.doc section,
	.doc-head {
		scroll-margin-top: 1.5rem;
	}

	.doc section h2 {
		font-size: clamp(1.8rem, 3vw, 2.3rem);
	}

	/* Previous / next pages */
	.pager {
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		gap: 1rem;
		margin-top: 3rem;
		padding-top: 1.5rem;
		border-top: 1px solid color-mix(in srgb, #00296b 10%, white);
	}

	.pager-link {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		padding: 0.85rem 1.1rem;
		border: 1px solid color-mix(in srgb, #00296b 12%, white);
		border-radius: 0.75rem;
		text-decoration: none;
		transition:
			border-color 160ms ease,
			box-shadow 160ms ease;
	}

	.pager-link:hover {
		border-color: #1b75e0;
		box-shadow: 0 8px 20px -14px rgb(27 117 224 / 60%);
	}

	.pager-link.next {
		align-items: flex-end;
		text-align: right;
	}

	.pager-dir {
		font-size: 0.75rem;
		font-weight: 600;
		color: color-mix(in srgb, #00296b 55%, white);
	}

	.pager-label {
		font-family: 'Josefin Sans', sans-serif;
		font-size: 1.1rem;
		font-weight: 600;
		color: #1b75e0;
	}

	.pager-count {
		font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
		font-size: 0.8rem;
		color: color-mix(in srgb, #00296b 50%, white);
	}

	.eyebrow,
	.kicker {
		margin: 0 0 0.5rem;
		font-size: 0.72rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: #1b75e0;
	}

	h1,
	h2,
	h3 {
		font-family: 'Josefin Sans', sans-serif;
		line-height: 1.2;
	}

	h1 {
		margin: 0 0 1rem;
		font-size: clamp(2rem, 4vw, 2.8rem);
		color: #0d4ea6;
	}

	h2 {
		margin: 0 0 0.75rem;
		font-size: 1.85rem;
	}

	h3 {
		margin: 1.75rem 0 0.5rem;
		font-size: 1.2rem;
	}

	p,
	li,
	dd {
		font-size: 0.98rem;
		color: color-mix(in srgb, #00296b 82%, white);
	}

	p {
		margin: 0 0 0.9rem;
	}

	.lead {
		font-size: 1.1rem;
		color: color-mix(in srgb, #00296b 75%, white);
	}

	ul,
	ol.steps {
		margin: 0 0 1rem;
		padding-left: 1.25rem;
	}

	li {
		margin-bottom: 0.4rem;
	}

	a {
		color: #1b75e0;
	}

	.note {
		padding: 0.8rem 1rem;
		border-left: 3px solid #1b75e0;
		border-radius: 0 0.5rem 0.5rem 0;
		background: color-mix(in srgb, #1b75e0 6%, white);
		font-size: 0.9rem;
	}

	.src-group {
		margin-top: 1.6rem;
	}

	.src-item + .src-item {
		margin-top: 0.9rem;
	}

	/* Citations read at the same size and colour as the rest of the page */
	.godl.src-cite {
		font-size: 0.98rem;
		line-height: 1.6;
		color: color-mix(in srgb, #00296b 82%, white);
	}

	.src-method {
		margin-top: 2rem;
	}

	.src-use {
		margin: 0 0 0.35rem;
	}

	.glance-about {
		grid-column: 1 / -1;
	}

	.glance-about dd {
		font-size: 0.8rem;
		line-height: 1.45;
	}

	.glance-more {
		display: inline-block;
		margin-top: 0.35rem;
		font-weight: 600;
	}

	.note {
		font-size: 0.85rem;
		color: color-mix(in srgb, #00296b 65%, white);
	}

	.godl {
		padding: 0.75rem 1rem;
		border-left: 3px solid #1b75e0;
		background: #f6f8fb;
		font-size: 0.85rem;
		color: color-mix(in srgb, #00296b 80%, white);
	}

	.formula {
		padding: 0.75rem 1rem;
		border: 1px solid color-mix(in srgb, #00296b 10%, white);
		border-radius: 0.6rem;
		background: #f6f8fb;
		font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
		font-size: 0.88rem;
		color: #00296b;
	}

	/* Source, resolution, period and unit of a layer */
	.glance {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
		gap: 1px;
		margin: 1rem 0 0.5rem;
		overflow: hidden;
		border: 1px solid color-mix(in srgb, #00296b 10%, white);
		border-radius: 0.75rem;
		background: color-mix(in srgb, #00296b 10%, white);
	}

	.glance div {
		padding: 0.7rem 0.9rem;
		background: #f8fafd;
	}

	.glance dt,
	.parts dt,
	.terms dt {
		font-size: 0.7rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: color-mix(in srgb, #00296b 55%, white);
	}

	.glance dd {
		margin: 0.2rem 0 0;
		font-size: 0.85rem;
		line-height: 1.5;
	}

	.parts,
	.terms {
		display: grid;
		gap: 0.9rem;
		margin: 0;
	}

	.parts div,
	.terms div {
		padding: 0.9rem 1rem;
		border: 1px solid color-mix(in srgb, #00296b 10%, white);
		border-radius: 0.75rem;
	}

	.terms {
		grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
	}

	.parts dd,
	.terms dd {
		margin: 0.25rem 0 0;
		font-size: 0.92rem;
	}

	.shot {
		margin: 1.25rem 0 1.5rem;
	}

	.shot img {
		display: block;
		width: 100%;
		height: auto;
		border: 1px solid color-mix(in srgb, #00296b 12%, white);
		border-radius: 0.75rem;
		box-shadow: 0 10px 30px -18px rgb(0 41 107 / 35%);
	}

	.shot figcaption {
		margin-top: 0.5rem;
		font-size: 0.8rem;
		color: color-mix(in srgb, #00296b 60%, white);
	}

	.shots-2 {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1.25rem;
	}

	/* Only the current page shows on screen; print shows them all */
	.doc > .off {
		display: none;
	}

	.pdf {
		display: inline-flex;
		align-items: center;
		gap: 0.85rem;
		margin-top: 0.5rem;
		padding: 0.85rem 1.2rem 0.85rem 1rem;
		border: 1px solid color-mix(in srgb, #1b75e0 35%, white);
		border-radius: 0.75rem;
		background: color-mix(in srgb, #1b75e0 5%, white);
		text-decoration: none;
		transition:
			border-color 160ms ease,
			background 160ms ease;
	}

	.pdf:hover {
		border-color: #1b75e0;
		background: color-mix(in srgb, #1b75e0 10%, white);
	}

	.pdf svg {
		width: 2rem;
		height: 2rem;
		flex: none;
		color: #1b75e0;
	}

	.pdf span {
		display: flex;
		flex-direction: column;
	}

	.pdf strong {
		font-size: 0.95rem;
		color: #00296b;
	}

	.pdf small {
		font-size: 0.78rem;
		color: color-mix(in srgb, #00296b 60%, white);
	}

	/* Printing (and the PDF): every section in turn, each from a new page, without the site chrome */
	@media print {
		:global(html),
		:global(body) {
			background: white !important;
		}

		:global(.shell) {
			min-height: 0 !important;
		}

		:global(nav),
		:global(footer),
		.toc,
		.pager,
		.pdf {
			display: none !important;
		}

		.docs {
			display: block;
			max-width: none;
			padding: 0;
		}

		.doc {
			max-width: none;
		}

		.doc > .off {
			display: block;
		}

		.doc > section {
			break-before: page;
		}

		.shot,
		.glance,
		.formula,
		.terms div,
		.parts div {
			break-inside: avoid;
		}

		h2,
		h3 {
			break-after: avoid;
		}

		.shot img {
			box-shadow: none;
		}

		.shots-2 {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	@media (max-width: 900px) {
		.docs {
			grid-template-columns: minmax(0, 1fr);
			gap: 1rem;
			padding: 1.25rem 1rem 3rem;
		}

		.toc {
			position: static;
			max-height: none;
			padding-bottom: 1rem;
			border-bottom: 1px solid color-mix(in srgb, #00296b 10%, white);
		}

		.shots-2 {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>

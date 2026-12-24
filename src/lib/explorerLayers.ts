import { AGMARKNET_PRICES, CHIRPS, DES_CROP_PRODUCTION, GOOGLE_ALU, UPAG_YIELDS, WAPOR as WAPOR_DATA, WATER_BUDGETS, type Attribution } from '$lib/attribution';

/**
 * What the crop water explorer shows for a region: one entry per data layer, with what it is,
 * where it comes from, how fine it is and the questions it answers. The about page lists these,
 * and the loading screen shows them beside each layer's progress (matched by `task`, the ExplorerLoad task key).
 */

export interface LayerSource {
	label: string;
	href?: string;
}

export interface ExplorerLayer {
	id: string;
	title: string;
	/** One line: what the layer is */
	summary: string;
	/** The questions it helps answer (not shown at the moment) */
	questions: string[];
	/** Screenshot of the layer in the explorer (Arwal, Bihar) */
	shot: string;
	/** A chart the layer adds to the side panel (Arwal, Bihar), where it has one */
	graph?: string;
	sources: LayerSource[];
	/** About this dataset: the attribution its license asks for */
	about?: Attribution[];
	resolution: string;
	/** Time span covered */
	period: string;
	/** ExplorerLoad task key, when the layer is fetched up front */
	task?: string;
	/** When it loads, if not with the rest */
	loads?: 'before-map' | 'after-map' | 'on-demand';
	color: string;
}

const AGRI: LayerSource = {
	label: 'Google Agricultural Understanding API',
	href: 'https://developers.google.com/agricultural-understanding/api'
};
const WAPOR: LayerSource = {
	label: 'FAO WaPOR v3, Level 1',
	href: 'https://www.fao.org/in-action/remote-sensing-for-water-productivity/wapor/en'
};

export const EXPLORER_LAYERS: ExplorerLayer[] = [
	{
		id: 'landscape',
		title: 'Crops and farm landscape',
		summary: 'Field boundaries and what is grown in them, season by season.',
		questions: [
			'Which crops dominate each part of the area, and how does that change from season to season?'
		],
		shot: '/explorer_layers/landscape.jpg',
		graph: '/explorer_layers/crops-graph.jpg',
		sources: [AGRI],
		about: [GOOGLE_ALU],
		resolution: 'Field polygons, in ~1.3 km grid cells',
		period: 'Recent seasons, as detected by Google',
		task: 'google',
		loads: 'before-map',
		color: '#facc15'
	},
	{
		id: 'water',
		title: 'Crop water budget',
		summary: 'How much water the crops grown in each cell need, by season.',
		questions: [
			'How much water do the crops in this district or command area need, and in which month does demand peak?'
		],
		shot: '/explorer_layers/water.jpg',
		graph: '/explorer_layers/water-graph.jpg',
		sources: [AGRI, { label: 'WELL Labs crop water budgets (monthly need for 18 crops)', href: '/total_water_needed.csv' }],
		about: [GOOGLE_ALU, WATER_BUDGETS],
		resolution: 'Per grid cell (~1.3 km) and per plot',
		period: 'Each season with Google crop data',
		task: 'budget',
		loads: 'before-map',
		color: '#2563eb'
	},
	{
		id: 'revenue',
		title: 'Market revenue',
		summary: 'Gross revenue the crops could bring at current mandi prices.',
		questions: [
			'What gross revenue could the crops grown here bring at current mandi prices?',
			'Which crops earn the most for the water they use?'
		],
		shot: '/explorer_layers/revenue.jpg',
		graph: '/explorer_layers/revenue-graph.jpg',
		sources: [
			AGRI,
			{ label: 'Agmarknet mandi prices (data.gov.in)', href: AGMARKNET_PRICES.url },
			{ label: 'DES district crop yields', href: 'https://desagri.gov.in/' }
		],
		about: [GOOGLE_ALU, AGMARKNET_PRICES, UPAG_YIELDS, DES_CROP_PRODUCTION],
		resolution: 'Per grid cell and per plot',
		period: 'Prices from the last 30 days',
		loads: 'on-demand',
		color: '#16a34a'
	},
	{
		id: 'aeti',
		title: 'Evapotranspiration',
		summary: 'Water actually used by crops and other vegetation, from satellites.',
		questions: [
			'How does the water crops actually use compare with rainfall, month by month?'
		],
		shot: '/explorer_layers/aeti.jpg',
		graph: '/explorer_layers/aeti-graph.jpg',
		sources: [{ ...WAPOR, label: 'FAO WaPOR v3 L1-AETI-M' }],
		about: [WAPOR_DATA],
		resolution: '300 m, monthly',
		period: '2018 to the latest month',
		task: 'aeti',
		loads: 'after-map',
		color: '#47de31'
	},
	{
		id: 'pcp',
		title: 'Precipitation',
		summary: 'Monthly rainfall over the area.',
		questions: [
			'How does the water crops actually use compare with rainfall, month by month?'
		],
		shot: '/explorer_layers/pcp.jpg',
		sources: [
			{ ...WAPOR, label: 'FAO WaPOR v3 L1-PCP-M' },
			{ label: 'CHIRPS (Climate Hazards Center)', href: 'https://www.chc.ucsb.edu/data/chirps' }
		],
		about: [WAPOR_DATA, CHIRPS],
		resolution: '~5 km, monthly',
		period: '2018 to the latest month',
		task: 'pcp',
		loads: 'after-map',
		color: '#0ea5e9'
	},
	{
		id: 'npp',
		title: 'Net primary production',
		summary: 'How much carbon vegetation fixes each month: a measure of crop growth.',
		questions: [
			'When in the year do crops grow fastest, and which parts of the area stay green longest?'
		],
		shot: '/explorer_layers/npp.jpg',
		sources: [{ ...WAPOR, label: 'FAO WaPOR v3 L1-NPP-M' }],
		about: [WAPOR_DATA],
		resolution: '300 m, monthly',
		period: '2018 to the latest month',
		task: 'npp',
		loads: 'after-map',
		color: '#65a30d'
	},
	{
		id: 'tbp',
		title: 'Biomass',
		summary: 'Total above-ground biomass produced in a year.',
		questions: [
			'Where is water turned into the most biomass, and where the least?'
		],
		shot: '/explorer_layers/tbp.jpg',
		sources: [{ ...WAPOR, label: 'FAO WaPOR v3 L1-TBP-A' }],
		about: [WAPOR_DATA],
		resolution: '300 m, annual',
		period: '2018 to the latest year',
		task: 'tbp',
		loads: 'after-map',
		color: '#a16207'
	},
	{
		id: 'gbwp',
		title: 'Water productivity',
		summary: 'Biomass produced per cubic metre of water consumed.',
		questions: [
			'Where is water turned into the most biomass, and where the least?'
		],
		shot: '/explorer_layers/gbwp.jpg',
		graph: '/explorer_layers/gbwp-graph.jpg',
		sources: [{ ...WAPOR, label: 'FAO WaPOR v3 L1-GBWP-A' }],
		about: [WAPOR_DATA],
		resolution: '300 m, annual',
		period: '2018 to the latest year',
		task: 'gbwp',
		loads: 'after-map',
		color: '#7c3aed'
	}
];


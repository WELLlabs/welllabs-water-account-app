/**
 * Every dataset Aqua Harvest draws on, cited in the order the Government Open Data License - India
 * (GODL) asks for: [Provider], [Year], [Name of Data], [Repository], [Version / date (dd/mm)], [URL].
 * Published under [License]: [License URL]. GODL is used for what comes from data.gov.in; every other
 * source names the licence its publisher states, or says none is stated. Shown under "About this dataset".
 */

export interface Licence {
	name: string;
	url?: string;
}

export interface Attribution {
	provider: string;
	/** Year of publication; left out where the publisher gives none (shown as n.d.) */
	year?: number;
	title: string;
	repository: string;
	/** Version and/or date of publication, dates as dd/mm */
	version?: string;
	url: string;
	/** The licence the data is published under */
	license?: Licence;
	/** Terms the data is used under, where it is reached through a service rather than licensed */
	terms?: Licence;
}

export const GODL: Licence = {
	name: 'Government Open Data License - India (GODL)',
	url: 'https://www.data.gov.in/sites/default/files/Gazette_Notification_OGDL.pdf'
};
const CC_BY_4: Licence = { name: 'Creative Commons Attribution 4.0 International (CC BY 4.0)', url: 'https://creativecommons.org/licenses/by/4.0/' };
const CC0: Licence = { name: 'Creative Commons CC0 1.0 (public domain)', url: 'https://creativecommons.org/publicdomain/zero/1.0/' };
const ODC_BY: Licence = { name: 'Open Data Commons Attribution License (ODC-By) v1.0', url: 'https://opendatacommons.org/licenses/by/1-0/' };
const APACHE_2: Licence = { name: 'Apache License 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' };

const MOAFW = 'Department of Agriculture and Farmers Welfare, Ministry of Agriculture and Farmers Welfare, Government of India';
const OGD = 'Open Government Data (OGD) Platform India, data.gov.in';

/** Agmarknet mandi prices, the price behind the market revenue layer (api/market.py) */
export const AGMARKNET_PRICES: Attribution = {
	provider: `Directorate of Marketing and Inspection (DMI), ${MOAFW}`,
	year: 2023,
	title: 'Variety-wise Daily Market Prices Data of Commodity',
	repository: OGD,
	version: 'Published 19/09, updated daily',
	url: 'https://www.data.gov.in/resource/variety-wise-daily-market-prices-data-commodity',
	license: GODL
};

/** UPAg district crop statistics, the main source of crop yields (scripts/build_crop_yields.py) */
export const UPAG_YIELDS: Attribution = {
	provider: `Directorate of Economics and Statistics (DES), ${MOAFW}, through the Unified Portal for Agricultural Statistics (UPAg)`,
	year: 2026,
	title: 'Crop-wise Area, Production & Yield (UPAG), 2013-14 to 2024-25',
	repository: 'India Data Portal',
	version: 'Updated 06/10',
	url: 'https://indiadataportal.com/p/agriculture/r/moafw-apy_upag-dt-yr-ghf',
	license: ODC_BY
};

/** DES crop production statistics, used for a crop yield where the newer UPAg table has none */
export const DES_CROP_PRODUCTION: Attribution = {
	provider: `Directorate of Economics and Statistics (DES), ${MOAFW}`,
	year: 2021,
	title: 'District-wise, season-wise crop production statistics from 1997',
	repository: OGD,
	version: 'Published 13/07',
	url: 'https://www.data.gov.in/resource/district-wise-season-wise-crop-production-statistics-1997',
	license: GODL
};

export const GOOGLE_ALU: Attribution = {
	provider: 'Google',
	title: 'Agricultural Landscape Understanding (ALU) field boundaries and AMED crop calendar',
	repository: 'Google Agricultural Understanding API',
	url: 'https://developers.google.com/agricultural-understanding/api',
	terms: { name: 'Google APIs Terms of Service', url: 'https://developers.google.com/terms' }
};

export const WATER_BUDGETS: Attribution = {
	provider: 'WELL Labs',
	year: 2026,
	title: 'Crop water budgets: monthly water need of 18 crops',
	repository: 'Aqua Harvest',
	version: 'Updated 20/11',
	url: 'https://ai.welllabs.org/total_water_needed.csv'
};

export const WAPOR: Attribution = {
	provider: 'Food and Agriculture Organization of the United Nations (FAO)',
	year: 2024,
	title:
		'WaPOR Level 1, 300 m: actual evapotranspiration and interception (L1-AETI-M), net primary production (L1-NPP-M), total biomass production (L1-TBP-A), gross biomass water productivity (L1-GBWP-A); precipitation (L1-PCP-M)',
	repository: 'FAO Water Productivity Open-access portal (WaPOR)',
	version: 'Version 3, published 30/05',
	url: 'https://data.apps.fao.org/wapor',
	license: CC_BY_4
};

export const CHIRPS: Attribution = {
	provider: 'Climate Hazards Center, University of California, Santa Barbara',
	year: 2015,
	title: 'Climate Hazards Group InfraRed Precipitation with Station data (CHIRPS)',
	repository: 'Climate Hazards Center',
	version: 'Version 2.0',
	url: 'https://www.chc.ucsb.edu/data/chirps',
	license: CC0
};

const WRIS_DOWNLOAD = 'https://arc.indiawris.gov.in/server/rest/services/DataDownload/Water_Resource_Project_Data/FeatureServer';

/** The command area sources, as scripts/build_command_areas.py reads them */
export const COMMAND_AREAS: Attribution[] = [
	{
		provider: 'Central Water Commission (CWC), Ministry of Jal Shakti, Government of India',
		title: 'Water Resource Projects: major, medium and ERM project command areas',
		repository: 'India Water Resources Information System (India-WRIS)',
		url: `${WRIS_DOWNLOAD}/7`
	},
	{
		provider: 'Central Water Commission (CWC), Ministry of Jal Shakti, Government of India',
		title: 'CWC command areas (the earlier national layer)',
		repository: 'India Water Resources Information System (India-WRIS)',
		url: `${WRIS_DOWNLOAD}/8`
	},
	{
		provider: 'Andhra Pradesh Space Applications Centre (APSAC), Government of Andhra Pradesh',
		title: 'Major and medium irrigation command areas',
		repository: 'APSAC GIS server',
		url: 'https://apsac.ap.gov.in/gisserver/rest/services/HYDROLOGY/hydrology_final_ap/MapServer'
	},
	{
		provider: 'Water Resources Department, Government of Karnataka, through the Karnataka State Remote Sensing Applications Centre (KSRSAC)',
		title: 'Command areas',
		repository: 'Karnataka GIS (KGIS)',
		url: 'https://kgis.ksrsac.in/kgismaps/rest/services/WR/Water_Resource/MapServer/11'
	},
	{
		provider: 'Flood Management Improvement Support Centre (FMISC), Water Resources Department, Government of Bihar',
		title: 'Eastern Gandak canal command',
		repository: 'FMISC GIS',
		url: 'https://gis.fmiscwrdbihar.gov.in/arcgis/rest/services/MMC/GIS_Canal_MMC/MapServer/1'
	},
	{
		provider: 'National Hydrology Project (NHP)',
		title: 'Bihar canal commands',
		repository: 'NHP GIS gateway',
		url: 'https://nhpgw.wb.gov.in/gisserver/rest/services/test/BH_cmd/MapServer/1'
	},
	{
		provider: 'National Hydrology Project (NHP), West Bengal',
		title: 'River valley corporation command areas',
		repository: 'NHP GIS gateway',
		url: 'https://nhpgw.wb.gov.in/gisserver/rest/services/WBADMIP/BaseLayers/MapServer/13'
	},
	{
		provider: 'West Bengal Accelerated Development of Minor Irrigation Project (WBADMIP), Government of West Bengal',
		title: 'Minor-irrigation scheme command areas',
		repository: 'NHP GIS gateway',
		url: 'https://nhpgw.wb.gov.in/gisserver/rest/services/WBADMIP/BaseLayers/MapServer/3'
	}
];

export const S2_GRID: Attribution = {
	provider: 'Google',
	title: 'S2 Geometry library: level-13 cells',
	repository: 'GitHub',
	url: 'https://github.com/google/s2geometry',
	license: APACHE_2
};

export const ESRI_IMAGERY: Attribution = {
	provider: 'Esri, Vantor, Earthstar Geographics, and the GIS User Community',
	title: 'World Imagery',
	repository: 'ArcGIS Online',
	url: 'https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9',
	license: { name: 'Esri Master License Agreement', url: 'https://www.esri.com/en-us/legal/terms/full-master-agreement' }
};

export const OSM: Attribution = {
	provider: 'OpenStreetMap contributors',
	title: 'OpenStreetMap',
	repository: 'OpenStreetMap Foundation',
	url: 'https://www.openstreetmap.org/copyright',
	license: { name: 'Open Data Commons Open Database License (ODbL) v1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/' }
};

export interface SourceGroup {
	id: string;
	type: string;
	/** What the explorer uses this type of source for */
	use: string;
	items: { use?: string; about: Attribution }[];
}

/** The Sources page: each type of source, then its citations */
export const SOURCE_GROUPS: SourceGroup[] = [
	{
		id: 'src-crops',
		type: 'Crop maps',
		use: 'Farm plot outlines and the crop predicted in each plot, season by season, for the crop layer and the layers built on it.',
		items: [{ about: GOOGLE_ALU }]
	},
	{
		id: 'src-water',
		type: 'Crop water need',
		use: 'The monthly water need of each crop, for the crop water budget and value for water.',
		items: [{ about: WATER_BUDGETS }]
	},
	{
		id: 'src-prices',
		type: 'Market prices',
		use: 'Mandi prices for the market revenue layer: the median modal price reported over the last 30 days.',
		items: [{ about: AGMARKNET_PRICES }]
	},
	{
		id: 'src-yields',
		type: 'Crop yields',
		use: 'District crop yields for the market revenue layer: yearly production over area.',
		items: [
			{ use: 'The main source, for the last five crop years.', about: UPAG_YIELDS },
			{
				use: 'Only for a district, state or crop that UPAg lacks (chillies, mostly); the series stops in 2015.',
				about: DES_CROP_PRODUCTION
			}
		]
	},
	{
		id: 'src-satellite',
		type: 'Satellite layers',
		use: 'Evapotranspiration, precipitation, net primary production, biomass and water productivity.',
		items: [{ about: WAPOR }, { use: 'The rainfall inside WaPOR’s precipitation layer.', about: CHIRPS }]
	},
	{
		id: 'src-commands',
		type: 'Canal command areas',
		use: 'The major and medium canal command areas you can choose as a region. Command areas come from India-WRIS (CWC water resource projects and the older CWC layer) and the state sources of Andhra Pradesh (APSAC), Karnataka (KGIS), Bihar (WRD and the National Hydrology Project GIS) and West Bengal (river valley commands and WBADMIP minor-irrigation schemes), and each is labelled with its source in the list.',
		items: COMMAND_AREAS.map((about) => ({ about }))
	},
	{
		id: 'src-grid',
		type: 'Grid',
		use: 'The grid of level-13 cells, about 1.3 km across, that the crop, water and revenue layers are summed over.',
		items: [{ about: S2_GRID }]
	},
	{
		id: 'src-basemap',
		type: 'Base maps',
		use: 'The map underneath every layer: satellite imagery by default, or streets from the layer switcher.',
		items: [
			{ use: 'Satellite.', about: ESRI_IMAGERY },
			{ use: 'Streets.', about: OSM }
		]
	}
];

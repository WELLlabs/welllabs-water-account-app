import { redirect } from '@sveltejs/kit';

/** The about page is now the Aqua Harvest landing page */
export function load() {
	redirect(308, '/explorers/aquaharvest');
}

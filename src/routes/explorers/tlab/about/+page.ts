import { redirect } from '@sveltejs/kit';

/** The about page is now the TLab landing page */
export function load() {
	redirect(308, '/explorers/tlab');
}

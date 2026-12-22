import { redirect } from '@sveltejs/kit';

/** Project links from before the app moved under /app keep working */
export function load({ params }) {
	redirect(308, `/explorers/aquaharvest/app/${params.project}`);
}

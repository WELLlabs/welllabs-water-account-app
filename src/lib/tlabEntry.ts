/**
 * Whether this browser tab came into the Aqua Harvest app through the landing page (or the Data Explorers
 * page). Visitors who are not signed in and open /explorers/aquaharvest/app directly are sent to the
 * landing page first; signed-in visitors go straight to their projects.
 */
const KEY = 'tlab-entered';

export const TLAB_LANDING = '/explorers/aquaharvest';
export const TLAB_APP = '/explorers/aquaharvest/app';
export const TLAB_DOCS = '/explorers/aquaharvest/how-it-works';

/** Where links to Aqua Harvest go: signed-in visitors straight to their projects, others to the landing page */
export function tlabHome(signedIn: boolean): string {
	return signedIn ? TLAB_APP : TLAB_LANDING;
}

/** Call when a link into the app is clicked */
export function markTlabEntry(): void {
	try {
		sessionStorage.setItem(KEY, '1');
	} catch {
		// Storage blocked: the visitor just goes through the landing page again
	}
}

export function cameFromLanding(): boolean {
	try {
		return sessionStorage.getItem(KEY) === '1';
	} catch {
		return false;
	}
}

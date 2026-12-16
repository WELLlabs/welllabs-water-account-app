/**
 * The breadcrumb trail under the nav on TLab pages. Each page sets its own trail and clears it
 * when it goes; AppNav shows it as a light bar, the last crumb being the current page.
 */
export interface Crumb {
	label: string;
	/** Omitted for the current page */
	href?: string;
	/** Run on click instead of a plain navigation, e.g. to reset a page that stays at the same URL */
	action?: () => void;
}

class Breadcrumbs {
	trail = $state.raw<Crumb[]>([]);
}

export const breadcrumbs = new Breadcrumbs();

/** Call from a page's script: keeps the trail in step with `get` and clears it when the page goes */
export function useBreadcrumbs(get: () => Crumb[]): void {
	$effect(() => {
		breadcrumbs.trail = get();
	});
	$effect(() => () => {
		breadcrumbs.trail = [];
	});
}

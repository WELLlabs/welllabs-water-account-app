import type { UserManagerSettings } from 'oidc-client-ts';
import { base } from '$app/paths';

/**
 * Two Authentik apps sign people in on this site:
 * - the whole website (landing, about, contact): VITE_OIDC_*
 * - the Data Explorers (/explorers): VITE_EXPLORER_OIDC_*
 * Each has its own client, callback page and stored login.
 */

const origin = typeof window === 'undefined' ? 'http://localhost:5173' : window.location.origin;

/**
 * The configured address, when it is on this site. On another host (localhost while testing
 * against the beta settings) use this host's own page, or the login would land on the other site.
 */
function sameSite(configured: string | undefined, fallback: string): string {
	if (configured) {
		try {
			if (new URL(configured).origin === origin) return configured;
		} catch {
			// Not a full address: fall back
		}
	}
	return `${origin}${fallback}`;
}

export interface AuthSettings {
	oidc: UserManagerSettings;
	/** Where Authentik sends the person after signing out */
	postLogout: string;
}

function settings(
	authority: string | undefined,
	clientId: string | undefined,
	redirectUri: string | undefined,
	postLogoutUri: string | undefined,
	path: string
): AuthSettings {
	const redirect = sameSite(redirectUri, `${base}${path}/auth/callback`);
	return {
		oidc: {
			authority: authority ?? '',
			client_id: clientId ?? '',
			redirect_uri: redirect,
			// Renewing the short-lived access token reuses the registered callback page in a hidden frame
			silent_redirect_uri: redirect,
			post_logout_redirect_uri: sameSite(postLogoutUri, `${base}${path}/`),
			response_type: 'code',
			scope: 'openid profile email profile_details offline_access',
			automaticSilentRenew: false
		},
		postLogout: sameSite(postLogoutUri, `${base}${path}/`)
	};
}

/** The whole website: landing, about and contact pages */
export const siteAuthConfig = settings(
	import.meta.env.VITE_OIDC_AUTHORITY,
	import.meta.env.VITE_OIDC_CLIENT_ID,
	import.meta.env.VITE_OIDC_REDIRECT_URI,
	import.meta.env.VITE_OIDC_POST_LOGOUT_REDIRECT_URI,
	''
);

/** The Data Explorers */
export const explorerAuthConfig = settings(
	import.meta.env.VITE_EXPLORER_OIDC_AUTHORITY,
	import.meta.env.VITE_EXPLORER_OIDC_CLIENT_ID,
	import.meta.env.VITE_EXPLORER_OIDC_REDIRECT_URI,
	import.meta.env.VITE_EXPLORER_OIDC_POST_LOGOUT_REDIRECT_URI,
	'/explorers'
);

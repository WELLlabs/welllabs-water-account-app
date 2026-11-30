import type { UserManagerSettings } from 'oidc-client-ts';
import { base } from '$app/paths';

const origin = typeof window === 'undefined' ? 'http://localhost:5173' : window.location.origin;

export const authConfig: UserManagerSettings = {
    authority: import.meta.env.VITE_OIDC_AUTHORITY,
    client_id: import.meta.env.VITE_OIDC_CLIENT_ID,
    redirect_uri: import.meta.env.VITE_OIDC_REDIRECT_URI || `${origin}${base}/auth/callback`,
    response_type: 'code',
    scope: 'openid profile email profile_details',
    automaticSilentRenew: false
};

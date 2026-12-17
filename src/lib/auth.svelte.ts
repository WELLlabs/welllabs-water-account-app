import { browser } from '$app/environment';
import { UserManager, WebStorageStateStore, type User } from 'oidc-client-ts';
import { explorerAuthConfig, siteAuthConfig, type AuthSettings } from '../authConfig';

function claim(user: User | null, key: string): string {
	const value = (user?.profile as Record<string, unknown> | undefined)?.[key];
	return typeof value === 'string' ? value : '';
}

/** One sign-in (one Authentik app). The site has two: the whole website and the Data Explorers. */
class AuthState {
	user = $state<User | null>(null);
	ready = $state(false);

	#settings: AuthSettings;
	/** Things kept on the device that belong to the signed-in person; removed at sign-out */
	#personalKeys: string[];
	#manager: UserManager | null = null;

	constructor(settings: AuthSettings, personalKeys: string[] = []) {
		this.#settings = settings;
		this.#personalKeys = personalKeys;
	}

	/** Whether this sign-in has its settings; without them the Sign in button is hidden */
	get configured() {
		return !!(this.#settings.oidc.authority && this.#settings.oidc.client_id);
	}

	#getManager(): UserManager {
		this.#manager ??= new UserManager({
			...this.#settings.oidc,
			userStore: new WebStorageStateStore({ store: window.localStorage })
		});
		return this.#manager;
	}

	/**
	 * Signed in: there is a user. Their access token is short-lived (minutes), so API calls go
	 * through freshToken(), which renews it quietly; the page does not flip to signed-out meanwhile.
	 */
	get isLoggedIn() { return !!this.user; }
	/** Bearer token, if the current one is still valid; prefer freshToken() for API calls */
	get accessToken() { return this.user && !this.user.expired ? this.user.access_token : ''; }

	#renewing: Promise<User | null> | null = null;

	/** Renews the access token without leaving the page (refresh token, or the authentik session in a hidden frame) */
	async renew(): Promise<User | null> {
		this.#renewing ??= this.#getManager()
			.signinSilent()
			.then((u) => {
				if (u) this.user = u;
				return u;
			})
			.catch((e) => {
				console.warn('Could not renew the sign-in', e);
				return null;
			})
			.finally(() => (this.#renewing = null));
		return this.#renewing;
	}

	/** A valid access token for API calls: renews it first when it has expired or is about to; '' if that fails */
	async freshToken(): Promise<string> {
		const u = this.user;
		if (!u) return '';
		if ((u.expires_in ?? 0) > 30) return u.access_token;
		return (await this.renew())?.access_token ?? '';
	}
	get name() { return claim(this.user, 'name'); }
	get email() { return claim(this.user, 'email'); }
	get designation() { return claim(this.user, 'designation'); }
	get organisation() { return claim(this.user, 'organisation'); }
	get team() { return claim(this.user, 'team'); }

	#initing: Promise<void> | null = null;

	async init() {
		if (!browser || this.ready) return;
		// No settings for this sign-in: everyone is signed out, and pages carry on without it
		if (!this.configured) {
			this.ready = true;
			return;
		}
		this.#initing ??= (async () => {
			const user = await this.#getManager().getUser();
			this.user = user;
			// An old login: renew it now, and treat the person as signed out only if that fails
			if (user?.expired && !(await this.renew())) {
				await this.#getManager().removeUser();
				this.user = null;
			}
			this.ready = true;
		})();
		return this.#initing;
	}

	// Goes to the login page and remembers where to return, so the person comes back to it
	async signIn(returnTo?: string) {
		const target = returnTo || (window.location.pathname + window.location.search);
		await this.#getManager().signinRedirect({ state: { returnTo: target } });
	}

	/** Signs out here and ends the Authentik session, then Authentik sends the person back */
	async signOut() {
		const idToken = this.user?.id_token;
		await this.#getManager().removeUser();
		this.user = null;
		for (const key of this.#personalKeys) localStorage.removeItem(key);
		try {
			await this.#getManager().signoutRedirect({
				id_token_hint: idToken,
				post_logout_redirect_uri: this.#settings.postLogout
			});
		} catch (e) {
			// Authentik could not be reached: the person is still signed out of this site
			console.warn('Could not end the Authentik session', e);
		}
	}

	// Runs inside the hidden frame that renew() opens
	async handleSilentCallback() {
		await this.#getManager().signinSilentCallback();
	}

	// Runs when the person returns from the login page
	async handleCallback(): Promise<string> {
		const user = await this.#getManager().signinRedirectCallback();
		this.user = user;
		this.ready = true;
		const returnTo = (user.state as { returnTo?: string } | undefined)?.returnTo ?? '/';
		if (/^https?:\/\//i.test(returnTo)) {
			return returnTo;
		}
		return returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/';
	}
}

/** The whole website (landing, about, contact) */
export const siteAuth = new AuthState(siteAuthConfig);

/** The Data Explorers. The last project list is kept on the device and is this person's. */
export const explorerAuth = new AuthState(explorerAuthConfig, ['tlab.projects.v1']);

export type { AuthState };

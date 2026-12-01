import { browser } from '$app/environment';
import { UserManager, WebStorageStateStore, type User } from 'oidc-client-ts';
import { authConfig } from '../authConfig';

let manager: UserManager | null = null;

function getManager(): UserManager {
	if (!manager) {
		manager = new UserManager({
			...authConfig,
			userStore: new WebStorageStateStore({ store: window.localStorage })
		});
	}
	return manager;
}

function claim(user: User | null, key: string): string {
	const value = (user?.profile as Record<string, unknown> | undefined)?.[key];
	return typeof value === 'string' ? value : '';
}

class AuthState {
	user = $state<User | null>(null);
	ready = $state(false);

	get isLoggedIn() { return !!this.user && !this.user.expired; }
	get name() { return claim(this.user, 'name'); }
	get email() { return claim(this.user, 'email'); }
	get designation() { return claim(this.user, 'designation'); }
	get organisation() { return claim(this.user, 'organisation'); }
	get team() { return claim(this.user, 'team'); }

	async init() {
		if (!browser || this.ready) return;
		this.user = await getManager().getUser();
		this.ready = true;
	}

	// Goes to the login page and remembers where to return, so the person comes back to it
	async signIn(returnTo?: string) {
		const target = returnTo || (window.location.pathname + window.location.search);
		await getManager().signinRedirect({ state: { returnTo: target } });
	}

	// Signs out of this site only; the Authentik session itself is left alone
	async signOut() {
		await getManager().removeUser();
		this.user = null;
	}

	// Runs when the person returns from the login page
	async handleCallback(): Promise<string> {
		const user = await getManager().signinRedirectCallback();
		this.user = user;
		this.ready = true;
		const returnTo = (user.state as { returnTo?: string } | undefined)?.returnTo ?? '/';
		if (/^https?:\/\//i.test(returnTo)) {
			return returnTo;
		}
		return returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/';
	}
}

export const auth = new AuthState();

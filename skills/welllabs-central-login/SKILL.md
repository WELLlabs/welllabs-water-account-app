---
name: welllabs-central-login
description: Add the WELL Labs common login (authentik at auth.welllabs.org, OpenID Connect) to a tool, so users sign in once and come back to the same page. Covers React, FastAPI and Flask, replacing an existing login system, protecting API routes, groups and roles, storing users, and fetching user details. Use when a tool needs login or user details, or already has its own login that must move to auth.welllabs.org.
---

# WELL Labs Central Login (Authentik)

All WELL Labs apps sign users in through Authentik at `https://auth.welllabs.org` (local dev: `http://localhost:9000`) using OpenID Connect. Never build custom password login, sign-up, or password reset. A user signed in to one app is signed in to all apps.

## When to use

- Building a new app that needs login
- Adding sign-in, sign-out, or "current user" to an app
- Protecting backend API routes
- Restricting features by role or group
- Looking up a user's name or email from Authentik
- Replacing an app's existing login (its own passwords, Flask-Login, fastapi-users, Firebase, Auth0, Supabase, hand-made JWTs, etc.). Do "Migrating an existing login" first

## Fixed values

| Item | Value |
|---|---|
| Authority (issuer) | `https://auth.welllabs.org/application/o/<app-slug>/` (must end with `/`) |
| Discovery | `<authority>.well-known/openid-configuration` |
| Flow | Authorization Code (with PKCE for browser apps) |
| Scopes | `openid profile email` (React adds `offline_access` for background token renewal) |
| Claims | `sub`, `email`, `name`, `preferred_username`, `groups` |
| Signing | RS256, keys from `jwks_uri` in discovery |

Read endpoint URLs from discovery. Never hardcode `/authorize/` or `/token/` paths.

## Step 1: Get the app registered

Only an Authentik admin can register an app. If the user has no authority and client ID yet, stop and give them this to send to the admin:

```text
App name: <App Name>
Slug: <app-slug>   (lowercase, hyphens, cannot change later)
Client type: Public (React + FastAPI)  or  Confidential (Flask pages, no React)
Redirect URIs (strict): http://localhost:<port>/auth/callback
                        http://localhost:<port>/
                        https://<live-domain>/auth/callback
                        https://<live-domain>/
Scopes: openid, profile, email, offline_access   (offline_access = refresh tokens)
```

## Step 2: Pick one pattern

- **React + FastAPI (default):** one Public app in Authentik. React signs in; FastAPI only checks the token. Use Steps 3, 4, and 5.
- **Flask with its own pages (no React):** one Confidential app. Flask does the login. Use Steps 3 and 6.

If the app already has any login of its own, do "Migrating an existing login" below before Step 3.

## Migrating an existing login

Replace the old login; do not run Authentik next to it. Keep every existing user's data.

**1. Survey first, change nothing.** Find and write down:

- Login, sign-up, password-reset and change-password routes and pages
- How sessions or tokens are made and checked (cookie session, JWT secret, auth library such as Flask-Login, fastapi-users, Firebase, Auth0, Supabase)
- Every protected route and what protects it (decorator, dependency, middleware)
- The users table: primary key, tables with foreign keys to it, password, role and `is_admin` columns
- Callers that are not a browser: scripts, cron jobs, other services, mobile apps, API keys

Show this list and the migration plan to the user, ask them to back up the database, and wait for their OK before editing.

**2. Keep the users table and its primary key.** Add a nullable, unique `auth_sub` column with a database migration. Do not change existing IDs, so all foreign keys keep working. Do not create a second users table.

**3. Link old accounts at their first Authentik login.** Match on `auth_sub`; if there is no match, link by email once, then always use `auth_sub`:

```python
def get_current_user(claims: dict = Depends(get_claims), db = Depends(get_db)):
    user = db.query(User).filter_by(auth_sub=claims["sub"]).one_or_none()
    email = (claims.get("email") or "").strip().lower()
    if user is None and email and claims.get("email_verified", True):
        matches = db.query(User).filter(
            func.lower(User.email) == email, User.auth_sub.is_(None)
        ).all()
        if len(matches) > 1:
            raise HTTPException(409, "Several old accounts use this email. Contact the admin.")
        user = matches[0] if matches else None
        if user:
            user.auth_sub = claims["sub"]
    if user is None:
        user = User(auth_sub=claims["sub"])
        db.add(user)
    user.email = claims.get("email")
    user.name = claims.get("name")
    user.username = claims.get("preferred_username")
    db.commit()
    return user
```

This uses SQLAlchemy (`from sqlalchemy import func`); adapt it to the app's database layer. Link by email only if the admin confirms that Authentik verifies email addresses at sign-up. If it does not, someone could sign up with another person's email and get their data; in that case ask the admin to create the Authentik accounts for existing users, or link accounts by hand.

**4. Passwords are not moved.** Never copy password hashes into Authentik. Existing users sign in at Authentik with the same email, using sign-up or "forgot password", or the admin creates their accounts from a list of emails. Tell the user to warn existing users before the switch.

**5. Roles become groups.** Export a list of users per old role (email, role) and give it to the admin to create `<app-slug>-<role>` groups. Replace every `is_admin` or role check with `require_group(...)`. Keep the old role columns until the switch is checked, then remove them.

**6. Replace route by route.** Make a before/after table of every protected route and check that each one now uses `get_claims`, `require_group` or `login_required`. No route may become public by mistake. Point old `/login` and `/signup` URLs at the Authentik sign-in so bookmarks still work. Delete the login, sign-up and reset forms, password hashing code, the old JWT secret, and the old auth library.

**7. Switch over at once.** Do not keep both logins working. Remove or rotate the old session or JWT secret so old tokens stop working. Drop password columns only after the switch is checked, with a backup, and with the user's OK.

**8. Callers that are not a browser** (scripts, other services) cannot use the browser login. Ask the user which ones must keep working; for each, ask the admin for an Authentik service account, or keep a separate API-key check for that route only.

**9. Check:** an existing user signs in through Authentik and sees their old data (same user ID); a new user gets a new row; an old session or token is rejected; every protected route returns `401` without a token.

## Step 3: Environment variables

Create `.env` (add it to `.gitignore`) and `.env.example` (same keys, placeholder values, committed).

React (Vite only exposes `VITE_` variables):

```env
VITE_OIDC_AUTHORITY=https://auth.welllabs.org/application/o/<app-slug>/
VITE_OIDC_CLIENT_ID=<client-id>
```

FastAPI (same authority and client ID as React, no secret):

```env
OIDC_AUTHORITY=https://auth.welllabs.org/application/o/<app-slug>/
OIDC_CLIENT_ID=<client-id>
AUTHENTIK_API_TOKEN=<token>      # only if the app looks up users
```

Flask (confidential):

```env
OIDC_AUTHORITY=https://auth.welllabs.org/application/o/<app-slug>/
OIDC_CLIENT_ID=<client-id>
OIDC_CLIENT_SECRET=<client-secret>
OIDC_REDIRECT_URI=http://localhost:<port>/auth/callback
SECRET_KEY=<long-random-string>
```

Never put a client secret or API token in a `VITE_` variable or any frontend code.

## Step 4: React

```bash
npm install react-oidc-context oidc-client-ts react-router-dom
```

In `vite.config.js`, lock the port so redirect URIs keep matching:

```js
server: { port: 5176, strictPort: true }
```

`src/main.jsx`:

```jsx
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AuthProvider } from 'react-oidc-context'
import { WebStorageStateStore } from 'oidc-client-ts'
import App from './App.jsx'

const oidcConfig = {
  authority: import.meta.env.VITE_OIDC_AUTHORITY,
  client_id: import.meta.env.VITE_OIDC_CLIENT_ID,
  redirect_uri: `${window.location.origin}/auth/callback`,
  post_logout_redirect_uri: `${window.location.origin}/`,
  response_type: 'code',
  // offline_access gives a refresh token, so expired tokens renew in the background
  scope: 'openid profile email offline_access',
  automaticSilentRenew: true,
  userStore: new WebStorageStateStore({ store: window.localStorage }),
  onSigninCallback: (user) => {
    window.history.replaceState({}, document.title, user?.state?.returnTo || '/')
  },
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <AuthProvider {...oidcConfig}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </AuthProvider>
)
```

`src/auth.jsx`:

```jsx
import { useEffect } from 'react'
import { useAuth } from 'react-oidc-context'
import { useLocation, useNavigate } from 'react-router-dom'

// Wrap every protected page. Sends the user to login and back to the same page.
export function RequireAuth({ children }) {
  const auth = useAuth()
  const location = useLocation()
  useEffect(() => {
    if (!auth.isLoading && !auth.isAuthenticated && !auth.activeNavigator && !auth.error) {
      auth.signinRedirect({ state: { returnTo: location.pathname + location.search } })
    }
  }, [auth.isLoading, auth.isAuthenticated, auth.activeNavigator, auth.error])
  if (auth.error) return <p>Sign in failed: {auth.error.message} <a href="/">Try again</a></p>
  if (!auth.isAuthenticated) return <p>Signing you in…</p>
  return children
}

// Route: /auth/callback
export function AuthCallback() {
  const auth = useAuth()
  const navigate = useNavigate()
  useEffect(() => {
    if (auth.isAuthenticated) navigate(auth.user?.state?.returnTo || '/', { replace: true })
  }, [auth.isAuthenticated])
  if (auth.error) return <p>Sign in failed: {auth.error.message} <a href="/">Go home</a></p>
  return <p>Signing you in…</p>
}

// Use for every backend call. Sends the token. On 401 it first renews the token
// in the background (no page reload) and retries once. Only if that fails does it
// do a full-page redirect to Authentik, which loses unsaved form data on the page.
export function useApi() {
  const auth = useAuth()
  return async (url, options = {}) => {
    const send = (token) =>
      fetch(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` } })
    let res = await send(auth.user?.access_token)
    if (res.status !== 401) return res
    try {
      const user = await auth.signinSilent()
      if (user) res = await send(user.access_token)
      if (res.status !== 401) return res
    } catch {
      // refresh token missing or expired: fall through to full sign-in
    }
    await auth.removeUser()
    await auth.signinRedirect({ state: { returnTo: window.location.pathname + window.location.search } })
    return res
  }
}
```

Background renewal needs the admin to add the `offline_access` scope to the provider (see Step 1). Without it, `signinSilent` has no refresh token and `useApi` falls back to the full-page redirect. The retry re-sends `options.body`, so pass a string or `FormData`, not a stream. For forms where losing input would hurt, also save drafts to `localStorage` before submitting.

Register `/auth/callback` → `<AuthCallback />`. Wrap protected pages in `<RequireAuth>`. Read the user from `auth.user.profile` (`name`, `email`, `sub`, `groups`). Sign out of this app with `auth.removeUser()`.

## Step 5: FastAPI (checks the React token)

```bash
pip install fastapi "pyjwt[crypto]>=2.7" httpx python-dotenv
```

`auth.py`:

```python
import os
import httpx
import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

AUTHORITY = os.environ["OIDC_AUTHORITY"]
CLIENT_ID = os.environ["OIDC_CLIENT_ID"]
if not AUTHORITY.endswith("/"):
    raise RuntimeError("OIDC_AUTHORITY must end with '/'")

_bearer = HTTPBearer(auto_error=False)
_oidc: dict = {}  # filled on the first request, not at import


def _load_oidc() -> dict:
    # Fetched lazily so the backend still starts when Authentik is down.
    # A failure is not cached, so the next request tries again.
    if not _oidc:
        try:
            r = httpx.get(f"{AUTHORITY}.well-known/openid-configuration", timeout=10)
            r.raise_for_status()
            d = r.json()
        except (httpx.HTTPError, ValueError):
            raise HTTPException(503, "Login service unreachable, try again shortly")
        _oidc["issuer"] = d["issuer"]
        _oidc["jwks"] = jwt.PyJWKClient(d["jwks_uri"], cache_keys=True)
    return _oidc


def get_claims(creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> dict:
    if creds is None:
        raise HTTPException(401, "Not signed in", headers={"WWW-Authenticate": "Bearer"})
    oidc = _load_oidc()
    try:
        key = oidc["jwks"].get_signing_key_from_jwt(creds.credentials).key
        return jwt.decode(
            creds.credentials, key,
            algorithms=["RS256"],
            audience=CLIENT_ID,
            issuer=oidc["issuer"],
            leeway=30,
        )
    except jwt.PyJWKClientConnectionError:
        # Authentik down: 503, not 401, so React does not start a login loop
        raise HTTPException(503, "Login service unreachable, try again shortly")
    except jwt.PyJWTError as e:
        raise HTTPException(401, f"Invalid token: {e}", headers={"WWW-Authenticate": "Bearer"})


def require_group(*groups: str):
    def checker(claims: dict = Depends(get_claims)) -> dict:
        if not set(groups) & set(claims.get("groups", [])):
            raise HTTPException(403, "Not allowed")
        return claims
    return checker
```

Use it:

```python
@app.get("/api/me")
def me(claims: dict = Depends(get_claims)):
    return {"sub": claims["sub"], "email": claims.get("email"), "name": claims.get("name")}

@app.delete("/api/items/{id}")
def delete_item(id: int, claims: dict = Depends(require_group("<app-slug>-admins"))):
    ...
```

Add `CORSMiddleware` with only the frontend origins (`http://localhost:<port>`, `https://<live-domain>`). Never use `allow_origins=["*"]`.

## Step 6: Flask (own pages, confidential)

```bash
pip install flask authlib requests python-dotenv
```

```python
import os
from functools import wraps
from dotenv import load_dotenv
from flask import Flask, redirect, request, session, url_for
from authlib.integrations.flask_client import OAuth
from werkzeug.middleware.proxy_fix import ProxyFix

load_dotenv()
app = Flask(__name__)
app.secret_key = os.environ["SECRET_KEY"]
app.wsgi_app = ProxyFix(app.wsgi_app, x_proto=1, x_host=1)

oauth = OAuth(app)
oauth.register(
    name="authentik",
    client_id=os.environ["OIDC_CLIENT_ID"],
    client_secret=os.environ["OIDC_CLIENT_SECRET"],
    server_metadata_url=os.environ["OIDC_AUTHORITY"] + ".well-known/openid-configuration",
    client_kwargs={"scope": "openid profile email"},
)


def login_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        if not session.get("user"):
            return redirect(url_for("login", next=request.full_path))
        return view(*args, **kwargs)
    return wrapper


def safe_return_to(value: str | None) -> str:
    # Only a path on this site. "//evil.com", "/\evil.com" and "/<tab>/evil.com"
    # all start with "/" but browsers treat them as another site.
    if (
        not value
        or not value.startswith("/")
        or value.startswith("//")
        or "\\" in value
        or any(ord(c) < 0x20 or ord(c) == 0x7F for c in value)
    ):
        return "/"
    return value


@app.route("/login")
def login():
    session["return_to"] = safe_return_to(request.args.get("next"))
    return oauth.authentik.authorize_redirect(os.environ["OIDC_REDIRECT_URI"])


@app.route("/auth/callback")
def callback():
    token = oauth.authentik.authorize_access_token()
    session["user"] = token["userinfo"]
    return redirect(safe_return_to(session.pop("return_to", None)))


@app.route("/logout")
def logout():
    session.clear()
    return redirect("/")
```

Always pass `next` / `return_to` through `safe_return_to` before redirecting, both when saving it and when using it. Checking only "starts with `/`" is not enough: `//evil.com` passes that check and still sends the browser to another site (open redirect). Authlib loads the discovery document on first use, not at import, so Flask still starts if Authentik is down.

## Store users in the app database

- Keep the app's own `users` table. Authentik handles login; the app keeps its data.
- Key users on `sub` (unique). Do not key on email, because emails can change.
- Also save `email`, `name`, `preferred_username`, and update them at every login.
- Create the user row on their first signed-in request. Never store passwords.

```python
def get_current_user(claims: dict = Depends(get_claims), db = Depends(get_db)):
    user = db.query(User).filter_by(auth_sub=claims["sub"]).one_or_none()
    if user is None:
        user = User(auth_sub=claims["sub"])
        db.add(user)
    user.email = claims.get("email")
    user.name = claims.get("name")
    user.username = claims.get("preferred_username")
    db.commit()
    return user
```

## Groups and roles

- Use the `groups` claim for permissions. Ask the admin for groups named `<app-slug>-<role>`, for example `myapp-admins`.
- Do not add hand-managed `is_admin` flags in the app database.
- Group changes apply at the user's next login.
- Sign-up is open, so any user can sign in to any app. To restrict an app, require a group in the backend.
- Never rely on hiding buttons in React; the backend must check.

## Fetch user details from Authentik

- Prefer the local `users` table; it is updated at every login.
- Call the Authentik API only from the backend, with a service-account token from the admin in `AUTHENTIK_API_TOKEN`.
- `sub` cannot be used as a search filter. Search by `preferred_username` (saved in the users table).

```python
def fetch_authentik_user(username: str) -> dict | None:
    r = httpx.get(
        "https://auth.welllabs.org/api/v3/core/users/",
        params={"username": username},
        headers={"Authorization": f"Bearer {os.environ['AUTHENTIK_API_TOKEN']}"},
        timeout=10,
    )
    r.raise_for_status()
    results = r.json()["results"]
    if not results:
        return None
    u = results[0]
    return {
        "username": u["username"],
        "name": u["name"],
        "email": u["email"],
        "is_active": u["is_active"],
        "groups": [g["name"] for g in u.get("groups_obj", [])],
        "attributes": u.get("attributes", {}),
    }
```

Cache results for a few minutes. Do not call the API on every request.

## Verify

1. `curl -s <authority>.well-known/openid-configuration` returns JSON whose `issuer` equals the authority exactly.
2. A protected API route returns `401` with no token, `401` with a fake token, and `403` when the group is missing.
3. In a private window: open a protected page, sign in at Authentik, and land back on the same page with name and email shown.
4. In the same window, open another WELL Labs app. It signs in without a password.
5. `.env` is not tracked by git, and no secret appears in frontend code.

## Common errors

| Problem | Cause | Fix |
|---|---|---|
| "redirect_uri does not match" | Scheme, host, port, or path differs from the registered URI | Match exactly. `localhost` ≠ `127.0.0.1`, `http` ≠ `https`, trailing `/` matters |
| Signed out right after login, or issuer error | Authority missing the trailing `/` | Add `/` at the end |
| "No authority or metadataUrl configured" | `VITE_` variables empty | Check the prefix, restart the dev server |
| App opens on another port | Port in use | Keep `strictPort: true`, stop the other app |
| "No matching state found" on callback | Callback page refreshed or opened directly | Show the error with a link home; do not retry in a loop |
| Login loop | `signinRedirect` called while loading or after an error | Use the checks in `RequireAuth` |
| Every API call returns 401 | Backend uses a different authority or client ID than React, or local vs live mixed | Use the same authority and client ID in both |
| 401 after some time | Access token expired | `useApi` renews it in the background with the refresh token and retries. If there is no refresh token (`offline_access` not enabled), it does a full-page redirect: quick, because the Authentik session is still active, but unsaved form data on the page is lost |
| Page reloads to Authentik every few minutes | Provider has no `offline_access` scope, so no refresh token | Ask the admin to add `offline_access` to the provider's scopes |
| Backend returns 503 "Login service unreachable" | FastAPI cannot reach Authentik for discovery or signing keys | Check Authentik is up and reachable from the server; the backend retries on the next request, no restart needed |
| `next` / `return_to` sends user to another site | Redirect target not checked (open redirect) | Use `safe_return_to`; reject anything not starting with a single `/`, and reject `\` and control characters |
| "Invalid token: not yet valid" or expired at once | Server clock is off | Keep `leeway=30`; never turn off `exp`, `aud`, or `iss` checks |
| Wrong `http://` redirect behind nginx | Proxy headers not passed | Use `ProxyFix` (Flask) or `uvicorn --proxy-headers`; forward `X-Forwarded-Proto` and `Host` |
| "interface can only be accessed by internal users" | Wrong user type in Authentik | Ask the admin to set the user to Internal |
| User disabled in Authentik can still use the app | Their token is still valid until it expires | For sensitive actions, check `is_active` through the API |

## Do not

- Do not put a client secret in React or a `VITE_` variable.
- Do not change the provider's subject mode; it changes every `sub` and breaks saved users.
- Do not use `auth.signoutRedirect()` (signs out of all apps) unless the user asks; it is not tested yet.

## Not available yet (planned after the core login)

These are planned for after login, sign-out, route protection and user storage work in every app. Until the admin publishes their claim names and values:

- **User type**: what kind of user this is, for access control inside apps. It is not Authentik's own "Internal / External" user type in the common errors table.
- **Interested boundaries**: the locations the user cares about.

Rules for now:

- Do not invent claim names, values, scopes or API fields for them.
- Do not build sign-up questions, settings pages or database tables to collect them in the app. They will come from Authentik so every app shares one value.
- If code must work with them later, read them with `claims.get(...)`, treat a missing value as "not set", and never deny access because one is missing.

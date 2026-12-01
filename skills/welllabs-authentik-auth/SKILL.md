---
name: welllabs-authentik-auth
description: Adds WELL Labs single sign-on through Authentik (auth.welllabs.org) using OpenID Connect to React, FastAPI, and Flask apps. Covers login, callback, protecting API routes, groups and roles, storing users, fetching user details from Authentik, and common OIDC errors. Use when scaffolding a new app, adding login or SSO, protecting routes, or looking up user details.
---

# WELL Labs Authentik Authentication

All WELL Labs apps sign users in through Authentik at `https://auth.welllabs.org` (local dev: `http://localhost:9000`) using OpenID Connect. Never build custom password login, sign-up, or password reset. A user signed in to one app is signed in to all apps.

## When to use

- Building a new app that needs login
- Adding sign-in, sign-out, or "current user" to an app
- Protecting backend API routes
- Restricting features by role or group
- Looking up a user's name or email from Authentik

## Fixed values

| Item | Value |
|---|---|
| Authority (issuer) | `https://auth.welllabs.org/application/o/<app-slug>/` (must end with `/`) |
| Discovery | `<authority>.well-known/openid-configuration` |
| Flow | Authorization Code (with PKCE for browser apps) |
| Scopes | `openid profile email` |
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
```

## Step 2: Pick one pattern

- **React + FastAPI (default):** one Public app in Authentik. React signs in; FastAPI only checks the token. Use Steps 3, 4, and 5.
- **Flask with its own pages (no React):** one Confidential app. Flask does the login. Use Steps 3 and 6.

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
  scope: 'openid profile email',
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

// Use for every backend call. Sends the token; on 401 signs in again.
export function useApi() {
  const auth = useAuth()
  return async (url, options = {}) => {
    const res = await fetch(url, {
      ...options,
      headers: { ...options.headers, Authorization: `Bearer ${auth.user?.access_token}` },
    })
    if (res.status === 401) {
      await auth.removeUser()
      await auth.signinRedirect({ state: { returnTo: window.location.pathname + window.location.search } })
    }
    return res
  }
}
```

Register `/auth/callback` → `<AuthCallback />`. Wrap protected pages in `<RequireAuth>`. Read the user from `auth.user.profile` (`name`, `email`, `sub`, `groups`). Sign out of this app with `auth.removeUser()`.

## Step 5: FastAPI (checks the React token)

```bash
pip install fastapi "pyjwt[crypto]" httpx python-dotenv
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

_discovery = httpx.get(f"{AUTHORITY}.well-known/openid-configuration", timeout=10).json()
_jwks = jwt.PyJWKClient(_discovery["jwks_uri"], cache_keys=True)
_bearer = HTTPBearer(auto_error=False)


def get_claims(creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> dict:
    if creds is None:
        raise HTTPException(401, "Not signed in", headers={"WWW-Authenticate": "Bearer"})
    try:
        key = _jwks.get_signing_key_from_jwt(creds.credentials).key
        return jwt.decode(
            creds.credentials, key,
            algorithms=["RS256"],
            audience=CLIENT_ID,
            issuer=_discovery["issuer"],
            leeway=30,
        )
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


@app.route("/login")
def login():
    session["return_to"] = request.args.get("next", "/")
    return oauth.authentik.authorize_redirect(os.environ["OIDC_REDIRECT_URI"])


@app.route("/auth/callback")
def callback():
    token = oauth.authentik.authorize_access_token()
    session["user"] = token["userinfo"]
    return redirect(session.pop("return_to", "/"))


@app.route("/logout")
def logout():
    session.clear()
    return redirect("/")
```

Only redirect to `return_to` values that start with `/` (never a full URL), to avoid open redirects.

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
| 401 after some time | Access token expired | `useApi` signs in again silently (Authentik session is still active) |
| "Invalid token: not yet valid" or expired at once | Server clock is off | Keep `leeway=30`; never turn off `exp`, `aud`, or `iss` checks |
| Wrong `http://` redirect behind nginx | Proxy headers not passed | Use `ProxyFix` (Flask) or `uvicorn --proxy-headers`; forward `X-Forwarded-Proto` and `Host` |
| "interface can only be accessed by internal users" | Wrong user type in Authentik | Ask the admin to set the user to Internal |
| User disabled in Authentik can still use the app | Their token is still valid until it expires | For sensitive actions, check `is_active` through the API |

## Do not

- Do not put a client secret in React or a `VITE_` variable.
- Do not change the provider's subject mode; it changes every `sub` and breaks saved users.
- Do not use `auth.signoutRedirect()` (signs out of all apps) unless the user asks; it is not tested yet.

## Not available yet

Do not invent these. Read them with `claims.get(...)` and handle them being missing:

- **User type**: for access control inside apps.
- **Interested boundaries**: the user's preferred locations.

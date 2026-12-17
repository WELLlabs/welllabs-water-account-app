"""Page text in Indian languages, through Google Cloud Translation (Basic, v2).

The browser sends the English strings it shows; this answers with their translations. Every
translation is cached in memory and in a JSON file, so each string is paid for once per language.
The API key stays on the server (GOOGLE_TRANSLATE_API_KEY); without it, the endpoint says so and
the page stays in English.

Strings may carry HTML: placeholders arrive wrapped in <span translate="no">…</span> so the
numbers and names inside them are left alone.
"""

from __future__ import annotations

import json
import logging
import os
import tempfile
import threading
from pathlib import Path

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

log = logging.getLogger(__name__)

router = APIRouter(prefix="/fwa-api/translate")

API_URL = "https://translation.googleapis.com/language/translate/v2"
CACHE_FILE = Path(os.environ.get("TRANSLATE_CACHE_FILE", Path(tempfile.gettempdir()) / "welllabs-translations.json"))

# Languages offered on the page, by Google's codes
LANGUAGES = {
    "hi": "हिन्दी",
    "kn": "ಕನ್ನಡ",
    "te": "తెలుగు",
    "ta": "தமிழ்",
    "mr": "मराठी",
    "bn": "বাংলা",
    "gu": "ગુજરાતી",
    "ml": "മലയാളം",
    "or": "ଓଡ଼ିଆ",
    "pa": "ਪੰਜਾਬੀ",
}

# Google accepts at most 128 strings per request
GOOGLE_BATCH = 128
MAX_TEXTS = 400
MAX_CHARS = 2000

_lock = threading.Lock()
_cache: dict[str, dict[str, str]] = {}
_loaded = False


def _key() -> str:
    return os.environ.get("GOOGLE_TRANSLATE_API_KEY", "").strip()


def _load() -> None:
    global _loaded, _cache
    if _loaded:
        return
    _loaded = True
    try:
        _cache = json.loads(CACHE_FILE.read_text())
    except FileNotFoundError:
        pass
    except Exception as e:
        log.warning("Ignoring unreadable translation cache %s: %s", CACHE_FILE, e)


def _save() -> None:
    tmp = CACHE_FILE.with_suffix(".tmp")
    try:
        tmp.write_text(json.dumps(_cache, ensure_ascii=False))
        tmp.replace(CACHE_FILE)
    except Exception as e:
        log.warning("Could not write the translation cache %s: %s", CACHE_FILE, e)


class TranslateBody(BaseModel):
    target: str
    texts: list[str] = Field(default_factory=list)


@router.get("/languages")
def languages():
    """The languages the page can switch to; empty when no translation key is set up."""
    if not _key():
        return {"enabled": False, "languages": []}
    return {"enabled": True, "languages": [{"code": c, "name": n} for c, n in LANGUAGES.items()]}


@router.post("")
def translate(body: TranslateBody):
    if body.target not in LANGUAGES:
        raise HTTPException(status_code=400, detail=f"Unsupported language {body.target!r}.")
    texts = list(dict.fromkeys(t for t in body.texts if t and t.strip()))
    if len(texts) > MAX_TEXTS or any(len(t) > MAX_CHARS for t in texts):
        raise HTTPException(status_code=413, detail="Too much text in one request.")
    key = _key()
    if not key:
        raise HTTPException(status_code=503, detail="Translation is not set up on this server.")

    with _lock:
        _load()
        known = dict(_cache.get(body.target, {}))
    missing = [t for t in texts if t not in known]

    fresh: dict[str, str] = {}
    for i in range(0, len(missing), GOOGLE_BATCH):
        part = missing[i : i + GOOGLE_BATCH]
        try:
            r = httpx.post(
                API_URL,
                params={"key": key},
                json={"q": part, "target": body.target, "source": "en", "format": "html"},
                timeout=30,
            )
        except httpx.HTTPError as e:
            raise HTTPException(status_code=502, detail=f"Could not reach Google Translate: {e}") from e
        if r.status_code != 200:
            msg = (r.json().get("error") or {}).get("message", r.text[:200]) if r.headers.get("content-type", "").startswith("application/json") else r.text[:200]
            log.warning("Google Translate answered %s: %s", r.status_code, msg)
            raise HTTPException(status_code=502, detail=f"Google Translate: {msg}")
        out = r.json()["data"]["translations"]
        fresh.update({src: t["translatedText"] for src, t in zip(part, out)})

    if fresh:
        with _lock:
            _cache.setdefault(body.target, {}).update(fresh)
            _save()
        known.update(fresh)
    return {"target": body.target, "translations": {t: known[t] for t in texts}}

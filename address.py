# Copyright (c) 2026 Phirun Sam. All rights reserved.
"""Address look-up for checkout. The browser asks our server, our server asks Photon (OpenStreetMap data, no API key).

Going through our server keeps the customer's IP address away from the third party, lets us cache and rate-limit,
and means the browser only ever receives a small, cleaned-up JSON shape.

Order of lookup:
  1. data/addresses.db, our own index built from OpenStreetMap by build_addresses.py (fast, private, no limits)
  2. Photon, only when the local index is missing or has nothing, so customers outside the downloaded regions still get help
     (set ADDRESS_FALLBACK=off to never contact an outside service)

For production, you can swap `_fetch` for a paid provider (Google Places, Mapbox, Smarty): they cover more house numbers.
"""
import json
import os
import re
import sqlite3
import time
import urllib.parse
import urllib.request
from pathlib import Path

import addrnorm
from common import ApiError, CONTROL

LOCAL_DB = Path(__file__).parent / "data" / "addresses.db"
FALLBACK = os.environ.get("ADDRESS_FALLBACK", "photon").lower() != "off"
PHOTON_URL = "https://photon.komoot.io/api/"
USER_AGENT = "JaredWatchworks/1.0 (address lookup for checkout)"
CACHE_TTL, CACHE_MAX = 600, 500
RATE_LIMIT, RATE_WINDOW = 40, 60          # requests per IP per minute

US_STATES = {
    "Alabama": "AL", "Alaska": "AK", "Arizona": "AZ", "Arkansas": "AR", "California": "CA", "Colorado": "CO", "Connecticut": "CT",
    "Delaware": "DE", "District of Columbia": "DC", "Florida": "FL", "Georgia": "GA", "Hawaii": "HI", "Idaho": "ID", "Illinois": "IL",
    "Indiana": "IN", "Iowa": "IA", "Kansas": "KS", "Kentucky": "KY", "Louisiana": "LA", "Maine": "ME", "Maryland": "MD",
    "Massachusetts": "MA", "Michigan": "MI", "Minnesota": "MN", "Mississippi": "MS", "Missouri": "MO", "Montana": "MT", "Nebraska": "NE",
    "Nevada": "NV", "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM", "New York": "NY", "North Carolina": "NC",
    "North Dakota": "ND", "Ohio": "OH", "Oklahoma": "OK", "Oregon": "OR", "Pennsylvania": "PA", "Rhode Island": "RI",
    "South Carolina": "SC", "South Dakota": "SD", "Tennessee": "TN", "Texas": "TX", "Utah": "UT", "Vermont": "VT", "Virginia": "VA",
    "Washington": "WA", "West Virginia": "WV", "Wisconsin": "WI", "Wyoming": "WY",
}

_cache = {}   # query -> (time, suggestions)
_hits = {}    # ip -> [timestamps]


def _clean(v, n=120):
    v = "" if v is None else str(v)
    return CONTROL.sub("", v).strip()[:n]


# ---------------------------------------------------------------- local OpenStreetMap index
def _local_conn():
    if not LOCAL_DB.exists():
        return None
    conn = sqlite3.connect(f"file:{LOCAL_DB}?mode=ro", uri=True, timeout=2)
    conn.row_factory = sqlite3.Row
    return conn


def _row(r, num=None, verified=True):
    """Shape one database row the way the browser expects it."""
    line1 = f"{num or r['num']} {r['street']}" if (num or "num" in r.keys()) else r["street"]
    label = ", ".join(x for x in [line1, r["city"], f"{r['state']} {r['postcode']}".strip(), "United States"] if x)
    return {"label": label, "line1": line1, "city": r["city"], "region": r["state"], "postal": r["postcode"],
            "country": "United States", "needs_number": num is None and "num" not in r.keys(), "verified": verified}


def _local_search(q):
    """Return suggestions from the local index, or None if there is no index."""
    conn = _local_conn()
    if conn is None:
        return None
    try:
        toks = addrnorm.words(q)[:8]
        if not toks:
            return []
        has_num = bool(re.fullmatch(r"\d+[a-z]?", toks[0])) and len(toks) >= 2
        out = []
        if has_num:
            num, rest = toks[0], toks[1:]
            rows = conn.execute(
                "SELECT a.num, a.street, a.city, a.state, a.postcode FROM addr_fts f JOIN addr a ON a.id = f.rowid "
                "WHERE addr_fts MATCH ? ORDER BY (a.city = ''), rank LIMIT 12", (f'num : "{num}" AND {{street area}} : ({addrnorm.fts_expr(rest)})',)).fetchall()
            out = [_row(r) for r in rows]
            if not out:       # that exact house number is not in the data: offer the street with the typed number, marked unverified
                rows = conn.execute(
                    "SELECT s.street, s.city, s.state, s.postcode FROM street_fts f JOIN street s ON s.id = f.rowid "
                    "WHERE street_fts MATCH ? ORDER BY (s.city = ''), rank, s.n DESC LIMIT 8", (f'{{street area}} : ({addrnorm.fts_expr(rest)})',)).fetchall()
                out = [_row(r, num=toks[0].upper() if toks[0][-1:].isalpha() else toks[0], verified=False) for r in rows]
        else:
            rows = conn.execute(
                "SELECT s.street, s.city, s.state, s.postcode FROM street_fts f JOIN street s ON s.id = f.rowid "
                "WHERE street_fts MATCH ? ORDER BY (s.city = ''), rank, s.n DESC LIMIT 8", (f'{{street area}} : ({addrnorm.fts_expr(toks)})',)).fetchall()
            out = [_row(r) for r in rows]
        seen, uniq = set(), []
        for s in out:
            if s["label"] not in seen:
                seen.add(s["label"])
                uniq.append(s)
        return uniq[:6]
    except sqlite3.Error:
        return None
    finally:
        conn.close()


def _fetch(q):
    params = urllib.parse.urlencode({"q": q, "limit": 12, "lang": "en", "lat": 39.8, "lon": -98.6, "zoom": 4})
    req = urllib.request.Request(f"{PHOTON_URL}?{params}", headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=2.5) as r:
        return json.load(r)


def _normalise(data):
    out, seen = [], set()
    for f in data.get("features", []):
        p = f.get("properties", {})
        num = _clean(p.get("housenumber"), 20)
        street = _clean(p.get("street") or (p.get("name") if p.get("type") == "street" else ""))
        if not street:
            continue                                  # skip shops, parks and other places without a street address
        city = _clean(p.get("city") or p.get("town") or p.get("village") or p.get("district") or p.get("county"), 80)
        state, cc = _clean(p.get("state"), 80), _clean(p.get("countrycode"), 2).upper()
        region = US_STATES.get(state, state) if cc == "US" else state
        postal, country = _clean(p.get("postcode"), 20), _clean(p.get("country"), 60)
        line1 = f"{num} {street}" if num else street
        label = ", ".join(x for x in [line1, city, f"{region} {postal}".strip(), country] if x)
        if label in seen:
            continue
        seen.add(label)
        out.append({"label": label, "line1": line1, "city": city, "region": region, "postal": postal, "country": country,
                    "needs_number": not num})
        if len(out) == 6:
            break
    return out


def suggest(q, ip):
    q = " ".join(str(q or "").split())
    if len(q) < 3:
        return {"suggestions": []}
    if len(q) > 120 or CONTROL.search(q):
        raise ApiError("Please shorten your search.")
    now = time.time()
    recent = [t for t in _hits.get(ip, []) if now - t < RATE_WINDOW]
    if len(recent) >= RATE_LIMIT:
        raise ApiError("Too many address searches. Please wait a moment.", 429)
    _hits[ip] = recent + [now]
    key = q.lower()
    hit = _cache.get(key)
    if hit and now - hit[0] < CACHE_TTL:
        return {"suggestions": hit[1]}
    result = _local_search(q)
    source = "local"
    if not result and FALLBACK:                        # nothing local (or no index): ask Photon, which covers the whole world
        source = "photon"
        try:
            result = _normalise(_fetch(q))
        except Exception:                              # network trouble must never block checkout: the form still works by hand
            return {"suggestions": [], "unavailable": True}
    result = result or []
    if len(_cache) >= CACHE_MAX:
        _cache.pop(next(iter(_cache)))
    _cache[key] = (now, result)
    return {"suggestions": result, "source": source}

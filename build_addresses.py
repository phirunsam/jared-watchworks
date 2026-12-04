#!/usr/bin/env python3
# Copyright (c) 2026 Phirun Sam. All rights reserved.
"""Build the local address database from OpenStreetMap.

    python3 build_addresses.py --download utah        # fetch the Utah extract from Geofabrik, then build
    python3 build_addresses.py                        # build from every data/osm/*.osm.pbf you already have
    python3 build_addresses.py --download utah idaho nevada     # several states in one index

Output: data/addresses.db (SQLite + full-text index). Standard library only. Utah takes about a minute.
Data (c) OpenStreetMap contributors, Open Database Licence (ODbL): https://www.openstreetmap.org/copyright
"""
import argparse
import os
import re
import sqlite3
import sys
import time
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import addrnorm
import osmpbf
from address import US_STATES

ROOT = Path(__file__).parent
OSM_DIR, OUT = ROOT / "data" / "osm", ROOT / "data" / "addresses.db"
GEOFABRIK = "https://download.geofabrik.de/north-america/us/{slug}-latest.osm.pbf"
SLUG_TO_STATE = {name.lower().replace(" ", "-"): code for name, code in US_STATES.items()}

SCHEMA = """
CREATE TABLE addr (id INTEGER PRIMARY KEY, num TEXT NOT NULL, street TEXT NOT NULL, city TEXT NOT NULL DEFAULT '',
                   state TEXT NOT NULL DEFAULT '', postcode TEXT NOT NULL DEFAULT '', UNIQUE (num, street, city, postcode));
CREATE TABLE street (id INTEGER PRIMARY KEY, street TEXT NOT NULL, city TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '',
                     postcode TEXT NOT NULL DEFAULT '', n INTEGER NOT NULL);
CREATE VIRTUAL TABLE addr_fts USING fts5(num, street, area, content='', prefix='2 3', tokenize='unicode61 remove_diacritics 2');
CREATE VIRTUAL TABLE street_fts USING fts5(street, area, content='', prefix='2 3', tokenize='unicode61 remove_diacritics 2');
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
"""


def download(slug):
    url = GEOFABRIK.format(slug=slug)
    dest = OSM_DIR / f"{slug}-latest.osm.pbf"
    OSM_DIR.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "JaredWatchworks-address-builder/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        size = int(r.headers.get("Content-Length") or 0)
        if dest.exists() and size and dest.stat().st_size == size:
            print(f"{dest.name}: already downloaded ({size / 1e6:.0f} MB)")
            return dest
        print(f"Downloading {url} ({size / 1e6:.0f} MB)...")
        tmp, done = dest.with_suffix(".part"), 0
        with open(tmp, "wb") as out:
            while chunk := r.read(1 << 20):
                out.write(chunk)
                done += len(chunk)
                if size:
                    print(f"\r  {done / size:6.1%}", end="", flush=True)
        print()
        os.replace(tmp, dest)
    return dest


def clean(v, n):
    return re.sub(r"\s+", " ", str(v or "")).strip()[:n]


NUM_OK = re.compile(r"^\d+[A-Za-z]?$|^\d+[-/]\d+[A-Za-z]?$")      # 1250, 1250A, 12-14. Rejects "16,12", "12;14" and free text


def records(files):
    """Cleaned (num, street, city, state, postcode) tuples from every extract."""
    for f in files:
        default_state = SLUG_TO_STATE.get(f.name.replace("-latest.osm.pbf", ""), "")
        for rec in osmpbf.addresses(f):
            num, street = clean(rec.get("num"), 14), clean(rec.get("street"), 100)
            if not NUM_OK.match(num) or len(street) < 2:
                continue
            yield (num, street, clean(rec.get("city"), 60), clean(rec.get("state"), 30) or default_state, clean(rec.get("postcode"), 12)[:10])


def top(counter, min_share):
    """Most common value, but only if it clearly dominates."""
    if not counter:
        return ""
    value, n = counter.most_common(1)[0]
    return value if n / sum(counter.values()) >= min_share else ""


def build(files):
    OUT.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUT.with_suffix(".db.building")
    for p in (tmp, Path(str(tmp) + "-journal")):
        p.unlink(missing_ok=True)
    db = sqlite3.connect(tmp)
    db.executescript("PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF;" + SCHEMA)
    t0 = time.time()
    print("Pass 1: learning which city belongs to each ZIP code ...")
    zip_city, street_zip = {}, {}
    for num, street, city, state, postcode in records(files):
        if city and postcode:
            zip_city.setdefault(postcode, Counter())[city] += 1
            street_zip.setdefault((street, city), Counter())[postcode] += 1
    print(f"Pass 2: reading addresses and filling gaps ({len(zip_city):,} ZIP codes known) ...")
    seen = filled = unusable = 0
    batch = []
    for num, street, city, state, postcode in records(files):
        seen += 1
        if not city and postcode:
            city = top(zip_city.get(postcode), 0.6)
            filled += bool(city)
        elif city and not postcode:
            postcode = top(street_zip.get((street, city)), 0.8)
            filled += bool(postcode)
        if not city and not postcode:
            unusable += 1                                 # nothing to ship to: leave it out
            continue
        batch.append((num, street, city, state, postcode))
        if len(batch) >= 50000:
            db.executemany("INSERT OR IGNORE INTO addr (num, street, city, state, postcode) VALUES (?,?,?,?,?)", batch)
            batch.clear()
            print(f"\r  {seen:,} addresses read", end="", flush=True)
    db.executemany("INSERT OR IGNORE INTO addr (num, street, city, state, postcode) VALUES (?,?,?,?,?)", batch)
    print(f"\r  {seen:,} addresses read; {filled:,} missing cities/ZIPs filled in, {unusable:,} left out (no city and no ZIP)")
    kept = db.execute("SELECT COUNT(*) FROM addr").fetchone()[0]
    print(f"{kept:,} unique addresses (dropped {seen - kept:,} duplicates or unusable rows). Building the search index...")

    db.executemany("INSERT INTO addr_fts (rowid, num, street, area) VALUES (?,?,?,?)",
                   ((i, num.lower(), addrnorm.index_text(street), addrnorm.index_text(city, state, postcode))
                    for i, num, street, city, state, postcode in db.execute("SELECT id, num, street, city, state, postcode FROM addr")))

    # One row per street per town (with its most common ZIP), so people who type only a street name still get suggestions
    counts = Counter()
    for street, city, state, postcode in db.execute("SELECT street, city, state, postcode FROM addr"):
        counts[(street, city, state, postcode)] += 1
    groups = {}                                   # (street, city, state) -> [total addresses, best ZIP's count, best ZIP]
    for (street, city, state, postcode), n in counts.items():
        g = groups.setdefault((street, city, state), [0, 0, ""])
        g[0] += n
        if n > g[1]:
            g[1], g[2] = n, postcode
    rows = [(s_, c, st, g[2], g[0]) for (s_, c, st), g in groups.items()]
    db.executemany("INSERT INTO street (street, city, state, postcode, n) VALUES (?,?,?,?,?)", rows)
    db.executemany("INSERT INTO street_fts (rowid, street, area) VALUES (?,?,?)",
                   ((i, addrnorm.index_text(street), addrnorm.index_text(city, state, postcode))
                    for i, street, city, state, postcode in db.execute("SELECT id, street, city, state, postcode FROM street")))
    meta = {"built_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "sources": ", ".join(f.name for f in files),
            "addresses": str(kept), "streets": str(len(rows)), "country": "United States",
            "attribution": "(c) OpenStreetMap contributors, ODbL"}
    db.executemany("INSERT INTO meta VALUES (?,?)", meta.items())
    db.commit()
    db.execute("INSERT INTO addr_fts(addr_fts) VALUES ('optimize')")
    db.execute("INSERT INTO street_fts(street_fts) VALUES ('optimize')")
    db.commit()
    db.close()
    os.replace(tmp, OUT)
    print(f"Done in {time.time() - t0:.0f}s: {OUT} ({OUT.stat().st_size / 1e6:.0f} MB, {kept:,} addresses, {len(rows):,} streets)")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--download", nargs="+", metavar="STATE", help="US state slug(s) to fetch from Geofabrik, e.g. utah new-york")
    args = ap.parse_args()
    files = []
    for slug in args.download or []:
        if slug not in SLUG_TO_STATE:
            sys.exit(f"Unknown state '{slug}'. Use the lowercase name with hyphens, e.g. utah, new-york.")
        files.append(download(slug))
    files = files or sorted(OSM_DIR.glob("*.osm.pbf"))
    if not files:
        sys.exit("No extracts found. Run:  python3 build_addresses.py --download utah")
    build(files)


if __name__ == "__main__":
    main()

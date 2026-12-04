# Copyright (c) 2026 Phirun Sam. All rights reserved.
"""Search normalisation shared by the address index builder and the look-up.

People type "1250 E Center St" and OpenStreetMap says "1250 East Center Street". Both are reduced to the same
short form ("e", "st") so they match. The index stores the original word AND the short form, so half-typed
words ("cent...") still match too.
"""
import re

CANON = {
    "north": "n", "south": "s", "east": "e", "west": "w", "northeast": "ne", "northwest": "nw", "southeast": "se", "southwest": "sw",
    "street": "st", "saint": "st", "avenue": "ave", "av": "ave", "boulevard": "blvd", "road": "rd", "drive": "dr", "lane": "ln",
    "court": "ct", "circle": "cir", "place": "pl", "parkway": "pkwy", "highway": "hwy", "terrace": "ter", "trail": "trl",
    "square": "sq", "alley": "aly", "mount": "mt", "mountain": "mtn", "fort": "ft", "center": "ctr", "centre": "ctr",
    "utah": "ut",
}
_WORD = re.compile(r"[a-z0-9]+")


def words(text):
    """Lower-case alphanumeric words. Everything else (punctuation, accents are left to FTS) is a separator."""
    return _WORD.findall(str(text or "").lower())


def canon(word):
    return CANON.get(word, word)


def index_text(*parts):
    """Words for the search index: each original word, plus its short form when different."""
    out = []
    for p in parts:
        for w in words(p):
            out.append(w)
            c = CANON.get(w)
            if c and c != w:
                out.append(c)
    return " ".join(out)


def fts_expr(tokens):
    """Build an FTS5 expression from typed words. Only [a-z0-9] reach the query, so nothing can inject FTS syntax.
    All but the last word must match completely (in short form); the last may still be half typed."""
    if not tokens:
        return ""
    parts = [f'"{canon(t)}"' for t in tokens[:-1]]
    last, c = tokens[-1], canon(tokens[-1])
    parts.append(f'"{last}"*' if last == c else f'("{last}"* OR "{c}")')
    return " AND ".join(parts)

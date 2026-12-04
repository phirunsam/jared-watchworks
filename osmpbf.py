# Copyright (c) 2026 Phirun Sam. All rights reserved.
"""Minimal OpenStreetMap .osm.pbf reader (standard library only) that extracts address tags.

We only need the text of each address (house number, street, city, state, ZIP), not coordinates, so the reader
skips every geometry field. That keeps a state-sized extract to a few minutes of work in plain Python.

Format reference: https://wiki.openstreetmap.org/wiki/PBF_Format
OpenStreetMap data (c) OpenStreetMap contributors, available under the Open Database Licence (ODbL).
"""
import struct
import zlib

# OSM tag key -> short field name
WANTED = {
    b"addr:housenumber": "num", b"addr:street": "street", b"addr:city": "city", b"addr:state": "state",
    b"addr:postcode": "postcode", b"addr:unit": "unit",
}


def _varint(buf, pos):
    x = shift = 0
    while True:
        b = buf[pos]
        pos += 1
        x |= (b & 0x7F) << shift
        if b < 0x80:
            return x, pos
        shift += 7


def _fields(buf):
    """Yield (field_number, wire_type, value) for one protobuf message."""
    pos, n = 0, len(buf)
    while pos < n:
        key, pos = _varint(buf, pos)
        f, w = key >> 3, key & 7
        if w == 0:
            v, pos = _varint(buf, pos)
        elif w == 2:
            ln, pos = _varint(buf, pos)
            v = buf[pos:pos + ln]
            pos += ln
        elif w == 1:
            v = buf[pos:pos + 8]; pos += 8
        elif w == 5:
            v = buf[pos:pos + 4]; pos += 4
        else:
            raise ValueError(f"unsupported wire type {w}")
        yield f, w, v


def _packed(b):
    """Decode a packed list of unsigned varints."""
    out, x, shift = [], 0, 0
    for byte in b:
        x |= (byte & 0x7F) << shift
        if byte < 0x80:
            out.append(x)
            x = shift = 0
        else:
            shift += 7
    return out


def _blocks(path):
    """Yield the decompressed bytes of every OSMData block in the file."""
    with open(path, "rb") as fh:
        while True:
            head = fh.read(4)
            if len(head) < 4:
                return
            (hlen,) = struct.unpack(">I", head)
            btype, dsize = None, 0
            for f, _, v in _fields(fh.read(hlen)):
                if f == 1:
                    btype = bytes(v)
                elif f == 3:
                    dsize = v
            blob = fh.read(dsize)
            if btype != b"OSMData":
                continue
            raw = None
            for f, _, v in _fields(blob):
                if f == 1:
                    raw = v
                elif f == 3:
                    raw = zlib.decompress(v)
            if raw is not None:
                yield raw


def _decode_block(data):
    table, groups = [], []
    for f, _, v in _fields(data):
        if f == 1:
            table = [s for ff, _, s in _fields(v) if ff == 1]
        elif f == 2:
            groups.append(v)
    names = {i: WANTED[s] for i, s in enumerate(table) if s in WANTED}
    if "num" not in names.values() or "street" not in names.values():
        return                                   # nothing in this block can be an address
    text = lambda i: table[i].decode("utf-8", "replace")
    for g in groups:
        for f, _, v in _fields(g):
            if f == 2:                           # dense nodes: tags are one flat list, "key,val,key,val,...,0" per node
                for ff, _, vv in _fields(v):
                    if ff != 10:
                        continue
                    kv, cur, i, n = _packed(vv), {}, 0, 0
                    n = len(kv)
                    while i < n:
                        k = kv[i]
                        if k == 0:
                            if cur:
                                rec = {names[a]: text(b) for a, b in cur.items()}
                                if "num" in rec and "street" in rec:
                                    yield rec
                                cur = {}
                            i += 1
                        else:
                            if k in names:
                                cur[k] = kv[i + 1]
                            i += 2
            elif f in (1, 3, 4):                 # plain nodes, ways and relations: separate key and value lists
                keys = vals = None
                for ff, _, vv in _fields(v):
                    if ff == 2:
                        keys = _packed(vv)
                    elif ff == 3:
                        vals = _packed(vv)
                if keys and any(k in names for k in keys):
                    rec = {names[k]: text(x) for k, x in zip(keys, vals) if k in names}
                    if "num" in rec and "street" in rec:
                        yield rec


def addresses(path):
    """Yield one dict per OSM object that has at least a house number and a street."""
    for raw in _blocks(path):
        yield from _decode_block(raw)

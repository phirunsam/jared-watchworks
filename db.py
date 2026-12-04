# Copyright (c) 2026 Phirun Sam. All rights reserved.
"""SQLite schema and seed data for the watchmaker inventory."""
import json
import sqlite3
from pathlib import Path

DB_PATH = Path(__file__).parent / "data" / "atelier.db"

# Categories the customer chooses vs. standard parts the workshop picks automatically.
CHOICE_CATEGORIES = ["case", "dial", "hands", "strap", "movement"]
AUTO_CATEGORIES = ["crystal", "crown", "caseback", "hardware"]
# Optional extras: the customer may skip these. Order matters only for display.
OPTIONAL_CATEGORIES = ["bezelgems", "dialgems"]

SCHEMA = """
CREATE TABLE IF NOT EXISTS parts (
  id INTEGER PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  supplier TEXT NOT NULL DEFAULT '',
  lead_days INTEGER NOT NULL DEFAULT 14,
  unit_cost_cents INTEGER NOT NULL CHECK (unit_cost_cents >= 0),
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  reorder_level INTEGER NOT NULL DEFAULT 2 CHECK (reorder_level >= 0),
  reorder_qty INTEGER NOT NULL DEFAULT 5 CHECK (reorder_qty > 0),
  visual TEXT NOT NULL DEFAULT '{}',   -- JSON used by the 3D viewer (colour, style...)
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  customer_name TEXT NOT NULL,
  email TEXT NOT NULL,
  engraving TEXT NOT NULL DEFAULT '',
  total_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'received',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS order_items (
  order_id INTEGER NOT NULL REFERENCES orders(id),
  part_id INTEGER NOT NULL REFERENCES parts(id),
  qty INTEGER NOT NULL DEFAULT 1,
  unit_price_cents INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY,
  part_id INTEGER NOT NULL REFERENCES parts(id),
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
"""

SCHEMA_V2 = """
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS order_steps (
  order_id INTEGER NOT NULL REFERENCES orders(id),
  position INTEGER NOT NULL,
  label TEXT NOT NULL,
  done_at TEXT,
  PRIMARY KEY (order_id, position)
);
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  kind TEXT NOT NULL,                 -- status, payment, step, shipping, tracking, print, note
  message TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'internal' CHECK (visibility IN ('public','internal')),
  actor TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS shipments (
  order_id INTEGER PRIMARY KEY REFERENCES orders(id),
  carrier TEXT NOT NULL,
  service TEXT NOT NULL,
  tracking_number TEXT NOT NULL UNIQUE,
  weight_g INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'label_created',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  shipped_at TEXT,
  delivered_at TEXT
);
"""

# Columns added to `orders` after the first version. Applied only when missing.
ORDER_COLUMNS = {
    "customer_id": "INTEGER REFERENCES customers(id)",
    "shipping_cents": "INTEGER NOT NULL DEFAULT 0",
    "payment_status": "TEXT NOT NULL DEFAULT 'unpaid'",
    "payment_ref": "TEXT",
    "card_brand": "TEXT",
    "card_last4": "TEXT",
    "paid_at": "TEXT",
    "ship_name": "TEXT", "ship_line1": "TEXT", "ship_line2": "TEXT", "ship_city": "TEXT",
    "ship_region": "TEXT", "ship_postal": "TEXT", "ship_country": "TEXT", "ship_phone": "TEXT",
}

# (sku, name, category, description, supplier, lead_days, cost, price, stock, reorder_level, reorder_qty, visual)
SEED = [
    # Movements
    ("MV-MIY9015", "Miyota 9015 Automatic", "movement", "24 jewels, 28,800 bph, 42 h power reserve. Slim and quiet.", "Citizen Miyota", 21, 18500, 42000, 6, 3, 6, {}),
    ("MV-SW200", "Sellita SW200-1 Elabore", "movement", "26 jewels, 28,800 bph, 38 h reserve. Swiss, workshop-regulated.", "Sellita Watch Co.", 30, 24000, 54000, 4, 3, 6, {}),
    ("MV-ETA2824", "ETA 2824-2 Top Grade", "movement", "25 jewels, Swiss, hand-finished rotor. The classic.", "ETA / Swatch Group", 45, 38000, 82000, 2, 2, 4, {}),
    # Cases
    ("CS-STL40", "Polished Steel 40 mm", "case", "316L stainless steel, mirror polish, 40 mm.", "Hengli Cases", 18, 9500, 26000, 8, 3, 6, {"hex": "#d8dadd", "metal": 1.0, "rough": 0.12, "size": 40}),
    ("CS-ROSE40", "Rose Gold PVD 40 mm", "case", "Steel case, 5 micron rose gold PVD, 40 mm.", "Hengli Cases", 18, 13500, 36000, 3, 3, 5, {"hex": "#c98f78", "metal": 1.0, "rough": 0.18, "size": 40}),
    ("CS-BLK42", "Black DLC 42 mm", "case", "Diamond-like carbon coating over steel, 42 mm.", "Hengli Cases", 24, 15500, 39000, 5, 2, 4, {"hex": "#2a2b2e", "metal": 0.9, "rough": 0.3, "size": 42}),
    ("CS-TI39", "Brushed Titanium 39 mm", "case", "Grade 2 titanium, satin brushed, 39 mm.", "Alpine Titanium", 28, 17500, 44000, 1, 2, 4, {"hex": "#9a9ea6", "metal": 1.0, "rough": 0.38, "size": 39}),
    # Dials
    ("DL-NAVY", "Midnight Blue Sunburst", "dial", "Sunburst finish, applied indices.", "Atelier Cadrans", 21, 3800, 12000, 7, 3, 6, {"hex": "#13294f", "metal": 0.5, "rough": 0.35, "marker": "baton"}),
    ("DL-IVORY", "Ivory Grand Feu", "dial", "Cream enamel look, dot indices.", "Atelier Cadrans", 21, 4600, 14500, 4, 3, 6, {"hex": "#efe6d2", "metal": 0.05, "rough": 0.55, "marker": "dot"}),
    ("DL-FOREST", "Forest Green", "dial", "Deep green sunburst, baton indices.", "Atelier Cadrans", 21, 3800, 12000, 2, 3, 6, {"hex": "#16402c", "metal": 0.5, "rough": 0.35, "marker": "baton"}),
    ("DL-ANTH", "Anthracite Grey", "dial", "Matte grey, mixed indices.", "Atelier Cadrans", 21, 3500, 11000, 5, 3, 6, {"hex": "#3b3e43", "metal": 0.3, "rough": 0.6, "marker": "mixed"}),
    ("DL-SALMON", "Salmon Silver", "dial", "Warm salmon, brushed, baton indices.", "Atelier Cadrans", 28, 4200, 13500, 0, 2, 4, {"hex": "#e3a98f", "metal": 0.4, "rough": 0.45, "marker": "baton"}),
    # Hands
    ("HD-GOLD-DAU", "Gold Dauphine", "hands", "Faceted dauphine hands in yellow gold tone.", "Atelier Cadrans", 14, 900, 4500, 9, 4, 10, {"hex": "#d4af37", "style": "dauphine"}),
    ("HD-SIL-BAT", "Silver Baton", "hands", "Polished steel baton hands.", "Atelier Cadrans", 14, 700, 3500, 10, 4, 10, {"hex": "#e8e8ea", "style": "baton"}),
    ("HD-BLUE-SWD", "Heat-Blued Sword", "hands", "Hand heat-blued steel, sword profile.", "Atelier Cadrans", 21, 1800, 7500, 3, 3, 6, {"hex": "#2b4a9a", "style": "sword"}),
    ("HD-ROSE-DAU", "Rose Gold Dauphine", "hands", "Dauphine hands in rose gold tone.", "Atelier Cadrans", 14, 900, 4500, 6, 4, 10, {"hex": "#d9a08a", "style": "dauphine"}),
    # Straps
    ("ST-COGNAC", "Cognac Calf Leather", "strap", "Vegetable-tanned, hand-stitched, 20 mm.", "Corium Straps", 10, 2800, 9500, 10, 4, 8, {"hex": "#8b4a22", "stitch": "#e9d9b5"}),
    ("ST-BLK-ALLI", "Black Alligator", "strap", "Matte alligator grain, 20 mm.", "Corium Straps", 21, 7200, 21000, 2, 3, 5, {"hex": "#16161a", "stitch": "#8a8a8a"}),
    ("ST-NAVY-SUE", "Navy Suede", "strap", "Soft navy suede, tonal stitch, 20 mm.", "Corium Straps", 10, 2400, 8500, 6, 3, 6, {"hex": "#1e2f5a", "stitch": "#6f86bd"}),
    ("ST-OLIVE", "Olive Nubuck", "strap", "Olive nubuck, cream stitch, 20 mm.", "Corium Straps", 10, 2400, 8500, 5, 3, 6, {"hex": "#5a5f38", "stitch": "#e9d9b5"}),
    # Standard parts, picked automatically
    ("CR-SAPH", "Domed Sapphire Crystal", "crystal", "Anti-reflective domed sapphire.", "Sapphire Works", 14, 1800, 0, 12, 5, 12, {}),
    ("CW-STEEL", "Signed Crown, Steel", "crown", "Screw-down crown, engraved logo.", "Hengli Cases", 14, 1200, 0, 10, 4, 10, {}),
    ("CB-ENGR", "Engravable Screw Caseback", "caseback", "Solid caseback, laser or hand engraving.", "Hengli Cases", 18, 2200, 0, 9, 4, 10, {}),
    ("HW-GASKET", "Gasket & Spring Bar Kit", "hardware", "Case gasket set and 20 mm spring bars.", "Hengli Cases", 7, 400, 0, 25, 10, 30, {}),

    # More strap types. visual.type drives the 3D model, visual.family drives the filter chips in the configurator.
    ("ST-RUB-BLK", "Black Textured Rubber", "strap", "Molded FKM rubber with a woven texture, 20 mm. Built for work and water.", "Corium Straps", 14, 2800, 9500, 8, 3, 6, {"type": "rubber", "family": "rubber", "hex": "#151517"}),
    ("ST-RUB-NVY", "Navy Rubber", "strap", "Molded FKM rubber with a woven texture, 20 mm, in deep navy.", "Corium Straps", 14, 2800, 9500, 6, 3, 6, {"type": "rubber", "family": "rubber", "hex": "#1b2a4e"}),
    ("ST-RUB-OLV", "Olive Drab Rubber", "strap", "Molded FKM rubber with a woven texture, 20 mm, in field olive.", "Corium Straps", 14, 2800, 9500, 4, 3, 6, {"type": "rubber", "family": "rubber", "hex": "#4d5236"}),
    ("ST-NATO-OLV", "Olive NATO Nylon", "strap", "Heavy ballistic nylon, one-piece pass-through, steel hardware, 20 mm.", "Fieldline Textiles", 10, 1100, 4500, 10, 4, 8, {"type": "nato", "family": "fabric", "hex": "#4d5236", "hex2": "#c9b98a"}),
    ("ST-NATO-NVY", "Navy and Grey NATO", "strap", "Heavy ballistic nylon with a grey centre stripe, steel hardware, 20 mm.", "Fieldline Textiles", 10, 1100, 4500, 7, 4, 8, {"type": "nato", "family": "fabric", "hex": "#1d2b4d", "hex2": "#9aa0a8"}),
    ("ST-CNV-KHK", "Khaki Canvas", "strap", "Waxed cotton canvas with a leather lining and hand stitching, 20 mm.", "Fieldline Textiles", 10, 1700, 6500, 5, 3, 6, {"type": "canvas", "family": "fabric", "hex": "#a89a74", "stitch": "#e9dfc5"}),
    ("BR-OYS-STL", "Steel Oyster Bracelet", "strap", "316L steel three-link bracelet with a folding clasp, 20 mm tapering to 16 mm.", "Alpine Bracelets", 28, 12000, 32000, 5, 2, 4, {"type": "oyster", "family": "metal", "hex": "#d8dadd", "hex2": "#eceef0"}),
    ("BR-JUB-STL", "Steel Jubilee Bracelet", "strap", "316L steel five-link bracelet with a folding clasp, 20 mm tapering to 16 mm.", "Alpine Bracelets", 28, 13000, 34000, 4, 2, 4, {"type": "jubilee", "family": "metal", "hex": "#d8dadd", "hex2": "#eceef0"}),
    ("BR-JUB-2T", "Two-Tone Jubilee Bracelet", "strap", "Steel with gold PVD centre links, five-link, folding clasp, 20 mm tapering to 16 mm.", "Alpine Bracelets", 35, 24000, 52000, 2, 2, 3, {"type": "jubilee", "family": "metal", "hex": "#d8dadd", "hex2": "#d8b45a"}),
    ("BR-OYS-RG", "Rose Gold PVD Bracelet", "strap", "Steel three-link bracelet with rose gold PVD, folding clasp, 20 mm tapering to 16 mm.", "Alpine Bracelets", 35, 17000, 42000, 3, 2, 3, {"type": "oyster", "family": "metal", "hex": "#c9926f", "hex2": "#d9a283"}),
    ("BR-OYS-DLC", "Black DLC Bracelet", "strap", "Steel three-link bracelet with black DLC coating, folding clasp, 20 mm tapering to 16 mm.", "Alpine Bracelets", 35, 18000, 45000, 3, 2, 3, {"type": "oyster", "family": "metal", "hex": "#2b2c2f", "hex2": "#3a3b3f"}),
    ("ST-MESH-STL", "Milanese Steel Mesh", "strap", "Woven 316L steel mesh with an adjustable clasp, 20 mm.", "Alpine Bracelets", 21, 6500, 18000, 6, 3, 5, {"type": "mesh", "family": "metal", "hex": "#cfd2d6"}),
    # Optional gem setting (sample numbers; confirm stones, grades and prices with your supplier).
    ("GM-BZL-DIA", "Diamond Bezel Set", "bezelgems", "48 round brilliant diamonds, hand-set around the bezel.", "Gem House", 35, 72000, 165000, 3, 1, 2, {"stone": "diamond", "hex": "#ffffff", "count": 48}),
    ("GM-BZL-SAP", "Blue Sapphire Bezel Set", "bezelgems", "48 blue sapphires, hand-set around the bezel.", "Gem House", 35, 38000, 98000, 3, 1, 2, {"stone": "sapphire", "hex": "#1d3f9e", "count": 48}),
    ("GM-BZL-RUB", "Ruby Bezel Set", "bezelgems", "48 rubies, hand-set around the bezel.", "Gem House", 35, 40000, 105000, 2, 1, 2, {"stone": "ruby", "hex": "#b0102a", "count": 48}),
    ("GM-BZL-EMR", "Emerald Bezel Set", "bezelgems", "48 emeralds, hand-set around the bezel.", "Gem House", 35, 42000, 110000, 2, 1, 2, {"stone": "emerald", "hex": "#0c7a4a", "count": 48}),
    ("GM-DIAL-DIA", "Diamond Hour Markers", "dialgems", "11 round brilliant diamonds set in place of the hour markers.", "Gem House", 35, 31000, 79000, 3, 1, 2, {"stone": "diamond", "hex": "#ffffff", "count": 11}),
    ("GM-DIAL-SAP", "Sapphire Hour Markers", "dialgems", "11 blue sapphires set in place of the hour markers.", "Gem House", 35, 14000, 42000, 3, 1, 2, {"stone": "sapphire", "hex": "#1d3f9e", "count": 11}),
]


def connect():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def init():
    DB_PATH.parent.mkdir(exist_ok=True)
    with connect() as c:
        c.executescript(SCHEMA)
        c.executescript(SCHEMA_V2)
        have = {r[1] for r in c.execute("PRAGMA table_info(orders)")}
        for col, ddl in ORDER_COLUMNS.items():
            if col not in have:
                c.execute(f"ALTER TABLE orders ADD COLUMN {col} {ddl}")
        known = {r[0] for r in c.execute("SELECT sku FROM parts")}
        if True:
            for s in SEED:
                if s[0] in known:
                    continue
                cur = c.execute(
                    """INSERT INTO parts (sku,name,category,description,supplier,lead_days,
                       unit_cost_cents,price_cents,stock,reorder_level,reorder_qty,visual)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (*s[:11], json.dumps(s[11])),
                )
                c.execute(
                    "INSERT INTO stock_movements (part_id,delta,reason) VALUES (?,?,?)",
                    (cur.lastrowid, s[8], "Opening stock (sample data)"),
                )

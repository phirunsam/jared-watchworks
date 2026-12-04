# Copyright (c) 2026 Phirun Sam. All rights reserved.
"""Quotes, mock payment, checkout, work orders, shipments and the order log."""
import re
import secrets
from datetime import datetime

import db
from common import (ApiError, LABOR_CENTS, ENGRAVING_CENTS, SHIPPING_CENTS, MANUAL_STATUSES,
                    clean_engraving, text, log_event)

# ---------------------------------------------------------------- quote

CATEGORY_LABELS = {"bezelgems": "Bezel gems", "dialgems": "Dial gems"}

def build_quote(conn, sel, raw_engraving):
    """Validate a selection against live stock and price it. Returns (items, engraving, lines, total)."""
    if not isinstance(sel, dict):
        raise ApiError("Please choose your parts.")
    engraving = clean_engraving(raw_engraving)
    items = []
    for cat in db.CHOICE_CATEGORIES:
        try:
            pid = int(sel.get(cat))
        except (TypeError, ValueError):
            raise ApiError(f"Please choose a {cat}.")
        r = conn.execute("SELECT * FROM parts WHERE id=? AND category=? AND active=1", (pid, cat)).fetchone()
        if not r:
            raise ApiError(f"Invalid {cat} selection.")
        if r["stock"] < 1:
            raise ApiError(f"Sorry, {r['name']} is currently out of stock.", 409)
        items.append(r)
    for cat in db.OPTIONAL_CATEGORIES:   # gem setting is optional: skip when blank
        raw = sel.get(cat)
        if raw in (None, "", 0, False):
            continue
        try:
            pid = int(raw)
        except (TypeError, ValueError):
            raise ApiError(f"Invalid {cat} selection.")
        r = conn.execute("SELECT * FROM parts WHERE id=? AND category=? AND active=1", (pid, cat)).fetchone()
        if not r:
            raise ApiError(f"Invalid {cat} selection.")
        if r["stock"] < 1:
            raise ApiError(f"Sorry, {r['name']} is currently out of stock.", 409)
        items.append(r)
    lines = [{"label": f"{CATEGORY_LABELS.get(r['category'], r['category'].capitalize())}: {r['name']}", "cents": r["price_cents"]} for r in items]
    for cat in db.AUTO_CATEGORIES:  # standard parts the workshop picks itself
        r = conn.execute("SELECT * FROM parts WHERE category=? AND active=1 AND stock>=1 ORDER BY stock DESC LIMIT 1",
                         (cat,)).fetchone()
        if not r:
            raise ApiError("We are restocking some components. Please try again shortly.", 409)
        items.append(r)
    lines.append({"label": "Hand assembly & regulation", "cents": LABOR_CENTS})
    if engraving:
        lines.append({"label": "Caseback engraving", "cents": ENGRAVING_CENTS})
    lines.append({"label": "Insured shipping", "cents": SHIPPING_CENTS})
    return items, engraving, lines, sum(l["cents"] for l in lines)


# ---------------------------------------------------------------- mock payment

# Test mode only. Real card numbers are rejected so nobody types one into a mock.
TEST_CARDS = {"4242424242424242": ("Visa", True), "5555555555554444": ("Mastercard", True),
              "4000000000000002": ("Visa", False)}


def read_card(card):
    if not isinstance(card, dict):
        raise ApiError("Please enter your payment details.")
    number = re.sub(r"[ -]", "", str(card.get("number") or ""))
    if number not in TEST_CARDS:
        raise ApiError("Payments are in test mode. Use test card 4242 4242 4242 4242.")
    m = re.fullmatch(r"(\d{1,2})\s*/\s*(\d{2})", str(card.get("expiry") or "").strip())
    if not m or not 1 <= int(m.group(1)) <= 12:
        raise ApiError("Enter the expiry date as MM/YY.")
    now = datetime.utcnow()
    if (2000 + int(m.group(2)), int(m.group(1))) < (now.year, now.month):
        raise ApiError("That card has expired.")
    if not re.fullmatch(r"\d{3,4}", str(card.get("cvc") or "")):
        raise ApiError("Enter the 3 or 4 digit security code.")
    brand, approved = TEST_CARDS[number]
    return brand, number[-4:], approved   # the full number is never stored or logged


def clean_address(a):
    if not isinstance(a, dict):
        raise ApiError("Please enter a shipping address.")
    return {
        "ship_name": text(a, "name", 100, "the recipient name"),
        "ship_line1": text(a, "line1", 120, "the address"),
        "ship_line2": text(a, "line2", 120, "address line 2", required=False),
        "ship_city": text(a, "city", 80, "the city"),
        "ship_region": text(a, "region", 80, "the state or region"),
        "ship_postal": text(a, "postal", 20, "the postal code"),
        "ship_country": text(a, "country", 60, "the country"),
        "ship_phone": text(a, "phone", 30, "a phone number", required=False),
    }


STEPS = ["Pick and verify parts from stock", "Case cleaned and prepared", "Gems set and checked under magnification", "Movement fitted and secured",
         "Dial and hands installed", "Crystal and crown fitted", "Caseback engraved",
         "Timing test and regulation (target within 10 s/day)", "Water resistance check",
         "Strap fitted", "Final quality check and photos", "Packed for shipping"]


def checkout(conn, customer, data):
    ship = clean_address(data.get("shipping"))
    brand, last4, approved = read_card(data.get("card"))
    conn.execute("BEGIN IMMEDIATE")  # serialise stock checks and deductions
    items, engraving, lines, total = build_quote(conn, data.get("parts"), data.get("engraving"))
    if not approved:
        raise ApiError("Your card was declined (test card). Try 4242 4242 4242 4242.", 402)
    ref = "pay_test_" + secrets.token_hex(6)
    cols = ["customer_name", "email", "engraving", "total_cents", "status", "customer_id", "shipping_cents",
            "payment_status", "payment_ref", "card_brand", "card_last4", "paid_at", *ship.keys()]
    vals = [customer["name"], customer["email"], engraving, total, "received", customer["id"], SHIPPING_CENTS,
            "paid", ref, brand, last4, datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S"), *ship.values()]
    cur = conn.execute(f"INSERT INTO orders ({','.join(cols)}) VALUES ({','.join('?' * len(cols))})", vals)
    oid = cur.lastrowid
    for r in items:
        conn.execute("INSERT INTO order_items VALUES (?,?,1,?)", (oid, r["id"], r["price_cents"]))
        conn.execute("UPDATE parts SET stock=stock-1 WHERE id=?", (r["id"],))
        conn.execute("INSERT INTO stock_movements (part_id,delta,reason) VALUES (?,?,?)", (r["id"], -1, f"Order #{oid}"))
    for pos, label in enumerate(STEPS, 1):
        if label == "Caseback engraved" and not engraving:
            continue
        if label.startswith("Gems set") and not any(r["category"] in db.OPTIONAL_CATEGORIES for r in items):
            continue
        conn.execute("INSERT INTO order_steps (order_id, position, label) VALUES (?,?,?)", (oid, pos, label))
    log_event(conn, oid, "status", "Order placed. Thank you!", "public", "customer")
    log_event(conn, oid, "payment", f"Payment of ${total / 100:,.2f} received ({brand} ending {last4}, test mode)",
              "public", "system")
    log_event(conn, oid, "status", f"Work order created. Parts reserved from stock ({len(items)} items).")
    conn.commit()
    return {"order_id": oid, "total_cents": total}


# ---------------------------------------------------------------- status, steps, notes

STATUS_MESSAGES = {
    "in_workshop": "Your watch is on the workbench.",
    "finishing": "Final inspection and timing tests.",
    "cancelled": "Order cancelled and payment refunded (test mode).",
}


def _set_status(conn, oid, status, actor):
    conn.execute("UPDATE orders SET status=? WHERE id=?", (status, oid))
    public = status in STATUS_MESSAGES
    msg = STATUS_MESSAGES.get(status, f"Status changed to {status.replace('_', ' ')}")
    log_event(conn, oid, "status", msg, "public" if public else "internal", actor)


def set_order_status(conn, oid, status):
    if status not in MANUAL_STATUSES:
        raise ApiError("Shipped and delivered are set from the shipping panel.")
    conn.execute("BEGIN IMMEDIATE")
    o = conn.execute("SELECT status FROM orders WHERE id=?", (oid,)).fetchone()
    if not o:
        raise ApiError("Order not found.", 404)
    if o["status"] == status:
        conn.rollback()
        return
    if o["status"] == "cancelled":
        raise ApiError("Cancelled orders cannot be reopened.", 409)
    if o["status"] in ("shipped", "delivered"):
        raise ApiError("This order has already shipped.", 409)
    if status == "cancelled":
        if conn.execute("SELECT 1 FROM shipments WHERE order_id=?", (oid,)).fetchone():
            raise ApiError("A shipping label exists for this order, so it cannot be cancelled.", 409)
        for it in conn.execute("SELECT part_id, qty FROM order_items WHERE order_id=?", (oid,)).fetchall():
            conn.execute("UPDATE parts SET stock=stock+? WHERE id=?", (it["qty"], it["part_id"]))
            conn.execute("INSERT INTO stock_movements (part_id,delta,reason) VALUES (?,?,?)",
                         (it["part_id"], it["qty"], f"Order #{oid} cancelled"))
        conn.execute("UPDATE orders SET payment_status='refunded' WHERE id=? AND payment_status='paid'", (oid,))
        log_event(conn, oid, "payment", "Payment refunded (test mode)", "public", "admin")
    _set_status(conn, oid, status, "admin")
    conn.commit()


def toggle_step(conn, oid, position, done):
    conn.execute("BEGIN IMMEDIATE")
    o = conn.execute("SELECT status FROM orders WHERE id=?", (oid,)).fetchone()
    s = conn.execute("SELECT label FROM order_steps WHERE order_id=? AND position=?", (oid, position)).fetchone()
    if not o or not s:
        raise ApiError("Step not found.", 404)
    if o["status"] in ("cancelled", "shipped", "delivered"):
        raise ApiError("This order is closed.", 409)
    conn.execute("UPDATE order_steps SET done_at = CASE WHEN ? THEN datetime('now') END WHERE order_id=? AND position=?",
                 (1 if done else 0, oid, position))
    log_event(conn, oid, "step", f"{'Completed' if done else 'Reopened'}: {s['label']}", "internal", "admin")
    left, total = conn.execute("SELECT SUM(done_at IS NULL), COUNT(*) FROM order_steps WHERE order_id=?", (oid,)).fetchone()
    if o["status"] == "received" and total - left > 0:
        _set_status(conn, oid, "in_workshop", "system")
    elif left == 0 and o["status"] in ("received", "in_workshop"):
        _set_status(conn, oid, "finishing", "system")
    conn.commit()


def add_note(conn, oid, note, visible):
    note = text({"n": note}, "n", 500, "a note")
    conn.execute("BEGIN IMMEDIATE")
    if not conn.execute("SELECT 1 FROM orders WHERE id=?", (oid,)).fetchone():
        raise ApiError("Order not found.", 404)
    log_event(conn, oid, "note", note, "public" if visible else "internal", "admin")
    conn.commit()


def log_print(conn, oid, doc):
    names = {"workorder": "Work order printed", "label": "Shipping label printed"}
    if doc not in names:
        raise ApiError("Unknown document.")
    conn.execute("BEGIN IMMEDIATE")
    if not conn.execute("SELECT 1 FROM orders WHERE id=?", (oid,)).fetchone():
        raise ApiError("Order not found.", 404)
    log_event(conn, oid, "print", names[doc], "internal", "admin")
    conn.commit()


# ---------------------------------------------------------------- shipping (simulated carrier)

CARRIERS = {"Mock Express": ["Overnight", "2-Day"], "Mock Post": ["Ground", "Registered"]}
TRACK_FLOW = [
    ("in_transit", "Picked up and in transit (simulated)"),
    ("out_for_delivery", "Out for delivery (simulated)"),
    ("delivered", "Delivered, signed for by recipient (simulated)"),
]


def create_shipment(conn, oid, data):
    carrier, service = str(data.get("carrier")), str(data.get("service"))
    if service not in CARRIERS.get(carrier, []):
        raise ApiError("Choose a carrier and service.")
    try:
        weight = int(data.get("weight_g") or 600)
    except (TypeError, ValueError):
        raise ApiError("Weight must be a number of grams.")
    if not 50 <= weight <= 5000:
        raise ApiError("Weight must be between 50 and 5000 grams.")
    conn.execute("BEGIN IMMEDIATE")
    o = conn.execute("SELECT status, payment_status, ship_line1 FROM orders WHERE id=?", (oid,)).fetchone()
    if not o:
        raise ApiError("Order not found.", 404)
    if o["payment_status"] != "paid" or o["status"] in ("cancelled", "shipped", "delivered") or not o["ship_line1"]:
        raise ApiError("Only paid, open orders with an address can be shipped.", 409)
    if conn.execute("SELECT 1 FROM shipments WHERE order_id=?", (oid,)).fetchone():
        raise ApiError("A shipment already exists for this order.", 409)
    tracking = "MX" + "".join(str(secrets.randbelow(10)) for _ in range(12))
    conn.execute("INSERT INTO shipments (order_id, carrier, service, tracking_number, weight_g) VALUES (?,?,?,?,?)",
                 (oid, carrier, service, tracking, weight))
    log_event(conn, oid, "shipping", f"Label created: {carrier} {service}, tracking {tracking}", "public", "admin")
    conn.commit()
    return tracking


def advance_shipment(conn, oid):
    conn.execute("BEGIN IMMEDIATE")
    sh = conn.execute("SELECT state FROM shipments WHERE order_id=?", (oid,)).fetchone()
    if not sh:
        raise ApiError("No shipment for this order.", 404)
    states = ["label_created"] + [s for s, _ in TRACK_FLOW]
    i = states.index(sh["state"])
    if i == len(states) - 1:
        raise ApiError("This shipment is already delivered.", 409)
    new, msg = TRACK_FLOW[i]
    conn.execute("UPDATE shipments SET state=? WHERE order_id=?", (new, oid))
    if new == "in_transit":
        conn.execute("UPDATE shipments SET shipped_at=datetime('now') WHERE order_id=?", (oid,))
        conn.execute("UPDATE orders SET status='shipped' WHERE id=?", (oid,))
        log_event(conn, oid, "status", "Your watch has shipped.", "public", "admin")
    if new == "delivered":
        conn.execute("UPDATE shipments SET delivered_at=datetime('now') WHERE order_id=?", (oid,))
        conn.execute("UPDATE orders SET status='delivered' WHERE id=?", (oid,))
    log_event(conn, oid, "tracking", msg, "public", "admin")
    conn.commit()


# ---------------------------------------------------------------- read models

ADDRESS_KEYS = ["ship_name", "ship_line1", "ship_line2", "ship_city", "ship_region", "ship_postal", "ship_country", "ship_phone"]


def _order_dict(conn, o, admin):
    d = {k: o[k] for k in ("id", "status", "engraving", "total_cents", "shipping_cents", "payment_status",
                           "card_brand", "card_last4", "paid_at", "created_at", *ADDRESS_KEYS)}
    if admin:
        d.update(customer_name=o["customer_name"], email=o["email"], payment_ref=o["payment_ref"])
        d["items"] = [dict(r) for r in conn.execute(
            "SELECT p.sku, p.name, p.category, p.supplier, oi.unit_price_cents FROM order_items oi "
            "JOIN parts p ON p.id=oi.part_id WHERE oi.order_id=? ORDER BY oi.rowid", (o["id"],))]
    else:
        d["items"] = [dict(r) for r in conn.execute(
            "SELECT p.name, p.category FROM order_items oi JOIN parts p ON p.id=oi.part_id "
            "WHERE oi.order_id=? ORDER BY oi.rowid", (o["id"],))]
    sh = conn.execute("SELECT * FROM shipments WHERE order_id=?", (o["id"],)).fetchone()
    d["shipment"] = dict(sh) if sh else None
    vis = "" if admin else "AND visibility='public'"
    d["events"] = [dict(r) for r in conn.execute(
        f"SELECT kind, message, visibility, actor, created_at FROM order_events WHERE order_id=? {vis} ORDER BY id DESC",
        (o["id"],))]
    return d


def customer_orders(conn, customer_id):
    rows = conn.execute("SELECT * FROM orders WHERE customer_id=? ORDER BY id DESC", (customer_id,)).fetchall()
    return [_order_dict(conn, o, admin=False) for o in rows]


def admin_order(conn, oid):
    o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
    if not o:
        raise ApiError("Order not found.", 404)
    d = _order_dict(conn, o, admin=True)
    d["steps"] = [dict(r) for r in conn.execute(
        "SELECT position, label, done_at FROM order_steps WHERE order_id=? ORDER BY position", (oid,))]
    d["customer_id"] = o["customer_id"]
    return d


def admin_order_list(conn):
    rows = conn.execute("""
        SELECT o.id, o.customer_name, o.email, o.engraving, o.total_cents, o.status, o.payment_status, o.created_at,
               o.ship_city, o.ship_region,
               (SELECT COUNT(*) FROM order_steps s WHERE s.order_id=o.id AND s.done_at IS NOT NULL) AS steps_done,
               (SELECT COUNT(*) FROM order_steps s WHERE s.order_id=o.id) AS steps_total,
               sh.carrier, sh.service, sh.tracking_number, sh.state AS ship_state
        FROM orders o LEFT JOIN shipments sh ON sh.order_id=o.id ORDER BY o.id DESC LIMIT 200""").fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["items"] = [dict(i) for i in conn.execute(
            "SELECT p.name, p.category FROM order_items oi JOIN parts p ON p.id=oi.part_id WHERE oi.order_id=?", (r["id"],))]
        out.append(d)
    return out


def recent_events(conn, limit=150):
    return [dict(r) for r in conn.execute(
        "SELECT e.id, e.order_id, e.kind, e.message, e.visibility, e.actor, e.created_at, o.customer_name "
        "FROM order_events e JOIN orders o ON o.id=e.order_id ORDER BY e.id DESC LIMIT ?", (limit,))]

#!/usr/bin/env python3
# Copyright (c) 2026 Phirun Sam. All rights reserved.
"""Atelier watch site: static pages, public order API, password-protected admin API.

Run:  python3 server.py        (ADMIN_PASSWORD=... PORT=8000 optional)
Standard library only.
"""
import base64
import hmac
import json
import mimetypes
import os
import re
import secrets
import sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs

import accounts
import address
import db
import orders
from common import (SHIP_FROM, ApiError, SHIPPING_CENTS, LABOR_CENTS, ENGRAVING_CENTS, ENGRAVING_LINES, ENGRAVING_MAX,
                    STATUSES, MANUAL_STATUSES, text)

ROOT = Path(__file__).parent.resolve()
STATIC = ROOT / "static"
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8000"))
ADMIN_USER = "admin"
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD") or secrets.token_urlsafe(9)

MAX_BODY = 16 * 1024
SESSION_COOKIE = "jw_session"


def part_public(r):
    return {
        "id": r["id"], "name": r["name"], "category": r["category"],
        "description": r["description"], "price_cents": r["price_cents"],
        "in_stock": r["stock"] > 0, "visual": json.loads(r["visual"]),
    }


def part_admin(r):
    d = dict(r)
    d["visual"] = json.loads(d["visual"])
    d["status"] = "out" if d["stock"] == 0 else "low" if d["stock"] <= d["reorder_level"] else "ok"
    return d


def adjust_stock(conn, data):
    try:
        pid, delta = int(data.get("part_id")), int(data.get("delta"))
    except (TypeError, ValueError):
        raise ApiError("part_id and delta must be integers.")
    if delta == 0 or abs(delta) > 100000:
        raise ApiError("delta must be a non-zero integer.")
    reason = str(data.get("reason") or "Manual adjustment").strip()[:200]
    conn.execute("BEGIN IMMEDIATE")
    r = conn.execute("SELECT stock FROM parts WHERE id=?", (pid,)).fetchone()
    if not r:
        raise ApiError("Part not found.", 404)
    if r["stock"] + delta < 0:
        raise ApiError("Stock cannot go below zero.", 409)
    conn.execute("UPDATE parts SET stock=stock+? WHERE id=?", (delta, pid))
    conn.execute("INSERT INTO stock_movements (part_id,delta,reason) VALUES (?,?,?)", (pid, delta, reason))
    conn.commit()
    return r["stock"] + delta


def set_stock(conn, data):
    """Stocktake: set the counted quantity and log the difference."""
    try:
        pid, count = int(data.get("part_id")), int(data.get("count"))
    except (TypeError, ValueError):
        raise ApiError("part_id and count must be whole numbers.")
    if not 0 <= count <= 1_000_000:
        raise ApiError("Count must be between 0 and 1,000,000.")
    reason = str(data.get("reason") or "Stock count").strip()[:150]
    conn.execute("BEGIN IMMEDIATE")
    r = conn.execute("SELECT stock FROM parts WHERE id=?", (pid,)).fetchone()
    if not r:
        raise ApiError("Part not found.", 404)
    delta = count - r["stock"]
    if delta == 0:
        conn.rollback()
        return 0
    conn.execute("UPDATE parts SET stock=? WHERE id=?", (count, pid))
    conn.execute("INSERT INTO stock_movements (part_id,delta,reason) VALUES (?,?,?)", (pid, delta, f"{reason}: {r['stock']} to {count}"))
    conn.commit()
    return delta


def add_part(conn, d):
    def s(k, n=200):
        v = str(d.get(k, "")).strip()[:n]
        return v

    def i(k, lo=0):
        try:
            v = int(d.get(k))
        except (TypeError, ValueError):
            raise ApiError(f"{k} must be a number.")
        if v < lo:
            raise ApiError(f"{k} must be at least {lo}.")
        return v

    cat = s("category")
    if cat not in db.CHOICE_CATEGORIES + db.OPTIONAL_CATEGORIES + db.AUTO_CATEGORIES:
        raise ApiError("Unknown category.")
    if not s("sku") or not s("name"):
        raise ApiError("SKU and name are required.")
    stock = i("stock")
    try:
        cur = conn.execute(
            """INSERT INTO parts (sku,name,category,description,supplier,lead_days,unit_cost_cents,
               price_cents,stock,reorder_level,reorder_qty) VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
            (s("sku", 40), s("name", 100), cat, s("description", 500), s("supplier", 100), i("lead_days"),
             i("unit_cost_cents"), i("price_cents"), stock, i("reorder_level"), i("reorder_qty", 1)),
        )
    except sqlite3.IntegrityError:
        raise ApiError("That SKU already exists.", 409)
    if stock:
        conn.execute("INSERT INTO stock_movements (part_id,delta,reason) VALUES (?,?,?)",
                     (cur.lastrowid, stock, "Opening stock"))
    conn.commit()


class Handler(BaseHTTPRequestHandler):
    server_version = "Atelier/1.0"

    # ---- helpers
    cookie_to_set = None  # (token, max_age) set by login/register/logout

    def send_json(self, obj, status=200):
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if self.cookie_to_set:
            token, max_age = self.cookie_to_set
            secure = "; Secure" if os.environ.get("SECURE_COOKIES") else ""
            self.send_header("Set-Cookie", f"{SESSION_COOKIE}={token}; HttpOnly; SameSite=Lax; Path=/; Max-Age={max_age}{secure}")
        self.end_headers()
        self.wfile.write(body)

    def authorised(self):
        h = self.headers.get("Authorization", "")
        if h.startswith("Basic "):
            try:
                user, _, pw = base64.b64decode(h[6:]).decode().partition(":")
            except Exception:
                return False
            return hmac.compare_digest(user, ADMIN_USER) & hmac.compare_digest(pw, ADMIN_PASSWORD)
        return False

    def challenge(self):
        self.send_response(401)
        self.send_header("WWW-Authenticate", 'Basic realm="Atelier admin"')
        self.send_header("Content-Length", "0")
        self.end_headers()

    def session_token(self):
        for part in self.headers.get("Cookie", "").split(";"):
            k, _, val = part.strip().partition("=")
            if k == SESSION_COOKIE:
                return val
        return None

    def check_origin(self):
        """Reject cross-site browser POSTs (defence in depth on top of SameSite cookies)."""
        origin = self.headers.get("Origin")
        if origin and urlparse(origin).netloc != self.headers.get("Host"):
            raise ApiError("Cross-site request blocked.", 403)

    def read_json(self):
        self.check_origin()
        if not self.headers.get("Content-Type", "").startswith("application/json"):
            raise ApiError("Content-Type must be application/json.", 415)
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_BODY:
            raise ApiError("Request too large.", 413)
        try:
            data = json.loads(self.rfile.read(n) or b"{}")
        except json.JSONDecodeError:
            raise ApiError("Invalid JSON.")
        if not isinstance(data, dict):
            raise ApiError("Expected a JSON object.")
        return data

    def serve_static(self, rel):
        target = (STATIC / rel).resolve()
        if STATIC not in target.parents or not target.is_file():
            self.send_error(404)
            return
        body = target.read_bytes()
        ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        if target.suffix == ".js":
            ctype = "text/javascript"
        self.send_response(200)
        self.send_header("Content-Type", ctype + ("; charset=utf-8" if ctype.startswith("text") else ""))
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    # ---- routing
    PAGES = {"/": "index.html", "/build": "build.html", "/checkout": "checkout.html", "/gallery": "gallery.html", "/about": "about.html", "/account": "account.html",
             "/admin": "admin.html", "/admin/workorder": "workorder.html", "/admin/scan": "scan.html", "/admin/labels": "labels.html", "/admin/label": "label.html"}

    def do_GET(self):
        url = urlparse(self.path)
        path = url.path
        if path.startswith("/api/"):
            return self.api("GET", path, parse_qs(url.query))
        if path == "/admin" or path.startswith("/admin/"):
            if not self.authorised():
                return self.challenge()
        if path in self.PAGES:
            return self.serve_static(self.PAGES[path])
        if path.startswith("/static/"):
            return self.serve_static(path[len("/static/"):])
        self.send_error(404)

    def do_POST(self):
        self.api("POST", urlparse(self.path).path, {})

    def api(self, method, path, query):
        self.cookie_to_set = None
        try:
            if path.startswith("/api/admin/") and not self.authorised():
                return self.challenge()
            conn = db.connect()
            conn.isolation_level = None  # explicit transactions
            try:
                self.send_json(self.dispatch(conn, method, path, query))
            except Exception:
                if conn.in_transaction:
                    conn.rollback()
                raise
            finally:
                conn.close()
        except ApiError as e:
            self.send_json({"error": str(e)}, e.status)
        except Exception as e:  # never leak internals to the client
            self.log_error("internal error: %r", e)
            self.send_json({"error": "Internal server error."}, 500)

    def require_customer(self, conn):
        c = accounts.customer_for_token(conn, self.session_token())
        if not c:
            raise ApiError("Please sign in to continue.", 401)
        return c

    @staticmethod
    def order_id(source):
        try:
            return int(source.get("id") if not isinstance(source.get("id"), list) else source["id"][0])
        except (TypeError, ValueError):
            raise ApiError("Invalid order id.")

    def dispatch(self, conn, method, path, query):
        if method == "GET":
            if path == "/api/parts":
                cats = db.CHOICE_CATEGORIES + db.OPTIONAL_CATEGORIES
                rows = conn.execute("SELECT * FROM parts WHERE active=1 AND category IN (%s) ORDER BY category, price_cents"
                                    % ",".join("?" * len(cats)), cats).fetchall()
                rows = [r for r in rows if r["category"] == "movement" or "hex" in json.loads(r["visual"])]
                return {"parts": [part_public(r) for r in rows], "labor_cents": LABOR_CENTS,
                        "engraving_cents": ENGRAVING_CENTS, "shipping_cents": SHIPPING_CENTS,
                        "engraving_lines": ENGRAVING_LINES, "engraving_max": ENGRAVING_MAX}
            if path == "/api/address/suggest":
                return address.suggest((query.get("q") or [""])[0], self.client_address[0])
            if path == "/api/account/me":
                c = accounts.customer_for_token(conn, self.session_token())
                return {"customer": accounts.public_customer(c) if c else None}
            if path == "/api/account/orders":
                return {"orders": orders.customer_orders(conn, self.require_customer(conn)["id"])}
            if path == "/api/admin/inventory":
                rows = [part_admin(r) for r in conn.execute("SELECT * FROM parts ORDER BY category, name")]
                stats = {
                    "skus": len(rows),
                    "low": sum(r["status"] == "low" for r in rows),
                    "out": sum(r["status"] == "out" for r in rows),
                    "value_cents": sum(r["stock"] * r["unit_cost_cents"] for r in rows),
                }
                return {"parts": rows, "stats": stats}
            if path == "/api/admin/part":
                sku = ((query.get("sku") or [""])[0]).strip()[:40]
                r = conn.execute("SELECT * FROM parts WHERE sku = ? COLLATE NOCASE", (sku,)).fetchone()
                if not r:
                    raise ApiError("No part matches that code.", 404)
                d = part_admin(r)
                d["recent"] = [dict(m) for m in conn.execute(
                    "SELECT delta, reason, created_at FROM stock_movements WHERE part_id=? ORDER BY id DESC LIMIT 5", (r["id"],))]
                return {"part": d}
            if path == "/api/admin/reorder":
                rows = conn.execute(
                    "SELECT * FROM parts WHERE active=1 AND stock <= reorder_level ORDER BY supplier, category, name"
                ).fetchall()
                out = []
                for r in rows:
                    d = part_admin(r)
                    # Order enough to get back above the reorder level, at least the standard lot size.
                    d["suggested_qty"] = max(r["reorder_qty"], r["reorder_level"] * 2 - r["stock"])
                    d["line_cost_cents"] = d["suggested_qty"] * r["unit_cost_cents"]
                    out.append(d)
                return {"items": out}
            if path == "/api/admin/orders":
                return {"orders": orders.admin_order_list(conn), "statuses": MANUAL_STATUSES}
            if path == "/api/admin/order":
                return {"order": orders.admin_order(conn, self.order_id(query)), "carriers": orders.CARRIERS,
                        "ship_from": SHIP_FROM}
            if path == "/api/admin/events":
                return {"events": orders.recent_events(conn)}
            if path == "/api/admin/movements":
                rows = conn.execute(
                    "SELECT m.id, m.delta, m.reason, m.created_at, p.name, p.sku FROM stock_movements m "
                    "JOIN parts p ON p.id=m.part_id ORDER BY m.id DESC LIMIT 60").fetchall()
                return {"movements": [dict(r) for r in rows]}
        elif method == "POST":
            data = self.read_json()
            if path == "/api/quote":
                _, engraving, lines, total = orders.build_quote(conn, data.get("parts"), data.get("engraving"))
                return {"lines": lines, "total_cents": total, "engraving": engraving}
            if path == "/api/checkout":
                return orders.checkout(conn, self.require_customer(conn), data)
            if path in ("/api/account/register", "/api/account/login"):
                if path.endswith("register"):
                    c = accounts.register(conn, data)
                else:
                    c = accounts.login(conn, data, self.client_address[0])
                self.cookie_to_set = (accounts.start_session(conn, c["id"]), accounts.SESSION_DAYS * 86400)
                return {"customer": accounts.public_customer(c)}
            if path == "/api/account/logout":
                accounts.end_session(conn, self.session_token())
                self.cookie_to_set = ("", 0)
                return {"ok": True}
            if path == "/api/admin/stock":
                return {"ok": True, "stock": adjust_stock(conn, data)}
            if path == "/api/admin/stock/set":
                return {"ok": True, "delta": set_stock(conn, data)}
            if path == "/api/admin/parts":
                add_part(conn, data)
                return {"ok": True}
            if path.startswith("/api/admin/"):
                oid = self.order_id(data)
                if path == "/api/admin/orders/status":
                    orders.set_order_status(conn, oid, str(data.get("status")))
                elif path == "/api/admin/steps":
                    try:
                        pos = int(data.get("position"))
                    except (TypeError, ValueError):
                        raise ApiError("Invalid step.")
                    orders.toggle_step(conn, oid, pos, bool(data.get("done")))
                elif path == "/api/admin/note":
                    orders.add_note(conn, oid, data.get("note"), bool(data.get("visible")))
                elif path == "/api/admin/printed":
                    orders.log_print(conn, oid, str(data.get("doc")))
                elif path == "/api/admin/shipment":
                    return {"tracking_number": orders.create_shipment(conn, oid, data)}
                elif path == "/api/admin/shipment/advance":
                    orders.advance_shipment(conn, oid)
                else:
                    raise ApiError("Not found.", 404)
                return {"ok": True}
        raise ApiError("Not found.", 404)

    def log_message(self, fmt, *args):
        first = args[0] if args and isinstance(args[0], str) else ""
        if "/static/" not in first:
            super().log_message(fmt, *args)


if __name__ == "__main__":
    db.init()
    print(f"\n  Atelier site:   http://{HOST}:{PORT}/")
    print(f"  Configurator:   http://{HOST}:{PORT}/build")
    print(f"  Admin:          http://{HOST}:{PORT}/admin   (user: {ADMIN_USER}  password: {ADMIN_PASSWORD})\n")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()

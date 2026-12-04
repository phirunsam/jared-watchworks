# Copyright (c) 2026 Phirun Sam. All rights reserved.
"""Shared constants, validation helpers and the order event log."""
import re

LABOR_CENTS = 35000       # assembly & regulation
ENGRAVING_CENTS = 4500
SHIPPING_CENTS = 2500     # flat insured shipping (mock)
ENGRAVING_LINES, ENGRAVING_MAX = 2, 24
ENGRAVING_OK = re.compile(r"^[A-Za-z0-9 .,'&\-/:#@!?()]*$")
EMAIL_OK = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
CONTROL = re.compile(r"[\x00-\x1f\x7f]")

# Statuses an admin may set by hand. "shipped" and "delivered" are set by the shipping flow.
STATUSES = ["received", "in_workshop", "finishing", "shipped", "delivered", "cancelled"]
MANUAL_STATUSES = ["received", "in_workshop", "finishing", "cancelled"]

# Placeholder return address printed on shipping labels.
SHIP_FROM = ["Jared Watchworks", "123 Workshop Lane", "Spanish Fork, UT 84660", "United States"]


class ApiError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def clean_engraving(raw):
    lines = [l.strip() for l in str(raw or "").split("\n")]
    lines = [l for l in lines if l]
    if len(lines) > ENGRAVING_LINES:
        raise ApiError(f"Engraving is limited to {ENGRAVING_LINES} lines.")
    for l in lines:
        if len(l) > ENGRAVING_MAX:
            raise ApiError(f"Each engraving line is limited to {ENGRAVING_MAX} characters.")
        if not ENGRAVING_OK.match(l):
            raise ApiError("Engraving contains unsupported characters.")
    return "\n".join(lines)


def text(data, key, maxlen, label, required=True):
    """Read a short single-line string field from a JSON object."""
    v = data.get(key)
    v = "" if v is None else str(v).strip()
    if required and not v:
        raise ApiError(f"Please enter {label}.")
    if len(v) > maxlen:
        raise ApiError(f"{label[0].upper() + label[1:]} is too long (max {maxlen} characters).")
    if CONTROL.search(v):
        raise ApiError(f"{label[0].upper() + label[1:]} contains invalid characters.")
    return v


def log_event(conn, order_id, kind, message, visibility="internal", actor="system"):
    """Append to an order's history. visibility: 'public' (customer sees it) or 'internal'."""
    conn.execute(
        "INSERT INTO order_events (order_id, kind, message, visibility, actor) VALUES (?,?,?,?,?)",
        (order_id, kind, message, visibility, actor),
    )

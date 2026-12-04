# Copyright (c) 2026 Phirun Sam. All rights reserved.
"""Customer accounts: registration, login throttling, sessions. Passwords use salted PBKDF2."""
import hashlib
import hmac
import secrets
import time

from common import ApiError, EMAIL_OK, text

ITERATIONS = 310_000
SESSION_DAYS = 14
MAX_FAILS, WINDOW_S = 5, 15 * 60
_fails = {}  # (email, ip) -> [timestamps]; in-memory is fine for a single-process mock


def hash_password(password, salt=None, iterations=ITERATIONS):
    salt = salt or secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iterations)
    return f"pbkdf2${iterations}${salt.hex()}${dk.hex()}"


def verify_password(password, stored):
    try:
        _, it, salt, digest = stored.split("$")
        candidate = hash_password(password, bytes.fromhex(salt), int(it)).split("$")[3]
    except ValueError:
        return False
    return hmac.compare_digest(candidate, digest)


_DUMMY = hash_password("not-a-real-password")  # equalises timing for unknown emails


def _clean_credentials(data):
    email = text(data, "email", 200, "your email").lower()
    if not EMAIL_OK.match(email):
        raise ApiError("Please enter a valid email address.")
    password = str(data.get("password") or "")
    if len(password) > 200:
        raise ApiError("Password is too long.")
    return email, password


def public_customer(row):
    return {"id": row["id"], "name": row["name"], "email": row["email"]}


def register(conn, data):
    name = text(data, "name", 100, "your name")
    email, password = _clean_credentials(data)
    if len(password) < 8:
        raise ApiError("Password must be at least 8 characters.")
    try:
        cur = conn.execute("INSERT INTO customers (email, name, password_hash) VALUES (?,?,?)",
                           (email, name, hash_password(password)))
    except Exception as e:  # sqlite3.IntegrityError on duplicate email
        if "UNIQUE" in str(e):
            raise ApiError("An account with that email already exists. Try signing in.", 409)
        raise
    conn.commit()
    return conn.execute("SELECT * FROM customers WHERE id=?", (cur.lastrowid,)).fetchone()


def login(conn, data, ip):
    email, password = _clean_credentials(data)
    now, key = time.time(), (email, ip)
    recent = [t for t in _fails.get(key, []) if now - t < WINDOW_S]
    if len(recent) >= MAX_FAILS:
        raise ApiError("Too many failed attempts. Please wait 15 minutes and try again.", 429)
    row = conn.execute("SELECT * FROM customers WHERE email=?", (email,)).fetchone()
    ok = verify_password(password, row["password_hash"] if row else _DUMMY)
    if not (row and ok):
        _fails[key] = recent + [now]
        raise ApiError("Incorrect email or password.", 401)
    _fails.pop(key, None)
    return row


def _digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(conn, customer_id):
    token = secrets.token_urlsafe(32)
    conn.execute("DELETE FROM sessions WHERE expires_at < datetime('now')")
    conn.execute("INSERT INTO sessions (token_hash, customer_id, expires_at) VALUES (?,?,datetime('now', ?))",
                 (_digest(token), customer_id, f"+{SESSION_DAYS} days"))
    conn.commit()
    return token


def customer_for_token(conn, token):
    if not token:
        return None
    return conn.execute(
        "SELECT c.* FROM sessions s JOIN customers c ON c.id = s.customer_id "
        "WHERE s.token_hash=? AND s.expires_at > datetime('now')", (_digest(token),)).fetchone()


def end_session(conn, token):
    if token:
        conn.execute("DELETE FROM sessions WHERE token_hash=?", (_digest(token),))
        conn.commit()

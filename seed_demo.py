# Copyright (c) 2026 Phirun Sam. All rights reserved.
#!/usr/bin/env python3
"""Create a demo customer with three sample orders (in workshop, shipped, delivered).

    python3 seed_demo.py

Safe to run more than once: it does nothing if the demo account already exists.
Sample orders use up real stock from the local database, like any other order.
"""
import accounts
import db
import orders

EMAIL, PASSWORD, NAME = "demo@example.com", "demo-pass-123", "Demo Customer"
ADDRESS = {"name": NAME, "line1": "42 Harbour Street", "line2": "Unit 3", "city": "Portland", "region": "OR",
           "postal": "97201", "country": "United States", "phone": "503-555-0142"}
CARD = {"number": "4242424242424242", "expiry": "12/34", "cvc": "123"}


def pick(conn, category, name):
    r = conn.execute("SELECT id FROM parts WHERE category=? AND name=?", (category, name)).fetchone()
    return r["id"]


def place(conn, customer, parts, engraving):
    sel = {cat: pick(conn, cat, name) for cat, name in parts.items()}
    return orders.checkout(conn, customer, {"parts": sel, "engraving": engraving, "shipping": ADDRESS, "card": CARD})["order_id"]


def main():
    db.init()
    conn = db.connect()
    conn.isolation_level = None  # explicit transactions, as the server does
    if conn.execute("SELECT 1 FROM customers WHERE email=?", (EMAIL,)).fetchone():
        print("Demo account already exists.")
    else:
        customer = accounts.register(conn, {"name": NAME, "email": EMAIL, "password": PASSWORD})

        # 1. In the workshop, a few steps done
        o1 = place(conn, customer, {"movement": "Sellita SW200-1 Elabore", "case": "Rose Gold PVD 40 mm", "dial": "Ivory Grand Feu",
                                    "hands": "Rose Gold Dauphine", "strap": "Cognac Calf Leather"}, "Anna\n14.06.2025")
        for pos in (1, 2, 3):
            orders.toggle_step(conn, o1, pos, True)

        # 2. Shipped, on its way
        o2 = place(conn, customer, {"movement": "Miyota 9015 Automatic", "case": "Black DLC 42 mm", "dial": "Anthracite Grey",
                                    "hands": "Silver Baton", "strap": "Navy Suede"}, "")
        for step in conn.execute("SELECT position FROM order_steps WHERE order_id=?", (o2,)).fetchall():
            orders.toggle_step(conn, o2, step["position"], True)
        orders.create_shipment(conn, o2, {"carrier": "Mock Express", "service": "2-Day", "weight_g": 650})
        orders.advance_shipment(conn, o2)
        orders.advance_shipment(conn, o2)

        # 3. Delivered
        o3 = place(conn, customer, {"movement": "Miyota 9015 Automatic", "case": "Polished Steel 40 mm", "dial": "Midnight Blue Sunburst",
                                    "hands": "Gold Dauphine", "strap": "Cognac Calf Leather"}, "For Dad\nTime well spent")
        for step in conn.execute("SELECT position FROM order_steps WHERE order_id=?", (o3,)).fetchall():
            orders.toggle_step(conn, o3, step["position"], True)
        orders.create_shipment(conn, o3, {"carrier": "Mock Post", "service": "Registered", "weight_g": 600})
        for _ in range(3):
            orders.advance_shipment(conn, o3)
        print(f"Created demo account with orders #{o1} (in workshop), #{o2} (shipped), #{o3} (delivered).")
    print(f"\nSign in at http://127.0.0.1:8765/account\n  email:    {EMAIL}\n  password: {PASSWORD}")


if __name__ == "__main__":
    main()

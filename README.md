# Jared Watchworks (mockup)

    python3 server.py            # no installs needed (Python 3.9+ stdlib)
    ADMIN_PASSWORD=secret PORT=8765 python3 server.py   # optional

| Page | What it is |
|---|---|
| `/` | Home page with a live 3D watch |
| `/about` | Our craft: the full story, spec sheet and quality promises |
| `/gallery` | Lookbook of photos with captions and a viewer |
| `/build` | Configurator: pick parts, engrave, take apart, 360° spin |
| `/checkout` | Shipping address and test-mode payment |
| `/account` | Customer sign-in, orders, status, tracking |
| `/admin` | Workshop (HTTP Basic: user `admin`, password printed at startup unless ADMIN_PASSWORD is set) |

Admin tabs: Inventory, To order, Customer orders (click an order for its work order, shipping panel and log),
Shipping queue, Order log, Stock activity, Add part. Printable pages: `/admin/workorder?id=N`, `/admin/label?id=N`.

## Mock parts
- **Payments** are test mode only. Accepted cards: `4242 4242 4242 4242` or `5555 5555 5555 4444` (any fut- **Payments** are test mode only. Accepted cards: `4242 4242 4242 4242` or `5555 5555 5555 4444` (any futhe brand and last 4 digits are stored.
- **Carrier** is simulated ("Mock Express", "Mock Post"). Tracking numbers and scan events are fake, and the label is marked not valid for postage.
- Data is in `data/atelier.db` (SQLite, sample parts seeded on first run). Delete it to reset.

## Before going live
Serve over HTTPS (set `SECURE_COOKIES=1`), replace the mock payment and carrier with real providers (e.g. Stripe, a shipping API),
set a strong `ADMIN_PASSWORD`, and add email notifications and password reset.

## Photos
Originals go in `static/images/`. Web-sized copies are in `static/images/web` (large) and `static/images/thumb` (grid).
Titles, captions and alt text are in `static/photos.js`. Current photos are stand-ins: several show other brands' watches,
so replace them with your own before launch. `AdobeStock_814628327_Preview.jpeg` is a watermarked preview and is not used.

## Copyright
(c) 2026 Phirun Sam. All rights reserved. See `LICENSE`. Third-party items (Three.js, stock photos) keep their own licences.

## Brand files
`static/images/logo.png` (light-on-dark), `logo-print.png` (for paper) and `favicon.png` were made from `luxury-high-end-watch-company.jpg`.
`presentation-box.jpg` (from `luxury-watch-packaging-box-3.jpg`) is used on the home page, lookbook and checkout.

## Photos (updated)
The site now uses the AI-generated Jared Watchworks photos (`Gemini_Generated_Image_*.jpeg`). Web-sized copies with clear names are in
`static/images/web` and `static/images/thumb`; captions and descriptions are in `static/photos.js`. The old stand-in photos are no longer used.

## 3D watch
`static/watch.js` builds the watch in code (Three.js). Reflections use a CC0 studio HDRI (`static/vendor/studio.hdr`, Poly Haven); if that file is missing it falls back to a built-in studio.

## Straps and gems
- Strap types: leather (calf, croc-grain, suede, nubuck), molded rubber, nylon NATO, canvas, steel link bracelets (oyster, jubilee, two-tone,
  rose gold, black DLC) and Milanese mesh. The 3D model for each is in `static/watch.js`; the part data (price, stock, supplier) is in `db.py`.
- Gems are optional parts in two categories, `bezelgems` and `dialgems`. Stone type and count live in each part's `visual` JSON.
- Existing databases get any new parts automatically the next time the server starts (matching on SKU).
- Gem and strap prices, costs, stock and suppliers are sample numbers. Replace them in the admin.

## Rendering quality
The 3D watch has two modes. **HD** (default) adds depth of field, a soft glow on bright highlights, film grain, a light vignette and finer surface detail.
**Standard** is a plain render for slower machines. Customers switch with the HD button in the configurator; the site also falls back to Standard on its own
if the frame rate is poor. Add `?quality=hd` or `?quality=std` to any page address to force one. The effects live in `static/watch.js` and `static/vendor/postprocessing`.

## Address look-up (checkout)
Typing in "Find your address" calls `/api/address/suggest`. Lookups run in this order:
1. **Our own OpenStreetMap index** (`data/addresses.db`), about 20 ms, nothing leaves your server.
2. **Photon**, a public OpenStreetMap search service, only if the local index is missing or has no match (so customers outside the downloaded
   states still get help). Set `ADDRESS_FALLBACK=off` to never contact an outside service.

Build or refresh the local index (standard library only, about a minute for a state):

    python3 build_addresses.py --download utah             # downloads the Geofabrik extract, then builds
    python3 build_addresses.py --download utah idaho nevada  # several states in one index
    python3 build_addresses.py                              # rebuild from extracts already in data/osm/

What the builder does: reads every address (house number, street, city, state, ZIP) from the OpenStreetMap extract, drops bad house numbers,
fills a missing city from other addresses in the same ZIP (and a missing ZIP from the same street), removes duplicates, and writes a
full-text search database. Searches treat "E" and "East", "St" and "Street" as the same, and accept half-typed words.
Utah: about 600,000 addresses and 40,000 streets in a 157 MB file. Re-run it every few months to pick up new addresses.

Limits: OpenStreetMap does not have every house number. If the typed number is missing the street is still suggested, marked
"couldn't confirm that house number". Each IP is limited to 40 searches a minute and results are cached for 10 minutes.
Data (c) OpenStreetMap contributors, Open Database Licence (ODbL). The checkout shows this credit.

## Part labels and scanning
- **Print labels:** `/admin/labels` (or the "Label" button on a part). Pick parts, label size (2.25 x 1.25 in roll, Avery 5160 sheet or 4 x 2 in) and copies.
  Each label has the part name, SKU, a **QR code** and a **Code 39 barcode** of the SKU.
- **Scan station:** `/admin/scan`. Point a handheld scanner at the box that is always focused: scanners type the code and press Enter.
  Modes: Look up, Receive stock (+), Use stock (-), Count (stocktake). Every change is logged in Stock activity as "Scan: received", "Scan: used" or "Stock count (scan)".
- **Which scanner reads what:** QR codes need a 2-D imager (or a phone camera). Classic red-line laser scanners read only 1-D barcodes, so they use the Code 39 barcode.
  The QR code holds a link to the scan station on the computer that printed the label. If you print from `127.0.0.1`, a phone cannot open it;
  print from the address your phone can reach (for example `http://192.168.1.20:8765`), or set up the real domain first.
- **Work order barcodes** (`WO000012`) are recognised too and open the work order.

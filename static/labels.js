// Copyright (c) 2026 Phirun Sam. All rights reserved.
import { code39 } from '/static/code39.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const NS = 'http://www.w3.org/2000/svg';
const PAGES = { roll: '@page { size: 2.25in 1.25in; margin: 0 }', large: '@page { size: 4in 2in; margin: 0 }', sheet: '@page { size: letter; margin: .5in .1875in }' };

/** What a QR code holds: a link that opens the scan station on this very machine, with the part code in it.
 *  A phone camera opens the link; a keyboard-type scanner types it and the scan station reads the code out of it. */
export const partCode = (sku) => `JW:P:${sku}`;
const qrLink = (sku) => `${location.origin}/admin/scan?code=${encodeURIComponent(partCode(sku))}`;

function qrSvg(text) {
  const qr = qrcode(0, 'M'); qr.addData(text); qr.make();
  const n = qr.getModuleCount(), quiet = 3, svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${n + quiet * 2} ${n + quiet * 2}`); svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR code');
  const bg = document.createElementNS(NS, 'rect'); bg.setAttribute('width', n + quiet * 2); bg.setAttribute('height', n + quiet * 2); bg.setAttribute('fill', '#fff'); svg.append(bg);
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + quiet},${r + quiet}h1v1h-1z`;
  const path = document.createElementNS(NS, 'path'); path.setAttribute('d', d); path.setAttribute('fill', '#000'); svg.append(path);
  return svg;
}

function labelFor(p) {
  const L = el('div', 'label');
  const qr = el('div', 'qr'); qr.append(qrSvg(qrLink(p.sku)));
  const info = el('div', 'info');
  info.append(el('div', 'brand', 'JARED WATCHWORKS'), el('div', 'name', p.name), el('div', 'sku', p.sku),
    el('div', 'meta', [p.category.replace('gems', ' gems'), p.supplier].filter(Boolean).join(' · ')));
  const bar = el('div', 'bar'), b = code39(p.sku, 40, 1.6); b.setAttribute('preserveAspectRatio', 'none'); b.removeAttribute('width'); b.removeAttribute('height'); bar.append(b);
  L.append(qr, info, bar);
  return L;
}

let parts = [], picked = new Map();          // sku -> copies
const params = new URLSearchParams(location.search);

function shown() {
  const q = $('q').value.trim().toLowerCase(), cat = $('cat').value, low = $('low').checked;
  return parts.filter((p) => (!cat || p.category === cat) && (!low || p.status !== 'ok') && (p.name + ' ' + p.sku).toLowerCase().includes(q));
}

function renderList() {
  const box = $('plist'); box.replaceChildren();
  shown().forEach((p) => {
    const row = el('label'), cb = el('input'), n = el('input');
    cb.type = 'checkbox'; cb.checked = picked.has(p.sku);
    n.type = 'number'; n.min = 1; n.max = 99; n.value = picked.get(p.sku) || 1; n.setAttribute('aria-label', 'Copies of ' + p.name);
    cb.addEventListener('change', () => { cb.checked ? picked.set(p.sku, Number(n.value) || 1) : picked.delete(p.sku); renderSheet(); });
    n.addEventListener('input', () => { n.value = Math.max(1, Math.min(99, Number(n.value) || 1)); if (picked.has(p.sku)) { picked.set(p.sku, Number(n.value)); renderSheet(); } });
    n.addEventListener('click', (e) => e.preventDefault());
    const mid = el('span'); mid.append(document.createTextNode(p.name), el('small', null, p.sku + ' · ' + p.category.replace('gems', ' gems')));
    row.append(cb, mid, n); box.append(row);
  });
}

function renderSheet() {
  const sheet = $('sheet'); sheet.replaceChildren();
  let total = 0;
  for (const p of parts) {
    const copies = picked.get(p.sku); if (!copies) continue;
    for (let i = 0; i < copies; i++) { sheet.append(labelFor(p)); total++; }
  }
  if (!total) sheet.append(Object.assign(el('p', 'noprint', 'Tick the parts you want labels for.'), { style: 'color:#555;margin:20px' }));
  $('count').textContent = total ? `${picked.size} part${picked.size === 1 ? '' : 's'}, ${total} label${total === 1 ? '' : 's'}` : '';
  $('print').disabled = !total;
}

function applySize() {
  const s = $('size').value;
  document.body.classList.remove('roll', 'sheet', 'large', 'sheetmode'); document.body.classList.add(s); if (s === 'sheet') document.body.classList.add('sheetmode');
  $('sheet').className = 'size-' + s;
  let st = $('pagecss'); if (!st) { st = el('style'); st.id = 'pagecss'; document.head.append(st); }
  st.textContent = PAGES[s];
}

async function load() {
  const res = await fetch('/api/admin/inventory');
  if (!res.ok) { $('plist').textContent = 'Could not load parts.'; return; }
  parts = (await res.json()).parts;
  [...new Set(parts.map((p) => p.category))].forEach((c) => $('cat').append(new Option(c.replace('gems', ' gems'), c)));
  const want = (params.get('sku') || '').toUpperCase();         // "Label" button in the inventory opens this page with one part ticked
  if (want && parts.some((p) => p.sku === want)) picked.set(want, 1);
  renderList(); renderSheet();
}

['q', 'cat', 'low'].forEach((id) => $(id).addEventListener('input', renderList));
$('all').addEventListener('click', () => { shown().forEach((p) => picked.has(p.sku) || picked.set(p.sku, 1)); renderList(); renderSheet(); });
$('none').addEventListener('click', () => { picked.clear(); renderList(); renderSheet(); });
$('size').addEventListener('change', applySize);
$('print').addEventListener('click', () => window.print());
applySize(); load();

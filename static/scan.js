// Copyright (c) 2026 Phirun Sam. All rights reserved.
// Scan station. Handheld scanners behave like a keyboard: they type the code and press Enter, so one focused text box is all we need.

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const input = $('scan');

const MODES = {
  lookup:  { help: 'Scan a part to see its stock, supplier and history. Nothing is changed.' },
  receive: { help: 'Every scan ADDS stock, for checking in a delivery. Scan the same part again for each unit, or raise the quantity.', sign: 1, reason: 'Scan: received' },
  use:     { help: 'Every scan REMOVES stock, for parts taken to the bench or written off.', sign: -1, reason: 'Scan: used' },
  count:   { help: 'Scan a part, type the number you counted on the shelf, press Enter. The difference is logged.', reason: 'Stock count (scan)' },
};
let mode = 'lookup', busy = false;

// ---- feedback: a short tone and a coloured border, so you can scan without looking at the screen
let audio;
function beep(ok) {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain(); o.connect(g); g.connect(audio.destination);
    o.type = 'sine'; o.frequency.value = ok ? 880 : 220; g.gain.setValueAtTime(0.0001, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.18, audio.currentTime + .01);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + (ok ? .12 : .35)); o.start(); o.stop(audio.currentTime + (ok ? .13 : .36));
  } catch { /* sound is optional */ }
}
function flash(ok, text) {
  input.classList.remove('ok', 'bad'); void input.offsetWidth; input.classList.add(ok ? 'ok' : 'bad'); setTimeout(() => input.classList.remove('ok', 'bad'), 900);
  $('livetext').textContent = text; beep(ok);
}

// ---- what is in a scanned code
export function parse(raw) {
  let t = String(raw || '').trim(); if (!t) return null;
  try { const c = new URL(t).searchParams.get('code'); if (c) t = c; } catch { /* not a link */ }
  let m = /^JW:P:([A-Z0-9][A-Z0-9\-. ]{0,38})$/i.exec(t); if (m) return { type: 'part', sku: m[1].trim().toUpperCase() };      // QR code
  m = /^WO(\d{1,9})$/i.exec(t); if (m) return { type: 'order', id: Number(m[1]) };                                          // work order barcode
  if (/^[A-Z0-9][A-Z0-9\-. ]{1,38}$/i.test(t)) return { type: 'part', sku: t.toUpperCase() };                                // plain SKU from the Code 39 barcode
  return null;
}

async function api(path, body) {
  const res = await fetch('/api/admin/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

const time = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
function logRow(sku, action, stock, bad) {
  const tr = el('tr'); const n = el('td', 'n' + (bad ? ' err' : ''), stock);
  tr.append(el('td', null, time()), el('td', null, sku), el('td', bad ? 'err' : (action.startsWith('+') ? 'up' : action.startsWith('−') ? 'down' : ''), action), n);
  $('log').prepend(tr); while ($('log').children.length > 100) $('log').lastChild.remove();
}

// ---- the result card
const badge = (s) => el('span', 'badge b-' + s, { ok: 'In stock', low: 'Low', out: 'Out' }[s]);
function showPart(p, delta, note, isErr) {
  const c = $('card'); c.replaceChildren();
  const head = el('div'); head.append(el('h2', null, p.name)); head.append(el('span', 'sku', p.sku + '  ·  ' + p.category.replace('gems', ' gems') + '  '), badge(p.status)); c.append(head);
  const big = el('div', 'big'); big.append(el('b', null, String(p.stock)), el('span', null, 'in stock'));
  if (delta) big.append(el('span', 'delta ' + (delta > 0 ? 'up' : 'down'), (delta > 0 ? '+' : '−') + Math.abs(delta)));
  c.append(big);
  if (note) c.append(el('div', 'msg2 ' + (isErr ? 'err' : 'good'), note));
  const facts = el('div', 'facts');
  [['Reorder at', `${p.reorder_level} (order ${p.reorder_qty})`], ['Supplier', `${p.supplier || '—'} (${p.lead_days} day lead time)`],
   ['Unit cost', '$' + (p.unit_cost_cents / 100).toFixed(2)], ['Sell price', p.price_cents ? '$' + (p.price_cents / 100).toFixed(2) : 'included']]
    .forEach(([k, v]) => { facts.append(el('span', null, k), el('b', null, v)); });
  c.append(facts);
  if (p.recent?.length) {
    c.append(el('h3', 'sec', 'Recent activity'));
    const t = el('table'); p.recent.forEach((m) => { const tr = el('tr'); tr.append(el('td', null, m.created_at.slice(5, 16)), el('td', m.delta > 0 ? 'up' : 'down', (m.delta > 0 ? '+' : '−') + Math.abs(m.delta)), el('td', null, m.reason)); t.append(tr); });
    c.append(t);
  }
  if (mode === 'count') {
    const f = el('form', 'countform'), n = el('input'); n.type = 'number'; n.min = 0; n.max = 1000000; n.value = p.stock; n.setAttribute('aria-label', 'Counted quantity');
    const b = el('button', 'btn solid', 'Save count'); b.type = 'submit'; f.append(el('label', null, 'Counted:'), n, b); c.append(f);
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); b.disabled = true;
      try {
        const r = await api('stock/set', { part_id: p.id, count: Number(n.value), reason: MODES.count.reason });
        const fresh = (await api('part?sku=' + encodeURIComponent(p.sku))).part;
        flash(true, `${p.sku}: counted ${fresh.stock}${r.delta ? ` (${r.delta > 0 ? '+' : '−'}${Math.abs(r.delta)})` : ' (no change)'}`);
        logRow(p.sku, r.delta ? `${r.delta > 0 ? '+' : '−'}${Math.abs(r.delta)} count` : 'counted', fresh.stock);
        const keep = mode; mode = 'lookup'; showPart(fresh, r.delta, r.delta ? 'Count saved.' : 'Count matches.', false); mode = keep; input.focus();
      } catch (err) { flash(false, err.message); showPart(p, 0, err.message, true); }
    });
    setTimeout(() => n.focus(), 0); n.select?.();
  }
}

function showOrder(id) {
  const c = $('card'); c.replaceChildren(el('h2', null, 'Work order #' + id));
  c.append(el('p', 'msg2', 'This is a work order barcode.'));
  const a = el('a', 'btn solid', 'Open work order'); a.href = '/admin/workorder?id=' + id; a.target = '_blank'; a.rel = 'noopener'; c.append(a);
}

async function handle(raw) {
  const code = parse(raw);
  if (!code) { flash(false, `Not a Jared part code: "${String(raw).slice(0, 40)}"`); logRow(String(raw).slice(0, 24), 'unrecognised', '', true); $('card').replaceChildren(el('p', 'msg2 err', 'That code is not recognised. Use the QR code or barcode on a Jared part label.')); return; }
  if (code.type === 'order') { flash(true, `Work order #${code.id}`); showOrder(code.id); logRow('WO' + String(code.id).padStart(6, '0'), 'work order', ''); return; }
  try {
    let { part } = await api('part?sku=' + encodeURIComponent(code.sku));
    const m = MODES[mode];
    if (m.sign) {
      const qty = Math.max(1, Math.min(999, Number($('qty').value) || 1)), d = m.sign * qty;
      try { await api('stock', { part_id: part.id, delta: d, reason: m.reason }); }
      catch (err) { flash(false, `${part.sku}: ${err.message}`); logRow(part.sku, 'refused', part.stock, true); showPart(part, 0, err.message, true); return; }
      part = (await api('part?sku=' + encodeURIComponent(code.sku))).part;
      flash(true, `${part.sku}: ${d > 0 ? '+' : '−'}${qty}, now ${part.stock} in stock${part.status !== 'ok' ? (part.status === 'out' ? '. OUT OF STOCK' : '. Running low') : ''}`);
      logRow(part.sku, `${d > 0 ? '+' : '−'}${qty}`, part.stock);
      showPart(part, d, null);
    } else {
      flash(true, `${part.sku}: ${part.stock} in stock`); logRow(part.sku, mode === 'count' ? 'counting' : 'looked up', part.stock); showPart(part, 0, null);
    }
  } catch (err) { flash(false, `${code.sku}: ${err.message}`); logRow(code.sku, 'not found', '', true); $('card').replaceChildren(el('p', 'msg2 err', `No part matches "${code.sku}".`)); }
}

async function submit() {
  const v = input.value; input.value = '';
  if (!v.trim() || busy) return;
  busy = true; try { await handle(v); } finally { busy = false; if (document.activeElement?.tagName !== 'INPUT' || document.activeElement === input) input.focus(); }
}

input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); submit(); } });     // some scanners end with Tab instead of Enter
document.addEventListener('click', (e) => { if (!e.target.closest('input, button, a, select, textarea, label')) input.focus(); });
input.addEventListener('focus', () => { $('dot').classList.remove('off'); });
input.addEventListener('blur', () => { setTimeout(() => $('dot').classList.toggle('off', document.activeElement !== input && !document.activeElement?.closest('.countform')), 50); });

function setMode(m) {
  mode = m; document.querySelectorAll('#modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  $('help').textContent = MODES[m].help; $('qtyrow').hidden = !MODES[m].sign; input.focus();
}
$('modes').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setMode(b.dataset.mode); });
setMode('lookup');

// A phone camera opens /admin/scan?code=...: look that part up straight away
const first = new URLSearchParams(location.search).get('code');
if (first) { history.replaceState(null, '', location.pathname); handle(first); }
input.focus();

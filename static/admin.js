'use strict';
// Copyright (c) 2026 Phirun Sam. All rights reserved.
const $ = (id) => document.getElementById(id);
const money = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const CATS = ['movement', 'case', 'dial', 'hands', 'strap', 'bezelgems', 'dialgems', 'crystal', 'crown', 'caseback', 'hardware'];
let tab = 'inventory', filter = { q: '', cat: '' };

async function api(path, body) {
  const res = await fetch('/api/admin/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
function toast(msg, err) {
  const t = $('toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.style.display = 'block';
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.style.display = 'none'), 3200);
}
const act = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };
const badge = (s) => el('span', 'badge b-' + s, { ok: 'In stock', low: 'Low', out: 'Out' }[s]);

function table(heads, rows) {
  const t = el('table'), tr = el('tr');
  heads.forEach((h) => { const th = el('th', h.num ? 'num' : '', h.t || h); tr.append(th); });
  const thead = el('thead'); thead.append(tr); t.append(thead);
  const tb = el('tbody'); rows.forEach((r) => tb.append(r)); t.append(tb); return t;
}
const cell = (content, cls) => { const td = el('td', cls); if (content instanceof Node) td.append(content); else td.textContent = content; return td; };
const nameCell = (a, b) => { const td = el('td'); td.append(a); const s = el('small', null, b); td.append(s); return td; };

async function renderCards() {
  const { stats } = await api('inventory');
  const c = $('cards'); c.replaceChildren();
  [['Part types', stats.skus, ''], ['Low stock', stats.low, stats.low ? 'warn' : ''], ['Out of stock', stats.out, stats.out ? 'bad' : ''],
   ['Stock value (cost)', money(stats.value_cents), '']].forEach(([l, v, k]) => {
    const d = el('div', 'card ' + k); d.append(el('b', null, v), el('span', null, l)); c.append(d);
  });
}

async function inventory(view) {
  const { parts } = await api('inventory');
  const tools = el('div', 'tools');
  const q = Object.assign(el('input'), { type: 'text', placeholder: 'Search name or SKU', value: filter.q });
  const cat = el('select'); cat.append(new Option('All categories', ''));
  CATS.forEach((c) => cat.append(new Option(c[0].toUpperCase() + c.slice(1), c))); cat.value = filter.cat;
  tools.append(q, cat);
  const body = el('div'); view.append(tools, body);
  const draw = () => {
    filter = { q: q.value.toLowerCase(), cat: cat.value };
    const rows = parts.filter((p) => (!filter.cat || p.category === filter.cat) && (p.name + p.sku).toLowerCase().includes(filter.q)).map((p) => {
      const tr = el('tr');
      const delta = Object.assign(el('input'), { type: 'number', value: 1, min: 1, 'aria-label': 'Quantity' });
      const add = el('button', null, '+ Receive'), use = el('button', null, '− Use');
      const go = (sign) => act(async () => {
        const n = parseInt(delta.value, 10); if (!(n > 0)) throw new Error('Enter a quantity above zero.');
        await api('stock', { part_id: p.id, delta: sign * n, reason: sign > 0 ? 'Stock received' : 'Used / written off' });
        toast(`${p.name}: ${sign > 0 ? '+' : '−'}${n}`); await render();
      });
      add.onclick = go(1); use.onclick = go(-1);
      const lbl = el('button', null, 'Label'); lbl.title = 'Print a QR code and barcode label for this part';
      lbl.onclick = () => window.open('/admin/labels?sku=' + encodeURIComponent(p.sku), '_blank', 'noopener');
      const adj = el('div', 'adj'); adj.append(delta, add, use, lbl);
      tr.append(nameCell(p.name, p.sku), cell(p.category), cell(String(p.stock), 'num'), cell(String(p.reorder_level), 'num'),
        cell(badge(p.status)), cell(money(p.unit_cost_cents), 'num'), cell(p.supplier + ` (${p.lead_days}d)`), cell(adj));
      return tr;
    });
    body.replaceChildren(table(['Part', 'Category', { t: 'In stock', num: 1 }, { t: 'Reorder at', num: 1 }, 'Status', { t: 'Unit cost', num: 1 }, 'Supplier', 'Adjust'], rows));
  };
  q.oninput = draw; cat.onchange = draw; draw();
}

async function reorder(view) {
  const { items } = await api('reorder');
  if (!items.length) { view.append(el('p', null, 'Everything is above its reorder level.')); return; }
  const tools = el('div', 'tools'), csv = el('button', 'btn', 'Download CSV'), print = el('button', 'btn', 'Print');
  tools.append(csv, print); view.append(tools);
  const by = {}; items.forEach((i) => (by[i.supplier || 'No supplier'] ||= []).push(i));
  let grand = 0;
  for (const [sup, list] of Object.entries(by)) {
    const sub = list.reduce((s, i) => s + i.line_cost_cents, 0); grand += sub;
    const h = el('div', 'supplier', sup); h.append(el('small', null, `${list.length} items · est. ${money(sub)} · lead time up to ${Math.max(...list.map((i) => i.lead_days))} days`));
    view.append(h);
    view.append(table(['Part', 'SKU', { t: 'In stock', num: 1 }, { t: 'Reorder at', num: 1 }, 'Status', { t: 'Order qty', num: 1 }, { t: 'Unit cost', num: 1 }, { t: 'Line total', num: 1 }],
      list.map((i) => { const tr = el('tr'); tr.append(cell(i.name), cell(i.sku), cell(String(i.stock), 'num'), cell(String(i.reorder_level), 'num'), cell(badge(i.status)),
        cell(String(i.suggested_qty), 'num'), cell(money(i.unit_cost_cents), 'num'), cell(money(i.line_cost_cents), 'num')); return tr; })));
  }
  view.append(el('p', null, `Estimated total: ${money(grand)}`));
  print.onclick = () => window.print();
  csv.onclick = () => {
    const esc = (v) => { v = String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };  // neutralise spreadsheet formulas
    const rows = [['Supplier', 'SKU', 'Part', 'Order qty', 'Unit cost', 'Line total']].concat(items.map((i) =>
      [i.supplier, i.sku, i.name, i.suggested_qty, (i.unit_cost_cents / 100).toFixed(2), (i.line_cost_cents / 100).toFixed(2)]));
    const a = el('a'); a.href = URL.createObjectURL(new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' }));
    a.download = 'reorder-list.csv'; a.click(); URL.revokeObjectURL(a.href);
  };
}

const WATCH_CATS = ['movement', 'case', 'dial', 'hands', 'strap', 'bezelgems', 'dialgems'];
const PAY = { paid: 'ok', refunded: 'out', unpaid: 'low' };
const STATE_LABEL = { label_created: 'Label created', in_transit: 'In transit', out_for_delivery: 'Out for delivery', delivered: 'Delivered' };
let currentOrder = null;
const openOrder = (id) => { currentOrder = id; tab = 'order'; act(render)(); };
const openDoc = (kind, id) => window.open(`/admin/${kind}?id=${id}`, '_blank', 'noopener');
const statusBadge = (st) => { const b = el('span', 'badge ' + ({ received: 'b-low', in_workshop: 'b-low', finishing: 'b-low', shipped: 'b-ok', delivered: 'b-ok', cancelled: 'b-out' }[st] || ''), st.replace('_', ' ')); return b; };
const linkBtn = (text, fn) => { const b = el('button', 'linkish', text); b.type = 'button'; b.onclick = fn; return b; };

async function orders(view) {
  const { orders, statuses } = await api('orders');
  if (!orders.length) { view.append(el('p', null, 'No orders yet. Place one from the configurator and it will show up here.')); return; }
  view.append(table(['#', 'Customer', 'Watch', 'Engraving', { t: 'Total', num: 1 }, 'Payment', 'Work', 'Status', ''], orders.map((o) => {
    const tr = el('tr');
    let status;
    if (['shipped', 'delivered'].includes(o.status)) status = statusBadge(o.status);
    else {
      status = el('select'); statuses.forEach((s) => status.append(new Option(s.replace('_', ' '), s))); status.value = o.status; status.style.minWidth = '0';
      status.onchange = act(async () => {
        if (status.value === 'cancelled' && !confirm('Cancel this order, refund the payment (test mode) and return its parts to stock?')) { status.value = o.status; return; }
        try { await api('orders/status', { id: o.id, status: status.value }); toast('Order #' + o.id + ' updated'); } catch (e) { toast(e.message, true); }
        await render();
      });
    }
    const eng = el('td'); eng.style.whiteSpace = 'pre-line'; eng.style.fontFamily = 'var(--serif)'; eng.style.fontStyle = 'italic'; eng.textContent = o.engraving || '—';
    tr.append(cell(linkBtn('#' + o.id, () => openOrder(o.id))), nameCell(o.customer_name, o.email),
      cell(o.items.filter((i) => WATCH_CATS.includes(i.category)).map((i) => i.name).join(' · ')), eng, cell(money(o.total_cents), 'num'),
      cell(el('span', 'badge b-' + (PAY[o.payment_status] || 'low'), o.payment_status)), cell(`${o.steps_done}/${o.steps_total} steps`), cell(status),
      cell(linkBtn('Open', () => openOrder(o.id))));
    return tr;
  })));
}

async function shipping(view) {
  const { orders } = await api('orders');
  const list = orders.filter((o) => o.payment_status === 'paid' && o.status !== 'cancelled')
    .sort((a, b) => (a.ship_state ? 1 : 0) - (b.ship_state ? 1 : 0) || a.id - b.id);
  if (!list.length) { view.append(el('p', null, 'Nothing to ship yet.')); return; }
  view.append(el('p', null, 'Paid orders, oldest first. Orders without a shipment come first. The carrier is simulated: tracking numbers and scan events are fake.'));
  view.append(table(['#', 'Customer', 'Ship to', 'Work', 'Status', 'Shipment', 'Actions'], list.map((o) => {
    const tr = el('tr'), act1 = el('div', 'adj');
    const open = el('button', null, o.ship_state ? 'Open' : 'Create shipment'); open.onclick = () => openOrder(o.id); act1.append(open);
    if (o.ship_state) {
      const lbl = el('button', null, 'Print label'); lbl.onclick = () => openDoc('label', o.id); act1.append(lbl);
      if (o.ship_state !== 'delivered') {
        const adv = el('button', null, 'Advance tracking'); adv.onclick = act(async () => { await api('shipment/advance', { id: o.id }); toast('Tracking updated'); await render(); }); act1.append(adv);
      }
    }
    const wo = el('button', null, 'Work order'); wo.onclick = () => openDoc('workorder', o.id); act1.append(wo);
    tr.append(cell(linkBtn('#' + o.id, () => openOrder(o.id))), nameCell(o.customer_name, o.email), cell([o.ship_city, o.ship_region].filter(Boolean).join(', ') || '—'),
      cell(`${o.steps_done}/${o.steps_total}`), cell(statusBadge(o.status)),
      o.ship_state ? nameCell(`${o.carrier} ${o.service}`, `${o.tracking_number} · ${STATE_LABEL[o.ship_state]}`) : cell('Not shipped'), cell(act1));
    return tr;
  })));
}

async function orderLog(view) {
  const { events } = await api('events');
  if (!events.length) { view.append(el('p', null, 'No order activity yet.')); return; }
  view.append(table(['When (UTC)', 'Order', 'Customer', 'Type', 'Event', 'Seen by customer', 'By'], events.map((e) => {
    const tr = el('tr');
    tr.append(cell(e.created_at), cell(linkBtn('#' + e.order_id, () => openOrder(e.order_id))), cell(e.customer_name), cell(e.kind), cell(e.message),
      cell(e.visibility === 'public' ? 'Yes' : 'No'), cell(e.actor));
    return tr;
  })));
}

async function orderDetail(view) {
  const d = await api('order?id=' + currentOrder), o = d.order;
  const head = el('div', 'ohead'), t = el('div');
  t.append(el('h2', null, 'Order #' + o.id)); t.append(statusBadge(o.status));
  const acts = el('div', 'acts');
  const back = el('button', 'btn sm', '← All orders'); back.onclick = () => { tab = 'orders'; act(render)(); };
  const wo = el('button', 'btn sm', 'Print work order'); wo.onclick = () => openDoc('workorder', o.id);
  acts.append(back, wo);
  if (o.shipment) { const lb = el('button', 'btn sm', 'Print shipping label'); lb.onclick = () => openDoc('label', o.id); acts.append(lb); }
  head.append(t, acts); view.append(head);

  const addr = [o.ship_name, o.ship_line1, o.ship_line2, [o.ship_city, o.ship_region, o.ship_postal].filter(Boolean).join(', '), o.ship_country, o.ship_phone].filter(Boolean);
  const cust = el('div', 'sec'); cust.append(el('h3', null, 'Customer & delivery'));
  const p1 = el('p'); p1.append(el('b', null, o.customer_name), document.createTextNode(' · ' + o.email)); cust.append(p1);
  addr.forEach((l) => cust.append(el('p', null, l)));
  cust.append(el('p', null, `Payment: ${o.payment_status}${o.card_brand ? ` · ${o.card_brand} ending ${o.card_last4}` : ''} · ${money(o.total_cents)} (incl. ${money(o.shipping_cents)} shipping)`));
  if (o.payment_ref) cust.append(el('p', null, 'Ref ' + o.payment_ref));

  const watch = el('div', 'sec'); watch.append(el('h3', null, 'Watch & engraving'));
  watch.append(table(['Category', 'SKU', 'Part'], o.items.map((i) => { const r = el('tr'); r.append(cell(i.category), cell(i.sku), cell(i.name)); return r; })));
  if (o.engraving) { const e = el('div'); e.style.cssText = 'margin-top:14px;font:italic 24px var(--serif);white-space:pre-line;border:1px solid var(--line);padding:12px 16px;text-align:center'; e.textContent = o.engraving; watch.append(e); }
  const row1 = el('div', 'two'); row1.append(cust, watch); view.append(row1);

  // Work steps
  const steps = el('div', 'sec'); steps.append(el('h3', null, `Work order · ${o.steps.filter((s) => s.done_at).length}/${o.steps.length} steps`));
  const closed = ['cancelled', 'shipped', 'delivered'].includes(o.status);
  o.steps.forEach((s) => {
    const row = el('label', 'step'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!s.done_at; cb.disabled = closed;
    cb.onchange = act(async () => { try { await api('steps', { id: o.id, position: s.position, done: cb.checked }); } catch (e) { toast(e.message, true); } await render(); });
    row.append(cb, el('span', null, s.label), el('small', null, s.done_at ? s.done_at + ' UTC' : ''));
    steps.append(row);
  });

  // Shipping
  const ship = el('div', 'sec'); ship.append(el('h3', null, 'Shipping (simulated carrier)'));
  if (o.shipment) {
    const s = o.shipment;
    ship.append(el('p', null, `${s.carrier} ${s.service} · ${(s.weight_g / 1000).toFixed(2)} kg`), el('p', 'pri', s.tracking_number), el('p', null, 'State: ' + STATE_LABEL[s.state]));
    if (s.state !== 'delivered') {
      const adv = el('button', 'btn sm', 'Advance tracking'); adv.style.marginTop = '10px';
      adv.onclick = act(async () => { await api('shipment/advance', { id: o.id }); toast('Tracking updated'); await render(); }); ship.append(adv);
    }
  } else if (o.payment_status !== 'paid' || o.status === 'cancelled') {
    ship.append(el('p', null, 'This order cannot be shipped.'));
  } else {
    const f = el('div', 'row3'), mk = (label, node) => { const d = el('div', 'field'); const l = el('label', null, label); d.append(l, node); return d; };
    const car = el('select'), svc = el('select'), w = el('input'); w.type = 'number'; w.value = 600; w.min = 50; w.max = 5000;
    Object.keys(d.carriers).forEach((c) => car.append(new Option(c, c)));
    const fill = () => { svc.replaceChildren(); d.carriers[car.value].forEach((s) => svc.append(new Option(s, s))); }; car.onchange = fill; fill();
    f.append(mk('Carrier', car), mk('Service', svc), mk('Weight (g)', w)); ship.append(f);
    if (o.steps.some((s) => !s.done_at)) ship.append(el('p', null, 'Note: some work steps are not finished yet.'));
    const go = el('button', 'btn solid sm', 'Create shipment & label'); go.style.marginTop = '12px';
    go.onclick = act(async () => { await api('shipment', { id: o.id, carrier: car.value, service: svc.value, weight_g: Number(w.value) }); toast('Shipment created'); await render(); });
    ship.append(go);
  }
  const row2 = el('div', 'two'); row2.append(steps, ship); view.append(row2);

  // Notes and log
  const note = el('div', 'sec'); note.append(el('h3', null, 'Add a log entry'));
  const ta = el('textarea'); ta.rows = 2; ta.maxLength = 500; ta.style.cssText = 'font:14px var(--sans);font-style:normal'; ta.setAttribute('aria-label', 'Note');
  const vis = el('label', 'step'), vc = el('input'); vc.type = 'checkbox'; vis.append(vc, el('span', null, 'Show to the customer in their order timeline'));
  const add = el('button', 'btn sm', 'Add to log');
  add.onclick = act(async () => { await api('note', { id: o.id, note: ta.value, visible: vc.checked }); toast('Logged'); await render(); });
  note.append(ta, vis, add); view.append(note);

  const log = el('div', 'sec'); log.append(el('h3', null, 'Order log'));
  log.append(table(['When (UTC)', 'Type', 'Event', 'Customer sees', 'By'], o.events.map((e) => {
    const r = el('tr'); r.append(cell(e.created_at), cell(e.kind), cell(e.message), cell(e.visibility === 'public' ? 'Yes' : 'No'), cell(e.actor)); return r;
  })));
  view.append(log);
}

async function activity(view) {
  const { movements } = await api('movements');
  view.append(table(['When (UTC)', 'Part', { t: 'Change', num: 1 }, 'Reason'], movements.map((m) => {
    const tr = el('tr'); tr.append(cell(m.created_at), nameCell(m.name, m.sku), cell((m.delta > 0 ? '+' : '') + m.delta, 'num'), cell(m.reason)); return tr;
  })));
}

function addPart(view) {
  const f = el('form', 'form'); f.noValidate = true;
  const field = (label, name, type = 'text', value = '', cls = '') => {
    const d = el('div', 'field ' + cls), l = el('label', null, label), i = el('input'); i.name = name; i.type = type; i.value = value; if (type === 'number') i.min = 0;
    l.htmlFor = i.id = 'f-' + name; d.append(l, i); f.append(d);
  };
  const cd = el('div', 'field'), cl = el('label', null, 'Category'), cs = el('select'); cs.name = 'category'; cl.htmlFor = cs.id = 'f-category';
  CATS.forEach((c) => cs.append(new Option(c, c))); cd.append(cl, cs); f.append(cd);
  field('SKU', 'sku'); field('Name', 'name', 'text', '', 'wide'); field('Description', 'description', 'text', '', 'wide'); field('Supplier', 'supplier');
  field('Lead time (days)', 'lead_days', 'number', 14); field('Unit cost ($)', 'cost', 'number', 0); field('Sell price ($)', 'price', 'number', 0);
  field('Opening stock', 'stock', 'number', 0); field('Reorder level', 'reorder_level', 'number', 2); field('Reorder qty', 'reorder_qty', 'number', 5);
  const btn = el('button', 'btn solid', 'Add part'); btn.type = 'submit'; f.append(btn);
  f.onsubmit = act(async (e) => {
    e.preventDefault(); const v = Object.fromEntries(new FormData(f));
    await api('parts', { ...v, unit_cost_cents: Math.round(v.cost * 100), price_cents: Math.round(v.price * 100) });
    toast('Part added'); tab = 'inventory'; await render();
  });
  view.append(f, el('p', null, 'Parts in the choice categories (movement, case, dial, hands, strap) appear on the website only once they have 3D colours set. New parts are for inventory tracking until styling is added.'));
}

async function render() {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === (tab === 'order' ? 'orders' : tab)));
  const view = $('view'); view.replaceChildren();
  await renderCards();
  await { inventory, reorder, orders, shipping, log: orderLog, order: orderDetail, activity, add: addPart }[tab](view);
}
$('tabs').addEventListener('click', (e) => { if (e.target.dataset.tab) { tab = e.target.dataset.tab; act(render)(); } });
act(render)();
setInterval(() => { if (!document.hidden && ['orders', 'reorder', 'shipping'].includes(tab)) act(render)(); }, 30000);

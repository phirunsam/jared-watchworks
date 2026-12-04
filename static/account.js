// Copyright (c) 2026 Phirun Sam. All rights reserved.
import { $, el, money, when, api, nav, STATUS_LABEL, STAGES } from '/static/common.js';
nav();

const app = $('app');
const params = new URLSearchParams(location.search);
const NEXT_OK = ['/checkout', '/build', '/account'];   // only same-site destinations, never an arbitrary URL
const next = NEXT_OK.includes(params.get('next')) ? params.get('next') : null;

function field(label, id, type, auto) {
  const d = el('div', 'field'), l = el('label', null, label), i = el('input');
  i.type = type; i.id = id; i.autocomplete = auto; i.maxLength = 200; l.htmlFor = id; d.append(l, i); return d;
}

function authView(mode = 'login') {
  app.replaceChildren();
  app.append(el('h1', null, 'Your account'), el('p', 'lead', 'Sign in to follow your watch from workbench to wrist.'));
  const wrap = el('div', 'authwrap'), box = el('div', 'box auth'), seg = el('div', 'seg');
  const side = el('figure', 'side'), pic = el('img'); pic.src = '/static/images/thumb/box-green-dress.jpg'; pic.alt = 'A green dress watch in an open green Jared Watchworks presentation box'; pic.loading = 'lazy';
  side.append(pic, el('figcaption', null, 'Handcrafted in Spanish Fork, Utah. Followed from the bench to your wrist.'));
  [['login', 'Sign in'], ['register', 'Create account']].forEach(([m, t]) => {
    const b = el('button', m === mode ? 'on' : '', t); b.type = 'button'; b.onclick = () => authView(m); seg.append(b);
  });
  const form = el('form'); form.noValidate = true;
  if (mode === 'register') form.append(field('Name', 'name', 'text', 'name'));
  form.append(field('Email', 'email', 'email', 'email'), field('Password' + (mode === 'register' ? ' (8+ characters)' : ''), 'password', 'password', mode === 'register' ? 'new-password' : 'current-password'));
  const btn = el('button', 'btn solid', mode === 'login' ? 'Sign in' : 'Create account'); btn.style.width = '100%'; btn.type = 'submit';
  const msg = el('div', 'msg err'); msg.setAttribute('role', 'alert');
  form.append(btn, msg); box.append(seg, form); wrap.append(side, box); app.append(wrap);
  form.onsubmit = async (e) => {
    e.preventDefault(); btn.disabled = true; msg.textContent = '';
    try {
      await api('account/' + mode, { name: $('name')?.value, email: $('email').value, password: $('password').value });
      if (next && next !== '/account') location.href = next; else ordersView();
    } catch (err) { msg.textContent = err.message; } finally { btn.disabled = false; }
  };
}

const dl = (label, value) => { const p = el('p'); p.append(el('b', null, label + ' '), document.createTextNode(value)); return p; };

function orderCard(o, highlight) {
  const card = el('div', 'box order');
  const hd = el('div', 'hd'), left = el('div');
  left.append(el('h2', null, 'Order #' + o.id), el('div', 'meta', `Placed ${when(o.created_at)} · ${money(o.total_cents)}`));
  hd.append(left, el('span', 'pill ' + o.status, STATUS_LABEL[o.status] || o.status)); card.append(hd);
  if (o.status !== 'cancelled') {
    const prog = el('div', 'prog'), at = STAGES.indexOf(o.status);
    STAGES.forEach((s, i) => prog.append(Object.assign(el('div', i <= at ? 'done' : '', STATUS_LABEL[s]))));
    card.append(prog);
  }
  const cols = el('div', 'cols'), a = el('div'), b = el('div');
  a.append(el('h3', null, 'Your watch'));
  const LABEL = { bezelgems: 'Bezel gems', dialgems: 'Dial gems' };
  o.items.filter((i) => ['movement', 'case', 'bezelgems', 'dial', 'dialgems', 'hands', 'strap'].includes(i.category))
    .forEach((i) => a.append(dl((LABEL[i.category] || i.category[0].toUpperCase() + i.category.slice(1)) + ':', i.name)));
  if (o.engraving) { const p = dl('Engraving:', ''); const q = el('span', null, o.engraving); q.style.whiteSpace = 'pre-line'; q.style.fontFamily = 'var(--serif)'; q.style.fontStyle = 'italic'; p.append(q); a.append(p); }
  b.append(el('h3', null, 'Shipping to'));
  [o.ship_name, o.ship_line1, o.ship_line2, [o.ship_city, o.ship_region, o.ship_postal].filter(Boolean).join(', '), o.ship_country].filter(Boolean).forEach((t) => b.append(el('p', null, t)));
  const pay = el('p', null, o.payment_status === 'refunded' ? 'Refunded' : `Paid with ${o.card_brand} ending ${o.card_last4}`); pay.style.marginTop = '12px'; b.append(pay);
  cols.append(a, b); card.append(cols);

  const track = el('div', 'track');
  if (o.shipment) {
    track.append(el('h3', null, 'Shipment')); track.firstChild.style.cssText = 'font:500 11px var(--sans);letter-spacing:.25em;text-transform:uppercase;color:var(--gold);margin-bottom:8px';
    track.append(dl('Carrier:', `${o.shipment.carrier} ${o.shipment.service}`), dl('Tracking number:', o.shipment.tracking_number));
    const sim = el('small', null, 'Simulated carrier for this demo.'); sim.style.color = 'var(--muted)'; track.append(sim);
  }
  const tl = el('ul', 'tl');
  o.events.forEach((e) => { const li = el('li', null, e.message); li.append(el('small', null, when(e.created_at))); tl.append(li); });
  track.append(el('div', null, '')); track.lastChild.append(tl); card.append(track);
  if (highlight) card.style.borderColor = 'var(--gold)';
  return card;
}

async function ordersView() {
  const { customer } = await api('account/me');
  if (!customer) return authView();
  const { orders } = await api('account/orders');
  app.replaceChildren();
  const top = el('div', 'top'), t = el('div');
  t.append(el('h1', null, 'Hello, ' + customer.name.split(' ')[0]), el('div', 'meta', customer.email)); t.lastChild.style.color = 'var(--muted)';
  const out = el('button', 'link', 'Sign out'); out.onclick = async () => { await api('account/logout', {}); authView(); };
  top.append(t, out); app.append(top);
  const placed = Number(params.get('placed'));
  if (placed) app.append(el('div', 'banner', `Thank you. Order #${placed} is confirmed and a work order has been created for your watch.`));
  if (!orders.length) {
    app.append(el('p', null, 'You have no orders yet.')); const a = el('a', 'btn', 'Design your watch'); a.href = '/build'; app.append(a);
  }
  orders.forEach((o) => app.append(orderCard(o, o.id === placed)));
}

ordersView().catch((e) => app.replaceChildren(el('p', 'msg err', e.message)));

// Copyright (c) 2026 Phirun Sam. All rights reserved.
import { $, el, money, api, nav } from '/static/common.js';

nav();
let cart = null;
try { cart = JSON.parse(sessionStorage.getItem('jw_cart') || 'null'); } catch { /* ignore */ }
if (!cart || !cart.parts) location.replace('/build');

const msg = (t, err = true) => { const m = $('msg'); m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; };

async function summary() {
  try {
    const q = await api('quote', cart);
    const box = $('lines'); box.replaceChildren();
    q.lines.forEach((l) => { const r = el('div', 'row'); r.append(el('span', null, l.label), el('span', null, money(l.cents))); box.append(r); });
    const t = el('div', 'total'); t.append(el('span', null, 'Total'), el('span', null, money(q.total_cents))); box.append(t);
    if (q.engraving) { const e = el('div', 'row'); e.style.whiteSpace = 'pre-line'; e.style.fontFamily = 'var(--serif)'; e.style.fontStyle = 'italic'; e.style.fontSize = '18px'; e.style.marginTop = '14px'; e.textContent = 'Engraving:\n' + q.engraving; $('engr').replaceChildren(e); }
  } catch (e) { $('lines').replaceChildren(el('div', 'msg err', e.message + ' '), Object.assign(el('a', null, 'Back to design'), { href: '/build' })); $('pay').disabled = true; }
}

let customer = null;
async function who() {
  const { customer: c } = await api('account/me'); customer = c;
  const box = $('who'); box.replaceChildren();
  if (c) {
    const row = el('div', 'who'); const left = el('div'); left.append(el('div', null, c.name), el('small', null, c.email)); left.lastChild.style.color = 'var(--muted)';
    row.append(left); box.append(row);
    if (!$('s-name').value) $('s-name').value = c.name;
  } else {
    box.append(el('h2', null, 'Account'), el('p', null, 'Sign in or create an account so you can follow your order. Your design is saved.'));
    const a = el('a', 'btn', 'Sign in or create account'); a.href = '/account?next=/checkout'; box.append(a);
  }
}

$('fill').addEventListener('click', () => { $('c-number').value = '4242 4242 4242 4242'; $('c-expiry').value = '12/30'; $('c-cvc').value = '123'; });
$('c-number').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/[^\d]/g, '').slice(0, 19).replace(/(.{4})/g, '$1 ').trim(); });
$('c-expiry').addEventListener('input', (e) => { let v = e.target.value.replace(/[^\d]/g, '').slice(0, 4); if (v.length > 2) v = v.slice(0, 2) + '/' + v.slice(2); e.target.value = v; });

$('form').addEventListener('submit', async (e) => {
  e.preventDefault(); msg('', false);
  if (!customer) { msg('Please sign in first.'); return; }
  $('pay').disabled = true; $('pay').textContent = 'Processing…';
  try {
    const v = (id) => $(id).value;
    const r = await api('checkout', { ...cart, shipping: { name: v('s-name'), line1: v('s-line1'), line2: v('s-line2'), city: v('s-city'), region: v('s-region'), postal: v('s-postal'), country: v('s-country'), phone: v('s-phone') },
      card: { number: v('c-number'), expiry: v('c-expiry'), cvc: v('c-cvc') } });
    sessionStorage.removeItem('jw_cart');
    location.href = '/account?placed=' + r.order_id;
  } catch (err) {
    if (err.status === 401) { await who(); }
    msg(err.message); await summary();
  } finally { $('pay').disabled = false; $('pay').textContent = 'Pay and place order'; }
});

who(); summary();


// ---- Address look-up: type a few characters, pick a suggestion, the form fills itself in.
(() => {
  const input = $('s-search'), list = $('s-list'), note = $('s-note'), base = note.textContent;
  let items = [], active = -1, timer, ctl;
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; };
  const mark = (i) => {
    active = i;
    [...list.querySelectorAll('li[role=option]')].forEach((li, k) => li.setAttribute('aria-selected', String(k === i)));
    if (i >= 0) input.setAttribute('aria-activedescendant', 's-opt-' + i); else input.removeAttribute('aria-activedescendant');
  };
  const fill = (a) => {
    $('s-line1').value = a.line1; $('s-city').value = a.city; $('s-region').value = a.region; $('s-postal').value = a.postal;
    if (a.country) $('s-country').value = a.country;
    input.value = ''; close();
    if (a.needs_number) {                              // street found but not the exact house number: let the customer add it
      note.textContent = 'Add your house number to the start of the address line.';
      const f = $('s-line1'); f.focus(); f.setSelectionRange(0, 0);
    } else if (a.verified === false) {                   // street is real, but that exact number is not in our data
      note.textContent = "We couldn't confirm that house number. Please double-check it."; $('s-line2').focus();
    } else { note.textContent = base; $('s-line2').focus(); }
  };
  const render = () => {
    list.replaceChildren();
    items.forEach((a, i) => {
      const li = el('li'); li.id = 's-opt-' + i; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', 'false');
      li.append(document.createTextNode(a.line1 + (a.needs_number ? ' …' : '')), el('small', null, [a.city, [a.region, a.postal].filter(Boolean).join(' '), a.country].filter(Boolean).join(', ')));
      li.addEventListener('mousedown', (e) => { e.preventDefault(); fill(a); });      // mousedown, so it fires before the input loses focus
      li.addEventListener('mousemove', () => mark(i));
      list.append(li);
    });
    const foot = el('li', 'foot', 'Address data © OpenStreetMap contributors'); foot.setAttribute('role', 'presentation'); list.append(foot);
    list.hidden = !items.length; input.setAttribute('aria-expanded', String(items.length > 0)); active = -1;
  };
  const search = async (q) => {
    ctl?.abort(); ctl = new AbortController();
    try {
      const r = await fetch('/api/address/suggest?q=' + encodeURIComponent(q), { signal: ctl.signal });
      const d = await r.json();
      items = d.suggestions || []; render();
      if (d.unavailable) note.textContent = 'Address search is unavailable right now. Please type your address below.';
    } catch (e) { if (e.name !== 'AbortError') { items = []; close(); } }
  };
  input.addEventListener('input', () => {
    clearTimeout(timer); const q = input.value.trim();
    if (q.length < 3) { items = []; close(); return; }
    timer = setTimeout(() => search(q), 250);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') e.preventDefault();                       // Enter in this box must never submit the payment form
    if (list.hidden || !items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); mark((active + 1) % items.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); mark((active - 1 + items.length) % items.length); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); fill(items[active]); }       // Enter never submits the form while choosing
    else if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', () => setTimeout(close, 120));
})();

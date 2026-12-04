// Copyright (c) 2026 Phirun Sam. All rights reserved.
import { createViewer } from '/static/watch.js';

// [category, title, optional]. Optional groups start on "None" and can be skipped.
const ORDER = [['movement', 'Movement'], ['case', 'Case'], ['bezelgems', 'Bezel gems', true], ['dial', 'Dial'], ['dialgems', 'Dial gems', true], ['hands', 'Hands'], ['strap', 'Strap']];
const REQUIRED = ORDER.filter((o) => !o[2]).map((o) => o[0]);
const HIGHLIGHT_AS = { bezelgems: 'case', dialgems: 'dial' };       // which 3D part lights up when you hover a group
const FAMILIES = [['all', 'All'], ['leather', 'Leather'], ['rubber', 'Rubber'], ['fabric', 'Fabric'], ['metal', 'Steel & metal']];
const $ = (id) => document.getElementById(id);
const money = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

const viewer = createViewer($('view'), { autoRotate: false, labelsEl: $('labels'), cameraStart: [3.6, 1.8, 9.5],
  onQualityChange: (q) => $('hd')?.classList.toggle('active', q !== 'std'),
  onLabelClick: (cat) => $('g-' + cat)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) });

let cfg, parts = [], chosen = {}, engraving = '';
const family = (p) => p.visual.family || 'leather';

const swatch = (p) => {
  const s = el('div', 'sw'); const v = p.visual;
  if (p.category === 'movement') s.textContent = '⚙';
  else if (p.category === 'bezelgems' || p.category === 'dialgems') {
    s.textContent = '◆'; s.style.color = v.stone === 'diamond' ? '#fff' : v.hex; s.style.fontSize = '20px';
    s.style.background = 'radial-gradient(circle at 35% 30%, #ffffff22, #0b0b0c 70%)'; s.style.textShadow = `0 0 8px ${v.stone === 'diamond' ? '#cfe6ff' : v.hex}`;
  } else if (v.hex) s.style.background = (p.category === 'case' || family(p) === 'metal')
    ? `linear-gradient(135deg, #fff9 0%, ${v.hex} 40%, #0006 100%)` : v.hex;
  return s;
};

function renderGroups() {
  const host = $('groups'); host.replaceChildren();
  for (const [cat, title, optional] of ORDER) {
    const g = el('div', 'group'); g.id = 'g-' + cat;
    const h = el('h3', null, title + (optional ? ' (optional)' : '')), cur = el('span'); h.append(cur); g.append(h);

    if (cat === 'strap') {                                        // filter the long strap list by material
      const chips = el('div', 'chips'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Strap material');
      FAMILIES.forEach(([key, label], i) => {
        const c = el('button', i ? '' : 'on', label); c.type = 'button'; c.dataset.fam = key;
        c.addEventListener('click', () => {
          [...chips.children].forEach((x) => x.classList.toggle('on', x === c));
          g.querySelectorAll('.opt').forEach((o) => { o.hidden = key !== 'all' && o.dataset.fam !== key; });
        });
        chips.append(c);
      });
      g.append(chips);
    }

    const list = el('div', 'options');
    if (optional) {                                               // "no gems" choice
      const none = el('button', 'opt'); none.type = 'button'; none.dataset.id = '';
      const sw = el('div', 'sw', '–'); const mid = el('div'); mid.append(el('b', null, 'None'), el('small', null, 'Leave it plain.'));
      none.append(sw, mid, el('div', 'pr', ''));
      none.addEventListener('click', () => choose(cat, null)); list.append(none);
    }
    for (const p of parts.filter((x) => x.category === cat)) {
      const b = el('button', 'opt'); b.type = 'button'; b.dataset.id = p.id; b.disabled = !p.in_stock; b.dataset.fam = family(p);
      const mid = el('div'); mid.append(el('b', null, p.name), el('small', null, p.description));
      const pr = el('div', 'pr'); if (p.in_stock) pr.textContent = money(p.price_cents); else pr.append(el('em', null, 'Sold out'));
      b.append(swatch(p), mid, pr);
      b.addEventListener('click', () => choose(cat, p.id));
      list.append(b);
    }
    list.querySelectorAll('.opt').forEach((b) => {
      b.addEventListener('mouseenter', () => viewer.highlight(HIGHLIGHT_AS[cat] || cat));
      b.addEventListener('mouseleave', () => viewer.highlight(null));
    });
    g.append(list); host.append(g);
  }
}

function choose(cat, id) {
  const p = id == null ? null : parts.find((x) => x.id === id);
  if (p) chosen[cat] = id; else delete chosen[cat];
  viewer.setSelection({ [cat]: p ? { name: p.name, visual: p.visual } : null });
  refresh();
}

function refresh() {
  for (const [cat, , optional] of ORDER) {
    const g = $('g-' + cat), p = parts.find((x) => x.id === chosen[cat]);
    g.querySelectorAll('.opt').forEach((b) => b.classList.toggle('sel', b.dataset.id === '' ? !p : Number(b.dataset.id) === chosen[cat]));
    g.querySelector('h3 span').textContent = p ? p.name : (optional ? 'None' : '');
  }
  const sum = $('summary'); sum.replaceChildren();
  let total = 0;
  const row = (l, v) => { const r = el('div', 'row'); r.append(el('span', null, l), el('span', null, v)); sum.append(r); };
  ORDER.forEach(([cat, title]) => { const p = parts.find((x) => x.id === chosen[cat]); if (p) { total += p.price_cents; row(title, money(p.price_cents)); } });
  row('Crystal, crown, caseback, hardware', 'Included');
  row('Hand assembly & regulation', money(cfg.labor_cents)); total += cfg.labor_cents;
  row('Insured shipping', money(cfg.shipping_cents)); total += cfg.shipping_cents;
  if (engraving.trim()) { row('Engraving', money(cfg.engraving_cents)); total += cfg.engraving_cents; }
  sum.append(el('div', 'row total')); const t = sum.lastChild; t.replaceChildren(el('span', null, 'Total'), el('span', null, money(total)));
}

async function load() {
  const r = await fetch('/api/parts'); cfg = await r.json(); parts = cfg.parts;
  $('eng-price').textContent = `+ ${money(cfg.engraving_cents)}`;
  $('eng-note').textContent = `Up to ${cfg.engraving_lines} lines, ${cfg.engraving_max} characters each`;
  renderGroups();
  const sel = {}, keep = { ...chosen }; chosen = {};
  for (const cat of REQUIRED) {
    const inStock = parts.filter((x) => x.category === cat && x.in_stock);
    const p = inStock.find((x) => x.id === keep[cat]) || (cat === 'strap' ? inStock.find((x) => family(x) === 'leather') : null) || inStock[0];
    if (p) { chosen[cat] = p.id; sel[cat] = { name: p.name, visual: p.visual }; }
  }
  for (const cat of ['bezelgems', 'dialgems']) {                  // keep any gem choice that is still in stock
    const p = parts.find((x) => x.id === keep[cat] && x.in_stock);
    if (p) { chosen[cat] = p.id; sel[cat] = { name: p.name, visual: p.visual }; } else sel[cat] = null;
  }
  viewer.setSelection(sel); refresh();
}

// Engraving
let timer;
$('engraving').addEventListener('input', (e) => {
  const ta = e.target;
  ta.value = ta.value.split('\n').slice(0, cfg.engraving_lines).map((l) => l.slice(0, cfg.engraving_max)).join('\n');
  engraving = ta.value;
  $('eng-count').textContent = ta.value ? ta.value.split('\n').map((l) => l.length + '/' + cfg.engraving_max).join(' · ') : '';
  clearTimeout(timer); timer = setTimeout(() => viewer.setEngraving(engraving.split('\n').map((l) => l.trim()).filter(Boolean).join('\n')), 200);
  refresh();
});
$('engraving').addEventListener('focus', () => { setView('back'); });
$('g-engraving').addEventListener('mouseenter', () => viewer.highlight('engraving'));
$('g-engraving').addEventListener('mouseleave', () => viewer.highlight(null));

// Viewer controls
const tools = [...document.querySelectorAll('[data-view]')];
function setView(name) { viewer.view(name); tools.forEach((b) => b.classList.toggle('active', b.dataset.view === name)); }
tools.forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
$('spin').addEventListener('click', (e) => { const on = !viewer.isSpinning(); viewer.setSpin(on); e.target.classList.toggle('active', on); });
$('hd').classList.toggle('active', viewer.getQuality() === 'hd');
$('hd').addEventListener('click', (e) => { const on = viewer.getQuality() !== 'hd'; viewer.setQuality(on ? 'hd' : 'std'); e.target.classList.toggle('active', on); });
$('explode').addEventListener('input', (e) => viewer.setExplode(e.target.value / 100));
$('explode').addEventListener('change', (e) => { if (e.target.value > 50) setView('exploded'); else if (e.target.value < 5) setView('angle'); });

// Hand the design to the checkout page
$('checkout').addEventListener('click', () => {
  if (!REQUIRED.every((c) => chosen[c])) { $('msg').className = 'msg err'; $('msg').textContent = 'Please choose every part first.'; return; }
  sessionStorage.setItem('jw_cart', JSON.stringify({ parts: chosen, engraving }));
  location.href = '/checkout';
});

load();

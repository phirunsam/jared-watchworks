// Copyright (c) 2026 Phirun Sam. All rights reserved.
import { PHOTOS, img } from '/static/photos.js';
import { $, el, nav, reveal } from '/static/common.js';

nav();
const grid = $('grid'), dlg = $('light');

function open(p) {
  $('big').src = img(p.file); $('big').alt = p.alt;
  $('t').textContent = p.title; $('c').textContent = p.caption; $('d').textContent = p.desc;
  dlg.showModal();
}

const figs = PHOTOS.map((p) => {
  const fig = el('figure', 'reveal'); fig.tabIndex = 0; fig.setAttribute('role', 'button'); fig.setAttribute('aria-label', 'Open photo: ' + p.title); fig.dataset.cat = p.cat;
  const im = el('img'); im.src = img(p.file, 'thumb'); im.alt = p.alt; im.loading = 'lazy';
  im.width = 900; im.height = Math.round(900 * p.h / p.w);   // reserves space so the grid does not jump while loading
  const cap = el('figcaption'); cap.append(el('b', null, p.title), el('span', null, p.caption));
  fig.append(im, cap);
  fig.addEventListener('click', () => open(p));
  fig.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(p); } });
  grid.append(fig);
  return fig;
});

$('chips').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  [...$('chips').children].forEach((c) => c.classList.toggle('on', c === b));
  figs.forEach((f) => { f.hidden = b.dataset.cat !== 'all' && f.dataset.cat !== b.dataset.cat; });
});

$('close').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });   // click on the backdrop closes
reveal();

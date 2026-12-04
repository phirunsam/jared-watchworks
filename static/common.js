// Copyright (c) 2026 Phirun Sam. All rights reserved.
// Small helpers shared by the customer pages. Always build DOM with textContent, never innerHTML with data.
export const $ = (id) => document.getElementById(id);
export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
export const money = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const when = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

export async function api(path, body) {
  const res = await fetch('/api/' + path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'Something went wrong.'); e.status = res.status; throw e; }
  return data;
}

export const STATUS_LABEL = { received: 'Order confirmed', in_workshop: 'In the workshop', finishing: 'Final checks', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' };
export const STAGES = ['received', 'in_workshop', 'finishing', 'shipped', 'delivered'];

export function nav(active) {
  const h = document.querySelector('.nav nav'); if (!h) return;
  api('account/me').then(({ customer }) => {
    const a = h.querySelector('[data-account]'); if (!a) return;
    a.textContent = customer ? 'My orders' : 'Sign in';
  }).catch(() => {});
}

// Fade sections in as they scroll into view. Position checks on scroll (no IntersectionObserver),
// and only when JS is on, so content is never left hidden.
export function reveal() {
  let pending = [...document.querySelectorAll('.reveal')], queued = false;
  const check = () => {
    queued = false;
    const vh = window.innerHeight || document.documentElement.clientHeight;
    pending = pending.filter((e) => {
      const r = e.getBoundingClientRect();
      if (r.top < vh * 0.92 && r.bottom > 0) { e.classList.add('in'); return false; }
      return true;
    });
    if (!pending.length) { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); }
  };
  const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(check); } };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  check();
}

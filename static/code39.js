// Copyright (c) 2026 Phirun Sam. All rights reserved.
// Code 39 barcode as an SVG element. Characters outside 0-9 A-Z - . space are dropped.
const P = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw', '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', A: 'wnnnnwnnw', B: 'nnwnnwnnw',
  C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn',
  J: 'nnnnwwwnn', K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn',
  Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn', U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn',
  X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn',
};

export function code39(value, height = 60, narrow = 2) {
  const clean = String(value).toUpperCase().replace(/[^0-9A-Z\-. ]/g, '');
  const wide = narrow * 2.5, NS = 'http://www.w3.org/2000/svg';
  let x = 0; const bars = [];
  for (const ch of '*' + clean + '*') {
    [...P[ch]].forEach((w, i) => {
      const width = w === 'w' ? wide : narrow;
      if (i % 2 === 0) bars.push([x, width]);   // even positions are bars, odd are spaces
      x += width;
    });
    x += narrow;                                  // gap between characters
  }
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${x} ${height}`); svg.setAttribute('width', x); svg.setAttribute('height', height);
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Barcode ' + clean);
  bars.forEach(([bx, bw]) => {
    const r = document.createElementNS(NS, 'rect');
    r.setAttribute('x', bx); r.setAttribute('y', 0); r.setAttribute('width', bw); r.setAttribute('height', height); r.setAttribute('fill', '#000');
    svg.append(r);
  });
  return svg;
}

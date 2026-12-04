// Copyright (c) 2026 Phirun Sam. All rights reserved.
// Procedural 3D watch (no image assets needed). Face points to +Z, 12 o'clock is +Y, crown is +X.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { RGBELoader } from 'three/addons/RGBELoader.js';
import { toCreasedNormals } from 'three/addons/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// What the home page shows: a rose gold dress watch with a green sunburst dial on brown croc-grain leather.
export const DEFAULT_SELECTION = {
  case:    { name: 'Rose Gold PVD 40 mm', visual: { hex: '#c9926f', metal: 1, rough: 0.16, size: 40 } },
  dial:    { name: 'Forest Green', visual: { hex: '#1b4d35', metal: 0.5, rough: 0.35, marker: 'baton' } },
  hands:   { name: 'Rose Gold Dauphine', visual: { hex: '#d9a283', style: 'dauphine' } },
  strap:   { name: 'Brown Croc-Grain Leather', visual: { hex: '#4b2a1a', stitch: '#d9c3a0', grain: 'croc' } },
  movement:{ name: 'Automatic Movement', visual: {} },
};

const TAU = Math.PI * 2;
const lum = (hex) => { const c = new THREE.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };
const rand = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();   // repeatable noise

const metal = (hex, rough, extra = {}) => new THREE.MeshStandardMaterial({ color: hex, metalness: 1, roughness: rough, envMapIntensity: 1.25, ...extra });

// ---------------------------------------------------------------- lighting: a small photo studio, baked into reflections
function studioEnvironment() {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.MeshBasicMaterial({ color: 0x0d0b09, side: THREE.BackSide })));
  const panel = (w, h, pos, intensity, color = 0xffffff) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos); m.lookAt(0, 0, 0); s.add(m);
  };
  panel(14, 8, [0, 12, 8], 9);                    // big overhead softbox
  panel(3, 14, [-12, 2, 5], 7, 0xfff1e0);         // tall strip, left
  panel(3, 14, [12, 2, 4], 6, 0xe8f0ff);          // tall strip, right
  panel(10, 3, [0, -9, 8], 2.2, 0xffe2c0);        // low warm bounce
  panel(8, 8, [0, 3, -14], 3);                    // back light for edge highlights
  panel(2, 2, [6, 6, 12], 14);                    // small hot spot, gives the crystal its glint
  return s;
}

// ---------------------------------------------------------------- textures
const canvas2d = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };

function brushedBump() {
  const [c, g] = canvas2d(8, 512);
  for (let y = 0; y < 512; y++) { const v = 100 + rand() * 120; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, 8, 1); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

function leatherTextures(grain) {
  const S = 512, [bc, bg] = canvas2d(S, S), [cc, cg] = canvas2d(S, S);
  if (grain === 'croc') {
    // Irregular rows of scales: random row heights and random scale widths, normalised so the texture still tiles seamlessly.
    const gap = 3, hs = []; let tot = 0;
    while (tot < S) { const h = 36 + rand() * 30; hs.push(h); tot += h; }
    const hk = S / tot;
    bg.fillStyle = '#0c0c0c'; bg.fillRect(0, 0, S, S);
    cg.fillStyle = '#707070'; cg.fillRect(0, 0, S, S);
    let y0 = 0;
    for (const hRaw of hs) {
      const rowH = hRaw * hk, ws = []; let wt = 0;
      while (wt < S) { const w = 44 + rand() * 40; ws.push(w); wt += w; }
      const wk = S / wt; let x0 = 0;
      for (const wRaw of ws) {
        const tw = wRaw * wk, x = x0 + gap / 2, y = y0 + gap / 2, w = tw - gap, h = rowH - gap, v = 0.82 + rand() * 0.18, c = Math.round(255 * v);
        const grad = bg.createRadialGradient(x + w / 2, y + h / 2, 2, x + w / 2, y + h / 2, Math.max(w, h) * .62);
        grad.addColorStop(0, '#ffffff'); grad.addColorStop(.55, '#d2d2d2'); grad.addColorStop(1, '#8a8a8a');
        const rad = Math.min(w, h) * 0.46;
        bg.fillStyle = grad; bg.beginPath(); bg.roundRect(x, y, w, h, rad); bg.fill();
        cg.fillStyle = `rgb(${c},${c},${c})`; cg.beginPath(); cg.roundRect(x, y, w, h, rad); cg.fill();
        bg.fillStyle = 'rgba(0,0,0,.4)';
        for (let k = 0; k < 3; k++) { bg.beginPath(); bg.arc(x + 5 + rand() * Math.max(1, w - 10), y + 5 + rand() * Math.max(1, h - 10), 1.2, 0, TAU); bg.fill(); }
        x0 += tw;
      }
      y0 += rowH;
    }
  } else {
    cg.fillStyle = '#ffffff'; cg.fillRect(0, 0, S, S);
    const img = bg.createImageData(S, S);
    for (let i = 0; i < img.data.length; i += 4) { const v = 150 + rand() * 70; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
    bg.putImageData(img, 0, 0);
  }
  const mk = (c) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
  const color = mk(cc); color.colorSpace = THREE.SRGBColorSpace;
  return { bump: mk(bc), color };
}

function dialTexture(hex, sunburst, ink, brandInk, dateNumber) {
  const S = 1536, [c, g] = canvas2d(S, S), R = S / 2, u = R / 0.85;   // u = pixels per world unit
  const base = new THREE.Color(hex);
  g.fillStyle = '#' + base.getHexString(); g.fillRect(0, 0, S, S);
  if (sunburst) {
    if (g.createConicGradient) {              // broad light lobes that move as the watch turns, like real sunburst
      const cg = g.createConicGradient(0.5, R, R);
      [[0, .0], [.08, .5], [.16, 0], [.34, 0], [.42, .38], [.5, 0], [.66, 0], [.74, .5], [.82, 0], [1, 0]].forEach(([p, a]) => cg.addColorStop(p, `rgba(255,255,255,${a * .55})`));
      g.fillStyle = cg; g.fillRect(0, 0, S, S);
    }
    for (let i = 0; i < 1400; i++) {          // fine brushed rays
      const a = rand() * TAU, v = rand() > .5 ? 255 : 0;
      g.strokeStyle = `rgba(${v},${v},${v},${.03 + rand() * .05})`; g.lineWidth = 1 + rand() * 2;
      g.beginPath(); g.moveTo(R + Math.cos(a) * 40, R + Math.sin(a) * 40); g.lineTo(R + Math.cos(a) * R * 1.05, R + Math.sin(a) * R * 1.05); g.stroke();
    }
    if (lum(hex) < 0.45) {                    // fine concentric guilloche, like the dial in the photos
      for (let r = 6; r < R; r += 5) { g.strokeStyle = (r / 5) % 2 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.10)'; g.lineWidth = 1.4; g.beginPath(); g.arc(R, R, r, 0, TAU); g.stroke(); }
    }
    const vg = g.createRadialGradient(R, R, R * .2, R, R, R); vg.addColorStop(0, 'rgba(255,255,255,.10)'); vg.addColorStop(1, 'rgba(0,0,0,.45)');
    g.fillStyle = vg; g.fillRect(0, 0, S, S);
  } else {
    const img = g.getImageData(0, 0, S, S);
    for (let i = 0; i < img.data.length; i += 4) { const n = (rand() - .5) * 14; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
    g.putImageData(img, 0, 0);
  }
  // printed minute track
  g.strokeStyle = ink; g.lineCap = 'butt';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * TAU, big = i % 5 === 0, r1 = 0.80 * u, r2 = (big ? 0.745 : 0.765) * u;
    g.lineWidth = big ? 5 : 2.5; g.globalAlpha = big ? .9 : .7;
    g.beginPath(); g.moveTo(R + Math.sin(a) * r1, R - Math.cos(a) * r1); g.lineTo(R + Math.sin(a) * r2, R - Math.cos(a) * r2); g.stroke();
  }
  g.globalAlpha = 1;
  // brand and text
  g.textAlign = 'center'; g.fillStyle = brandInk;
  g.font = `600 ${0.15 * u}px "Cormorant Garamond", Georgia, serif`; g.fillText('JARED', R, R - 0.34 * u);
  g.font = `500 ${0.043 * u}px "Inter", Arial, sans-serif`; g.globalAlpha = .85;
  g.fillText('W A T C H W O R K S', R, R - 0.25 * u);
  g.font = `500 ${0.034 * u}px "Inter", Arial, sans-serif`; g.globalAlpha = .75;
  g.fillText('A U T O M A T I C', R, R + 0.34 * u);
  g.font = `500 ${0.024 * u}px "Inter", Arial, sans-serif`; g.globalAlpha = .6;
  g.fillText('HANDCRAFTED IN UTAH · USA', R, R + 0.405 * u); g.globalAlpha = 1;
  // date window at 3 o'clock
  const dx = R + 0.52 * u, dy = R, dw = 0.2 * u, dh = 0.135 * u;
  g.fillStyle = '#e9e5da'; g.fillRect(dx - dw / 2, dy - dh / 2, dw, dh);
  g.strokeStyle = 'rgba(0,0,0,.65)'; g.lineWidth = 7; g.strokeRect(dx - dw / 2, dy - dh / 2, dw, dh);
  const sh = g.createLinearGradient(0, dy - dh / 2, 0, dy + dh / 2); sh.addColorStop(0, 'rgba(0,0,0,.35)'); sh.addColorStop(.25, 'rgba(0,0,0,0)');
  g.fillStyle = sh; g.fillRect(dx - dw / 2, dy - dh / 2, dw, dh);
  g.fillStyle = '#16161a'; g.font = `600 ${0.1 * u}px "Inter", Arial, sans-serif`; g.textBaseline = 'middle'; g.fillText(String(dateNumber), dx, dy + 3);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  return t;
}

function engravingTexture(caseHex, engraving) {
  const S = 1024, [c, g] = canvas2d(S, S);
  const base = new THREE.Color(caseHex), l = base.clone().offsetHSL(0, 0, 0.12), d = base.clone().offsetHSL(0, 0, -0.1);
  g.fillStyle = '#' + base.getHexString(); g.fillRect(0, 0, S, S);
  for (let r = 6; r < S / 2; r += 3) {          // brushed concentric finish
    g.strokeStyle = rand() > .5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.05)';
    g.beginPath(); g.arc(S / 2, S / 2, r, 0, TAU); g.stroke();
  }
  const text = (str, y, size, style, color = 'rgba(30,30,30,.9)') => {
    g.font = `${style} ${size}px "Cormorant Garamond", Georgia, serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#' + l.getHexString(); g.fillText(str, S / 2 - 1.5, y - 1.5);   // lit edge
    g.fillStyle = color; g.fillText(str, S / 2, y);                                  // cut
  };
  g.strokeStyle = '#' + d.getHexString(); g.lineWidth = 3;
  g.beginPath(); g.arc(S / 2, S / 2, S * 0.43, 0, TAU); g.stroke();
  text('HANDCRAFTED  ·  SPANISH FORK, UTAH  ·  USA', S * 0.2, 28, '600', 'rgba(30,30,30,.7)');
  text('No. 0001', S * 0.8, 38, '600', 'rgba(30,30,30,.7)');
  const lines = engraving ? engraving.split('\n') : [];
  if (!lines.length) text('Your engraving here', S / 2, 64, 'italic', 'rgba(30,30,30,.28)');
  lines.forEach((ln, i) => {
    let size = 96; g.font = `italic ${size}px "Cormorant Garamond", Georgia, serif`;
    while (g.measureText(ln).width > S * 0.68 && size > 30) { size -= 4; g.font = `italic ${size}px "Cormorant Garamond", Georgia, serif`; }
    text(ln, S / 2 + (i - (lines.length - 1) / 2) * 120, size, 'italic');
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// ---------------------------------------------------------------- geometry helpers
const lathe = (pts, seg = 160) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg).rotateX(Math.PI / 2);   // axis becomes +Z

function gearGeometry(r, teeth, depth) {
  const s = new THREE.Shape(), d = TAU / teeth;
  for (let t = 0; t < teeth; t++) {
    const a = t * d;
    [[0, .84], [.2, 1], [.5, 1], [.7, .84]].forEach(([f, k], i) => {
      const x = Math.cos(a + f * d) * r * k, y = Math.sin(a + f * d) * r * k;
      (t === 0 && i === 0) ? s.moveTo(x, y) : s.lineTo(x, y);
    });
  }
  s.holes.push(new THREE.Path().absarc(0, 0, r * 0.2, 0, TAU, true));
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
}

// Faceted watch hand: a raised ridge down the middle with sloping sides, so light breaks across it like a real polished hand.
function facetedHand(chain, tail, length, ridge) {
  const A = [0, -tail, ridge], B = [0, length, ridge], tris = [];
  const right = chain.map(([x, y]) => [x, y, 0]), left = chain.map(([x, y]) => [-x, y, 0]);
  const fan = (side, flip) => {
    for (let i = 0; i < side.length - 1; i++) tris.push(...(flip ? [A, side[i + 1], side[i]] : [A, side[i], side[i + 1]]));
    tris.push(...(flip ? [A, B, side[side.length - 1]] : [A, side[side.length - 1], B]));
  };
  fan(right, false); fan(left, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  g.computeVertexNormals(); return g;
}
const HAND_SHAPES = {
  dauphine: (L, w) => [[[w * 1.5, .22 * L]], .12],
  baton:    (L, w) => [[[w, -.1], [w, L * .98]], .1],
  sword:    (L, w) => [[[w * .8, 0.1 * L], [w * 1.5, .58 * L]], .12],
};

// The centre line a strap follows from the lugs: it runs straight, then curves back behind the wrist.
function pathFrames(len, bend, segs) {
  const frames = []; let y = 0, z = 0;
  for (let i = 0; i <= segs; i++) { const s = i / segs, th = bend * s * s + 0.04 * s; frames.push({ s, th, y, z }); y += Math.cos(th) * len / segs; z -= Math.sin(th) * len / segs; }
  return frames;
}
const frameAt = (frames, s) => {
  const f = Math.min(frames.length - 1.0001, Math.max(0, s * (frames.length - 1))), i = Math.floor(f), t = f - i, a = frames[i], b = frames[i + 1];
  return { y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, th: a.th + (b.th - a.th) * t };
};

// Pattern textures for the non-leather straps
function strapTextures(type, ss) {
  const mk = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  if (type === 'rubber') {          // small raised diamonds, like a molded watch strap
    const [c, g] = canvas2d(128, 128); g.fillStyle = '#6a6a6a'; g.fillRect(0, 0, 128, 128);
    for (let y = -1; y < 9; y++) for (let x = -1; x < 9; x++) {
      g.save(); g.translate(x * 16 + (y % 2 ? 8 : 0) + 8, y * 16 + 8); g.rotate(Math.PI / 4);
      const gr = g.createRadialGradient(0, 0, 1, 0, 0, 8); gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#8a8a8a');
      g.fillStyle = gr; g.fillRect(-5, -5, 10, 10); g.restore();
    }
    const b = mk(c); b.repeat.set(5, 12); return { bump: b };
  }
  if (type === 'canvas' || type === 'nato') {   // woven threads
    const [c, g] = canvas2d(64, 64); g.fillStyle = '#808080'; g.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 4) for (let x = 0; x < 64; x += 4) {
      const over = ((x + y) / 4) % 2 === 0; g.fillStyle = over ? '#e8e8e8' : '#505050';
      g.fillRect(x + (over ? 0 : 1), y + (over ? 1 : 0), over ? 4 : 3, over ? 3 : 4);
    }
    const b = mk(c); b.repeat.set(type === 'nato' ? 30 : 16, type === 'nato' ? 60 : 32);
    if (type === 'canvas') return { bump: b };
    const [cc, cg] = canvas2d(256, 8); cg.fillStyle = ss.hex || '#4d5236'; cg.fillRect(0, 0, 256, 8);
    cg.fillStyle = ss.hex2 || '#c9b98a'; cg.fillRect(100, 0, 8, 8); cg.fillRect(148, 0, 8, 8);   // two stripes down the length
    const col = mk(cc, true); col.wrapS = col.wrapT = THREE.ClampToEdgeWrapping; return { bump: b, color: col };
  }
  if (type === 'mesh') {            // milanese weave
    const [c, g] = canvas2d(64, 64); g.fillStyle = '#707070'; g.fillRect(0, 0, 64, 64); g.lineWidth = 3;
    for (let k = -64; k < 128; k += 8) { g.strokeStyle = '#f0f0f0'; g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 64, 64); g.stroke(); g.strokeStyle = '#303030'; g.beginPath(); g.moveTo(k, 64); g.lineTo(k + 64, 0); g.stroke(); }
    const b = mk(c); b.repeat.set(10, 26); return { bump: b };
  }
  return {};
}

// Link bracelet: instanced rounded links that follow the strap path. Oyster = 3 columns, jubilee = 5 staggered columns.
function braceletGroup(style, outerHex, centerHex, frames, w0, w1, len, isLong) {
  const g = new THREE.Group(), pitch = 0.158, linkLen = 0.148, linkT = 0.09;
  const cols = style === 'jubilee' ? [.18, .18, .22, .18, .18] : [.29, .40, .29], gapF = style === 'jubilee' ? .012 : .014;
  const unit = new RoundedBoxGeometry(1, 1, 1, 4, 0.11);
  const outerMat = metal(outerHex, .26, { envMapIntensity: 1.5, emissive: outerHex, emissiveIntensity: .1 }),
    centerMat = metal(centerHex, .24, { envMapIntensity: 1.6, emissive: centerHex, emissiveIntensity: .14 });   // a little self-light so flat polished links never read as black
  const n = Math.floor(len / pitch), M = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), e = new THREE.Euler();
  let x0 = 0;
  cols.forEach((cw, ci) => {
    const centerIdx = (cols.length - 1) / 2, isCenter = ci === centerIdx, stagger = style === 'jubilee' && ci % 2 === 1 ? 0.5 : 0;
    const mesh = new THREE.InstancedMesh(unit, isCenter ? centerMat : outerMat, n); let k = 0;
    const cx = x0 + cw / 2 - 0.5; x0 += cw + gapF;               // column centre as a fraction of the local width
    for (let i = 0; i < n; i++) {
      const s = ((i + 0.5 + stagger) * pitch) / len; if (s > 1) break;
      const f = frameAt(frames, s), w = w0 + (w1 - w0) * s;
      e.set(-f.th, 0, 0); q.setFromEuler(e);
      M.compose(pos.set(cx * w, f.y, f.z), q, sc.set(cw * w, linkLen, linkT)); mesh.setMatrixAt(k++, M);
    }
    mesh.count = k; g.add(mesh);
  });
  // clasp piece at the free end
  const end = frameAt(frames, 0.985), clasp = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 1, 4, 0.2), metal(centerHex, .14));
  clasp.scale.set(w1 * .98, .26, .12); clasp.rotation.x = -end.th; clasp.position.set(0, end.y, end.z); g.add(clasp);
  return g;
}

// Gem setting
const GEM_COLORS = { diamond: 0xffffff, sapphire: 0x1d3f9e, ruby: 0xb0102a, emerald: 0x0c7a4a };
function gemMaterial(stone) {
  const base = { roughness: 0.03, metalness: 0, clearcoat: 1, flatShading: true, side: THREE.DoubleSide };
  if (stone === 'diamond') return new THREE.MeshPhysicalMaterial({ ...base, color: 0xffffff, iridescence: 1, iridescenceIOR: 1.8, iridescenceThicknessRange: [180, 520], envMapIntensity: 5, emissive: 0x15161c });
  const c = GEM_COLORS[stone] ?? 0xffffff;
  return new THREE.MeshPhysicalMaterial({ ...base, color: c, emissive: c, emissiveIntensity: .24, envMapIntensity: 4 });
}
function gemGeometry() {            // round brilliant: pointed pavilion, girdle, crown, flat table (profile in radius, height)
  const pts = [[0, -.62], [.5, -.18], [1, 0], [1, .06], [.72, .3], [.55, .3], [0, .3]];
  return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 10).rotateX(Math.PI / 2);
}
// Place stones, each in a small metal setting ring, at the given positions.
function placeStones(group, stone, points, size, ringMat) {
  const stones = new THREE.InstancedMesh(gemGeometry(), gemMaterial(stone), points.length);
  const rings = new THREE.InstancedMesh(new THREE.TorusGeometry(1, .17, 8, 24), ringMat, points.length);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), z = new THREE.Vector3(0, 0, 1), p = new THREE.Vector3();
  points.forEach((pt, i) => {
    q.setFromAxisAngle(z, rand() * TAU);
    M.compose(p.set(pt[0], pt[1], pt[2] + size * 0.04), q, sc.set(size, size, size)); stones.setMatrixAt(i, M);
    M.compose(p.set(pt[0], pt[1], pt[2] + size * 0.02), new THREE.Quaternion(), sc.set(size * 1.2, size * 1.2, size * 1.2)); rings.setMatrixAt(i, M);
  });
  group.add(rings, stones);
}

// Micro scratches and faint smudges: perfectly clean metal is the biggest giveaway of a render
function scratchTexture() {
  const S = 512, [c, g] = canvas2d(S, S);
  g.fillStyle = '#d2d2d2'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 26; i++) {            // soft uneven haze, like a lightly handled finish
    const x = rand() * S, y = rand() * S, r = 30 + rand() * 90, gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,.10)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.lineCap = 'round';
  for (let i = 0; i < 520; i++) {
    const x = rand() * S, y = rand() * S, a = rand() * TAU, l = 8 + rand() * 90;
    g.strokeStyle = `rgba(255,255,255,${.12 + rand() * .4})`; g.lineWidth = .5 + rand() * .9;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}

// Height map for the dial: raised printing, fine sunburst rays and guilloche, a recessed date window
function dialBump(sunburst) {
  const S = 1024, [c, g] = canvas2d(S, S), R = S / 2, u = R / 0.85;
  g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
  if (sunburst) {
    for (let i = 0; i < 900; i++) {
      const a = rand() * TAU, v = rand() > .5 ? 255 : 0;
      g.strokeStyle = `rgba(${v},${v},${v},${.05 + rand() * .08})`; g.lineWidth = 1 + rand() * 1.6;
      g.beginPath(); g.moveTo(R + Math.cos(a) * 30, R + Math.sin(a) * 30); g.lineTo(R + Math.cos(a) * R, R + Math.sin(a) * R); g.stroke();
    }
    for (let r = 4; r < R; r += 4) { g.strokeStyle = (r / 4) % 2 ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.10)'; g.lineWidth = 1; g.beginPath(); g.arc(R, R, r, 0, TAU); g.stroke(); }
  }
  g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.textAlign = 'center';
  g.font = `600 ${0.15 * u}px "Cormorant Garamond", Georgia, serif`; g.fillText('JARED', R, R - 0.34 * u);
  g.font = `500 ${0.043 * u}px "Inter", Arial, sans-serif`; g.fillText('W A T C H W O R K S', R, R - 0.25 * u);
  g.font = `500 ${0.034 * u}px "Inter", Arial, sans-serif`; g.fillText('A U T O M A T I C', R, R + 0.34 * u);
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * TAU, big = i % 5 === 0, r1 = 0.80 * u, r2 = (big ? 0.745 : 0.765) * u;
    g.lineWidth = big ? 4 : 2; g.beginPath(); g.moveTo(R + Math.sin(a) * r1, R - Math.cos(a) * r1); g.lineTo(R + Math.sin(a) * r2, R - Math.cos(a) * r2); g.stroke();
  }
  g.fillStyle = '#000'; g.fillRect(R + 0.52 * u - 0.1 * u, R - 0.0675 * u, 0.2 * u, 0.135 * u);      // date window sits below the dial surface
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
}

function roundedRectShape(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}

// Final "camera" grade: a trace of lens colour fringing, vignette, film grain and a gentle S-curve
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, res: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time; uniform vec2 res; varying vec2 vUv;
    void main() {
      vec2 c = vUv - 0.5; float d = dot(c, c);
      vec2 off = c * d * 0.010;
      vec4 s = texture2D(tDiffuse, vUv);
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, s.g, texture2D(tDiffuse, vUv - off).b);
      col *= 1.0 - smoothstep(0.16, 0.62, d * 2.0) * 0.36;
      float n = fract(sin(dot(vUv * res + fract(time) * 100.0, vec2(12.9898, 78.233))) * 43758.5453);
      col += (n - 0.5) * 0.018 * (0.3 + 0.7 * s.a);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.16);
      gl_FragColor = vec4(max(col, 0.0), s.a);
    }`,
};

// Strap swept along a gentle backward curve with a rounded cross-section (looks like thick leather, not a flat slab).
function strapGeometry(len, w0, w1, t, bend, segs = 56, ring = 32) {
  const pos = [], uv = [], idx = [], col = [], frames = pathFrames(len, bend, segs);
  const n = 7;
  frames.forEach((f) => {
    const w = w0 + (w1 - w0) * f.s;
    for (let j = 0; j < ring; j++) {
      const a = (j / ring) * TAU, c = Math.cos(a), sn = Math.sin(a);
      const x = Math.sign(c) * Math.pow(Math.abs(c), 2 / n) * w / 2, k = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n) * t / 2;
      pos.push(x, f.y + k * Math.sin(f.th), f.z + k * Math.cos(f.th)); uv.push(x / 0.9 + 0.5, f.s * len / 0.9);
      const shade = (0.5 + 0.5 * Math.min(1, f.s / 0.10)) * (1 - 0.24 * Math.pow(Math.abs(x) / (w / 2), 6)); col.push(shade, shade, shade);
    }
  });
  for (let i = 0; i < segs; i++) for (let j = 0; j < ring; j++) {
    const a = i * ring + j, b = i * ring + (j + 1) % ring, c = (i + 1) * ring + j, d = (i + 1) * ring + (j + 1) % ring;
    idx.push(a, c, b, b, c, d);
  }
  const last = frames[segs], cap = pos.length / 3; pos.push(0, last.y, last.z); uv.push(.5, last.s * len / 0.9); col.push(1, 1, 1);
  for (let j = 0; j < ring; j++) idx.push(segs * ring + j, cap, segs * ring + (j + 1) % ring);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return { geometry: g, frames };
}

function lugGeometry(side) {      // side: +1 top, -1 bottom. Smooth spline profile in (Y, Z), extruded across X, tapered toward the tip.
  const ctrl = [[0.82, .172], [1.0, .15], [1.22, .105], [1.38, .015], [1.465, -.085], [1.47, -.155], [1.40, -.215], [1.22, -.235], [1.0, -.255], [0.84, -.29]]
    .map(([y, z]) => new THREE.Vector3(y, z, 0));
  const pts = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal').getPoints(36);
  const sh = new THREE.Shape(); pts.forEach((p, i) => (i ? sh.lineTo(side * p.x, p.y) : sh.moveTo(side * p.x, p.y)));
  const depth = 0.11, g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelSize: .03, bevelThickness: .03, bevelSegments: 5, curveSegments: 6 });
  g.translate(0, 0, -depth / 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {                // narrow the lug toward its tip
    const t = Math.min(1, Math.max(0, (Math.abs(pos.getX(i)) - 0.9) / 0.55));
    pos.setZ(i, pos.getZ(i) * (1 - 0.32 * t));
  }
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1));   // (x',y',z') -> (z',x',y')
  return toCreasedNormals(g, 0.75);
}

function knurledCrown() {
  const sh = new THREE.Shape(), teeth = 44;
  for (let i = 0; i < teeth * 2; i++) { const a = (i / (teeth * 2)) * TAU, r = i % 2 ? .108 : .122; (i ? sh.lineTo : sh.moveTo).call(sh, Math.cos(a) * r, Math.sin(a) * r); }
  const g = new THREE.ExtrudeGeometry(sh, { depth: .2, bevelEnabled: true, bevelSize: .01, bevelThickness: .02, bevelSegments: 2 });
  g.translate(0, 0, -.1); g.rotateY(Math.PI / 2); return toCreasedNormals(g, 0.6);
}

// ---------------------------------------------------------------- the viewer
export function createViewer(canvas, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(studioEnvironment(), 0.03).texture;
  new RGBELoader().load('/static/vendor/studio.hdr', (tex) => {        // real photo-studio lighting (CC0, Poly Haven)
    tex.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = pmrem.fromEquirectangular(tex).texture; tex.dispose();
  }, undefined, () => { /* keep the built-in studio if the file is missing */ });
  const key = new THREE.DirectionalLight(0xfff1dc, 1.5); key.position.set(3, 4.5, 6.5); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 1, far: 18 });
  key.shadow.bias = -0.0003; key.shadow.normalBias = 0.015; key.shadow.radius = 5; scene.add(key);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.fromArray(opts.cameraStart || [2.6, 1.2, 7]);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.07, enablePan: false, minDistance: 3.5, maxDistance: 16,
    enableZoom: opts.zoom !== false, autoRotateSpeed: opts.rotateSpeed ?? 1.6 });
  controls.autoRotate = !!opts.autoRotate;

  // ---- quality: HD = depth of field + bloom + camera grade, Standard = plain render (for slower machines)
  const qs = new URLSearchParams(location.search).get('quality'), stored = (() => { try { return localStorage.getItem('jw_quality'); } catch { return null; } })();
  const userChose = !!(qs || stored);
  let hd = (qs || stored || opts.quality || 'hd') !== 'std';
  let composer = null, bokeh = null, bloom = null, grade = null, perf = { n: 0, sum: 0 };
  function ensureComposer() {
    if (composer) return true;
    try {
      const half = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
      const rt = new THREE.WebGLRenderTarget(2, 2, { type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: 4 });
      composer = new EffectComposer(renderer, rt);
      composer.addPass(new RenderPass(scene, camera));
      bokeh = new BokehPass(scene, camera, { focus: 9, aperture: 0.0032, maxblur: 0.009 }); composer.addPass(bokeh);
      bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.1, 0.35, 3.2); composer.addPass(bloom);
      // add the glow's colour only: the stock pass also adds its alpha, which would turn the transparent canvas opaque
      Object.assign(bloom.blendMaterial, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
        blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
      composer.addPass(new OutputPass());
      grade = new ShaderPass(GradeShader); composer.addPass(grade);
      size();
      return true;
    } catch (e) { console.warn('HD rendering unavailable, using standard', e); composer = null; hd = false; return false; }
  }

  const root = new THREE.Group(); scene.add(root);
  let parts = {}, anim = [], hands = null, labels = [];
  let explode = 0, explodeTarget = 0, tween = null, selection = DEFAULT_SELECTION, engraving = '';
  const hover = { cat: null };

  const EXPLODE = {
    caseback: [0, 0, -2.6], movement: [0, 0, -1.3], case: [0, 0, 0], dial: [0, 0, 0.8],
    hands: [0, 0, 1.6], crystal: [0, 0, 2.4], crown: [0.9, 0, 0], strapTop: [0, 0.9, 0], strapBottom: [0, -0.9, 0],
  };

  function clear() {
    root.traverse((o) => {
      o.geometry?.dispose();
      [].concat(o.material || []).forEach((m) => { m.map?.dispose(); m.bumpMap?.dispose(); m.roughnessMap?.dispose(); m.dispose(); });
    });
    root.clear(); parts = {}; anim = []; hands = null;
    labels.forEach((l) => l.el.remove()); labels = [];
  }

  function add(name, group, base, labelText, category, anchor = [0, 0, 0]) {
    group.userData = { base: new THREE.Vector3(...base), cat: category };
    group.position.copy(group.userData.base);
    root.add(group); parts[name] = group;
    if (labelText && opts.labelsEl) {
      const el = document.createElement('button');
      el.className = 'part-label'; el.type = 'button';
      el.innerHTML = '<i></i><span></span>'; el.querySelector('span').textContent = labelText;
      el.addEventListener('click', () => opts.onLabelClick?.(category));
      opts.labelsEl.appendChild(el);
      labels.push({ el, group, anchor: new THREE.Vector3(...anchor) });
    }
    return group;
  }

  function build() {
    clear();
    const cs = selection.case.visual, ds = selection.dial.visual, hs = selection.hands.visual, ss = selection.strap.visual;
    const S = (cs.size || 40) / 40;
    const caseRough = cs.rough ?? 0.2;
    const scratch = scratchTexture(); scratch.repeat.set(3, 1);
    const polished = () => metal(cs.hex, Math.min(0.12, caseRough) / .82, { side: THREE.DoubleSide, roughnessMap: scratch });
    const brushedBump_ = brushedBump();
    const flankMat = () => metal(cs.hex, Math.max(0.3, caseRough + 0.14) / .82, { side: THREE.DoubleSide, bumpMap: brushedBump_, bumpScale: 0.6, roughnessMap: scratch });
    const dark = lum(ds.hex) < 0.45;
    const markerHex = hs.hex || (dark ? '#e8e0c8' : '#2a2a2e');
    const inkHex = dark ? 'rgba(235,228,210,1)' : 'rgba(30,30,34,1)';
    const grain = ss.grain || (/alligator|croc/i.test(selection.strap.name) ? 'croc' : 'calf');

    // Case: brushed flanks, polished chamfer and bezel, sculpted lugs
    const caseG = new THREE.Group();
    caseG.add(new THREE.Mesh(lathe([[.975, -.30], [.995, -.275], [1.004, -.20], [1.007, -.05], [1.003, .08], [.994, .14]]), flankMat()));
    caseG.add(new THREE.Mesh(lathe([[.994, .14], [.982, .17], [.965, .205], [.955, .225]]), polished()));
    const bzG = selection.bezelgems;
    caseG.add(new THREE.Mesh(lathe(bzG ? [[.955, .225], [.952, .252], [.943, .262], [.872, .262], [.858, .22], [.857, .10]]
                                   : [[.955, .225], [.948, .248], [.925, .256], [.885, .254], [.862, .215], [.857, .10]]), polished()));
    [1, -1].forEach((sy) => [-1, 1].forEach((sx) => {
      const lug = new THREE.Mesh(lugGeometry(sy), flankMat()); lug.position.x = sx * 0.525; caseG.add(lug);
    }));
    if (bzG) {                                   // gem-set bezel
      const cnt = bzG.visual.count || 48, pts = [];
      for (let i = 0; i < cnt; i++) { const a = (i / cnt) * TAU; pts.push([Math.sin(a) * .908, Math.cos(a) * .908, .262]); }
      placeStones(caseG, bzG.visual.stone || 'diamond', pts, .029, polished());
    }
    caseG.scale.setScalar(S);
    add('case', caseG, [0, 0, 0], 'Case · ' + selection.case.name, 'case', [0, -1.5, 0]);

    // Caseback with engraving
    const cb = new THREE.Group();
    cb.add(new THREE.Mesh(lathe([[.0, -.03], [.93, -.03], [.972, -.015], [.978, .03], [.0, .03]], 128), flankMat()));
    const plate = new THREE.Mesh(new THREE.CircleGeometry(.86, 96), new THREE.MeshStandardMaterial({
      map: engravingTexture(cs.hex, engraving), metalness: .85, roughness: .38, envMapIntensity: 1.1 }));
    plate.rotation.y = Math.PI; plate.position.z = -.031;
    cb.add(plate);
    const screwMat = metal('#9b9ea5', .38), screwGeo = new THREE.CylinderGeometry(.03, .03, .02, 6).rotateX(Math.PI / 2);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + Math.PI / 6, sc = new THREE.Mesh(screwGeo, screwMat); sc.position.set(Math.sin(a) * .915, Math.cos(a) * .915, -.04); cb.add(sc); }
    cb.scale.setScalar(S);
    add('caseback', cb, [0, 0, -.33], 'Engraved caseback', 'engraving', [0, -1.2, 0]);

    // Movement
    const mv = new THREE.Group();
    const brass = () => metal('#b8934a', .35), steel = () => metal('#cfd3d8', .25), gold = () => metal('#e0b85a', .22);
    mv.add(new THREE.Mesh(new THREE.CylinderGeometry(.8, .8, .06, 96).rotateX(Math.PI / 2), brass()));
    [[-.28, .22, .3, 18, steel, 1], [.2, .34, .2, 14, gold, -1.29], [.3, -.12, .33, 20, steel, -0.9], [-.32, -.36, .17, 12, gold, 1.5]]
      .forEach(([x, y, r, n, m, sp]) => {
        const gear = new THREE.Mesh(gearGeometry(r, n, .035), m()); gear.position.set(x, y, .03); mv.add(gear); anim.push({ o: gear, s: sp * .4 });
        const ruby = new THREE.Mesh(new THREE.SphereGeometry(.035, 16, 12), new THREE.MeshStandardMaterial({ color: '#b0102a', metalness: .2, roughness: .15, emissive: '#40000a' })); ruby.position.set(x, y, .09); mv.add(ruby);
      });
    const bal = new THREE.Group(); bal.position.set(-.2, -.02, .08);
    bal.add(new THREE.Mesh(new THREE.TorusGeometry(.2, .018, 12, 48), gold()));
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(.4, .02, .02), gold()); bal.add(spoke, spoke.clone().rotateZ(Math.PI / 2));
    mv.add(bal); anim.push({ o: bal, osc: 1.2 });
    const bridge = new THREE.Mesh(new THREE.CylinderGeometry(.78, .78, .035, 64, 1, false, 0, 1.4).rotateX(-Math.PI / 2), steel());
    bridge.position.z = .09; bridge.rotation.z = -.5; mv.add(bridge);
    for (let i = 0; i < 3; i++) {
      const sc = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, .02, 16).rotateX(Math.PI / 2), metal('#5a5f66', .3));
      sc.position.set(Math.cos(-.15 - i * .5) * .62, Math.sin(-.15 - i * .5) * .62, .115); mv.add(sc);
    }
    const rotor = new THREE.Group(); rotor.position.z = .14;
    const rs = new THREE.Shape(); rs.absarc(0, 0, .74, 0, Math.PI * .75, false); rs.absarc(0, 0, .12, Math.PI * .75, 0, true);
    rotor.add(new THREE.Mesh(new THREE.ExtrudeGeometry(rs, { depth: .025, bevelEnabled: false }), gold()));
    mv.add(rotor); anim.push({ o: rotor, s: .35 });
    mv.scale.setScalar(S);
    add('movement', mv, [0, 0, -.12], selection.movement.name, 'movement', [0, 1.2, 0]);

    // Dial: printed sunburst face, applied faceted indices, sloped rehaut
    const dial = new THREE.Group();
    const dtex = dialTexture(ds.hex, (ds.metal ?? .4) >= 0.3, inkHex, markerHex, new Date().getDate());
    dial.add(new THREE.Mesh(new THREE.CircleGeometry(.85, 128), new THREE.MeshPhysicalMaterial({
      map: dtex, bumpMap: dialBump((ds.metal ?? .4) >= 0.3), bumpScale: .45, metalness: .15, roughness: .46, clearcoat: .3, clearcoatRoughness: .3, envMapIntensity: 1.1 })));
    dial.add(new THREE.Mesh(lathe([[.85, .0], [.875, .045], [.9, .13]], 128), new THREE.MeshStandardMaterial({ color: new THREE.Color(ds.hex).multiplyScalar(.55), roughness: .5, metalness: .3, side: THREE.DoubleSide })));
    const light = (hex) => new THREE.Color(hex).lerp(new THREE.Color(0xffffff), .28);
    const idxMat = metal(light(markerHex), .16, { emissive: light(markerHex), emissiveIntensity: .28 }), kind = ds.marker || 'baton';
    const dg = selection.dialgems;
    for (let i = 0; i < 12; i++) {
      if (i === 3 || dg) continue;                    // the date window sits here; gem markers replace the bars
      const a = (i / 12) * TAU, big = i % 3 === 0;
      let m;
      if (kind === 'dot' || (kind === 'mixed' && !big)) m = new THREE.Mesh(new THREE.SphereGeometry(.045, 24, 12).scale(1, 1, .45), idxMat);
      else {
        const w = big ? .05 : .034, h = big ? .17 : .13, sh = new THREE.Shape(); sh.moveTo(-w / 2, -h / 2); sh.lineTo(w / 2, -h / 2); sh.lineTo(w / 2, h / 2); sh.lineTo(-w / 2, h / 2); sh.closePath();
        m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: .012, bevelEnabled: true, bevelSize: .008, bevelThickness: .01, bevelSegments: 1 }), idxMat);
      }
      m.position.set(Math.sin(a) * .655, Math.cos(a) * .655, .012); m.rotation.z = -a; dial.add(m);
    }
    if (dg) {
      const pts = [];
      for (let i = 0; i < 12; i++) if (i !== 3) { const a = (i / 12) * TAU; pts.push([Math.sin(a) * .655, Math.cos(a) * .655, .012]); }
      placeStones(dial, dg.visual.stone || 'diamond', pts, .042, idxMat);
    }
    {                                              // polished frame around the date window, and a flange around the dial edge
      const fs = roundedRectShape(.235, .17, .016); fs.holes.push(roundedRectShape(.205, .14, .008));
      const fr = new THREE.Mesh(new THREE.ExtrudeGeometry(fs, { depth: .008, bevelEnabled: true, bevelSize: .004, bevelThickness: .004, bevelSegments: 2 }), idxMat);
      fr.position.set(.52, 0, .002); dial.add(fr);
      const fl = new THREE.Mesh(new THREE.TorusGeometry(.842, .008, 8, 160), idxMat); fl.position.z = .008; dial.add(fl);
    }
    dial.scale.setScalar(S);
    add('dial', dial, [0, 0, .06], 'Dial · ' + selection.dial.name, 'dial', [0, 1.2, 0]);

    // Hands
    const hg = new THREE.Group(), handMat = () => { const c = new THREE.Color(hs.hex).lerp(new THREE.Color(0xffffff), .28); return metal(c, .2, { flatShading: true, side: THREE.DoubleSide, envMapIntensity: 1.8, emissive: c, emissiveIntensity: .26 }); };
    const style = hs.style || 'baton';
    const mk = (L, w, z) => {
      const [chain, ridge] = HAND_SHAPES[style](L, w), m = new THREE.Mesh(facetedHand(chain, .13, L, ridge * .2), handMat());
      const p = new THREE.Group(); m.position.z = z; p.add(m); hg.add(p); return p;
    };
    const hour = mk(.47, .035, 0), minute = mk(.74, .03, .02);
    const sec = new THREE.Group(), sm = new THREE.Mesh(new THREE.BoxGeometry(.008, .86, .006), metal('#d8d4c8', .25)); sm.position.set(0, .28, .045); sec.add(sm);
    const cw = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, .008, 20).rotateX(Math.PI / 2), metal('#d8d4c8', .25)); cw.position.set(0, -.12, .045); sec.add(cw); hg.add(sec);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(.04, .045, .07, 32).rotateX(Math.PI / 2), handMat()); cap.position.z = .035; hg.add(cap);
    hg.scale.setScalar(S); hands = { hour, minute, sec };
    add('hands', hg, [0, 0, .1], 'Hands · ' + selection.hands.name, 'hands', [0, -1.2, 0]);

    // Crystal (domed sapphire)
    const R = 5.4, th = Math.asin(.88 / R);
    const crystal = new THREE.Mesh(new THREE.SphereGeometry(R, 128, 32, 0, TAU, 0, th).rotateX(Math.PI / 2).translate(0, 0, -(R - .085)),
      new THREE.MeshPhysicalMaterial({ color: 0xe8f4ff, transparent: true, opacity: .05, roughness: 0, metalness: 0, clearcoat: 1, clearcoatRoughness: 0,
        envMapIntensity: 1.1, side: THREE.DoubleSide, depthWrite: false }));
    crystal.userData.noShadow = true;
    const cg = new THREE.Group(); cg.add(crystal); cg.scale.setScalar(S);
    add('crystal', cg, [0, 0, .245], 'Sapphire crystal', null, [0, 1.2, 0]);

    // Crown
    const crown = new THREE.Group();
    crown.add(new THREE.Mesh(knurledCrown(), polished()));
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(.045, .05, .14, 20).rotateZ(Math.PI / 2), flankMat()); stem.position.x = -.16; crown.add(stem);
    add('crown', crown, [1.08 * S + .08, 0, .0], 'Signed crown', null, [0.3, 0.6, 0]);

    // Straps: leather, rubber, nylon, canvas, link bracelets and mesh
    const type = ss.type || 'leather', LEN = 2.0;
    const tx = type === 'leather' ? leatherTextures(grain) : strapTextures(type, ss);
    const dims = { rubber: [.13, .86, .68], nato: [.05, .84, .84], canvas: [.105, .84, .64], mesh: [.045, .84, .7] }[type] || [.115, .84, .64];
    const strapMat = () => {
      if (type === 'rubber') return new THREE.MeshStandardMaterial({ color: ss.hex, roughness: .66, metalness: 0, bumpMap: tx.bump, bumpScale: 1.2, side: THREE.DoubleSide, envMapIntensity: .8 });
      if (type === 'nato') return new THREE.MeshStandardMaterial({ color: 0xffffff, map: tx.color, roughness: .95, metalness: 0, bumpMap: tx.bump, bumpScale: 1.0, side: THREE.DoubleSide, envMapIntensity: .35 });
      if (type === 'canvas') return new THREE.MeshStandardMaterial({ color: ss.hex, roughness: .92, metalness: 0, bumpMap: tx.bump, bumpScale: 1.0, side: THREE.DoubleSide, envMapIntensity: .4 });
      if (type === 'mesh') return metal(ss.hex, .34, { bumpMap: tx.bump, bumpScale: .5, side: THREE.DoubleSide, envMapIntensity: 1.5 });
      return new THREE.MeshPhysicalMaterial({ color: ss.hex, roughness: grain === 'croc' ? .36 : .62, clearcoat: grain === 'croc' ? .25 : 0, metalness: 0, map: tx.color, bumpMap: tx.bump,
        bumpScale: grain === 'croc' ? 0.7 : 1.2, side: THREE.DoubleSide, envMapIntensity: .9 });
    };
    const strap = (dir) => {
      const g = new THREE.Group(), [t, w0, w1] = dims;
      if (type === 'oyster' || type === 'jubilee') {
        g.add(braceletGroup(type, ss.hex, ss.hex2 || ss.hex, pathFrames(LEN, .9, 56), .84, .64, LEN, dir < 0));
        return g;
      }
      const { geometry, frames } = strapGeometry(LEN, w0, w1, t, .9);
      const sm = strapMat(); sm.vertexColors = true; g.add(new THREE.Mesh(geometry, sm));
      if (type === 'leather' || type === 'canvas') {          // hand stitching
        const dash = new THREE.InstancedMesh(new THREE.BoxGeometry(.028, .05, .006), new THREE.MeshStandardMaterial({ color: ss.stitch || '#ddd', roughness: .85, metalness: 0 }), 70);
        const M = new THREE.Matrix4(), N = frames.length - 1; let k = 0;
        for (const sd of [-1, 1]) for (let i = 0; i < 35; i++) {
          const f = frames[Math.round((0.04 + (i / 34) * 0.92) * N)], w = w0 + (w1 - w0) * f.s, off = t / 2 + 0.003;
          M.makeRotationX(-f.th).setPosition(sd * (w / 2 - .06), f.y + off * Math.sin(f.th), f.z + off * Math.cos(f.th)); dash.setMatrixAt(k++, M);
        }
        g.add(dash);
      }
      if (dir < 0 && type !== 'nato' && type !== 'mesh') for (let i = 0; i < 6; i++) {         // adjustment holes on the long strap
        const f = frames[Math.round((0.42 + i * 0.09) * (frames.length - 1))], off = t / 2 + .003;
        const h = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, .005, 20).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#0a0706', roughness: 1 }));
        h.rotation.x = -f.th; h.position.set(0, f.y + off * Math.sin(f.th), f.z + off * Math.cos(f.th)); g.add(h);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(.031, .006, 8, 20), new THREE.MeshStandardMaterial({ color: ss.hex, roughness: .5 }));
        rim.rotation.x = -f.th; rim.position.copy(h.position); g.add(rim);
      }
      return g;
    };
    const top = strap(1), bottom = strap(-1); bottom.rotation.z = Math.PI;
    const topW = new THREE.Group(), botW = new THREE.Group(); topW.add(top); botW.add(bottom);
    add('strapTop', topW, [0, 1.3 * S, -.1], 'Strap · ' + selection.strap.name, 'strap', [0, 1.2, 0]);
    add('strapBottom', botW, [0, -1.3 * S, -.1], null, 'strap');

    root.traverse((o) => { if (o.isMesh) { const skip = o.userData.noShadow; o.castShadow = !skip; o.receiveShadow = !skip; } });
    applyExplode(); applyHover();
  }

  function applyExplode() {
    for (const [name, g] of Object.entries(parts)) {
      const v = EXPLODE[name] || [0, 0, 0];
      g.position.set(g.userData.base.x + v[0] * explode, g.userData.base.y + v[1] * explode, g.userData.base.z + v[2] * explode);
    }
  }
  function applyHover() {
    for (const g of Object.values(parts)) {
      const on = hover.cat && g.userData.cat === hover.cat;
      g.traverse((o) => { if (o.material?.emissive && !o.material.userData.keepEmissive) {
        if (o.material.userData.e0 === undefined) o.material.userData.e0 = o.material.emissive.getHex();
        o.material.emissive.setHex(on ? 0x6a5420 : o.material.userData.e0);
      } });
    }
  }

  function flyTo(pos, ms = 1100) {
    const from = camera.position.clone(), to = new THREE.Vector3(...pos);
    const q = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
    tween = { t0: performance.now(), ms, from, to, q, r0: from.length(), r1: to.length(), d0: from.clone().normalize() };
  }

  const size = () => {
    const p = canvas.parentElement, w = p.clientWidth, h = p.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); grade.uniforms.res.value.set(w * renderer.getPixelRatio(), h * renderer.getPixelRatio()); }
  };
  new ResizeObserver(size).observe(canvas.parentElement); size();

  const tmp = new THREE.Vector3(), clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), .05), t = clock.elapsedTime;
    if (Math.abs(explode - explodeTarget) > 0.0005) { explode += (explodeTarget - explode) * Math.min(1, dt * 6); applyExplode(); }
    if (tween) {
      let k = Math.min(1, (performance.now() - tween.t0) / tween.ms); k = k * k * (3 - 2 * k);
      const qq = new THREE.Quaternion().slerp(tween.q, k);
      camera.position.copy(tween.d0).applyQuaternion(qq).multiplyScalar(tween.r0 + (tween.r1 - tween.r0) * k);
      if (k >= 1) tween = null;
    }
    anim.forEach((a) => { if (a.osc) a.o.rotation.z = Math.sin(t * 6) * a.osc; else a.o.rotation.z += a.s * dt * 2; });
    if (hands) {
      const n = new Date(), s = n.getSeconds() + n.getMilliseconds() / 1000, m = n.getMinutes() + s / 60, h = (n.getHours() % 12) + m / 60;
      hands.sec.rotation.z = -s / 60 * TAU; hands.minute.rotation.z = -m / 60 * TAU; hands.hour.rotation.z = -h / 12 * TAU;
    }
    controls.update();
    if (hd && ensureComposer()) {
      bokeh.enabled = explode < 0.05;                                   // keep exploded parts crisp so labels stay readable
      bokeh.uniforms['focus'].value = camera.position.length();
      grade.uniforms.time.value = t; composer.render(dt);
      if (!userChose && ++perf.n > 30) { perf.sum += dt; if (perf.n === 150 && perf.sum / 120 > 0.045) { hd = false; opts.onQualityChange?.('std'); } }   // slow machine: fall back
    } else renderer.render(scene, camera);
    const w = canvas.clientWidth, h = canvas.clientHeight, show = explode > 0.45;
    labels.forEach((l) => {
      l.el.classList.toggle('on', show);
      if (!show) return;
      tmp.copy(l.anchor).add(l.group.position).project(camera);
      l.el.style.transform = `translate(${(tmp.x * .5 + .5) * w}px, ${(-tmp.y * .5 + .5) * h}px)`;
    });
  });

  build();
  document.fonts?.ready.then(() => build());     // redraw dial and caseback text once the web fonts have loaded
  return {
    setSelection(sel) { selection = { ...selection, ...sel }; build(); },
    setEngraving(text) { engraving = text; build(); },
    setExplode(v) { explodeTarget = v; },
    setSpin(on) { controls.autoRotate = on; },
    isSpinning: () => controls.autoRotate,
    setQuality(q) { hd = q !== 'std'; try { localStorage.setItem('jw_quality', hd ? 'hd' : 'std'); } catch { /* private mode */ } },
    getQuality: () => (hd ? 'hd' : 'std'),
    highlight(cat) { hover.cat = cat; applyHover(); },
    view(name) {
      flyTo({ front: [0, 0, 9.5], back: [0, 0, -9.5], side: [8, 0.4, 0.5], angle: [3.6, 1.8, 9], exploded: [11, 3.5, 7] }[name]);
    },
  };
}

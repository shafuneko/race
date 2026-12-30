// Streets, kerbs, gutters, yards and road paint.
import * as THREE from 'three';
import { Kit } from './kit.js';
import { Quilt, sewn } from './quilt.js';
import { photoTex } from '../look.js';
import { ringArea, seeded } from '../../sim/town/map.js';

export const TILE = 64;

// Static meshes are gathered per 64 m block, so whole blocks can be culled.
export class Blocks {
  constructor() { this.map = new Map(); }
  kit(x, z, layer = 'base') { const i = Math.floor(x / TILE), j = Math.floor(z / TILE), k = i + ',' + j; let b = this.map.get(k); if (!b) this.map.set(k, b = { i, j, x: (i + .5) * TILE, z: (j + .5) * TILE, kits: {} }); return b.kits[layer] ||= new Kit(4096); }
}

// The ground as it is drawn: flat facets on a 2 m lattice, so that kerbs, paint and patches lie exactly on the street.
export function facets(S) {
  const R = S.town.view, c = 2, n = Math.round(2 * R / c) + 1, h = new Float32Array(n * n), gx = new Float32Array(n * n), gz = new Float32Array(n * n), q = {}; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { S.terrain(i * c - R, j * c - R, q); const k = j * n + i; h[k] = q.y; gx[k] = q.gx; gz[k] = q.gz; }
  const V = Object.create(S), own = {}; V.terrain = (x, z, out = own) => { const u = (x + R) / c, v = (z + R) / c, i = Math.floor(u), j = Math.floor(v); if (!(i >= 0 && j >= 0 && i < n - 1 && j < n - 1)) return S.terrain(x, z, out); const a = u - i, b = v - j, k = j * n + i, w = (1 - a) * (1 - b), p = a * (1 - b), r = (1 - a) * b, t = a * b; out.gx = gx[k] * w + gx[k + 1] * p + gx[k + n] * r + gx[k + n + 1] * t; out.gz = gz[k] * w + gz[k + 1] * p + gz[k + n] * r + gz[k + n + 1] * t; out.y = a > b ? h[k] + (h[k + 1] - h[k]) * a + (h[k + n + 1] - h[k + 1]) * b : h[k] + (h[k + n + 1] - h[k + n]) * a + (h[k + n] - h[k]) * b; return out; };
  return V;
}

const cut = (p, axis, v, above) => {
  const out = [], n = p.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) { const a = p[j + axis] - v, b = p[i + axis] - v, ina = above ? a >= 0 : a <= 0, inb = above ? b >= 0 : b <= 0; if (ina !== inb) { const t = a / (a - b); out.push(p[j] + (p[i] - p[j]) * t, p[j + 1] + (p[i + 1] - p[j + 1]) * t); if (axis === 0) out[out.length - 2] = v; else out[out.length - 1] = v; } if (inb) out.push(p[i], p[i + 1]); }
  return out;
};
// Triangulate rings on the plan, then split on a grid so the pieces can follow the ground.
const half = (p, x0, z0, upper) => { const out = [], n = p.length, f = (i) => p[i] - x0 - (p[i + 1] - z0); for (let i = 0, j = n - 2; i < n; j = i, i += 2) { const a = f(j), b = f(i), ina = upper ? a >= -1e-9 : a <= 1e-9, inb = upper ? b >= -1e-9 : b <= 1e-9; if (ina !== inb) { const t = a / (a - b); out.push(p[j] + (p[i] - p[j]) * t, p[j + 1] + (p[i + 1] - p[j + 1]) * t); } if (inb) out.push(p[i], p[i + 1]); } return out; };
export function pieces(rings, cell, emit, split = false) {
  const pts = rings.map((r) => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(new THREE.Vector2(r[i], r[i + 1])); return o; }), all = pts.flat(), tris = THREE.ShapeUtils.triangulateShape(pts[0], pts.slice(1));
  for (const [a, b, c] of tris) {
    const t = [all[a].x, all[a].y, all[b].x, all[b].y, all[c].x, all[c].y]; if (ringArea(t) > 0) { t.splice(0, 6, t[0], t[1], t[4], t[5], t[2], t[3]); }          // counter-clockwise from above, x right and z down
    const x0 = Math.min(t[0], t[2], t[4]), x1 = Math.max(t[0], t[2], t[4]), i0 = Math.floor(x0 / cell), i1 = Math.ceil(x1 / cell) - 1;
    for (let i = i0; i <= i1; i++) {
      let p = t; if (i > i0) p = cut(p, 0, i * cell, true); if (i < i1) p = cut(p, 0, (i + 1) * cell, false); if (p.length < 6) continue; let z0 = Infinity, z1 = -Infinity; for (let k = 1; k < p.length; k += 2) { if (p[k] < z0) z0 = p[k]; if (p[k] > z1) z1 = p[k]; }
      const j0 = Math.floor(z0 / cell), j1 = Math.ceil(z1 / cell) - 1;
      for (let j = j0; j <= j1; j++) { let q = p; if (j > j0) q = cut(q, 1, j * cell, true); if (j < j1) q = cut(q, 1, (j + 1) * cell, false); if (q.length < 6) continue; if (!split) { emit(q, (i + .5) * cell, (j + .5) * cell); continue; } for (const upper of [true, false]) { const o = half(q, i * cell, j * cell, upper); if (o.length >= 6 && Math.abs(ringArea(o)) > 1e-6) emit(o, (i + .5) * cell, (j + .5) * cell); } }
    }
  }
}

// The coarsest lattice on which flat facets stay this close to the ground under these rings.
function lattice(S, rings, most, near = .02) {
  const r = rings[0]; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); } const h = (x, z) => S.terrain(x, z, G).y;
  search: for (let c = most; c > 2; c /= 2) { for (let i = Math.floor(x0 / c); i * c < x1; i++) for (let j = Math.floor(z0 / c); j * c < z1; j++) { const x = i * c, z = j * c, a = h(x, z), b = h(x + c, z), d = h(x, z + c), e = h(x + c, z + c), m = h(x + c / 2, z + c / 2); if (Math.abs(m - (a + e) / 2) > near || Math.abs(m - (b + d) / 2) > near || Math.abs(h(x + c / 2, z) - (a + b) / 2) > near || Math.abs(h(x, z + c / 2) - (a + d) / 2) > near) continue search; } return c; } return 2;
}
const G = {};
// `turn`: how the pattern lies, one angle or a function of the place. Pieces side by side share their corners.
export function drape(blocks, S, rings, cell, lift, { layer = 'base', turn = 0, near, split = false } = {}) {
  const up = typeof lift === 'function' ? lift : () => lift, lie = typeof turn === 'function' ? turn : null, sets = new Map(); let kit = null, ids = null, angle = NaN, c = 1, s = 0; if (cell > 2) cell = lattice(S, rings, cell, near);
  pieces(rings, cell, (p, cx, cz) => {
    const k = blocks.kit(cx, cz, layer), a = lie ? lie(cx, cz) : turn; if (k !== kit || a !== angle) { kit = k; angle = a; c = Math.cos(a); s = Math.sin(a); let q = sets.get(k); if (!q) sets.set(k, q = new Map()); ids = q.get(a); if (!ids) q.set(a, ids = new Map()); kit.use(...blocks.finish); kit.ground = -1e3; }
    let first = -1, last = -1; for (let i = 0; i < p.length; i += 2) {
      const x = p[i], z = p[i + 1], at = Math.round((x + 1000) * 500) * 1048576 + Math.round((z + 1000) * 500); let v = ids.get(at); if (v === undefined) { const g = S.terrain(x, z, G), l = 1 / Math.hypot(g.gx, 1, g.gz); ids.set(at, v = kit.v(x, g.y + up(x, z), z, -g.gx * l, l, -g.gz * l, (x * c + z * s) * kit.su, (z * c - x * s) * kit.sv)); }
      if (first < 0) first = v; else { if (last !== first && v !== last && v !== first) kit.t(first, last, v); } last = v;
    }
  }, split);
}

// Height of the pavement: full kerb height, dipping where a crossing or a drive meets the road.
export function pavementLift(T) {
  const cells = new Map(); for (const l of T.lowered) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = (Math.floor(l.x / 6) + i) + ',' + (Math.floor(l.z / 6) + j); (cells.get(k) || cells.set(k, []).get(k)).push(l); }
  const ease = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  return (x, z) => {
    const near = cells.get(Math.floor(x / 6) + ',' + Math.floor(z / 6)); let h = .15; if (!near) return h;
    for (const l of near) { const fx = Math.sin(l.yaw), fz = Math.cos(l.yaw), dx = x - l.x, dz = z - l.z, u = Math.abs(dx * fx + dz * fz), v = Math.abs(dx * fz - dz * fx); if (u > l.half + .7 || v > 1.3) continue; h = Math.min(h, .03 + .12 * Math.max(ease((u - l.half) / .7), ease((v - .1) / 1.1))); } return h;
  };
}

// Offset a ring or line to its left by d, mitred.
function sideways(p, d, closed) {
  const n = p.length / 2, out = new Float64Array(p.length);
  for (let i = 0; i < n; i++) {
    const a = closed ? (i + n - 1) % n : Math.max(0, i - 1), b = closed ? (i + 1) % n : Math.min(n - 1, i + 1); let ux = p[2 * i] - p[2 * a], uz = p[2 * i + 1] - p[2 * a + 1], vx = p[2 * b] - p[2 * i], vz = p[2 * b + 1] - p[2 * i + 1]; const ul = Math.hypot(ux, uz), vl = Math.hypot(vx, vz); if (ul < 1e-6) { ux = vx; uz = vz; } if (vl < 1e-6) { vx = ux; vz = uz; } const uL = Math.hypot(ux, uz) || 1, vL = Math.hypot(vx, vz) || 1; ux /= uL; uz /= uL; vx /= vL; vz /= vL;
    let mx = uz + vz, mz = -ux - vx; const m = Math.hypot(mx, mz) || 1; mx /= m; mz /= m; const k = d / Math.max(.45, mx * uz - mz * ux); out[2 * i] = p[2 * i] + mx * k; out[2 * i + 1] = p[2 * i + 1] + mz * k;
  }
  return out;
}

export function buildYards(T, S, blocks) {
  const soft = { wood: ['soil', 0xffffff, 0], water: ['soil', 0xffffff, 0], grave: ['gravel', 0xd8d4cc, 0], field: ['soil', 0xffffff, 0], park: ['lawn', 0xffffff, 0], asphalt: ['tarmac', 0xffffff, 0], weeds: ['lawn', 0xffffff, 0], bare: ['gravel', 0xc9bda6, 0] }, floor = [['gravel', 0xffffff, 0], ['cement', 0xf2efe8, 0], ['tarmac', 0xffffff, 0]];
  const R = T.view; blocks.finish = ['soil', 0xffffff, 0]; for (let i = Math.floor(-R / TILE); i * TILE < R; i++) for (let j = Math.floor(-R / TILE); j * TILE < R; j++) { const a = Math.max(-R, i * TILE), b = Math.min(R, (i + 1) * TILE), c = Math.max(-R, j * TILE), d = Math.min(R, (j + 1) * TILE); drape(blocks, S, [[a, c, b, c, b, d, a, d]], 16, -.24, { near: .1 }); }
  for (const z of T.zones) { blocks.finish = soft[z.kind]; for (const s of z.shapes) drape(blocks, S, s, 8, z.kind === 'water' ? -.05 : .1); }
  T.plots.forEach((p, i) => { const rnd = seeded(i * 7 + 3); blocks.finish = p.floor === 0 && rnd() < .55 ? ['soil', 0xffffff, 0] : floor[p.floor]; const e = Math.atan2(p.p[3] - p.p[1], p.p[2] - p.p[0]); drape(blocks, S, [p.p], 8, .1, { turn: e }); blocks.finish = ['cement', rnd() < .3 ? 0xd6cfc2 : 0xf4f1ea, 0]; for (const q of p.paved) drape(blocks, S, [q], 8, .108, { turn: e }); });
  blocks.finish = ['tarmac', 0xf2f2f2, 0]; for (const s of T.paths) drape(blocks, S, s, 8, .104);
}

export function buildPavements(T, S, blocks) {
  const lift = pavementLift(T), q = {};
  const nearest = (x, z) => { let best = null, d = 1e9; for (const e of T.edges) { if (e.square || (!e.kerb && e.rank < 2)) continue; const l = e.line.locate(x, z, q); if (l.d < d) { d = l.d; best = e; } } return best; };
  // Slabs follow the street they belong to: u along it, v across.
  for (const shape of T.pave) {
    const memo = new Map(), axis = (x, z) => { const i = Math.floor(x / 14), j = Math.floor(z / 14), k = i + ',' + j; let a = memo.get(k); if (a === undefined) { const e = nearest((i + .5) * 14, (j + .5) * 14), p = e && e.line.at(e.length / 2, q); memo.set(k, a = p ? Math.atan2(p.tz, p.tx) : 0); } return a; };
    blocks.finish = ['paver', 0xb9b3a8, 0]; drape(blocks, S, shape, 1, lift, { split: true, turn: axis });
  }
  // Kerb stones, with a concrete apron on the road side.
  for (const k of T.kerbs) {
    const n = Math.max(2, Math.ceil(k.length / .9) + 1), P = []; for (let i = 0; i < n; i++) { const c = k.smooth(k.length * i / (n - 1), {}, .5); P.push([c.x, c.z, c.tz, -c.tx, k.length * i / (n - 1)]); }
    for (let i = 0; i + 1 < n; i++) {
      const a = P[i], b = P[i + 1], kit = blocks.kit(a[0], a[1]); kit.use('gutter', 0xffffff, 0); const ha = lift(a[0], a[1]), hb = lift(b[0], b[1]), A = (d, h) => [a[0] + a[2] * d, S.terrain(a[0] + a[2] * d, a[1] + a[3] * d, G).y + h, a[1] + a[3] * d], B = (d, h) => [b[0] + b[2] * d, S.terrain(b[0] + b[2] * d, b[1] + b[3] * d, G).y + h, b[1] + b[3] * d], u0 = a[4], u1 = b[4];
      // From the road the line runs left to right.
      const strip = (d0, h0, d1, h1, v0, v1) => kit.quad(A(d0, h0[0]), B(d0, h0[1]), B(d1, h1[1]), A(d1, h1[0]), [u0, v0, u1, v0, u1, v1, u0, v1]), top = [ha + .004, hb + .004], low = [ha - .015, hb - .015], foot = [.012, .012];
      strip(-.42, [.006, .006], 0, foot, .02, .44); strip(0, foot, .02, low, .1, .24); strip(.02, low, .045, top, .24, .27); strip(.045, top, .18, top, .27, .4);
    }
  }
}

// Where the street meets private land there is no kerb: an L-shaped gutter and a low edging stone.
export function buildGutters(T, S, blocks) {
  const cells = new Set(), key = (x, z) => Math.floor(x / .5) * 8192 + Math.floor(z / .5); for (const k of T.kerbs) for (let s = 0; s <= k.length; s += .2) { const p = k.at(s, {}); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) cells.add(key(p.x + i * .3, p.z + j * .3)); }
  const R = T.view - .4, rail = (x, z) => T.crossings.some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < 100), gates = new Map(); for (const p of T.plots) if (p.gate) { const k = key(p.gate.x / 8, p.gate.z / 8); (gates.get(k) || gates.set(k, []).get(k)).push(p.gate); }
  for (const shape of T.drive) for (const ring of shape) {
    let r = ring; if (r.length < 8) continue; const out = []; for (let i = 0, n = r.length; i < n; i += 2) { const j = (i + 2) % n, d = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]), m = Math.max(1, Math.ceil(d / 3)); for (let k = 0; k < m; k++) out.push(r[i] + (r[j] - r[i]) * k / m, r[i + 1] + (r[j + 1] - r[i + 1]) * k / m); } r = out;
    const sign = (ringArea(ring) > 0) === (ring === shape[0]) ? -1 : 1, inner = sideways(r, .42 * sign, true), lip = sideways(r, -.11 * sign, true), n = r.length; let u = 0;          // toward the road
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n, ax = r[i], az = r[i + 1], bx = r[j], bz = r[j + 1], len = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2, mz = (az + bz) / 2, u0 = u; u += len; if (len < .02 || Math.abs(mx) > R || Math.abs(mz) > R || cells.has(key(mx, mz)) || rail(mx, mz)) continue;
      const kit = blocks.kit(mx, mz); kit.use('gutter', 0xffffff, 0); const y = (x, z) => S.terrain(x, z, G).y, P = (q, k, h) => [q[k], y(q[k], q[k + 1]) + h, q[k + 1]];
      const strip = (p, h0, q, h1, v0, v1) => { if (sign < 0) kit.quad(P(p, i, h0), P(p, j, h0), P(q, j, h1), P(q, i, h1), [u0, v0, u, v0, u, v1, u0, v1]); else kit.quad(P(p, j, h0), P(p, i, h0), P(q, i, h1), P(q, j, h1), [u, v0, u0, v0, u0, v1, u, v1]); };
      strip(inner, .006, r, .010, .02, .44); strip(r, .010, r, .112, .1, .2); strip(r, .112, lip, .112, .2, .31);
    }
  }
}

// ---- the carriageway itself ----
const NOISE = `
float rh(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float rn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(rh(i),rh(i+vec2(1,0)),f.x),mix(rh(i+vec2(0,1)),rh(i+1.),f.x),f.y); }
float rf(vec2 p){ return rn(p)*.55+rn(p*2.13+7.)*.3+rn(p*4.4+19.)*.15; }`;

function wearMap(T, S) {
  const n = 2048, R = T.view, k = n / (2 * R), c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = 'rgb(128,0,0)'; g.fillRect(0, 0, n, n); const X = (x) => (x + R) * k; g.lineCap = 'butt'; g.lineJoin = 'round';
  const stroke = (p, w, style) => { g.strokeStyle = style; g.lineWidth = w * k; g.beginPath(); for (let i = 0; i < p.length; i += 2) i ? g.lineTo(X(p[i]), X(p[i + 1])) : g.moveTo(X(p[i]), X(p[i + 1])); g.stroke(); };
  for (const e of T.edges) { const rnd = seeded(+e.way % 99991 + e.i * 13), v = Math.round(108 + rnd() * 44); stroke(e.line.p, e.width + 1.6, `rgb(${v},0,0)`); }
  g.globalCompositeOperation = 'lighter'; for (const e of T.edges) { if (e.width < 4.4) { for (const d of [-.72, .72]) stroke(e.line.offset(d), .6, 'rgb(0,0,70)'); continue; } for (const o of e.lanes) for (const side of [1, -1]) for (const d of [-.75, .75]) stroke(e.line.offset(side * o + d), .62, `rgb(0,0,${e.rank > 2 ? 120 : 84})`); }
  const im = g.getImageData(0, 0, n, n), a = new Uint8Array(n * n), s = 950 / n; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) a[j * n + i] = S.at((i + .5) * s - R, (j + .5) * s - R) === 1 ? 1 : 0;
  for (let j = 2; j < n - 2; j++) for (let i = 2; i < n - 2; i++) { const q = j * n + i; let m = 0; for (let y = -2; y <= 2; y++) { const w = q + y * n; m += a[w - 2] + a[w - 1] + a[w] + a[w + 1] + a[w + 2]; } im.data[q * 4 + 1] = Math.round((1 - m / 25) * 255); }
  g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; return t;
}

export function roadMaterial(T, S, low) {
  const wear = wearMap(T, S), m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, map: photoTex.track.map, normalMap: low ? null : photoTex.track.normal, normalScale: new THREE.Vector2(.9, .9) });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWear = { value: wear }; sh.uniforms.uOld = { value: photoTex.asphalt.map }; sh.uniforms.uView = { value: T.view };
    sh.vertexShader = 'attribute float shade; varying float vShade;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vShade=shade;');
    sh.fragmentShader = `uniform sampler2D uWear, uOld; uniform float uView; varying float vShade; float roadGloss; ${NOISE}\n` + sh.fragmentShader.replace('#include <map_fragment>', `
      vec2 w=vFogWorld.xz; vec3 mask=texture2D(uWear,(w+uView)/(2.*uView)).rgb; float far=smoothstep(8.,70.,vFogDepth);
      vec3 a=texture2D(map,vMapUv).rgb,b=texture2D(map,vMapUv*.37+.31).rgb,c=texture2D(uOld,w*.41).rgb; float n=rf(w*.23),n2=rf(w*1.7+3.);
      float grain=dot(a,vec3(.33))/.062*.62+dot(b,vec3(.33))/.062*.38; float stone=dot(c,vec3(.33))/.112;
      float old=smoothstep(.42,.62,n+(mask.r-.5)*1.1); float tone=mix(grain,grain*.45+stone*.55,.25+.6*old);
      vec3 base=mix(vec3(.112,.114,.118),vec3(.158,.157,.152),old); base*=.86+.28*n+.12*(n2-.5); base*=1.+(mask.r-.5)*.5;
      float track=mask.b*(.75+.5*n2); base*=1.-.30*track; float dirt=smoothstep(.12,.72,mask.g)*(.5+.9*n2); base=mix(base,vec3(.175,.158,.132),min(.55,dirt*.5));
      base*=vShade; diffuseColor.rgb=base*mix(tone,1.,far*.45); roadGloss=.93-.13*track+.05*old;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=roadGloss;');
  };
  m.customProgramCacheKey = () => 'town-road' + low; m.userData = { build: m.onBeforeCompile, low }; m.addEventListener('dispose', () => wear.dispose()); return m;
}

// Vertices shared between neighbouring pieces, one patch per 128 m.
class Sheet {
  constructor() { this.tiles = new Map(); }
  tile(x, z) { const k = Math.floor(x / 128) + ',' + Math.floor(z / 128); let t = this.tiles.get(k); if (!t) this.tiles.set(k, t = { ids: new Map(), p: [], n: [], uv: [], s: [], i: [] }); return t; }
  vertex(t, x, y, z, gx, gz, u, v, s) { const l = 1 / Math.hypot(gx, 1, gz); t.p.push(x, y, z); t.n.push(-gx * l, l, -gz * l); t.uv.push(u, v); t.s.push(s); return t.p.length / 3 - 1; }
  quilt(material, order = 0) { return Quilt.of([...this.tiles.values()].map((t) => ({ data: { position: [t.p, 3], normal: [t.n, 3], uv: [t.uv, 2], shade: [t.s, 1] }, index: t.i })), sewn(material), { order }); }
}

export function buildRoads(T, S, low) {
  const sheet = new Sheet();
  for (const shape of T.road) pieces(shape, 2, (p, cx, cz) => {
    const t = sheet.tile(cx, cz), ids = []; for (let i = 0; i < p.length; i += 2) { const x = p[i], z = p[i + 1], k = Math.round(x * 400) * 1e7 + Math.round(z * 400); let v = t.ids.get(k); if (v === undefined) { const g = S.terrain(x, z, G); t.ids.set(k, v = sheet.vertex(t, x, g.y, z, g.gx, g.gz, x / 3.1, z / 3.1, 1)); } ids.push(v); }
    for (let i = 1; i < ids.length - 1; i++) if (ids[0] !== ids[i] && ids[i] !== ids[i + 1] && ids[0] !== ids[i + 1]) t.i.push(ids[0], ids[i], ids[i + 1]);
  }, true);
  const material = roadMaterial(T, S, low); return { mesh: sheet.quilt(material), material };
}

// Trench repairs, sealed cracks and iron covers.
export function buildRepairs(T, S, road) {
  const patch = road.clone(); patch.onBeforeCompile = road.userData.build; patch.customProgramCacheKey = () => 'town-road' + road.userData.low; patch.polygonOffset = true; patch.polygonOffsetFactor = -1; patch.polygonOffsetUnits = -2;
  const sheet = new Sheet(), tar = new Sheet(), q = {};
  const strip = (to, line, s0, s1, off, w, shade, lift) => { const n = Math.max(1, Math.ceil((s1 - s0) / 2)), m = line.at((s0 + s1) / 2, q), t = to.tile(m.x, m.z); let last = null; for (let i = 0; i <= n; i++) { const s = s0 + (s1 - s0) * i / n, p = line.smooth(s, {}, 1), row = [w / 2, -w / 2].map((d) => { const x = p.x + p.tz * (off + d), z = p.z - p.tx * (off + d), g = S.terrain(x, z, G); return to.vertex(t, x, g.y + lift, z, g.gx, g.gz, x / 3.1 + shade * 3, z / 3.1, shade); }); if (last) t.i.push(last[0], last[1], row[1], last[0], row[1], row[0]); last = row; } };
  const frame = (line, s0, s1, off, w) => { for (const d of [-w / 2, w / 2]) strip(tar, line, s0, s1, off + d, .045, 1, .005); for (const s of [s0, s1]) strip(tar, line, s - .02, s + .02, off, w, 1, .005); };
  for (const e of T.edges) {
    if (e.square || e.length < 12) continue; const rnd = seeded(e.i * 31 + 7); let s = e.trim[0] + 2 + rnd() * 14; const end = e.length - e.trim[1] - 2;
    while (s < end - 3) { const long = rnd() < .4 ? 8 + rnd() * 26 : 1.4 + rnd() * 3, w = rnd() < .6 ? .7 + rnd() * .5 : 1.2 + rnd() * 1.3, half = Math.min(e.left, e.right) - .7, s1 = Math.min(end, s + long), off = (rnd() * 2 - 1) * Math.max(0, half - w / 2); if (half > w / 2 && !(e.rail && e.rail.some((c) => s1 > c.s[0] - 4 && s < c.s[1] + 4))) { strip(sheet, e.line, s, s1, off, w, rnd() < .6 ? .72 + rnd() * .14 : 1.1 + rnd() * .16, .003); if (rnd() < .75) frame(e.line, s, s1, off, w); } s = s1 + 6 + rnd() * 34; }
  }
  const seal = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: .62, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), g = new THREE.Group(); g.add(sheet.quilt(patch, 1), tar.quilt(seal, 2)); g.userData.materials = [patch, seal]; return g;
}

// Garden trees, shrubs, hedges and street trees: clumps of leaves on cards, shaded as round masses.
import * as THREE from 'three';
import { seeded } from '../../sim/town/map.js';
import { wind } from '../wind.js';

// Sheet cells: 0 broad leaves on twigs, 1 small dense leaves, 2 needles, 3 fine airy sprays. A cell stands for about 1.1 m.
const CELL = (k) => [(k % 2) * .5, k < 2 ? .5 : 0];
export function drawLeaves(size = 1024) {
  const c = document.createElement('canvas'), m = document.createElement('canvas'); c.width = c.height = m.width = m.height = size; const g = c.getContext('2d'), a = m.getContext('2d'), h = size / 2; g.fillStyle = 'rgb(84,96,56)'; g.fillRect(0, 0, size, size); a.fillStyle = '#000'; a.fillRect(0, 0, size, size); const rnd = seeded(77);
  const both = (f) => { f(g, true); f(a, false); }, cell = (k, draw) => { const [x, y] = [(k % 2) * h, k < 2 ? 0 : h]; both((t) => { t.save(); t.beginPath(); t.rect(x + 3, y + 3, h - 6, h - 6); t.clip(); t.translate(x + h / 2, y + h / 2); t.scale(h / 512, h / 512); }); draw(); both((t) => t.restore()); };
  const leaf = (x, y, r, l, w, light, warm) => { const e = Math.cos(r), n = Math.sin(r), X = (u, v) => x + u * e - v * n, Y = (u, v) => y + u * n + v * e, v = 62 + light * 112; both((t, paint) => { t.beginPath(); t.moveTo(x, y); t.quadraticCurveTo(X(w, l * .4), Y(w, l * .4), X(0, l), Y(0, l)); t.quadraticCurveTo(X(-w, l * .4), Y(-w, l * .4), x, y); t.fillStyle = paint ? `rgb(${v * (.82 + warm * .24)},${v * (.98 + warm * .04)},${v * (.52 - warm * .12)})` : '#fff'; t.fill(); if (paint && l > 24) { t.strokeStyle = `rgba(235,240,190,${.05 + light * .1})`; t.lineWidth = 1; t.beginPath(); t.moveTo(x, y); t.lineTo(X(0, l * .9), Y(0, l * .9)); t.stroke(); } }); };
  const twig = (x0, y0, x1, y1, w) => both((t, paint) => { t.strokeStyle = paint ? 'rgb(74,62,46)' : '#fff'; t.lineWidth = w; t.beginPath(); t.moveTo(x0, y0); t.lineTo(x1, y1); t.stroke(); });
  // Leaves sit in pairs along twigs that fan out from a few stems, so the outline stays ragged. Dark ones first, lit ones last.
  const sprays = (stems, rounds, count, reach, l, w, gap, spread) => {
    const S = Array.from({ length: stems }, (_, i) => { const t = i * 2.4 + rnd() * .9, r = reach * (.2 + .5 * rnd()); return [Math.cos(t) * r, Math.sin(t) * r, reach * (.3 + .28 * rnd()), t]; });
    for (let k = 0; k < rounds; k++) for (const [sx, sy, sr, st] of S) for (let i = 0; i < count; i++) {
      const t = rnd() * 6.283, r0 = Math.sqrt(rnd()) * sr * .6; let x = sx + Math.cos(t) * r0, y = sy + Math.sin(t) * r0, q = st + (rnd() - .5) * 2.6; const n = 4 + Math.floor(rnd() * 5), light = (k + rnd() * .7) / rounds, warm = rnd();
      for (let j = 0; j < n; j++) { const nx = x + Math.cos(q) * gap, ny = y + Math.sin(q) * gap; if (Math.hypot(nx, ny) > reach) break; if (k > 0 && j < n - 2) twig(x, y, nx, ny, 1.6); x = nx; y = ny; q += (rnd() - .5) * .4; for (const s of [-1, 1]) leaf(x, y, q - 1.5708 + s * (spread + rnd() * .45), l * (.72 + rnd() * .5), l * w * (.8 + rnd() * .4), Math.min(1, light * (.7 + .5 * rnd())), Math.min(1, warm * .7 + rnd() * .3)); }
      leaf(x, y, q - 1.5708, l, l * w, Math.min(1, light), warm);
    }
  };
  cell(0, () => sprays(7, 2, 9, 244, 38, .34, 19, .75)); cell(1, () => sprays(9, 3, 13, 246, 21, .36, 10, .8)); cell(3, () => sprays(8, 2, 12, 246, 25, .24, 13, .62));
  cell(2, () => { for (let k = 0; k < 2; k++) for (let i = 0; i < 46; i++) { const r = Math.sqrt(rnd()) * 205, t = rnd() * 6.283, x = Math.cos(t) * r, y = Math.sin(t) * r; for (let j = 0; j < 22; j++) leaf(x, y, rnd() * 6.283, 22 + rnd() * 22, 2, Math.min(1, (k + rnd()) / 2), rnd() * .5); } });
  const px = g.getImageData(0, 0, size, size), al = a.getImageData(0, 0, size, size).data; for (let i = 0; i < al.length; i += 4) px.data[i + 3] = al[i]; const flip = new Uint8Array(px.data.length), row = size * 4; for (let y = 0; y < size; y++) flip.set(px.data.subarray(y * row, y * row + row), (size - 1 - y) * row);
  const t = new THREE.DataTexture(flip, size, size, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}

export function leafMaterial(map) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: .78, metalness: 0, side: THREE.DoubleSide, alphaToCoverage: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uCourseWind = wind; sh.vertexShader = 'uniform vec3 uCourseWind; attribute vec4 paint; attribute vec4 fin; attribute vec2 rise; varying vec3 vTint; varying float vShade;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vTint=paint.rgb*paint.rgb; vShade=fin.z*2.55;').replace('#include <begin_vertex>', '#include <begin_vertex>\n { float h=rise.x*327.67,t=uCourseWind.z; float gust=sin(t*1.1+position.x*.13+position.z*.09); transformed.xz+=vec2(.8,.6)*(.012*h*(.6+.6*gust)+.018*sin(t*3.1+position.x*1.7+position.z*1.3+position.y*2.)); }');
    sh.fragmentShader = 'varying vec3 vTint; varying float vShade;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n { vec2 px=fwidth(vMapUv)*1024.; float lod=log2(max(1.,max(px.x,px.y))); float a=diffuseColor.a*(1.+.2*lod); vec3 card=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition))); a*=smoothstep(.2,.66,abs(dot(card,normalize(vViewPosition)))); diffuseColor.a=clamp((a-.45)/max(fwidth(a),.0001)+.5,0.,1.); if(diffuseColor.a<.04) discard; diffuseColor.rgb*=vTint*2.15*mix(.46,1.,vShade); }')
      .replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n #if NUM_DIR_LIGHTS>0\n { float through=pow(max(0.,-dot(normal,directionalLights[0].direction)*.6+.4),1.5); reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(1.05,1.12,.5)*directionalLights[0].color*through*.085; }\n #endif')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=mix(.45,1.1,vShade); reflectedLight.indirectSpecular*=.25;');
  };
  m.customProgramCacheKey = () => 'town-leaf'; return m;
}
export function leafShadow(map) { return new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: .5, side: THREE.DoubleSide }); }

const GREEN = [0x7f9558, 0x6f874e, 0x8a9e60, 0x6a8254, 0x8f9c57, 0x788f62], DARK = [0x5d7349, 0x546a4a, 0x65794f];
// One card centred at p, facing n, turned by a, shaded by `deep` (0 inner, 1 outer).
function card(K, x, y, z, nx, ny, nz, size, a, cell, colour, deep, sx, sy, sz) {
  const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; let ux = nz, uy = 0, uz = -nx; const m = Math.hypot(ux, uz); if (m < .05) { ux = 1; uz = 0; } else { ux /= m; uz /= m; } const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux, c = Math.cos(a) * size / 2, s = Math.sin(a) * size / 2, [cx, cy] = CELL(cell); K.use(cell, colour, deep, 0, 0); K.su = K.sv = 1;
  const P = (i, j) => { const p = c * i - s * j, q = s * i + c * j; return K.v(x + ux * p + vx * q, y + uy * p + vy * q, z + uz * p + vz * q, sx, sy, sz, cx + .25 + i * .247, cy + .25 + j * .247); }; const o = P(-1, -1), e = P(1, -1), f = P(1, 1), g = P(-1, 1); K.t(o, e, f); K.t(o, f, g);
}
// A crown made of rounded clumps around a darker core. rx, ry: half width and half height.
function crown(K, x, y, z, rx, ry, count, size, cell, colour, rnd, flat = 0, lobes = 7) {
  const L = [[0, 0, 0, .62]]; for (let i = 1; i < lobes; i++) { const v = 1 - 2 * (i - .5) / (lobes - 1), a = i * 2.39996 + rnd() * 1.2, r = Math.sqrt(1 - v * v) * (.5 + rnd() * .16); L.push([Math.cos(a) * r, v * .54, Math.sin(a) * r, .4 + rnd() * .16]); } const turn = rnd() * 6.283;
  for (let i = 0; i < count; i++) {
    const [lx, ly, lz, lr] = L[i % L.length], n = Math.floor(i / L.length), of = Math.max(1, count / L.length), v = 1 - 2 * ((n + .5) / of % 1), a = turn + i * 2.39996 + rnd() * .8, r = Math.sqrt(1 - v * v), k = .72 + .3 * rnd(), nx = Math.cos(a) * r, ny = v, nz = Math.sin(a) * r, X = lx + nx * lr * k, Y = ly + ny * lr * k, Z = lz + nz * lr * k, d = Math.hypot(X, Y, Z), deep = Math.max(0, Math.min(1, (d - .3) * 1.7)) * (.5 + .5 * Math.max(0, Math.min(1, .55 + Y * .5 + ny * .3)));
    let sx = nx * .55 + X * .7, sy = ny * .5 + Y * .6 + .25, sz = nz * .55 + Z * .7; const m = Math.max(.35, Math.hypot(sx, sy, sz)); sx /= m; sy /= m; sz /= m;
    card(K, x + X * rx, y + Y * ry, z + Z * rx, nx + (rnd() - .5) * 1.1, ny * (1 - flat) * .55 + flat + (rnd() - .5) * .8, nz + (rnd() - .5) * 1.1, size * (.78 + rnd() * .45), rnd() * 6.283, cell, colour, deep, sx, sy, sz);
  }
}
function trunk(kit, x, y, z, h, r, near, colour = 0x7a6a58) { kit.use('boards', colour, .4, x); const s = near ? 7 : 4; kit.rod([x, y - .2, z], [x + r * .6, y + h * .55, z + r * .3], r * 1.15, r * .85, s, false); kit.rod([x + r * .6, y + h * .55, z + r * .3], [x, y + h, z], r * .85, r * .45, s, false); }

// v = girth of the species seed, r = crown radius. kind: 'garden' | 'street' | 'wood'
export function tree(kit, V, t, near, kind) {
  const K = kit.leaf; if (!K) return; const rnd = seeded(Math.round(t.x * 97 + t.z * 57) + 1009), y = V.terrain(t.x, t.z).y + .1; kit.ground = K.ground = y; const pick = (l) => l[Math.floor(rnd() * l.length)];
  if (kind === 'wood') { const h = (t.deep ? 11 : 7.5) * (.75 + rnd() * .5), r = h * (.22 + rnd() * .07); trunk(kit, t.x, y, t.z, h * .62, h * .017, near, 0x6a5a4c); const col = pick(DARK); crown(K, t.x, y + h * .66, t.z, r * 1.12, h * .37, near ? 120 : 24, near ? h * .15 : h * .3, rnd() < .5 ? 0 : 3, col, rnd); return; }
  if (kind === 'street') { const h = 8.2 * (.85 + rnd() * .3), r = 2.7; trunk(kit, t.x, y, t.z, h * .6, .14, near, 0x716255); for (let i = 0; i < 4 && near; i++) { const a = i * 1.7 + rnd(); kit.use('boards', 0x716255, .4, 0); kit.rod([t.x, y + h * .4, t.z], [t.x + Math.cos(a) * r * .55, y + h * .68, t.z + Math.sin(a) * r * .55], .06, .03, 5, false); } crown(K, t.x, y + h * .68, t.z, r * 1.15, h * .36, near ? 270 : 34, near ? 1.15 : 2.4, 3, pick(GREEN), rnd, 0, 11); return; }
  const s = rnd(), R = Math.max(.6, t.r), h = R * (1.5 + rnd() * .7) + .7;
  if (s < .16) { const H = h * 1.25; const col = pick([0x74884f, 0x8f9a50, 0x5f7a52]), n = near ? 6 : 3; for (let i = 0; i < n; i++) { const u = (i + .5) / n; crown(K, t.x, y + H * (.06 + .92 * u), t.z, R * .5 * (1.05 - u * .75), H * .6 / n, near ? 16 : 6, near ? .62 : 1.1, 2, col, rnd, 0, 3); } return; }          // columnar conifer
  if (s < .3) { trunk(kit, t.x, y, t.z, h * .85, .075, near, 0x5e4a3c); for (let i = 0; i < 4; i++) { const a = i * 2.2 + rnd(), d = R * (.25 + .5 * rnd()) * (i < 3 ? 1 : 0), Y = y + h * (.5 + .16 * i); crown(K, t.x + Math.cos(a) * d, Y, t.z + Math.sin(a) * d, R * (.78 - .1 * i), .34, near ? 30 : 8, near ? .58 : 1, 2, 0x5f774c, rnd, .6, 4); } return; }          // trained pine
  trunk(kit, t.x, y, t.z, h * .7, .035 + R * .03, near); const c = s < .55 ? 0 : s < .82 ? 1 : 3; crown(K, t.x, y + h * .66, t.z, R, h * .4, near ? Math.round(100 + R * 46) : 20, near ? .66 + R * .1 : 1 + R * .4, c, pick(c === 3 ? GREEN : [...GREEN, ...DARK]), rnd, 0, 8);
}
export function shrub(kit, V, t, near) { const K = kit.leaf; if (!K) return; const rnd = seeded(Math.round(t.x * 61 + t.z * 83) + 31), y = V.terrain(t.x, t.z).y + .1, r = Math.max(.25, t.r) * .85, h = r * (.9 + rnd() * .8); K.ground = y; crown(K, t.x, y + h * .5, t.z, r, h * .6, near ? 22 + Math.round(r * 22) : 6, near ? .36 + r * .42 : r * 1.5, rnd() < .62 ? 1 : 0, [...GREEN, ...DARK][Math.floor(rnd() * 9)], rnd, 0, 5); }
// A clipped hedge: cards standing in rows on both sides and on top.
export function hedge(kit, V, line, h, near, seed = 0, wide = .55) {
  const K = kit.leaf; if (!K) return; const rnd = seeded(seed * 13 + 9), q = {}, step = near ? .3 : .8, red = rnd() < .22, colour = red ? 0xb0815a : [...GREEN, ...DARK][Math.floor(rnd() * 9)], size = near ? .56 : 1.1;
  for (let s = step / 2; s < line.length; s += step) { line.at(s, q); const y = V.terrain(q.x, q.z).y + .1; K.ground = y; const lx = q.tz, lz = -q.tx, rows = near ? Math.max(2, Math.round(h / .36)) : 1; for (const e of [-1, 1]) for (let i = 0; i < rows; i++) { const v = h * (i + .5) / rows + (rnd() - .5) * .08, o = e * wide / 2 * (.86 + rnd() * .2); card(K, q.x + lx * o, y + v, q.z + lz * o, lx * e + (rnd() - .5) * .5, (rnd() - .5) * .5, lz * e + (rnd() - .5) * .5, size * (near ? 1 : h / 1.05), rnd() * 6.283, 1, red && v > h * .55 ? 0xc46a4c : colour, .45 + .5 * v / h, lx * e * .9, .4, lz * e * .9); } card(K, q.x, y + h * .97, q.z, (rnd() - .5) * .4, 1, (rnd() - .5) * .4, size * 1.05, rnd() * 6.283, 1, red ? 0xcf6f50 : colour, 1, 0, 1, 0); }
}

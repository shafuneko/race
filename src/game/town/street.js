// Street furniture: utility poles and their wires, lamps, signals, signs, guard pipes, mirrors, vending machines.
import * as THREE from 'three';
import { Face, shade } from './kit.js';
import { seeded } from '../../sim/town/map.js';
import { mesh as net } from './parts.js';
import { print } from './print.js';
import { Quilt, sewn } from './quilt.js';

const dir = (yaw) => [Math.sin(yaw), Math.cos(yaw)];
const ground = (V, x, z) => V.terrain(x, z).y + Math.max(0, V.lift(x, z));

export function pole(kit, V, p, near, sheet) {
  const rnd = seeded(p.i * 53 + 7), y = ground(V, p.x, p.z), H = p.h, [ax, az] = dir(p.yaw), lx = az, lz = -ax, [ox, oz] = dir(p.out), at = (l, h, a = 0) => [p.x + lx * l + ax * a, y + h, p.z + lz * l + az * a]; kit.ground = y;
  kit.use('smooth', 0xa8a69e, 1.5, p.i); const r = (h) => .175 - .0075 * h; kit.rod(at(0, -.3), at(0, H), r(0), r(H), near ? 12 : 5, near); if (!near) { kit.use('smooth', 0x8d9294, .6, 0); kit.beam(at(-.85, H - .35), at(.85, H - .35), .09, .09); if (p.gear) kit.rod(at(0, H - 3.1, .42), at(0, H - 2.1, .42), .27, .27, 6); if (p.lamp) lampArm(kit, p, y, ox, oz, false); return; }
  // Crossarms with insulators, secondary rack, transformer, step bolts.
  kit.use('steel', 0x9aa0a1, .5, 0); for (const h of [H - .35, H - .95]) { kit.beam(at(-.9, h, .16), at(.9, h, .16), .075, .075); kit.beam(at(-.45, h - .42, .14), at(-.05, h - .04, .15), .035, .035, false); kit.beam(at(.45, h - .42, .14), at(.05, h - .04, .15), .035, .035, false); }
  kit.use('smooth', 0xe9e7df, .4, 0); for (const l of [-.8, 0, .8]) { kit.rod(at(l, H - .31, .16), at(l, H - .12, .16), .045, .03, 7); } for (const h of [H - 1.9, H - 2.12, H - 2.34]) kit.rod(at(.2, h - .05), at(.2, h + .05), .035, .035, 6);
  if (p.gear) { kit.use('smooth', 0x8b9396, .7, 0); kit.rod(at(-.02, H - 3.3, .5), at(-.02, H - 2.2, .5), .29, .29, 14); kit.use('louver', 0x82898c, .6, 0); for (let i = 0; i < 6; i++) { const a = i * 1.047; kit.box(p.x + ax * .5 + Math.cos(a) * .31, y + H - 3.1, p.z + az * .5 + Math.sin(a) * .31, .1, .7, .05, Math.PI / 2 - a); } kit.use('steel', 0x9aa0a1, .5, 0); kit.beam(at(-.4, H - 3.36, .3), at(.4, H - 3.36, .3), .06, .06); kit.beam(at(0, H - 3.36), at(0, H - 3.36, .75), .06, .06); }
  kit.use('smooth', 0x77797a, .4, 0); for (let h = 1.9, k = 0; h < H - 2; h += .45, k++) { const s = k % 2 ? 1 : -1; kit.rod(at(0, h), at(s * (r(h) + .13), h), .009, .009, 4, false); }
  // Telecom terminal, meter box, warning sleeve or a wrapped notice.
  if (rnd() < .5) { kit.use('smooth', 0x2f3234, .5, 0); kit.box(p.x + lx * .3 + ax * .25, y + 5.15, p.z + lz * .3 + az * .25, .2, .3, .5, p.yaw); } if (rnd() < .4) { kit.use('smooth', 0xc9cbc6, 1, 0); const f = Face.toward(kit, p.x + ox * r(2), y, p.z + oz * r(2), p.out); f.box(-.16, .16, 1.9, 2.5, 0, .16); }
  const wrap = rnd(); if (wrap < .3) { for (let i = 0; i < 6; i++) { kit.use('smooth', i % 2 ? 0x17181a : 0xf0c21c, .5, 0); const a = .5 + i * .2; kit.rod(at(0, a), at(0, a + .2), r(a) + .006, r(a) + .006, 12, false); } } else if (wrap < .62 && sheet) { const s = sheet.blades.any.concat(sheet.blades.clinic, sheet.blades.estate, sheet.blades.school)[Math.floor(rnd() * 6)]; for (const w of [0, Math.PI]) { const f = Face.toward(kit, p.x, y, p.z, p.yaw + w), u = (w ? 1 : -1) * Math.sign(ox * Math.cos(p.yaw) - oz * Math.sin(p.yaw) || 1); kit.use('smooth', 0xe6e6e1, .4, 0); const a = -u * .2, b = -u * .66; f.box(Math.min(a, b), Math.max(a, b), 4.2, 5.7, 0, .02); print(f, sheet, s, Math.min(a, b) + .02, Math.max(a, b) - .02, 4.22, 5.68, .024); } }
  if (p.lamp) lampArm(kit, p, y, ox, oz, true);
}
function lampArm(kit, p, y, ox, oz, near) { const h = 5.0, q = (d, v) => [p.x + ox * d, y + v, p.z + oz * d]; kit.use('steel', 0x9ca1a2, .4, 0); if (near) kit.rod(q(.1, h - .35), q(.95, h), .024, .024, 6, false); else kit.beam(q(.1, h - .3), q(.95, h), .04, .04, false); const yaw = Math.atan2(ox, oz), a = q(1.15, h - .03); kit.use('smooth', 0xc9cdcd, .4, 0); kit.box(a[0], a[1], a[2], .17, .1, .52, yaw, true); kit.use('smooth', 0xf4f2e6, .25, 0, 2); const f = q(1.15, h - .035); const c = Math.cos(yaw), s = Math.sin(yaw), P = (u, v) => [f[0] + c * u + s * v, f[1], f[2] - s * u + c * v]; kit.quad(P(-.06, -.2), P(.06, -.2), P(.06, .2), P(-.06, .2)); }

export function lamp(kit, V, p, near) { const y = ground(V, p.x, p.z), [ox, oz] = dir(p.yaw), q = (d, h) => [p.x + ox * d, y + h, p.z + oz * d]; kit.ground = y; kit.use('smooth', 0x5a5f61, .5, 0); kit.rod(q(0, -.2), q(0, 7.2), .085, .06, near ? 10 : 5, false); kit.rod(q(0, 7.2), q(1.5, 7.75), .045, .04, near ? 8 : 4, false); kit.use('smooth', 0x6b7072, .4, 0); const a = q(1.85, 7.72); kit.box(a[0], a[1], a[2], .26, .11, .75, p.yaw, true); if (near) { kit.use('smooth', 0x4c5153, .5, 0); kit.box(p.x, y, p.z, .3, .5, .3, p.yaw); } }

// ---- wires: ribbons at least a pixel wide whose opacity follows their true thickness ----
export class Wires {
  constructor() { this.tiles = new Map(); }
  span(a, b, sag, r, n = 8) {
    const x0 = (a[0] + b[0]) / 2, z0 = (a[2] + b[2]) / 2, key = Math.floor(x0 / 160) + ',' + Math.floor(z0 / 160); let t = this.tiles.get(key); if (!t) this.tiles.set(key, t = { p: [], d: [], e: [], i: [] }); let last = -1;
    for (let i = 0; i <= n; i++) { const u = i / n, x = a[0] + (b[0] - a[0]) * u, z = a[2] + (b[2] - a[2]) * u, y = a[1] + (b[1] - a[1]) * u - 4 * sag * u * (1 - u), dx = b[0] - a[0], dz = b[2] - a[2], dy = b[1] - a[1] - 4 * sag * (1 - 2 * u), l = Math.hypot(dx, dy, dz) || 1, k = t.p.length / 3; for (const s of [-1, 1]) { t.p.push(x, y, z); t.d.push(dx / l, dy / l, dz / l); t.e.push(s, r); } if (last >= 0) t.i.push(last, k + 1, last + 1, last, k, k + 1); last = k; }
  }
  quilt() {
    const size = { value: 1000 }, material = new THREE.MeshBasicMaterial({ color: 0x15161a, transparent: true, depthWrite: false });
    material.onBeforeCompile = (sh) => {
      sh.uniforms.uSpan = size; sh.vertexShader = 'uniform float uSpan; attribute vec3 dir; attribute vec2 edge; varying vec2 vWire;\n' + sh.vertexShader.replace('#include <project_vertex>', `vec4 mvPosition=modelViewMatrix*vec4(transformed,1.); gl_Position=projectionMatrix*mvPosition;
        { vec4 q=projectionMatrix*modelViewMatrix*vec4(transformed+dir*.5,1.); vec2 a=gl_Position.xy/max(.05,gl_Position.w),b=q.xy/max(.05,q.w); float asp=projectionMatrix[1][1]/projectionMatrix[0][0]; vec2 t=(b-a)*vec2(asp,1.); t=length(t)>1e-7?normalize(t):vec2(1.,0.); vec2 n=vec2(-t.y,t.x);
          float w=edge.y*projectionMatrix[1][1]*uSpan*.5/max(.05,gl_Position.w),W=w+1.; gl_Position.xy+=n*vec2(1./asp,1.)*edge.x*W*2./uSpan*gl_Position.w; vWire=vec2(edge.x*W,w); }`);
      sh.fragmentShader = 'varying vec2 vWire;\n' + sh.fragmentShader.replace('#include <map_fragment>', 'float d=vWire.x,w=vWire.y; diffuseColor.a*=clamp(min(d+.5,w)-max(d-.5,-w),0.,1.); if(diffuseColor.a<.01) discard;');
    }; material.customProgramCacheKey = () => 'town-wire';
    const q = Quilt.of([...this.tiles.values()].map((t) => ({ data: { position: [t.p, 3], dir: [t.d, 3], edge: [t.e, 2] }, index: t.i })), sewn(material), { order: 6, receive: false }), v = new THREE.Vector4(), see = q.onBeforeRender.bind(q); q.onBeforeRender = (r, ...rest) => { size.value = r.getCurrentViewport(v).w; see(r, ...rest); }; this.tiles.clear(); return q;
  }
}
export function hangWires(T, V, W) {
  const P = T.poles.map((p) => { const [ax, az] = dir(p.yaw), y = ground(V, p.x, p.z); return { p, y, at: (l, h, a = 0) => [p.x + az * l + ax * a, y + h, p.z - ax * l + az * a] }; });
  for (const [i, j] of T.wires) {
    const A = P[i], B = P[j]; if (!A || !B) continue; const a = A.p, b = B.p, L = Math.hypot(a.x - b.x, a.z - b.z), flip = Math.cos(a.yaw - b.yaw) < 0 ? -1 : 1, s = Math.min(.9, .00042 * L * L + .06);
    for (const l of [-.8, 0, .8]) W.span(A.at(l, a.h - .12, .16), B.at(l * flip, b.h - .12, .16), s, .007); [1.9, 2.12, 2.34].forEach((h) => W.span(A.at(.22, a.h - h), B.at(.22 * flip, b.h - h), s * 1.05, .009));
    const rnd = seeded(i * 811 + j), low = [[5.9, .012], [5.62, .017], [5.4, .011]]; if (rnd() < .5) low.push([6.25, .009]); low.forEach(([h, r], k) => W.span(A.at(-.2 - k * .03, Math.min(h, a.h - 2.6)), B.at((-.2 - k * .03) * flip, Math.min(h, b.h - 2.6)), s * (1.05 + k * .12), r));
  }
  for (const d of T.drops) { const A = P[d.pole]; if (!A) continue; const y = V.terrain(d.x, d.z).y, a = A.at(.2, A.p.h - 2.2), L = Math.hypot(a[0] - d.x, a[2] - d.z); W.span(a, [d.x, y + d.h, d.z], .02 * L, .007, 6); if ((d.pole + Math.round(d.x)) % 2) W.span(A.at(-.2, 5.6), [d.x + .15, y + d.h - .1, d.z], .03 * L, .005, 6); }
}

// ---- signs ----
const SHAPE = { stop: 'tri', limit20: 'disc', limit30: 'disc', limit40: 'disc', limit50: 'disc', noentry: 'disc', nopark: 'disc', nostop: 'disc', shared: 'disc', ahead: 'disc', bus: 'disc', zebra: 'square', oneway: 'bar', rail: 'diamond', cross: 'diamond', children: 'diamond', signalAhead: 'diamond', taxi: 'square', face: 'disc' };
export function plate(f, sheet, name, u, v, size, d = 0, near = true) {
  const c = sheet.cell[name], K = f.kit.print || f.kit, shape = SHAPE[name] || 'square', pts = []; if (shape === 'disc') for (let i = 0; i < 20; i++) { const a = i / 20 * 2 * Math.PI; pts.push([Math.cos(a) * .5, Math.sin(a) * .5]); } else if (shape === 'tri') { for (const [x, y] of [[-.46, .5], [.46, .5], [.5, .44], [.04, -.36], [-.04, -.36], [-.5, .44]]) pts.unshift([x, y]); pts.reverse(); pts.reverse(); } else if (shape === 'diamond') pts.push([0, -.5], [.5, 0], [0, .5], [-.5, 0]); else if (shape === 'bar') pts.push([-.5, -.155], [.5, -.155], [.5, .155], [-.5, .155]); else pts.push([-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]);
  // A diamond uses the whole cell turned by 45 degrees.
  const uv = ([x, y]) => { if (shape === 'diamond') { const q = .5 * Math.SQRT2, a = (x * q - y * q) * Math.SQRT2 * .98, b = (x * q + y * q) * Math.SQRT2 * .98; void a; void b; const s = x + y, t = y - x; return [.5 + s * .98, .5 + t * .98]; } return [.5 + x, .5 + y]; }, order = shape === 'tri' ? pts.slice().reverse() : pts;
  K.use('smooth', 0xffffff, .05, 0); const w = c[2] - c[0], h = c[3] - c[1], n = order.length, a = []; for (const p of order) { const q = f.at(u + p[0] * size, v + p[1] * size, d + .012), t = uv(p); a.push(K.v(q[0], q[1], q[2], f.nx, 0, f.nz, c[0] + w * t[0], c[1] + h * t[1])); } const flip = signed(order) < 0; for (let i = 1; i < n - 1; i++) flip ? K.t(a[0], a[i + 1], a[i]) : K.t(a[0], a[i], a[i + 1]);
  if (near !== null) { const k = f.kit; k.use('smooth', 0x9da1a1, .6, 0); const b = order.map((p) => { const q = f.at(u + p[0] * size, v + p[1] * size, d); return k.v(q[0], q[1], q[2], -f.nx, 0, -f.nz, 0, 0); }); for (let i = 1; i < n - 1; i++) flip ? k.t(b[0], b[i], b[i + 1]) : k.t(b[0], b[i + 1], b[i]); }
}
const signed = (p) => { let a = 0; p.forEach((q, i) => { const r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; }); return a; };
export function sign(kit, V, s, near, sheet) { const y = ground(V, s.x, s.z), f = Face.toward(kit, s.x, y, s.z, s.yaw), size = { stop: .8, oneway: .82, zebra: .6 }[s.kind] || .6, h = s.h || 2.5; kit.ground = y; kit.use('smooth', 0xb9bcba, .5, 0); kit.rod([s.x, y - .2, s.z], [s.x, y + h + (s.kind === 'oneway' ? .1 : size * .45), s.z], .031, .031, near ? 8 : 4); plate(f, sheet, s.kind, 0, h + .05, size, .036, near); }
export function busStop(kit, V, s, near, sheet) { const y = ground(V, s.x, s.z), f = Face.toward(kit, s.x, y, s.z, s.yaw), b = Face.toward(kit, s.x, y, s.z, s.yaw + Math.PI); kit.ground = y; kit.use('cement', 0xe2dfd6, .8, 0); kit.box(s.x, y, s.z, .5, .12, .5, s.yaw); kit.use('smooth', 0xe9ebe9, .5, 0); kit.rod([s.x, y, s.z], [s.x, y + 2.65, s.z], .035, .035, 8); plate(f, sheet, 'bus', 0, 2.4, .5, .04, near); plate(b, sheet, 'bus', 0, 2.4, .5, .04, near); kit.use('smooth', 0x3a5f96, .4, 0); f.box(-.24, .24, 1.02, 1.72, .03, .06); kit.quad(f.at(.24, 1.02, .03), f.at(-.24, 1.02, .03), f.at(-.24, 1.72, .03), f.at(.24, 1.72, .03)); print(f, sheet, 'table', -.22, .22, 1.06, 1.68, .064); if (sheet.cell['bus' + s.name]) { kit.use('smooth', 0xf2f3f0, .3, 0); f.box(-.3, .3, 1.85, 2.05, .03, .05); print(f, sheet, 'bus' + s.name, -.29, .29, 1.86, 2.04, .054); } }

// Guard pipe beside a pavement.
export function guardPipe(kit, V, g, near) { const line = g.line, q = {}, n = Math.max(1, Math.round(line.length / 2)), colour = 0xe7e8e4; let last = null; for (let i = 0; i <= n; i++) { line.at(line.length * i / n, q); const y = ground(V, q.x, q.z), p = [q.x, y, q.z]; kit.ground = y; kit.use('smooth', colour, .9, 0); kit.rod([p[0], y - .1, p[2]], [p[0], y + .8, p[2]], .042, .042, near ? 8 : 4); if (last) for (const h of near ? [.76, .5, .27] : [.74, .4]) kit.rod([last[0], last[1] + h, last[2]], [p[0], p[1] + h, p[2]], h > .7 ? .03 : .021, h > .7 ? .03 : .021, near ? 7 : 4, false); last = p; } }

export function mirror(kit, V, m, near) { const y = ground(V, m.x, m.z); kit.ground = y; kit.use('smooth', 0xe5761c, .6, 0); kit.rod([m.x, y - .2, m.z], [m.x, y + 2.95, m.z], .042, .042, near ? 8 : 4); m.yaws.forEach((yaw, k) => { const f = Face.toward(kit, m.x, y + 2.45 - k * .02, m.z, yaw), n = near ? 20 : 10, r = .36; f.y -= 0; const u = m.yaws.length > 1 ? (k ? .37 : -.37) : 0, P = (a, q, d) => f.at(u + Math.cos(a) * q, .12 + Math.sin(a) * q, d); for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI, b = (i + 1) / n * 2 * Math.PI; kit.use('smooth', 0xe5761c, .4, 0); kit.quad(P(a, r, .05), P(a, r + .045, .05), P(b, r + .045, .05), P(b, r, .05)); kit.quad(P(a, r + .045, .05), P(a, r + .045, .0), P(b, r + .045, .0), P(b, r + .045, .05)); kit.tri(P(b, r + .045, 0), P(a, r + .045, 0), P(0, 0, 0)); if (!near) { kit.use('smooth', 0x9fb1bd, .08, 0, 6); kit.tri(P(0, 0, .06), P(a, r, .05), P(b, r, .05)); } else { kit.use('smooth', 0x8ea2ae, .05, 0, 6); const c = r * .55; kit.quad(P(a, c, .085), P(a, r, .05), P(b, r, .05), P(b, c, .085)); kit.tri(P(0, 0, .1), P(a, c, .085), P(b, c, .085)); } } kit.use('smooth', 0xe5761c, .4, 0); if (near) { f.box(u - r * .8, u + r * .8, r + .15, r + .18, .03, .2); } }); }

export function vending(kit, V, m, near, sheet) { const y = V.terrain(m.x, m.z).y + Math.max(.02, V.lift(m.x, m.z)), f = Face.toward(kit, m.x, y, m.z, m.yaw), c = [0xc9211e, 0xe9e9e4, 0x1d5ea8][m.v % 3]; kit.ground = y; kit.use('smooth', c, .5, 0); f.box(-.5, .5, .05, 1.83, -.36, .36); kit.quad(f.at(.5, .05, -.36), f.at(-.5, .05, -.36), f.at(-.5, 1.83, -.36), f.at(.5, 1.83, -.36)); print(f, sheet, 'vend' + m.v % 3, -.48, .48, .08, 1.81, .366, .35); if (near) { kit.use('smooth', 0x5b6063, .4, 0); f.box(.55, .98, 0, .92, -.2, .22); kit.use('smooth', 0x22262a, .2, 0); for (const u of [.66, .87]) f.box(u - .07, u + .07, .72, .86, .22, .225); } }

export function thing(kit, V, t, near, sheet) {
  const y = ground(V, t.x, t.z), f = Face.toward(kit, t.x, y, t.z, t.yaw || 0); kit.ground = y;
  if (t.kind === 'post') { kit.use('smooth', 0xc4261f, .4, 0); f.box(-.24, .24, .55, 1.32, -.2, .2); kit.quad(f.at(.24, .55, -.2), f.at(-.24, .55, -.2), f.at(-.24, 1.32, -.2), f.at(.24, 1.32, -.2)); f.box(-.27, .27, 1.32, 1.38, -.23, .23); kit.rod(f.at(0, 0, 0), f.at(0, .55, 0), .11, .11, 10, false); kit.use('smooth', 0x1a1b1d, .2, 0); f.box(-.17, .17, 1.14, 1.19, .2, .21); }
  else if (t.kind === 'phone') { kit.use('smooth', 0xc7ccc9, .5, 0); f.box(-.46, .46, 2.15, 2.4, -.46, .46); for (const [u, d] of [[-.44, -.44], [.4, -.44], [-.44, .4], [.4, .4]]) f.box(u, u + .04, 0, 2.15, d, d + .04, false); kit.use('smooth', 0x3e7d58, .4, 0); f.box(-.2, .2, .95, 1.5, -.4, -.2); }
  else if (t.kind === 'clock') { kit.use('smooth', 0x4d5557, .4, 0); kit.rod([t.x, y, t.z], [t.x, y + 3.9, t.z], .06, .05, 8, false); plate(f, sheet, 'face', 0, 4.2, .75, .07, near); plate(Face.toward(kit, t.x, y, t.z, (t.yaw || 0) + Math.PI), sheet, 'face', 0, 4.2, .75, .07, near); }
  else if (t.kind === 'taxi') { kit.use('smooth', 0xbfc3c3, .4, 0); kit.rod([t.x, y, t.z], [t.x, y + 2.6, t.z], .035, .035, 8); plate(f, sheet, 'taxi', 0, 2.35, .6, .04, near); }
  else if (t.kind === 'bench') { kit.use('grain', 0x8a6a4a, .6, 0); f.box(-.8, .8, .38, .43, -.2, .2); f.box(-.8, .8, .55, .82, -.26, -.22); kit.use('smooth', 0x4a4e50, .4, 0); for (const u of [-.65, .6]) f.box(u, u + .05, 0, .55, -.24, .18, false); }
}

// ---- signals ----
// Housings are static; the lamps are instanced and recoloured as the lights change.
export function headAt(h) { const [sx, sz] = dir(h.side); return { x: h.x + sx * h.arm, z: h.z + sz * h.arm }; }
export function signalPost(kit, V, h, near, sheet) {
  const y = ground(V, h.x, h.z), q = headAt(h); kit.ground = y; kit.use('smooth', 0x9da2a3, .8, 0); const s = near ? 10 : 5; kit.rod([h.x, y - .2, h.z], [h.x, y + 6.1, h.z], .115, .08, s); if (h.arm > .6) { kit.rod([h.x, y + 5.35, h.z], [q.x, y + 5.72, q.z], .05, .035, near ? 8 : 4, false); kit.rod([h.x, y + 5.0, h.z], [h.x + (q.x - h.x) * .45, y + 5.5, h.z + (q.z - h.z) * .45], .02, .02, 5, false); }
  const f = Face.toward(kit, q.x, y + 5.25, q.z, h.face); kit.use('smooth', 0xc9ccca, .6, 0); f.box(-.62, .62, -.2, .2, -.07, .07); kit.quad(f.at(.62, -.2, -.07), f.at(-.62, -.2, -.07), f.at(-.62, .2, -.07), f.at(.62, .2, -.07)); kit.use('smooth', 0x33373a, .3, 0); f.rect(-.6, .6, -.18, .18, .072); if (near) { for (const u of [-.4, 0, .4]) for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI, b = (i + 1) / 7 * Math.PI, r = .165; kit.quad(f.at(u + Math.cos(b) * r, Math.sin(b) * r, .072), f.at(u + Math.cos(b) * r, Math.sin(b) * r, .23), f.at(u + Math.cos(a) * r, Math.sin(a) * r, .23), f.at(u + Math.cos(a) * r, Math.sin(a) * r, .072)); kit.quad(f.at(u + Math.cos(a) * r, Math.sin(a) * r, .072), f.at(u + Math.cos(a) * r, Math.sin(a) * r, .23), f.at(u + Math.cos(b) * r, Math.sin(b) * r, .23), f.at(u + Math.cos(b) * r, Math.sin(b) * r, .072)); } }
  if (sheet.cell['node' + h.node]) { kit.use('smooth', 0xf1f2ef, .3, 0); f.box(-.72, .72, .32, .62, -.02, .02); print(f, sheet, 'node' + h.node, -.7, .7, .34, .6, .024); kit.quad(f.at(.72, .32, -.02), f.at(-.72, .32, -.02), f.at(-.72, .62, -.02), f.at(.72, .62, -.02)); }
}
export function walkPost(kit, V, w, near) { const y = ground(V, w.x, w.z), f = Face.toward(kit, w.x, y, w.z, w.face); kit.ground = y; kit.use('smooth', 0x9da2a3, .8, 0); kit.rod([w.x, y - .2, w.z], [w.x, y + 3.35, w.z], .057, .057, near ? 8 : 4); kit.use('smooth', 0xbfc3c1, .5, 0); f.box(-.2, .2, 2.4, 3.2, .06, .22); kit.quad(f.at(.2, 2.4, .06), f.at(-.2, 2.4, .06), f.at(-.2, 3.2, .06), f.at(.2, 3.2, .06)); kit.use('smooth', 0x24282a, .3, 0); f.rect(-.18, .18, 2.42, 3.18, .222); if (near) { kit.use('smooth', 0xf0c21c, .5, 0); f.box(-.07, .07, .95, 1.2, .057, .12); } }

export class SignalLamps {
  constructor(T, V, signals, sheet, texture) {
    this.T = T; this.signals = signals; this.group = new THREE.Group(); const disc = new THREE.CircleGeometry(.15, 18), m = new THREE.Matrix4(), e = new THREE.Euler(); this.heads = new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ color: 0xffffff }), T.heads.length * 3); this.last = [];
    T.heads.forEach((h, i) => { const q = headAt(h), y = ground(V, h.x, h.z) + 5.25, [fx, fz] = dir(h.face), rx = Math.cos(h.face), rz = -Math.sin(h.face); [-.4, 0, .4].forEach((u, k) => { m.makeRotationFromEuler(e.set(0, h.face, 0)); m.setPosition(q.x + rx * u + fx * .078, y, q.z + rz * u + fz * .078); this.heads.setMatrixAt(i * 3 + k, m); this.heads.setColorAt(i * 3 + k, new THREE.Color(0, 0, 0)); }); });
    const panel = (name) => { const c = sheet.cell[name], g = new THREE.PlaneGeometry(.32, .32), uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) ? c[2] : c[0], uv.getY(i) ? c[3] : c[1]); return new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ map: texture }), T.walkers.length); }; this.red = panel('walkRed'); this.green = panel('walkGreen');
    T.walkers.forEach((w, i) => { const y = ground(V, w.x, w.z), [fx, fz] = dir(w.face); for (const [mesh, h] of [[this.red, 2.99], [this.green, 2.61]]) { m.makeRotationFromEuler(e.set(0, w.face, 0)); m.setPosition(w.x + fx * .226, y + h, w.z + fz * .226); mesh.setMatrixAt(i, m); mesh.setColorAt(i, new THREE.Color(.1, .1, .1)); } });
    for (const k of [this.heads, this.red, this.green]) { k.frustumCulled = false; this.group.add(k); }
  }
  update(t) {
    const c = COLOUR, blink = t % 1 < .5; let dirty = false; this.T.heads.forEach((h, i) => { const s = this.signals.light(h.node, h.edge, h.end, t)?.state || 'r'; if (this.last[i] === s) return; this.last[i] = s; dirty = true; ['g', 'y', 'r'].forEach((k, j) => this.heads.setColorAt(i * 3 + j, s === k ? c[k] : c['dark' + k])); }); if (dirty) this.heads.instanceColor.needsUpdate = true;
    const n = this.T.heads.length; dirty = false; this.T.walkers.forEach((w, i) => { const s = this.signals.walk(w.node, w.edge, w.end, t)?.state || 'r', k = s === 'b' ? (blink ? 'b1' : 'b0') : s; if (this.last[n + i] === k) return; this.last[n + i] = k; dirty = true; this.red.setColorAt(i, s === 'r' ? c.on : c.off); this.green.setColorAt(i, s === 'g' || k === 'b1' ? c.on : c.off); }); if (dirty) this.red.instanceColor.needsUpdate = this.green.instanceColor.needsUpdate = true;
  }
}
const COLOUR = { g: new THREE.Color(.05, 3.4, 2.2), y: new THREE.Color(4.2, 2.3, .12), r: new THREE.Color(5.2, .22, .1), darkg: new THREE.Color(.012, .03, .028), darky: new THREE.Color(.035, .028, .01), darkr: new THREE.Color(.035, .012, .01), on: new THREE.Color(3, 3, 3), off: new THREE.Color(.05, .05, .05) };
void shade; void net;

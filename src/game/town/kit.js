// Collects the walls, roofs and small parts of a street into one mesh per block.
import * as THREE from 'three';
import { FIN, FIN_SIZE } from './finishes.js';

const rgb = new Map();
const unhex = (c) => { let v = rgb.get(c); if (!v) rgb.set(c, v = [c >> 16 & 255, c >> 8 & 255, c & 255]); return v; };
export const shade = (c, k) => { const [r, g, b] = unhex(c), f = (v) => Math.max(0, Math.min(255, Math.round(v * k))); return f(r) << 16 | f(g) << 8 | f(b); };
export const blend = (a, b, k) => { const p = unhex(a), q = unhex(b), f = (i) => Math.round(p[i] + (q[i] - p[i]) * k); return f(0) << 16 | f(1) << 8 | f(2); };

export class Kit {
  constructor(size = 2048) { this.n = 0; this.m = 0; this.#room(size, size * 2); this.ground = 0; this.use('smooth', 0xffffff); }
  #room(v, i) {
    const grow = (T, old, k) => { const a = new T(k); if (old) a.set(old); return a; };
    this.pos = grow(Float32Array, this.pos, v * 3); this.nor = grow(Int8Array, this.nor, v * 4); this.uv = grow(Float32Array, this.uv, v * 2); this.paint = grow(Uint8Array, this.paint, v * 4); this.fin = grow(Uint8Array, this.fin, v * 4); this.rise = grow(Int16Array, this.rise, v * 2); this.idx = grow(Uint32Array, this.idx, i); this.cap = v; this.icap = i;
  }
  // Set the finish for what follows. `dirt` 0..2.5, `seed` any number, `kind` see kitMaterial().
  use(layer, paint = 0xffffff, dirt = .5, seed = 0, kind = 0) { this.layer = typeof layer === 'string' ? FIN[layer] : layer; const s = FIN_SIZE[this.layer]; this.su = 1 / s[0]; this.sv = 1 / s[1]; this.c = unhex(paint); this.dirt = Math.min(255, Math.round(dirt * 100)); this.seed = Math.floor(Math.abs(seed) * 8) & 255; this.kind = kind; this.pane = 0; return this; }
  v(x, y, z, nx, ny, nz, u, v) {
    if (this.n >= this.cap) this.#room(this.cap * 2, this.icap); const n = this.n++;
    this.pos[n * 3] = x; this.pos[n * 3 + 1] = y; this.pos[n * 3 + 2] = z; this.nor[n * 4] = nx * 127; this.nor[n * 4 + 1] = ny * 127; this.nor[n * 4 + 2] = nz * 127; this.uv[n * 2] = u; this.uv[n * 2 + 1] = v;
    this.paint[n * 4] = this.c[0]; this.paint[n * 4 + 1] = this.c[1]; this.paint[n * 4 + 2] = this.c[2]; this.paint[n * 4 + 3] = 255; this.fin[n * 4] = this.layer; this.fin[n * 4 + 1] = this.kind; this.fin[n * 4 + 2] = this.dirt; this.fin[n * 4 + 3] = this.seed;
    this.rise[n * 2] = Math.max(-100, Math.min(32000, (y - this.ground) * 100)); this.rise[n * 2 + 1] = this.pane; return n;
  }
  t(a, b, c) { if (this.m + 3 > this.icap) this.#room(this.cap, this.icap * 2); this.idx[this.m++] = a; this.idx[this.m++] = b; this.idx[this.m++] = c; }
  // Four corners, counter-clockwise from the front. uv in metres.
  quad(p, q, r, s, uv) {
    const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], bx = s[0] - p[0], by = s[1] - p[1], bz = s[2] - p[2], cx = r[0] - p[0], cy = r[1] - p[1], cz = r[2] - p[2], ex = s[0] - q[0], ey = s[1] - q[1], ez = s[2] - q[2];
    // The diagonals give a normal for any shape, triangles included. Nothing is drawn for one without area.
    let nx = cy * ez - cz * ey, ny = cz * ex - cx * ez, nz = cx * ey - cy * ex; const l = Math.hypot(nx, ny, nz); if (l < 1e-7) return this; nx /= l; ny /= l; nz /= l;
    if (!uv) { const w = Math.hypot(ax, ay, az), h = Math.hypot(bx, by, bz); uv = [0, 0, w, 0, w, h, 0, h]; } const k = this.su, m = this.sv;
    const a = this.v(p[0], p[1], p[2], nx, ny, nz, uv[0] * k, uv[1] * m), b = this.v(q[0], q[1], q[2], nx, ny, nz, uv[2] * k, uv[3] * m), c = this.v(r[0], r[1], r[2], nx, ny, nz, uv[4] * k, uv[5] * m), d = this.v(s[0], s[1], s[2], nx, ny, nz, uv[6] * k, uv[7] * m); this.t(a, b, c); this.t(a, c, d); return this;
  }
  tri(p, q, r, uv) {
    const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], bx = r[0] - p[0], by = r[1] - p[1], bz = r[2] - p[2]; let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz); if (l < 1e-7) return this; nx /= l; ny /= l; nz /= l; const k = this.su, m = this.sv; uv ||= [0, 0, 1, 0, 0, 1];
    this.t(this.v(p[0], p[1], p[2], nx, ny, nz, uv[0] * k, uv[1] * m), this.v(q[0], q[1], q[2], nx, ny, nz, uv[2] * k, uv[3] * m), this.v(r[0], r[1], r[2], nx, ny, nz, uv[4] * k, uv[5] * m)); return this;
  }
  // A box from its centre line: axis from p to q, w wide (across), h tall, upright.
  beam(p, q, w, h, caps = true) {
    let dx = q[0] - p[0], dz = q[2] - p[2]; const l = Math.hypot(dx, dz); if (l < .002) return this.box(p[0], Math.min(p[1], q[1]), p[2], w, Math.abs(q[1] - p[1]), w, 0, caps); dx /= l; dz /= l; const sx = dz * w / 2, sz = -dx * w / 2, H = h / 2;          // s points left of the axis
    const A = [p[0] + sx, p[1] - H, p[2] + sz], B = [q[0] + sx, q[1] - H, q[2] + sz], C = [q[0] + sx, q[1] + H, q[2] + sz], D = [p[0] + sx, p[1] + H, p[2] + sz], E = [p[0] - sx, p[1] - H, p[2] - sz], F = [q[0] - sx, q[1] - H, q[2] - sz], G = [q[0] - sx, q[1] + H, q[2] - sz], I = [p[0] - sx, p[1] + H, p[2] - sz];
    this.quad(A, B, C, D); this.quad(F, E, I, G); this.quad(D, C, G, I); this.quad(E, F, B, A); if (caps) { this.quad(E, A, D, I); this.quad(B, F, G, C); } return this;
  }
  // An upright box turned by `yaw`: w across, d deep along the heading.
  box(x, y, z, w, h, d, yaw = 0, bottom = false) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw), lx = fz, lz = -fx, c = (a, b, e) => [x + lx * a + fx * b, y + e, z + lz * a + fz * b], W = w / 2, D = d / 2;
    const a = c(W, D, 0), b = c(-W, D, 0), e = c(-W, -D, 0), f = c(W, -D, 0), A = c(W, D, h), B = c(-W, D, h), E = c(-W, -D, h), F = c(W, -D, h);
    this.quad(b, a, A, B); this.quad(f, e, E, F); this.quad(a, f, F, A); this.quad(e, b, B, E); this.quad(B, A, F, E); if (bottom) this.quad(a, b, e, f); return this;
  }
  // A round post or drum between two points, with smooth sides.
  rod(p, q, r0, r1 = r0, sides = 8, cap = true) {
    let dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2]; const l = Math.hypot(dx, dy, dz) || 1e-4; dx /= l; dy /= l; dz /= l; let ux, uy, uz; if (Math.abs(dy) > .9) { ux = 1; uy = 0; uz = 0; } else { ux = 0; uy = 1; uz = 0; } const k = ux * dx + uy * dy + uz * dz; ux -= k * dx; uy -= k * dy; uz -= k * dz; const m = Math.hypot(ux, uy, uz); ux /= m; uy /= m; uz /= m; const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux, base = this.n;
    for (let i = 0; i <= sides; i++) { const a = i / sides * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), nx = ux * c + vx * s, ny = uy * c + vy * s, nz = uz * c + vz * s, u = a * r0 * this.su; this.v(p[0] + nx * r0, p[1] + ny * r0, p[2] + nz * r0, nx, ny, nz, u, 0); this.v(q[0] + nx * r1, q[1] + ny * r1, q[2] + nz * r1, nx, ny, nz, u, l * this.sv); }
    for (let i = 0; i < sides; i++) { const a = base + i * 2; this.t(a, a + 2, a + 3); this.t(a, a + 3, a + 1); }
    if (cap) { const c = this.v(q[0], q[1], q[2], dx, dy, dz, 0, 0); for (let i = 0; i <= sides; i++) { const j = base + i * 2 + 1; this.v(this.pos[j * 3], this.pos[j * 3 + 1], this.pos[j * 3 + 2], dx, dy, dz, 0, 0); } for (let i = 0; i < sides; i++) this.t(c, c + 1 + i, c + 2 + i); } return this;
  }
  // A flat polygon (ring of x, z) at height y, facing up or down.
  flat(ring, y, up = true, turn = 0) {
    const pts = []; for (let i = 0; i < ring.length; i += 2) pts.push(new THREE.Vector2(ring[i], ring[i + 1])); const tris = THREE.ShapeUtils.triangulateShape(pts, []), base = this.n, c = Math.cos(turn), s = Math.sin(turn), at = typeof y === 'function' ? y : () => y;
    for (const p of pts) this.v(p.x, at(p.x, p.y), p.y, 0, up ? 1 : -1, 0, (p.x * c + p.y * s) * this.su, (p.y * c - p.x * s) * this.sv);
    for (const [a, b, d] of tris) { const o = (pts[b].x - pts[a].x) * (pts[d].y - pts[a].y) - (pts[b].y - pts[a].y) * (pts[d].x - pts[a].x) > 0; if (o === up) this.t(base + a, base + d, base + b); else this.t(base + a, base + b, base + d); } return this;
  }
  // All of it normalised: other integers have no direct format on Windows, and the driver would build every shader twice.
  geometry() {
    if (!this.m) return null; const g = new THREE.BufferGeometry(), n = this.n;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(0, n * 4), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, n * 2), 2)); g.setAttribute('paint', new THREE.BufferAttribute(this.paint.slice(0, n * 4), 4, true)); g.setAttribute('fin', new THREE.BufferAttribute(this.fin.slice(0, n * 4), 4, true)); g.setAttribute('rise', new THREE.BufferAttribute(this.rise.slice(0, n * 2), 2, true));
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? this.idx.slice(0, this.m) : Uint16Array.from(this.idx.subarray(0, this.m)), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
  // What is in the kit now, without a copy.
  data() { const n = this.n; return { data: { position: [this.pos.subarray(0, n * 3), 3], normal: [this.nor.subarray(0, n * 4), 4, true], uv: [this.uv.subarray(0, n * 2), 2], paint: [this.paint.subarray(0, n * 4), 4, true], fin: [this.fin.subarray(0, n * 4), 4, true], rise: [this.rise.subarray(0, n * 2), 2, true] }, index: this.idx.subarray(0, this.m) }; }
  clear() { this.n = this.m = 0; return this; }
}

// One face of a building seen from the street: u to the right, v up, d out of the wall.
export class Face {
  constructor(kit, left, right, y0) { this.kit = kit; const dx = right[0] - left[0], dz = right[1] - left[1]; this.w = Math.hypot(dx, dz); this.rx = dx / this.w; this.rz = dz / this.w; this.nx = -this.rz; this.nz = this.rx; this.ox = left[0]; this.oz = left[1]; this.y = y0; }
  // A free-standing face at (x, y, z) looking along `yaw`: u = 0 at the point itself.
  static toward(kit, x, y, z, yaw) { return new Face(kit, [x, z], [x + Math.cos(yaw), z - Math.sin(yaw)], y); }
  at(u, v, d = 0) { return [this.ox + this.rx * u + this.nx * d, this.y + v, this.oz + this.rz * u + this.nz * d]; }
  rect(u0, u1, v0, v1, d = 0, uv) { this.kit.quad(this.at(u0, v0, d), this.at(u1, v0, d), this.at(u1, v1, d), this.at(u0, v1, d), uv || [u0, v0, u1, v0, u1, v1, u0, v1]); return this; }
  // The face at right angles, starting at (u, d): way 1 looks left and runs away from this wall, -1 looks right and runs back to it.
  turn(u, d, way) { const a = this.at(u, 0, d), b = this.at(u, 0, d + way); return new Face(this.kit, [a[0], a[2]], [b[0], b[2]], this.y); }
  // A box standing off the wall: front, sides, top and underside.
  box(u0, u1, v0, v1, d0, d1, under = true) {
    const k = this.kit, a = this.at(u0, v0, d1), b = this.at(u1, v0, d1), c = this.at(u1, v1, d1), e = this.at(u0, v1, d1), A = this.at(u0, v0, d0), B = this.at(u1, v0, d0), C = this.at(u1, v1, d0), E = this.at(u0, v1, d0), D = d1 - d0;
    k.quad(a, b, c, e, [u0, v0, u1, v0, u1, v1, u0, v1]); k.quad(A, a, e, E, [0, v0, D, v0, D, v1, 0, v1]); k.quad(b, B, C, c, [0, v0, D, v0, D, v1, 0, v1]); k.quad(e, c, C, E, [u0, 0, u1, 0, u1, D, u0, D]); if (under) k.quad(A, B, b, a, [u0, 0, u1, 0, u1, D, u0, D]); return this;
  }
}

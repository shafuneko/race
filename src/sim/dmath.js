// Deterministic math: only IEEE-754 basic ops (+-*/ sqrt) so results match across browsers.
// Math.sin/cos/atan/exp are implementation-defined in JS; never use them in sim code.

export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
export const HALF_PI = 1.5707963267948966;

export const sqrt = Math.sqrt; // IEEE correctly rounded -> deterministic
export const abs = Math.abs;
export const min = Math.min;
export const max = Math.max;
export const floor = Math.floor;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const sign = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// sin on [-pi, pi] after reduction, 11th-order minimax-ish Taylor (err < 1e-7 after reduction)
export function sin(x) {
  x = x - TAU * floor((x + PI) / TAU); // -> [-pi, pi)
  if (x > HALF_PI) x = PI - x;
  else if (x < -HALF_PI) x = -PI - x;
  const x2 = x * x;
  return x * (1 + x2 * (-1 / 6 + x2 * (1 / 120 + x2 * (-1 / 5040 + x2 * (1 / 362880 + x2 * (-1 / 39916800 + x2 / 6227020800))))));
}
export const cos = (x) => sin(x + HALF_PI);

// atan: range-reduced rational approximation (err ~1e-9)
export function atan(x) {
  let neg = false, inv = false;
  if (x < 0) { x = -x; neg = true; }
  if (x > 1) { x = 1 / x; inv = true; }
  // reduce further: atan(x) = pi/6 + atan((x*sqrt3-1)/(sqrt3+x)) for x > 2-sqrt3
  let off = 0;
  if (x > 0.2679491924311227) {
    x = (x * 1.7320508075688772 - 1) / (1.7320508075688772 + x);
    off = 0.5235987755982988;
  }
  const x2 = x * x;
  let r = x * (1 + x2 * (-1 / 3 + x2 * (1 / 5 + x2 * (-1 / 7 + x2 * (1 / 9 + x2 * (-1 / 11 + x2 / 13))))));
  r += off;
  if (inv) r = HALF_PI - r;
  return neg ? -r : r;
}
export function atan2(y, x) {
  if (x > 0) return atan(y / x);
  if (x < 0) return y >= 0 ? atan(y / x) + PI : atan(y / x) - PI;
  return y > 0 ? HALF_PI : y < 0 ? -HALF_PI : 0;
}
// exp via range reduction 2^k * e^r
export function exp(x) {
  if (x < -700) return 0;
  const k = floor(x * 1.4426950408889634 + 0.5);
  const r = x - k * 0.6931471805599453;
  let s = 1 + r * (1 + r * (1 / 2 + r * (1 / 6 + r * (1 / 24 + r * (1 / 120 + r * (1 / 720 + r / 5040))))));
  // multiply by 2^k exactly
  let p = 1;
  let kk = k < 0 ? -k : k;
  let b = 2;
  while (kk) { if (kk & 1) p *= b; b *= b; kk >>= 1; }
  return k < 0 ? s / p : s * p;
}
export const tanh = (x) => { const e = exp(-2 * abs(x)); const t = (1 - e) / (1 + e); return x < 0 ? -t : t; };

// --- Vec3 helpers (plain objects, mutable) ---
export class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone() { return new V3(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  addScaled(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  scale(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  len() { return sqrt(this.x * this.x + this.y * this.y + this.z * this.z); }
  norm() { const l = this.len(); if (l > 1e-12) this.scale(1 / l); return this; }
  crossVecs(a, b) { const x = a.y * b.z - a.z * b.y, y = a.z * b.x - a.x * b.z, z = a.x * b.y - a.y * b.x; this.x = x; this.y = y; this.z = z; return this; }
}

// Quaternion (x,y,z,w)
export class Q {
  constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
  copy(q) { this.x = q.x; this.y = q.y; this.z = q.z; this.w = q.w; return this; }
  norm() { const l = sqrt(this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w); this.x /= l; this.y /= l; this.z /= l; this.w /= l; return this; }
  // rotate vector v (local->world) into out
  rotate(v, out) {
    const { x, y, z, w } = this;
    const tx = 2 * (y * v.z - z * v.y), ty = 2 * (z * v.x - x * v.z), tz = 2 * (x * v.y - y * v.x);
    out.x = v.x + w * tx + (y * tz - z * ty);
    out.y = v.y + w * ty + (z * tx - x * tz);
    out.z = v.z + w * tz + (x * ty - y * tx);
    return out;
  }
  // inverse rotate (world->local)
  irotate(v, out) {
    const x = -this.x, y = -this.y, z = -this.z, w = this.w;
    const tx = 2 * (y * v.z - z * v.y), ty = 2 * (z * v.x - x * v.z), tz = 2 * (x * v.y - y * v.x);
    out.x = v.x + w * tx + (y * tz - z * ty);
    out.y = v.y + w * ty + (z * tx - x * tz);
    out.z = v.z + w * tz + (x * ty - y * tx);
    return out;
  }
  // integrate world angular velocity w over dt
  integrate(wv, dt) {
    const hx = wv.x * dt * 0.5, hy = wv.y * dt * 0.5, hz = wv.z * dt * 0.5;
    const { x, y, z, w } = this;
    this.x += hx * w + hy * z - hz * y;
    this.y += hy * w + hz * x - hx * z;
    this.z += hz * w + hx * y - hy * x;
    this.w += -hx * x - hy * y - hz * z;
    return this.norm();
  }
  setFromYaw(yaw) { const h = yaw * 0.5; this.x = 0; this.y = sin(h); this.z = 0; this.w = cos(h); return this; }
  // build from basis (forward=+Z, up=+Y, left=+X) columns
  setFromBasis(lx, ly, lz, ux, uy, uz, fx, fy, fz) {
    const m00 = lx, m01 = ux, m02 = fx, m10 = ly, m11 = uy, m12 = fy, m20 = lz, m21 = uz, m22 = fz;
    const tr = m00 + m11 + m22;
    if (tr > 0) { const s = 0.5 / sqrt(tr + 1); this.w = 0.25 / s; this.x = (m21 - m12) * s; this.y = (m02 - m20) * s; this.z = (m10 - m01) * s; }
    else if (m00 > m11 && m00 > m22) { const s = 2 * sqrt(1 + m00 - m11 - m22); this.w = (m21 - m12) / s; this.x = 0.25 * s; this.y = (m01 + m10) / s; this.z = (m02 + m20) / s; }
    else if (m11 > m22) { const s = 2 * sqrt(1 + m11 - m00 - m22); this.w = (m02 - m20) / s; this.x = (m01 + m10) / s; this.y = 0.25 * s; this.z = (m12 + m21) / s; }
    else { const s = 2 * sqrt(1 + m22 - m00 - m11); this.w = (m10 - m01) / s; this.x = (m02 + m20) / s; this.y = (m12 + m21) / s; this.z = 0.25 * s; }
    return this.norm();
  }
}

// deterministic PRNG (mulberry32)
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

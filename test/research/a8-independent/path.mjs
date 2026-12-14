// Characteristics in an open rectangular support. State travels along one ray
// from its own birth to its FIRST departure. No interpolation between rays.
import assert from 'node:assert/strict';
export const A = .075, B = .095, area = 4 * A * B;
const ix2 = 1 / (A*A), iy2 = 1 / (B*B);
export const shape = (x, y) => 2.25 * Math.max(0, 1-x*x*ix2) * Math.max(0, 1-y*y*iy2);

// Exact rigid flow. The half-angle form avoids subtracting cos(kh) from 1.
export function arc(U, k, O, h) {
  const a = .5*k*h, s = Math.sin(a), c = Math.cos(a), sh = Math.sin(.5*a);
  const z = .5*O*h;
  return { h, s, c, S: 2*c*s, C: 1-2*s*s,
    dx: k ? U*2*c*s/k : U*h, dy: k ? 2*U*s*s/k : 0,
    mx: k ? U*s/k : .5*U*h, my: k ? 2*U*sh*sh/k : 0,
    z, inv: 1/(1+z*z), spin: Math.sqrt(1+z*z) };
}

// X decreases strictly on these inputs. Y may turn at X=0: checking
// just the end point would miss a departure and return on the same edge.
export function exitAt(x, y, X, Y, U, k, h) {
  const D = k*y - U;
  let first = Infinity;
  if (X <= -A) {
    // q = 2 tan(kt/2) / k solves (x+A) - Dq - (x-A)k²q²/4 = 0.
    const q = 2*(x+A)/(D+Math.sqrt(D*D+k*k*(x*x-A*A)));
    first = Math.min(h, k ? 2*Math.atan(.5*k*q)/k : q);
  }
  if (!k) return first;
  let hi = h, side = Math.abs(Y) >= B;
  if (x > 0 && X <= 0) {
    const peak = y + k*x*x/(D+Math.sqrt(D*D+k*k*x*x));
    if (Math.sign(k)*peak >= B) {
      hi = Math.atan(k*x/D)/k;
      side = true;
    }
  }
  if (side) {
    let lo = 0;
    for (let i = 0; i < 45; i++) {
      const t = (lo+hi)*.5, s = Math.sin(.5*k*t);
      if (Math.abs(y+x*Math.sin(k*t)-2*D*s*s/k) >= B) hi = t;
      else lo = t;
    }
    first = Math.min(first, hi);
  }
  return first;
}

// Split every linear load segment, also isolating entry into contact.
export function partition(frame, limit) {
  const { U, k, O, dt, load, N } = frame;
  assert.ok(U+Math.abs(k)*B < 0 && Math.abs(k)*dt < .1, 'Requires monotone X, small arc');
  const slabs = [];
  let exact = 0, discrete = 0, maxH = 0;
  for (let i = 1; i < load.length; i++) {
    const [a,L] = load[i-1], [b,R] = load[i], span = (b-a)*dt;
    exact += span*(L+R)*.5;
    const count = Math.ceil(span/limit);
    for (let j = 0; j < count; j++) {
      const start = dt*(a+(b-a)*j/count), end = dt*(j+1 === count ? b : a+(b-a)*(j+1)/count);
      const l = L+(R-L)*j/count, r = j+1 === count ? R : L+(R-L)*(j+1)/count;
      if (end <= start) continue;
      const flow = arc(U, k, O, end-start);
      maxH = Math.max(maxH, flow.h);
      discrete += flow.h*(l+r)*.5;
      slabs.push({ start, end, l, r, flow });
    }
  }
  assert.ok(Math.max(Math.abs(exact-dt*N), Math.abs(discrete-dt*N)) < 1e-10);
  return { ...frame, slabs, maxH, exact, discrete };
}

// Two Gauss points in each panel, with weights 1/n on the unit interval.
export function nodes(n) {
  assert.ok(n >= 2 && n % 2 === 0);
  return Array.from({length:n}, (_,j) => (2*(j>>1)+1+(j%2 ? 1 : -1)/Math.sqrt(3))/n);
}
export function seeds(frames, nx, ny, emit) {
  const xs = nodes(nx), ys = nodes(ny), side = nodes(nx/2);
  for (const x of xs) for (const y of ys)
    emit(0, 0, (2*x-1)*A, (2*y-1)*B, 1/(nx*ny));
  // Front: midpoint in entry time, Gauss in Y. Sides: only the half
  // with inward velocity is integrated; Gauss in both time and X.
  const times = nodes(2*Math.ceil(nx/64));
  for (let j = 0; j < frames.length; j++) {
    const { U, k, dt } = frames[j];
    const n = Math.ceil((-U+Math.abs(k)*B)*dt*nx/(2*A));
    for (let i = 0; i < n; i++) for (const v of ys) {
      const y = B*(2*v-1);
      emit(j, (i+.5)*dt/n, A, y, (k*y-U)*dt*(2*B)/(n*ny*area));
    }
    if (k) for (const t of times) for (const u of side) for (const sign of [-1,1]) {
      const x = sign*u*A, y = -Math.sign(k*x)*B;
      emit(j, t*dt, x, y, Math.abs(k*x)*A*dt/(area*side.length*times.length));
    }
  }
}

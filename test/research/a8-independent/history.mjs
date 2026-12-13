// Standalone reader. No production or research code is imported.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

export const hashes = {
  F8: '50d7f32c2f53c4b320aeeacda01857b9a015f9eaa7457243db53289d3859d6a9',
  F25: '8e252b0567bc9c8b343681cb248cc45e9f8c29425b11649ed6708e635a3c717a',
};
export function readHistory(dir, name) {
  const raw = readFileSync(join(dir, name + '.json'));
  const sha256 = createHash('sha256').update(raw).digest('hex');
  assert.equal(sha256, hashes[name], 'Use the original fixed-steering A8 inputs');
  const { opts, rec } = JSON.parse(raw);
  assert.equal(rec.length, name === 'F8' ? 809 : 801);
  assert.ok(opts.fixed && opts.nx === 16 && opts.ny === 6 && opts.dt === .001);
  let sum = 0;
  for (const q of rec) {
    assert.ok(q.dt > 0 && q.dt <= .001 && q.wheels.length === 4 && Math.abs(q.t - sum) < 1e-12);
    sum += q.dt;
  }
  assert.ok(Math.abs(sum - .8) < 1e-12);
  return { name, sha256, rec };
}

const dot = (x, y) => x.reduce((v, a, i) => v + a * y[i], 0);
function cross([x, y, z], [a, b, c]) { return [y*c-z*b, z*a-x*c, x*b-y*a]; }

// Knots in fractions of this accepted dt, including zero-load spans.
export function knots(N, { d0, d1, N0, N1 }) {
  if (N === 0) return [[0, 0], [1, 0]];
  assert.ok(N > 0 && Math.max(d0, d1) > 0);
  const a = d0 > 0 ? 0 : d0 / (d0 - d1);
  const b = d1 > 0 ? 1 : d0 / (d0 - d1);
  const L = d0 > 0 ? N0 : 0, R = d1 > 0 ? N1 : 0;
  const m = N / (b - a), w = L + R ? Math.min(.5, m / (L + R)) : .5;
  const H = (m - .5 * w * (L + R)) / (1 - w);
  assert.ok(Math.min(H, L, R) >= 0);
  const q = [[a, L], [a + w * (b - a), H]];
  if (w < .5) q.push([b - w * (b - a), H]);
  q.push([b, R]);
  if (a > 0) q.unshift([0, 0]);
  if (b < 1) q.push([1, 0]);
  return q;
}

export function decode({ t, dt, mid, wheels }, index) {
  const { N, g, u } = wheels[index], { fwd, lat, axle } = g;
  const n = cross(fwd, lat);
  const v = g.J.map(row => dot(row, mid)), w = g.angularJ.map(row => dot(row, mid));
  const rho = dot(w, lat) / dot(axle, lat);
  return {
    t, dt, N, load: knots(N, g), U: -g.R * rho, k: rho * dot(axle, n), O: dot(w, n),
    sx: -dot(v, fwd) - u[0], sy: -dot(v, lat) - u[1],
  };
}

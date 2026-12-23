import assert from 'node:assert/strict';
import { FastCarcassBrush } from '../src/sim/physics/brush/brush-carcass-fast.mjs';

// Force the Newton tangent to be singular at the warm start. The fallback
// starts at zero interface velocity and must see the unmodified entry state.
for (const history of [false, true]) {
  const b = {
    x: Float64Array.of(4), y: Float64Array.of(7),
    ...(history ? {z: Float64Array.of(0.5)} : {}),
    energy: () => 0,
    step(dt, vx) {
      this.x[0]++;
      this.y[0] += 2;
      if (history) this.z[0] += 0.125;
      return {fx: vx > 0.5 ? 10 + 5180*vx : 0, fy: 0};
    },
  };
  const c = new FastCarcassBrush(b);
  for(let i=1;i<=3;i++){
    c.lastUx = 1;
    const force = c.step(0.001, 0, 0, 0, 500);
    assert.equal(force.fx, 0);
    assert.equal(force.fy, 0);
    assert.equal(force.residual, 0);
    assert.equal(c.fallbacks, i);
    assert.equal(b.x[0], 4+i);
    assert.equal(b.y[0], 7+2*i);
    if(history) assert.equal(b.z[0], 0.5+0.125*i);
  }
}
console.log('R5 carcass rollback: Newton fallback restores the current snapshot with and without friction history');

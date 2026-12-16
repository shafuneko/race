import assert from 'node:assert/strict';
import { Scene } from 'three';
import { Sparks } from '../src/game/fx.js';

// Sparks creates a small CanvasTexture for the contact glow.
globalThis.document = { createElement() {
  return { getContext() { return {
    createRadialGradient() { return { addColorStop() {} }; },
    fillRect() {},
  }; } };
} };

const fx = new Sparks(new Scene(), 2);
const car = { pos: {x:0, y:1, z:0}, vel: {x:0, y:0, z:0}, speed:0 };
const version = () => ['position','aOth','aCol'].map(name => fx.geo.attributes[name].version);

const random = Math.random;
let calls = 0;
Math.random = () => { calls++; return .5; };
try {
  fx.flash = 1;
  fx.update(car, .01);
  assert.deepEqual(version(), [0,0,0], 'no inactive upload');
  assert.equal(calls, 1, 'glow RNG is not skipped');
  assert.ok(fx.light.intensity > 0 && fx.glow.material.opacity > 0, 'glow still updates');

  fx.emitAt(0, 1, 0, 4, 1, 1, 1, 0);
  fx.life[0] = .015;
  fx.update(car, .01);
  assert.deepEqual(version(), [1,1,1], 'live upload');
  assert.ok(fx.aCol[3] > 0);

  fx.update(car, .01);
  assert.deepEqual(version(), [2,2,2], 'terminal integration still uploads');
  assert.ok(fx.life[0] <= 0 && fx.aCol[3] > 0);

  fx.update(car, .01);
  assert.deepEqual(version(), [3,3,3], 'first expired frame uploads cleared color');
  assert.ok(fx.aCol.every(x => x === 0));

  fx.update(car, .01);
  assert.deepEqual(version(), [3,3,3], 'no upload after expiration');
  assert.ok(fx.light.intensity > 0, 'independent glow still decays');

  fx.emitAt(0, 1, 0, 6, 1, 1, 1, 0);
  fx.update(car, .01);
  assert.deepEqual(version(), [4,4,4], 'later emission resumes uploads');
} finally { Math.random = random; }

console.log('Spark uploads: idle, live, terminal, expired, idle, re-emission pass');

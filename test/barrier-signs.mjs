import assert from 'node:assert/strict';
import { mirrorPanelsInPlace } from '../src/game/barrier-signs.js';

// Model one atlas scan row. The right-facing variant may reverse each glyph,
// never another brand's slot, panel width/height or longitudinal phase.
const row = Array.from({ length: 32 }, (_, i) => i);
const target = [];
let x = 0, scale = 1;
const box = {
  save() {}, restore() { x = 0; scale = 1; },
  translate(v, y) { x = v; assert.equal(y, 0); },
  scale(s, sy) { scale = s; assert.equal(sy, 1); },
  drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh) {
    assert.equal(sy, 0); assert.equal(dx, 0); assert.equal(dy, 0);
    assert.equal(sw, dw); assert.equal(sh, dh); assert.equal(sh, 2);
    assert.equal(scale, -1);
    for (let i = 0; i < dw; i++) target[x - 1 - i] = src[sx + i];
  },
};
mirrorPanelsInPlace(box, row, 32, 2, 8);
for (let i = 0; i < 32; i++) assert.equal(target[i], (i & ~3) + 3 - (i & 3));
console.log('Eight sign panels maintain their exact slots while the opposite read direction is corrected.');

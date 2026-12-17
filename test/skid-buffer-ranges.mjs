import assert from 'node:assert/strict';
import { Scene } from 'three';
import { WebGLAttributes } from 'three/src/renderers/webgl/WebGLAttributes.js';
import { SkidMarks } from '../src/game/fx.js';

const newGpu = () => {
  const calls = [];
  let bound;
  const gl = {
    FLOAT: 5126, ARRAY_BUFFER: 34962,
    createBuffer: () => ({}),
    bindBuffer: (_, b) => { bound = b; },
    bufferData: (_, array) => { bound.data = array.slice(); },
    bufferSubData: (_, bytes, array, start = 0, count = array.length) => {
      calls.push([bytes, count * array.BYTES_PER_ELEMENT]);
      bound.data.set(array.subarray(start, start + count), bytes / array.BYTES_PER_ELEMENT);
    },
  };
  return { calls, gl, attributes: WebGLAttributes(gl) };
};
const fx = new SkidMarks(new Scene(), 8);
const { position, alpha } = fx.geo.attributes;
let gpu = newGpu();
function draw() {
  for (const attribute of [position,alpha]) {
    gpu.attributes.update(attribute,gpu.gl.ARRAY_BUFFER);
    assert.deepEqual(gpu.attributes.get(attribute).buffer.data,attribute.array);
  }
  return gpu.calls.splice(0);
}
const wheel = (i,x) => ({
  i,contact:true,surf:0,slipVel:8,Fz:2500,lat:{x:0,z:1},cp:{x,y:0,z:i*.4}
});
const update = (...wheels) => fx.update({wheels});
fx.clear();                          // queued before first bufferData
assert.deepEqual(draw(),[]);
fx.head=7;
update(wheel(0,0),wheel(1,0));
update(wheel(0,.5),wheel(1,.5));    // wraps 7 → 0 in one update
assert.deepEqual(draw(),[[0,48],[336,48],[0,16],[112,16]]);
update(wheel(0,1));                 // two sequential updates before the renderer
update(wheel(0,1.5));
assert.deepEqual(draw(),[[48,96],[16,32]]);
update(wheel(0,2));
fx.clear();                          // clear after pending position/alpha edits
update(wheel(0,0));
update(wheel(0,.5));                 // visible marks queued after clear
assert.deepEqual(draw(),[[144,96],[0,128]]);
update(wheel(0,.51));                // spacing threshold
assert.deepEqual(draw(),[]);
update(wheel(0,1));
gpu=newGpu();                        // new WebGL buffer takes full current arrays
assert.deepEqual(draw(),[]);
update(wheel(0,1.5));
assert.deepEqual(draw(),[[288,48],[96,16]]);
console.log('Skid buffers match CPU arrays: ring wrap, queued edits, clear and new context');

import { sounds, stockCount } from '../../src/game/enginesound/firing-order.js';
import {execFileSync} from 'node:child_process';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';

const [exe, wasm] = process.argv.slice(2);
if (!exe || !wasm) throw Error('Pass native and WASM reference paths');
const tmp = mkdtempSync(join(tmpdir(), 'fo-parity-'));
const mod = new WebAssembly.Module(readFileSync(new URL('./firing-order.wasm', import.meta.url)));
const {exports:x} = new WebAssembly.Instance(mod, {wasi_snapshot_preview1:{
  fd_write:()=>8, fd_close:()=>8, fd_seek:()=>8,
}});
x._initialize();
const ref = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(wasm)), {wasi_snapshot_preview1:{
  fd_write:()=>8, fd_close:()=>8, fd_seek:()=>8,
}}).exports;
ref._initialize();
const names = execFileSync(exe, {encoding:'utf8'}).trim().split(/\r?\n/);
assert.equal(names.length, stockCount);
assert.equal(x.count(), stockCount + sounds.length);
for (let id=0; id<names.length; ++id) {
  const addr=x.namePtr(id);
  const bytes=Buffer.from(x.memory.buffer);
  assert.equal(id+' '+bytes.toString('utf8',addr,bytes.indexOf(0,addr)), names[id]);
}
function compare(id,mic,demo) {
  const file=join(tmp,'native.f32');
  execFileSync(exe,[String(id),String(mic),String(demo),file]);
  const b=readFileSync(file);
  const native=new Float32Array(b.buffer,b.byteOffset,b.length/4);
  const blocks=demo ? 2250 : 750;
  assert.equal(native.length,blocks*512);
  const ptrRef = demo ? ref.run(id,mic,blocks) : 0;
  const original = demo ? new Float32Array(ref.memory.buffer,ptrRef,blocks*512) : null;
  x.setup(id);
  if (demo) x.start();
  let error=0, power=0, peak=0, first=-1;
  for(let k=0;k<blocks;k++) {
    const ptr=demo ? x.demo(mic,(blocks-k)*256/48000) :
      x.render(256,k<500 ? 1600+10*k : 6600-12*(k-500),k<500 ? 1 : 0,k>=480 && k<490,mic,0,0,0,0);
    const samples=new Float32Array(x.memory.buffer,ptr,512);
    for(let j=0;j<512;j++) {
      if (demo && samples[j] !== original[k*512+j])
        assert.fail('Upstream WASM mismatch at block '+k+' sample '+j);
      const ref=native[k*512+j], diff=samples[j]-ref;
      if(diff && first<0) first=k;
      peak=Math.max(peak,Math.abs(diff));
      error+=diff*diff;
      power+=ref*ref;
    }
  }
  assert.ok(power>0 && Number.isFinite(error));
  if (!demo) assert.ok(peak<1e-6, 'fixed input mismatch: '+peak);
  console.log(names[id],mic,demo?'demo':'hold', 'peak',peak,'relRMS',Math.sqrt(error/power),'first block',first);
}
function checkCatalog() {
  // Every stock preset, including those not assigned to a game car.
  const blocks = 375;
  for (let id=0; id<stockCount; id++) {
    const mic = id % 3;
    const ptr = ref.run(id,mic,blocks);
    const expected = new Float32Array(ref.memory.buffer,ptr,blocks*512);
    x.setup(id);
    x.start();
    for(let k=0;k<blocks;k++) {
      const out=x.demo(mic,(blocks-k)*256/48000);
      const samples=new Float32Array(x.memory.buffer,out,512);
      for(let j=0;j<512;j++) {
        if(samples[j] !== expected[k*512+j] || !Number.isFinite(samples[j]))
          assert.fail(names[id]+' sample '+(k*512+j));
      }
    }
  }
  console.log('PASS upstream WASM', stockCount, 'presets');
}
try {
  for (const args of [[12,0,0],[12,0,1],[18,2,0],[9,1,0],[0,0,1]]) compare(...args);
  checkCatalog();
} finally { rmSync(tmp,{recursive:true,force:true}); }

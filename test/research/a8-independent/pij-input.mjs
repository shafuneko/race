// New P/I/J interface only. The original readHistory/CLI remain two-input.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { hashes,readHistory } from './history.mjs';
export const baseSha='b81aadf06671565681a8a5fa7b938cb0fc6c18d5';
export const schema='r5-a8-pij-v1';
export const wheelOrder=Object.freeze(['front+x','front-x','rear+x','rear-x']);
export const inputs=Object.freeze({
  F8:{hash:hashes.F8,frames:809},F25:{hash:hashes.F25,frames:801},
  F16:{hash:'a172699da6d431a3bf7b03c73bf745cbd0b758e4aa876d500dc141d1cea616de',frames:803},
});
export const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
export const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
export const magnitude=a=>Math.hypot(...a);
export function supportToWorld(Jx,Jy,fwd,lat) {
  return fwd.map((x,i)=>Jx*x+Jy*lat[i]);
}
export const sha256=blob=>createHash('sha256').update(blob).digest('hex');
const vector=(x,n)=>assert.ok(Array.isArray(x)&&x.length===n&&x.every(Number.isFinite));
export function readPijHistory(dir,name) {
  assert.ok(Object.hasOwn(inputs,name),'Only the three pinned fixed histories are supported');
  const b=readFileSync(join(dir,name+'.json')), sha=sha256(b);
  assert.equal(sha,inputs[name].hash,'Expected the exact original bytes');
  // Do not bypass the old, independent F8/F25 input validation.
  if (name!=='F16') readHistory(dir,name);
  const { opts:o,law,rec }=JSON.parse(b);
  assert.equal(rec.length,inputs[name].frames);
  assert.equal(name,'F'+o.speed); assert.equal(law,'none');
  assert.ok(o.fixed&&o.nx===16&&o.ny===6&&o.dt===.001&&o.T===.8&&o.sw===.4&&o.alignExits&&
    o.scheme==='tread'&&o.layout==='grid'&&o.load==='continuous'&&o.seconds===.000125&&
    o.bank===0&&o.massFactor===1&&o.phase===0&&o.split===.4&&(o.offset??'nominal')==='nominal');
  let end=0;
  for (const {t,dt,mid,brake,wheels} of rec) {
    assert.equal(t,end);
    assert.equal(brake,t>=o.sw);
    assert.ok(dt>0&&dt<=o.dt&&wheels.length===4);
    assert.ok(!(t<o.sw-1e-12&&t+dt>o.sw+1e-12));
    vector(mid,17);
    for (const {g,N,u} of wheels) {
      vector(u,2); vector(g.fwd,3); vector(g.lat,3); vector(g.axle,3);
      for (const D of [g.J,g.angularJ]) {
        assert.equal(D.length,3);
        for (const row of D) vector(row,17);
      }
      assert.ok([N,g.N0,g.N1,g.R,g.d0,g.d1].every(Number.isFinite)&&Math.min(N,g.N0,g.N1)>=0);
      assert.ok(Math.max(Math.abs(dot(g.fwd,g.lat)),Math.abs(magnitude(g.fwd)-1),
        Math.abs(magnitude(g.lat)-1))<1e-10);
    }
    end+=dt;
  }
  assert.equal(rec.find(r=>r.brake).t,0.4000000000000003);
  assert.ok(Math.abs(end-o.T)<1e-11);
  return {name,sha256:sha,rec};
}

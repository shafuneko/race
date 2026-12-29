import assert from 'node:assert/strict';
import { cityBlocks, roofLayout, shopTenants, towerSetback } from '../src/game/city-blocks.js';

assert.equal(towerSetback(30,12,30,0),null);
assert.equal(towerSetback(13,40,32,1),null);
for(const h of [16.75,21,44,122]) for(let i=0;i<4;i++) {
  const tier=towerSetback(26,h,32,i);
  assert.ok(tier.base>=6.7 && h-tier.base>=6.7-1e-6);
  assert.ok(tier.w>=14 && tier.w<25 && tier.d>=14 && tier.d<31);
  const roof=roofLayout(tier.w,tier.d,h,()=>.99);
  assert.ok(Math.abs(roof.x)+roof.w/2+.36<tier.w/2);
  assert.ok(Math.abs(roof.z)+roof.d/2+.36<tier.d/2);
}

const shops=[[0,0,0,12,10,12,0],[20,0,0,12,10,12,Math.PI/2]];
const plants=[];
const codes=shopTenants(shops,(i,x,z,px,pz,nx,nz,id)=>{
  plants.push([i,x,z]);
  assert.ok(id>=0 && id<8);
  assert.ok(Math.abs(Math.hypot(nx,nz)-1)<1e-6);
  assert.ok(Math.abs((px-shops[i][0])*nx+(pz-shops[i][2])*nz-6)<1e-6);
});
assert.equal(new Set(codes).size,8);
assert.equal(plants.length,8);
assert.deepEqual(shopTenants(shops),codes);
for(const [i,x,z] of plants) {
  const offsets=[Math.abs(x-shops[i][0]),Math.abs(z)];
  assert.ok(Math.abs(Math.max(...offsets)-7.35)<1e-5);
  assert.ok(Math.min(...offsets)>4);
}
const crowded=shopTenants([...shops,[10,0,18,12,10,12,0]]);
assert.deepEqual([...crowded.slice(8)],[8,8,8,8]);

const land=cityBlocks();
assert.ok(land.reserve(-49,-48,10,42,Math.PI/2));
assert.equal(land.reserve(-30,-48,8,8),false);
assert.ok(land.reserve(-49,-34,10,8));
assert.equal(land.reserve(-49,-34,10,8),false);
assert.ok(land.reserve(0,0,14,14,Math.PI/4));
assert.equal(land.reserve(10,0,2,2),false);
assert.ok(land.reserve(20,0,4,4));

for(const w of [14,44]) for(const d of [14,44]) {
  for(const value of [0,.49,.99]) {
    const roof=roofLayout(w,d,15,()=>value);
    assert.ok(Math.abs(roof.x)+roof.w/2+.36<w/2);
    assert.ok(Math.abs(roof.z)+roof.d/2+.36<d/2);
    assert.ok(roof.units>=1 && roof.units<=3);
    assert.ok(Math.abs(roof.x+roof.side*w*.26)>roof.w/2+1.73);
  }
}
console.log('PASS city reservation across boundaries and rooftop clearances');

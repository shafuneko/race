import assert from 'node:assert/strict';
import { commuterWheel } from '../src/game/commuter-wheel.js';

for(let type=0;type<4;type++) for(const side of [-1,1]) {
  const r=.31,edge=.82,z=-1.32;
  let triangles=0,lowest=Infinity,outer=-Infinity;
  const parts=new Set();
  commuterWheel((geometry,color,id)=>{
    const {position,normal}=geometry.attributes;
    triangles+=(geometry.index?.count ?? position.count)/3;
    parts.add(id);
    assert.ok(normal.array.every(Number.isFinite));
    for(let i=0;i<position.count;i++) {
      const x=side*position.getX(i), y=position.getY(i);
      lowest=Math.min(lowest,y);
      outer=Math.max(outer,x);
      if(id===8) {
        assert.ok(x>edge-.3*r,'rim stays on the outward face');
        assert.ok(Math.hypot(y-r,position.getZ(i)-z)<r*.74);
      }
    }
  },type,side,edge,r,z);
  assert.deepEqual(parts,new Set([7,8,13]));
  assert.ok(Math.abs(lowest)<1e-5);
  assert.ok(outer<edge+.02);
  assert.ok(triangles<1400);
}
console.log('PASS commuter tyre contact, mirrored rims and triangle budget');

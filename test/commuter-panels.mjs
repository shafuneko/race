import assert from 'node:assert/strict';
import { refinePanels } from '../src/game/commuter-panels.js';

// Exercise all combinations of neighbouring triangles at a long, narrow
// centre panel. Unshared edges model the painted border of a window.
for(const height of [.002,.75]) for(let mask=0;mask<8;mask++) {
  const xyz=[0,0,0, 1,0,0, .5,height,0, .5,-.4,-.12, 1.5,height,0, -.5,height,0];
  const idx=[0,1,2];
  if(mask&1) idx.push(1,0,3);
  if(mask&2) idx.push(2,1,4);
  if(mask&4) idx.push(0,2,5);
  const {geometry,indices,shades}=refinePanels(xyz,idx,[200,220,240,255,255,255]);
  const {position,normal}=geometry.attributes;
  assert.equal(position.count,idx.length+6*(idx.length/3-1));
  assert.equal(shades.length,6+idx.length/3-1);
  assert.ok(normal.array.every(Number.isFinite));
  const segments=new Set();
  for(let i=0;i<indices.length;i+=3) {
    const ax=position.getX(i),ay=position.getY(i);
    const bx=position.getX(i+1),by=position.getY(i+1);
    const cx=position.getX(i+2),cy=position.getY(i+2);
    assert.ok((bx-ax)*(cy-ay)-(by-ay)*(cx-ax)>0,'preserve winding');
    for(let j=0;j<3;j++) {
      const a=indices[i+j],b=indices[i+(j+1)%3];
      if(!segments.delete(b+','+a)) segments.add(a+','+b);
    }
  }
  for(const segment of segments) assert.ok(segment.split(',').every(i=>Number(i)<6),'no internal cracks');
}
const sharp=refinePanels([0,0,0,1,0,0,0,1,0,0,0,1],[0,1,2,1,0,3],[255,255,255,255]);
assert.equal(sharp.indices.length,6);
console.log('PASS adaptive panel topology, crease preservation and winding');

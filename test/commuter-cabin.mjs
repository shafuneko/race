import assert from 'node:assert/strict';
import { profiles, vehicle } from '../src/game/commuter-view.js';

for (const type of profiles.keys()) {
  const near=vehicle(type,true);
  const far=vehicle(type,false);
  const parked=vehicle(type,false,true);
  const glass=near.getObjectByName('commuter-glazing');
  assert.ok(glass.isInstancedMesh);
  assert.equal(glass.instanceMatrix,near.instanceMatrix);
  assert.equal(glass.layers.mask,near.layers.mask);
  assert.ok(glass.material.transparent && !glass.material.depthWrite);
  assert.equal(glass.material.userData.courseFinish,'commuterGlass');
  assert.ok(near.geometry.attributes.partId.array.includes(12));
  assert.ok(!near.geometry.attributes.partId.array.includes(2));
  assert.equal(glass.geometry.attributes.position.count,
    far.geometry.attributes.partId.array.filter(id=>id===2).length);
  for (const mesh of [far,parked]) {
    assert.equal(mesh.children.length,0);
    assert.ok(!mesh.geometry.attributes.partId.array.includes(12));
    assert.ok(mesh.geometry.attributes.partId.array.includes(2));
    if(type===1) {
      const {position,partId}=mesh.geometry.attributes;
      const panes=glass.geometry.attributes.position;
      let j=0;
      const pillarBases=new Set();
      for(let i=0;i<position.count;i++) {
        if(partId.getX(i)===2) {
          for(let axis=0;axis<3;axis++)
            assert.equal(position.array[i*3+axis],panes.array[j++]);
        }
        if(partId.getX(i)===0 && position.getY(i)>1) {
          assert.ok(position.getY(i)<1.82,'no raised roof rails');
          if(Math.abs(position.getZ(i)+.135*1.13)<.001 &&
            Math.abs(position.getY(i)-1.012*1.07)<.001)
            pillarBases.add(Math.sign(position.getX(i)));
        }
      }
      assert.deepEqual(pillarBases,new Set([-1,1]),'both centre pillars dark down to sill');
      assert.equal(j,panes.array.length);
    }
  }
}
console.log('PASS passenger cabin, shared window transforms and lightweight variants');

import assert from 'node:assert/strict';
import { ShaderLib } from 'three';
import { profiles, vehicle } from '../src/game/commuter-view.js';

for(const type of profiles.keys()) {
  for(const [near,parked] of [[false,false],[true,false],[false,true]]) {
    const {geometry,material}=vehicle(type,near,parked);
    const {position,normal,partId}=geometry.attributes;
    const indicators=[0,0];
    let stop=false,tail=false;
    for(let i=0;i<position.count;i++) {
      const id=partId.getX(i);
      if(id===9 && Math.abs(position.getX(i))<.19) stop=true;
      if(id===10) tail=true;
      if(id===11) {
        assert.ok(normal.getZ(i)<0,'rear-facing indicator on both sides');
        indicators[Number(position.getX(i)>0)]++;
      }
    }
    assert.ok(stop && tail && indicators[0] && indicators[0]===indicators[1]);
    // Two spans per indicator, with four curved bands only at close range.
    assert.equal(indicators[0],2*6*(near ? 4 : 1));
    if(near) {
      const heights=new Set();
      for(let i=0;i<position.count;i++) {
        if(partId.getX(i)===11 && position.getX(i)>0)
          heights.add(normal.getY(i).toFixed(3));
      }
      assert.ok(heights.size>3,'lens normals vary across the crown');
    }
    const shader={...ShaderLib.physical,uniforms:{}};
    material.onBeforeCompile(shader);
    assert.match(shader.vertexShader,/partId==11.[^}]*signals.y:signals.z/);
    assert.match(shader.vertexShader,/partId==9.[^;]*signals.x/);
    assert.equal(!!material.defines.PARKED_CAR,parked);
    assert.ok(position.array.every(Number.isFinite));
    assert.ok(normal.array.every(Number.isFinite));
  }
}
console.log('PASS four commuter bodies, rear indicators, brake and parking lights');

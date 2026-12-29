import assert from 'node:assert/strict';
import { Track, LAYOUT_HWY } from '../src/sim/track-core.js';
import { Scene, Texture, TextureLoader } from 'three';
import { screenRuns, screenPitch, highwayHardware, highwayFinishes, highwayLamp, lampCoverage } from '../src/game/highway-assets.js';

for(const low of [false,true]) for(const night of [false,true]) {
  const {fixture,glass,metal,lens}=highwayLamp(night,low);
  assert.equal(lens.emissiveIntensity>0,night);
  assert.equal(metal.emissive.getHex(),0);
  glass.computeBoundingBox();
  const pos=fixture.attributes.position;
  let underside=Infinity;
  for(let i=0;i<pos.count;i++) {
    if(pos.getZ(i)>2.5) underside=Math.min(underside,pos.getY(i));
  }
  assert.ok(glass.boundingBox.min.y<underside && glass.boundingBox.max.y>=underside);
}

const cement={map:new Texture(),rough:new Texture(),normal:new Texture()};
const borrowed=new Set();
for(const texture of Object.values(cement)) texture.addEventListener('dispose',()=>borrowed.add(texture));
const load=TextureLoader.prototype.load;
try {
  TextureLoader.prototype.load=function(url,resolve) {
    assert.ok(!url.includes('concrete_wall'));
    const texture=new Texture();
    resolve(texture);
    return texture;
  };
  const materials=highwayFinishes(true,cement);
  await materials.ready;
  assert.equal(materials.facade.defines?.CITY_NIGHT,undefined);
  const evening=highwayFinishes(true,cement,true);
  await evening.ready;
  assert.equal(evening.facade.defines.CITY_NIGHT,1);
  evening.dispose();
  assert.equal(materials.concrete.map,cement.map);
  assert.equal(materials.concrete.normalMap,null);
  assert.equal(materials.concrete.roughnessMap,null);
  materials.dispose();
  assert.equal(borrowed.size,0);
} finally {
  TextureLoader.prototype.load=load;
}

const tr = new Track(LAYOUT_HWY);
const fill=lampCoverage(tr,16);
assert.equal(fill.count,17*(tr.N+1));
assert.deepEqual(fill.array.slice(0,17),fill.array.slice(-17));
const second=Math.round(46/tr.ds)*17;
assert.ok(fill.getX(2)>.98 && fill.getX(2)>fill.getX(14));
assert.ok(fill.getX(second+14)>.98 && fill.getX(second+14)>fill.getX(second+2));
assert.equal(fill.getX(17*Math.round(23/tr.ds)+8),0);
for (const low of [false,true]) {
  const pitch = Math.round((low ? 8 : 4) / tr.ds);
  assert.equal(screenPitch(tr,low),pitch);
  const scene=new Scene();
  highwayHardware(scene,tr,low);
  const [posts,studs]=scene.children;
  assert.equal(posts.count,2*Math.ceil(tr.N/pitch));
  assert.equal(studs.count,2*Math.ceil(tr.N/(3*pitch)));
  const patterns = [];
  for (const side of [-1,1]) {
    const { metal, clear } = screenRuns(tr, [[0,tr.N]], side, low);
    assert.ok(metal.length && clear.length);
    patterns.push(clear);
    let cursor = 0;
    for (const [start,end] of [...metal,...clear].sort((a,b)=>a[0]-b[0])) {
      assert.equal(start,cursor,'no gaps or overlapping sections');
      assert.equal(start%pitch,0,'transition at a post');
      assert.ok(end>start);
      cursor=end;
    }
    assert.equal(cursor,tr.N);
    for (const [start,end] of clear) {
      for (let i=start;i<end;i+=pitch) assert.ok(Math.abs(tr.k[i])<.006);
    }
  }
  assert.notDeepEqual(...patterns);
}
console.log('PASS highway screen coverage, transitions and corners');

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';

export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const base={sha:'b81aadf06671565681a8a5fa7b938cb0fc6c18d5',tree:'080888551368d1a3856a614e3a7909a576309c23'};
export const steps={8:809,25:801};
export const contract={
  schema:'r5-a8-fixed-1',base,wheels:['front+x','front-x','rear+x','rear-x'],
  units:{t:'s',dt:'s',P:'J',I:'N m s',J:'N s'},
  coordinates:{t:'start',I:'wheel about nominal support; +fwd cross lat; includes tip couple',
    J:'world xyz; tangential reaction on wheel',P:'plastic; includes pressure return once'},
  material:{scheme:'tread',weakening:'none',ratio:1,offset:'nominal',pressure:'parabolic',
    load:'continuous',length:.15,width:.19,kx:1200000,ky:1000000,mu:1.1,
    inflow:'unstressed; opposite face',carcass:'prescribed u',steering:'fixed'}
};

function freeze(x){
  if(x&&typeof x==='object'){
    for(const y of Object.values(x))freeze(y);
    Object.freeze(x);
  }
  return x;
}

// Read the original, adjacent SHA256SUMS. Never regenerate a "similar" recording.
export function recording(directory,speed){
  assert.ok(speed===8||speed===25);
  const file='inputs/F'+speed+'.json',path=join(directory,file);
  const manifest=readFileSync(join(directory,'SHA256SUMS'),'utf8').trim().split(/\r?\n/);
  const matches=manifest.map(x=>x.split(/\s+/)).filter(x=>x[1]===file);
  assert.equal(matches.length,1,'missing/duplicate input digest');
  const bytes=readFileSync(path),inputSha256=sha(bytes);
  assert.equal(inputSha256,matches[0][0],'input SHA-256');
  const {opts:o,law,rec}=freeze(JSON.parse(bytes));
  assert.ok(law==='none'&&o.fixed&&o.speed===speed&&o.T===.8&&o.sw===.4&&o.scheme==='tread'&&
    o.load==='continuous'&&o.seconds===.000125&&o.travel===.08&&o.angle===.1&&o.alignExits&&
    o.layout==='grid'&&o.nx===16&&o.ny===6&&o.phase===0&&(o.offset??'nominal')==='nominal');
  assert.equal(rec.length,steps[speed]);
  let elapsed=0;
  for(const {t,dt,wheels,mid,brake} of rec){
    assert.equal(t,elapsed);
    assert.equal(brake,t>=.4);
    assert.ok(dt>0&&dt<=.001&&mid.length===17&&mid.every(Number.isFinite)&&wheels.length===4);
    for(const {g,N,u} of wheels){
      assert.ok([g.d0,g.d1,g.N0,g.N1,N,...g.fwd,...g.lat,...u].every(Number.isFinite));
      assert.ok(Math.min(g.N0,g.N1,N)>=0&&u.length===2);
    }
    elapsed+=dt;
  }
  assert.ok(Math.abs(elapsed-o.T)<1e-11);
  return {rec,meta:{inputSha256,speed,contract},check:()=>assert.equal(sha(readFileSync(path)),inputSha256)};
}

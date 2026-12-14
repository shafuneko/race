// Phase 3 only. The prior recording(), Phase 2 adapter and its J-null
// semantics remain as-is. The delivered Phase 3 manifest is a separate pin.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {dot,cross} from '../suspension-jacobian.mjs';
import {base,contract,recording,sha} from './contract.mjs';

export const pin=Object.freeze({
  manifest:'a35fd4e50703f0f3872d98d66eb04cc2df3560e60f91e97b3ff1c99934f74b7e',
  sums:'97a35b08fca2e2d17acae6f7cf1fa0b9d1f56e9dcde24bd6d267f8145525ad39',
  instructions:'374d175831441fd3a33a8a65d12b89f2e7bf999b9265b28bd397d84f54f1b4e5',
  exchange:'debc887c81f151c59d3be179a1972abb2b74efc39eae707f46ffd41eefba7cc9',
  check:'b5f3af4ebe660c1c0e776f306c5988bce9043c12492daf871647b2c55df7d36a',
  referenceBase:Object.freeze({sha:'00e232c39c224c620a86c0f2b3e895bcc4f41215',tree:'520405fb15657a9fbb19e63ba0645ccc1d0d8020'}),
  previous:Object.freeze({sha:'97964b44842b4e7a0628d086b707b2ebe147ca40',tree:'0538bf924babba211d0774454556b3f2c15930af'}),
  input:Object.freeze({F8:['50d7f32c2f53c4b320aeeacda01857b9a015f9eaa7457243db53289d3859d6a9',809],
    F25:['8e252b0567bc9c8b343681cb248cc45e9f8c29425b11649ed6708e635a3c717a',801],
    F16:['a172699da6d431a3bf7b03c73bf745cbd0b758e4aa876d500dc141d1cea616de',803]}),
});
export const names=['F8','F25','F16'];
export const normalSchema='r5-a8-pij-v1';
export const transmission={
  schema:normalSchema,wheelOrder:contract.wheels,
  units:{t:'s',dt:'s',P:'J',I:'N m s',J:'N s (world XYZ)'},
  I:'nominal support, wheel, +fwd cross lat, includes tip couple',
  J:'time integral of tangential road reaction on each wheel in world coordinates, no normal load',
  P:'plastic work including pressure return once',
};
export const sharedPhysics={
  inflowState:{stress:'zero on entry',orientation:'reset to support on entry'},
  patch:{length:.15,width:.19,mu:1.1,kx:1200000,ky:1000000},
  phaseAgnostic:true,pressureShape:'parabolic',support:'nominal; frame rigid and prescribed',
  steering:'fixed',carcassVelocity:'prescribed u',load:'continuous prescribed',material:'tread; no weakening',
};
export const side={
  candidate:{transport:'opposite-face label relocation',normalization:'discrete pressure knot normalization'},
  reference:{transport:'open-boundary area flux',normalization:'analytic area normalization; no discrete rescaling'},
};
// These names, magnitudes, primary cohorts, report axes, and mechanics are
// fixed before inspecting the holdout. 48x32 is a fine numerical control,
// not ground truth. 24x32 is the preselected fine directional diagnostic.
function spec(layout,nx,ny,change='standard',optional=false){
  return {id:layout+'-'+nx+'x'+ny+(change==='standard'?'':'-'+change),layout,nx,ny,points:nx*ny,
    seconds:change==='quarter'?.00003125:change==='half'?.0000625:.000125,
    phase:change==='phase'?.25:change==='opposite-phase'?.75:0,alignExits:true,peer:null,travel:.08,angle:.1,
    control:change,optional};
}
export const primary=[
  ...[[16,6],[12,8],[16,12],[24,8],[12,16],[24,16],[12,32],[24,32],[48,32]].map(([x,y])=>spec('grid',x,y)),
  spec('transverse',24,8),spec('discrepancy',24,8),
];
export const diagnostics=[...[ [12,16],[24,32] ].flatMap(([x,y])=>[spec('grid',x,y,'half'),spec('grid',x,y,'phase')])];
export const extra=[...[ [12,16],[24,32] ].flatMap(([x,y])=>[
  spec('grid',x,y,'quarter',true),spec('grid',x,y,'opposite-phase',true)])];
export const mandatory=[...primary,...diagnostics];
export const settings=Object.fromEntries([...mandatory,...extra].map(v=>[v.id,v]));
export const matrix=Object.freeze({
  rects:[
    {name:'12x8',g:['grid-12x8','grid-24x8','grid-12x16','grid-24x16']},
    {name:'12x16',g:['grid-12x16','grid-24x16','grid-12x32','grid-24x32']},
  ],
  diagonal:['grid-12x8','grid-24x16','grid-48x32'],
  exceptions:[['transverse-24x8','grid-24x8'],['discrepancy-24x8','grid-24x8'],
    ['grid-12x16','grid-24x8'],['grid-12x16','grid-12x8'],['grid-12x16','grid-16x6']],
  diagnosticBases:['grid-12x16','grid-24x32'],
  directionalDominanceFactor:2,diagnosticInfluenceFraction:.25,
  floors:{P:1e-8,I:1e-10,J:1e-9},smallNetFraction:.1,uncertaintyFactor:2,
});
export const reportProtocolHash=()=>sha(JSON.stringify({matrix,mandatory,extra,transmission,sharedPhysics,side}));
export const hex64=/^[a-f0-9]{64}$/,hex40=/^[a-f0-9]{40}$/;
const vec=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);
const meanNorm=x=>Math.hypot(...x);
const freeze=x=>{
  if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x);}
  return x;
};
export function packet(dir){
  const read=p=>readFileSync(join(dir,p));
  const expected={'manifest.json':pin.manifest,SHA256SUMS:pin.sums,'PROMPT.md':pin.instructions,
    'EXCHANGE.md':pin.exchange,'check.mjs':pin.check};
  for(const [p,h] of Object.entries(expected))assert.equal(sha(read(p)),h,p+' fixed attachment hash');
  const m=JSON.parse(read('manifest.json'));
  assert.equal(m.repository,'shafuneko/race');
  assert.deepEqual(m.base,base);
  assert.deepEqual(m.referenceBase,pin.referenceBase);
  assert.deepEqual(m.candidateBase,pin.previous);
  assert.deepEqual(m.exchange,transmission);
  for(const n of names){
    assert.deepEqual([m.inputs[n].sha256,m.inputs[n].frames],pin.input[n]);
    assert.equal(m.inputs[n].wheelIntervals,4*pin.input[n][1]);
  }
  return {dir,m,read};
}
// F16 requires a verified seal at every entry point (provided by the campaign
// reader after verifying both prior histories), not a changed speed option.
export function fixedGridInput(pack,name,holdout=null){
  assert.ok(names.includes(name),'unknown fixed history');
  if(name==='F16')assert.ok(holdout?.validated===true&&holdout.protocol===reportProtocolHash(),'F16 holdout remains sealed');
  const p='inputs/'+name+'.json', speed=Number(name.slice(1)), bytes=pack.read(p);
  const [inputSha256,num]=pin.input[name];
  assert.equal(sha(bytes),inputSha256,'pinned input SHA-256');
  const raw=freeze(JSON.parse(bytes)),{opts:o,law,rec}=raw;
  assert.equal(law,'none');
  assert.ok(o.fixed&&o.speed===speed&&o.nx===16&&o.ny===6&&o.dt===.001&&o.T===.8&&o.sw===.4&&o.alignExits&&
    o.scheme==='tread'&&o.layout==='grid'&&o.load==='continuous'&&o.seconds===.000125&&o.travel===.08&&o.angle===.1&&
    o.bank===0&&o.massFactor===1&&o.phase===0&&o.split===.4&&(o.offset??'nominal')==='nominal','fixture options');
  assert.equal(rec.length,num,'fixed accepted interval count');
  let end=0,minUpstream=Infinity,maxArc=0,brakeAt=null;
  for(const {t,dt,mid,brake,wheels} of rec){
    assert.equal(t,end,'identical cumulative binary64 time');
    assert.ok(0<dt&&dt<=.001&&wheels.length===4&&vec(mid,17),'recorded duration/wheels/velocity');
    assert.equal(brake,t>=.4,'recorded brake epoch');
    assert.ok(!(t<.4-1e-12&&t+dt>.4+1e-12),'brake starts at accepted boundary');
    if(brake&&brakeAt===null)brakeAt=t;
    for(const {g,N,u} of wheels){
      assert.ok(vec(u,2)&&vec(g.fwd,3)&&vec(g.lat,3)&&vec(g.axle,3),'recorded support/carcass');
      const {fwd,lat,axle,R}=g, n=cross(fwd,lat);
      assert.ok(Math.max(Math.abs(dot(fwd,lat)),Math.abs(meanNorm(fwd)-1),Math.abs(meanNorm(lat)-1))<1e-10,'support orthonormality');
      for(const A of [g.J,g.angularJ])assert.ok(Array.isArray(A)&&A.length===3&&A.every(v=>vec(v,17)),'input Jacobians');
      assert.ok([N,g.N0,g.N1,R,g.d0,g.d1].every(Number.isFinite)&&Math.min(N,g.N0,g.N1)>=0&&R>0,'frozen loads');
      const a=dot(axle,lat),b=dot(axle,n), spin=dot(g.angularJ.map(v=>dot(v,mid)),lat)/a;
      assert.ok(a>1e-8&&Math.abs(a*a+b*b-1)<1e-10,'pinned roll axes');
      const upstream=R*spin-.095*Math.abs(spin*b),turn=Math.abs(spin*b*dt);
      assert.ok(upstream>0&&turn<.1,'scope: monotone rigid inlet with complementary opposite-face flux');
      minUpstream=Math.min(minUpstream,upstream);maxArc=Math.max(maxArc,turn);
    }
    end+=dt;
  }
  assert.ok(Math.abs(end-.8)<1e-11);
  assert.equal(brakeAt,pack.m.inputs[name].brakeStart);
  if(name!=='F16'){
    const legacy=recording(pack.dir,speed);
    assert.equal(legacy.meta.inputSha256,inputSha256);assert.deepEqual(legacy.rec,rec,'Phase 1/2 tape unchanged');
  }
  return {name,rec,meta:{inputSha256,speed,contract},audit:{num,minUpstream,maxArc,brakeAt,end},
    check:()=>assert.equal(sha(pack.read(p)),inputSha256,'unchanged immutable input')};
}
export function verifyExchange(x,tape,expected){
  assert.equal(x.schema,normalSchema,'phase 3 format only');
  const {name,meta,rec}=tape;
  assert.equal(x.name,name);assert.equal(x.baseSha,base.sha);assert.equal(x.inputSha256,meta.inputSha256);
  assert.deepEqual(x.wheelOrder,transmission.wheelOrder,'wheel ordering');
  assert.deepEqual([x.role,x.setting,x.sha,x.tree],[expected.role,expected.setting,expected.sha,expected.tree],'exchange identity/commit');
  assert.match(x.sha,hex40);assert.match(x.tree,hex40);assert.equal(x.rows.length,rec.length,'omitted or repeated interval');
  const nonzero=Array(4).fill(false);
  for(const [i,{t,dt,wheels}] of x.rows.entries()){
    assert.equal(t,rec[i].t,'stored t');assert.equal(dt,rec[i].dt,'stored dt');
    assert.equal(wheels.length,4,'omitted or repeated wheel');
    for(const [w,y] of wheels.entries()){
      assert.deepEqual(Object.keys(y).sort(),['I','J','P','id'],'unrecognized wheel output');
      assert.equal(y.id,transmission.wheelOrder[w],'wrong wheel identity');
      assert.ok(Number.isFinite(y.P)&&y.P>=-1e-10&&Number.isFinite(y.I)&&vec(y.J,3),'real finite P/I/vector J required');
      const {g,N}=rec[i].wheels[w], n=cross(g.fwd,g.lat), mag=meanNorm(y.J);
      assert.ok(Math.abs(dot(n,y.J))<=1e-11*Math.max(1,mag),'J is tangential in recorded frame');
      // Independent reference pressure is not rescaled on each discrete sum.
      // Do not impose the candidate's exact finite capacity equality on it.
      if(x.role==='candidate')assert.ok(mag<=1.1*N*dt+2e-10,'candidate J is impulse, not force');
      nonzero[w]||=mag>1e-10;
    }
  }
  assert.ok(nonzero.every(Boolean),'zero-filled J for a wheel over this loaded history');
  return x;
}

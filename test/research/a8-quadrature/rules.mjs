// Change only the initial coordinates of equal-area labels. No pressure,
// load, velocity or traction is an input to the rule.
import assert from 'node:assert/strict';
import {fixture} from '../implicit-fixture.mjs';
import {interlacedPoints,transversePoints} from '../interlaced-rule.mjs';

function equal4({nx,ny,width,length}){
  assert.equal(ny%4,0);
  const a=Math.sqrt((1+2/Math.sqrt(5))/3), b=Math.sqrt((1-2/Math.sqrt(5))/3);
  const X=[],Y=[];
  // On [-1,1] the second/fourth moments of [-a,-b,b,a] are 1/3,1/5.
  for(let j=0;j<ny;j+=4)for(const y of [-a,-b,b,a])for(let i=0;i<nx;i++){
    X.push(length*((i+.5)/nx-.5));
    Y.push(width*((j+2+2*y)/ny-.5));
  }
  return {X,Y};
}

function variant(layout,nx,ny,change='standard'){
  const id=layout+'-'+nx+'x'+ny+(change==='standard'?'':'-'+change);
  return {id,layout,nx,ny,points:nx*ny,seconds:change==='half' ? .0000625 : .000125,
    phase:change==='phase' ? .25 : 0,alignExits:change!=='local',
    peer:change==='union'?(layout==='grid'?'transverse':'grid'):null,
    travel:.08,angle:.1};
}

// Jobs with two entries have independent histories, sharing exit times only.
export function jobs(){
  const jobs={};
  function add(...args){
    const v=variant(...args);
    jobs[v.id]=v.peer?[v,variant(v.peer,v.nx,v.ny,'union')]:[v];
  }
  const used=new Set();
  for(const [x,y] of [[16,6],[12,8],[24,8],[16,12],[32,12]]){
    for(const name of ['grid','transverse','stretch'])add(name,x,y);
    if(y%4===0)add('equal4',x,y);
    // Reflected discrepancy uses only n, not its factorization.
    if(!used.has(x*y)){
      add('discrepancy',x,y);
      if(x*y<=192)add('interlaced',x,y);
      used.add(x*y);
    }
  }
  for(const change of ['phase','local','half']){
    add('grid',16,6,change);
    add('transverse',24,8,change);
    add('stretch',16,12,change);
  }
  add('interlaced',16,6,'phase');
  add('stretch',16,6,'phase');
  add('grid',16,6,'union');
  add('grid',16,12,'union');
  // Supplementary: give each original 96-point grid both single-axis
  // doublings at the same final budget.
  add('grid',32,6);
  add('grid',12,16);
  return jobs;
}

export function initial(speed,v){
  const {layout,nx,ny,seconds,alignExits,phase,travel,angle}=v;
  const {patches,h}=fixture(speed,nx,ny,'none','parabolic',{
    transport:'material',ratio:1,carcassOptions:{offset:'nominal'},
    resolution:{scheme:'tread',load:'continuous',seconds,travel,angle,alignExits,
      layout:layout==='discrepancy'?layout:'grid'}});
  for(const [i,s] of h.entries()){
    const p=patches[i];
    switch(layout){
      case 'grid':case 'discrepancy':break;
      case 'transverse':Object.assign(s,transversePoints(p));break;
      case 'interlaced':Object.assign(s,interlacedPoints(p));break;
      case 'stretch':s.Y=s.Y.map(y=>y/Math.sqrt(1-1/ny**2));break;
      case 'equal4':Object.assign(s,equal4(p));break;
      default:throw Error('unknown layout');
    }
    if(phase){
      const d=p.length*phase/nx;
      s.X=s.X.map(x=>x-d<-.5*p.length?x-d+p.length:x-d);
    }
    assert.equal(new Set(s.X.map((x,j)=>[x,s.Y[j]].join())).size,p.n);
    assert.ok(s.X.every(x=>Math.abs(x)<p.length/2)&&s.Y.every(y=>Math.abs(y)<p.width/2));
    assert.ok([s.x,s.y,s.angle].every(a=>a.length===p.n&&a.every(x=>x===0)));
  }
  return {patches,h};
}

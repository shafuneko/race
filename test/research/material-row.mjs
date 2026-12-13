// Persistent material quadrature for a single longitudinal row. The
// traction and both memories travel with each label. No field is ever
// reconstructed at a fixed grid point. Prescribed uniform two-axis slip,
// no spin gradient or lateral advection. Separate from the vehicle solver.
import {memorySegment} from './brush-memory.mjs';

const fresh=()=>({x:0,y:0,z:1,w:1});
function validate(p,phase){
  if(p.ny!==1||p.nx<2||p.pressure!=='faces'||p.weakening!=='cascade'||
     p.transport!=='paths'||p.substeps!==1||!(phase>=0&&phase<=1))throw Error('invalid material row');
}

export function materialRow(p,phase=.5){
  validate(p,phase);
  return {phase,labels:Array.from({length:p.nx},fresh)};
}
const storage=(p,q)=>.5*(q.x*q.x/p.kx+q.y*q.y/p.ky);
const energy=(p,a)=>a.reduce((s,q)=>s+storage(p,q),0)/p.nx;

// N and endN are the actual endpoints of a continuous linear load.
// A difference between the prior endpoint and N is an explicit jump.
export function advanceRow(p,history,speed,sx,sy,N,dt,endN=N){
  let {phase,labels}=history;
  validate(p,phase);
  const n=p.nx,travel=Math.abs(speed)*dt*n/p.length;
  if(!(N>=0&&endN>=0&&dt>0)||![speed,sx,sy,N,endN,dt,travel].every(Number.isFinite)||
     travel>Number.MAX_SAFE_INTEGER-2||labels.length!==n)throw Error('invalid material step');
  let ix=0,iy=0,plastic=0,release=0,outflow=0,capExcess=0,visits=0,exits=0;
  // Every cell carries the same fractional abscissa, so the sum of
  // linearly interpolated face pressures is n at every instant.
  const pressure=(i,u,load)=>p.mu*load*((1-u)*p.left[i]+u*p.right[i]);
  let load=N;
  const visit=(T,dest,nextLoad)=>{
    if(!(T>0))throw Error('unresolved material time interval');
    labels=labels.map((q,i)=>{
      const a=memorySegment(p,q.x,q.y,q.z,q.w,sx,sy,pressure(i,phase,load),T,pressure(i,dest,nextLoad));
      ix+=a.ix;iy+=a.iy;plastic+=a.plastic;release+=a.release;
      capExcess=Math.max(capExcess,Math.hypot(a.x,a.y)-a.cap);
      return {x:a.x,y:a.y,z:a.z,w:a.w};
    });
    phase=dest;
    load=nextLoad;
    visits+=n;
  };
  if(travel===0)visit(dt,phase,endN);
  else{
    // A label precisely on the boundary at the final instant persists
    // until an outward velocity actually transports it beyond the edge.
    const forward=speed>0,edge=forward?1:0;
    let crossed=0,next=forward?1-phase:phase;
    while(next<travel){
      if(next>crossed)visit(dt*((next-crossed)/travel),edge,N+(endN-N)*(next/travel));
      outflow+=storage(p,labels[forward?n-1:0]);
      labels=forward?[fresh(),...labels.slice(0,-1)]:[...labels.slice(1),fresh()];
      exits++;
      phase=1-edge;
      crossed=next;
      next+=1;
    }
    const rest=travel-crossed;
    const dest=next===travel?edge:phase+(forward?rest:-rest);
    visit(dt*(rest/travel),dest,endN);
  }
  const E=energy(p,labels),work=(ix*sx+iy*sy)/n;
  plastic/=n;release/=n;outflow/=n;
  const balance=E-energy(p,history.labels)+plastic+release+outflow-work;
  if(!Number.isFinite(balance))throw Error('invalid material work');
  return {history:{phase,labels},energy:E,F:[ix/(n*dt),iy/(n*dt)],work,plastic,release,
    outflow,balance,capExcess,visits,exits};
}

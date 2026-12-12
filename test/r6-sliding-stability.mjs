// Distinguish uniqueness of the rate from stability of the material
// equilibrium, and the continuous spectrum from the implemented time map.
import assert from 'node:assert/strict';
import {brushPatch} from './research/moving-history-patch.mjs';
import {memorySegment} from './research/brush-memory.mjs';
const N=1300*9.81/4;
const report=x=>console.log(JSON.stringify(x));

function analyze(p,B){
  // Prescribed lateral slip and constant local unweakened capacity B,
  // at the most negative slope of the equilibrium state g(s).
  const T=p.tau/2,s=p.v0/Math.sqrt(3),z0=1/(1+(s/p.v0)**2);
  const slope=2*s/p.v0**2/(1+(s/p.v0)**2)**2;
  const beta=B*(1-p.ratio)*slope/(p.ky*p.tau)-1;
  assert.ok(Math.abs(beta)<1);
  const continuous=beta/T;
  function variation(h,n,epsilon){
    // Differentiate the actual map on its sliding surface in two
    // independent directions. No access to its internal Jacobian.
    function solve(dw,dz){
      let z=z0+dz,w=z0+dw,y=B*(p.ratio+(1-p.ratio)*z);
      for(let k=0;k<n;k++){
        const q=memorySegment(p,0,y,z,w,0,s,B,h);
        assert.ok(q.plastic>0&&Math.abs(q.y-q.cap)<1e-8);
        y=q.y;w=q.w;z=q.z;
      }
      return [w,z];
    }
    function column(x,y){
      const a=solve(x,y),b=solve(-x,-y);
      return a.map((v,i)=>(v-b[i])/(2*epsilon));
    }
    const [a,c]=column(epsilon,0),[b,d]=column(0,epsilon);
    const det=a*d-b*c;
    assert.ok(det>0);
    return Math.log(det)/(2*n*h);
  }
  let first,last,maxError=0,updates=0;
  for(const h of [.004,.002,.001,.0005,.00025,.000125,.0000625,.00003125]){
    const a=-Math.expm1(-h/T),b=a*a*B*(1-p.ratio)*slope/(p.ky*h);
    const det=(1-a)**2+b,trace=2*(1-a)+b;
    assert.ok(trace*trace<4*det);
    const predicted=Math.log(det)/(2*h),n=Math.round(.08/h);
    const measured=variation(h,n,1e-6),second=variation(h,n,5e-7);
    updates+=8*n;
    maxError=Math.max(maxError,Math.abs(measured-predicted),Math.abs(second-predicted));
    first??=predicted;last=predicted;
    report({h,n,predicted,measured,second});
    if(h===.002)assert.ok(measured<0&&second<0);
    if(h===.001)assert.ok(measured>0&&second>0);
  }
  report({N,B,s,continuous,first,last,maxError,updates});
  assert.ok(first<0&&continuous>0&&Math.abs(last-continuous)<.1&&maxError<.001);
}
for(const [nx,ny] of [[8,3],[16,3],[16,8],[32,16],[64,32],[128,64]]){
  const p=brushPatch({nx,ny,transport:'paths',pressure:'faces',weakening:'cascade'});
  const critical=8*p.ky*p.tau*p.v0/(3*Math.sqrt(3)*(1-p.ratio));
  // A screening calculation on cell-mean pressures. These are local
  // constant-pressure probes, not eigenvalues of the vehicle operator.
  const weights=p.p.map(x=>x*N*p.mu);
  const B=Math.max(...weights),above=weights.filter(x=>x>critical).length;
  report({nx,ny,N,critical,B,above,points:p.n});
  if(nx===32){
    assert.equal(above,8);
    analyze(p,B);
  }
}

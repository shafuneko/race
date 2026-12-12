// Same prescribed input per row as the independent scalar comparisons.
// Average distinct, persistent Gauss phases. Never reinitialize a phase
// when the input changes or when a characteristic crosses a cell face.
import assert from 'node:assert/strict';
import {advanceRow,materialRow} from './material-row.mjs';

const gauss=[.5-1/Math.sqrt(12),.5+1/Math.sqrt(12)];
export function runRow(p,windows,H,m,phases=gauss){
  const a={F:windows.map(()=>0),work:0,plastic:0,release:0,outflow:0,z:0,w:0,storage:0,
    cap:0,balance:0,visits:0,steps:windows.length*m};
  const d=1/phases.length;
  for(const phase of phases){
    let h=materialRow(p,phase);
    for(const [j,[V,s,N]] of windows.entries()){
      for(let i=0;i<m;i++){
        const o=advanceRow(p,h,V,s,0,N,H/m);
        h=o.history;
        a.F[j]+=d*o.F[0]/m;
        for(const key of ['work','plastic','release','outflow'])a[key]+=d*o[key];
        a.visits+=o.visits;
        a.cap=Math.max(a.cap,o.capExcess,Math.hypot(...o.F)-p.mu*N);
        a.balance=Math.max(a.balance,Math.abs(o.balance));
        assert.ok(o.plastic>=-1e-11&&o.release>=-1e-11);
      }
    }
    for(const q of h.labels){
      a.z+=d*q.z/p.nx;a.w+=d*q.w/p.nx;
      a.storage+=.5*d*(q.x*q.x/p.kx+q.y*q.y/p.ky)/p.nx;
    }
  }
  assert.ok(a.cap<1e-8&&a.balance<1e-10&&a.outflow<1e-15);
  assert.ok(Math.abs(a.work-a.release-a.plastic-a.storage-a.outflow)<1e-10);
  return a;
}

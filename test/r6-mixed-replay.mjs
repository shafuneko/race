// Offline ONLY. A cell is a transported initial area (possibly wrapped).
// A center, all its subcell centers and a separate low-discrepancy rule
// exist from t=0. Their entry, slip and unloading histories never mix.
// Select an integral, never a new state or a force applied to a vehicle.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {advance,frozenWheel,point} from './research/frozen-road-reference.mjs';
import {quadrantRule} from './research/material-quadrature.mjs';

const [file,nArg='16',mArg='4',hArg='.000125']=process.argv.slice(2);
const source=readFileSync(file),hash=createHash('sha256').update(source).digest('hex');
const {rec,opts,law}=JSON.parse(source);
assert.ok(opts.fixed&&opts.load==='continuous'&&opts.scheme==='tread'&&law==='none'&&
  (opts.offset??'nominal')==='nominal');
const nx=+nArg,ny=3*nx/8,n=nx*ny,m=+mArg,h=+hArg;
assert.ok(Number.isInteger(nx)&&Number.isInteger(ny)&&nx>=8&&Number.isInteger(m)&&m>=2&&m%2===0&&h>0&&isFinite(h));
const slots=n*(m*m+2),stats={exits:0,cap:0,wet:0,mixed:0,ever:0,switches:0};
const names=['grid','discrepancy','children','mixed'];
const results=names.map(name=>({name,P:0,W:0,I:0,E:0,selection:0,M:[0,0,0,0],series:[[],[],[],[]]}));
const at=(i,j)=>point(.15*(i/nx-.5),.19*(j/ny-.5));
const {a,shift}=quadrantRule(n/4);
let expected=0;
for(let i=0;i<4;i++){
  const cells=Array.from({length:n},(_,k)=>{
    const x=k%nx,y=Math.floor(k/nx),idx=Math.floor(k/4),q=n/4;
    const lattice=point(.075*(k%4<2?-1:1)*(idx+.5)/q,.095*(k%2?-1:1)*((a*idx+shift)%q+.5)/q);
    const sub=Array.from({length:m*m},(_,j)=>at(x+(j%m+.5)/m,y+(Math.floor(j/m)+.5)/m));
    return {center:at(x+.5,y+.5),sub,lattice,ever:false,refine:false};
  });
  for(const [k,arcs] of frozenWheel(rec,i,h).entries()){
    const before=results.map(v=>v.M[i]);
    expected+=rec[k].wheels[i].N*1.1*rec[k].dt;
    for(const {o,z,A,B} of arcs){
      for(const cell of cells){
        const {center:c,lattice:l,sub}=cell;
        const old=c.E;
        c.active=0;c.P=c.M=c.W=c.I=0;
        l.P=l.M=l.W=l.I=0;
        advance(c,o,z,A,B,stats);advance(l,o,z,A,B,stats);
        let P=0,W=0,I=0,M=0,E=0,start=0,active=c.active;
        for(const p of sub){
          start+=p.E;
          p.active=0;p.P=p.M=p.W=p.I=0;
          advance(p,o,z,A,B,stats);
          P+=p.P;W+=p.W;I+=p.I;M+=p.M;E+=p.E;
          active|=p.active;
        }
        const weight=1/(m*m);
        const children={P:P*weight,M:M*weight,W:W*weight,I:I*weight,E:E*weight};
        // The return flag denotes positive slip under positive capacity.
        // Require both an elastic and a sliding observation in this area.
        const mixed=active===3;
        if(active)stats.wet++;
        if(mixed&&!cell.ever){cell.ever=true;stats.ever++;}
        if(mixed)stats.mixed++;
        if(mixed!==cell.refine){
          stats.switches++;
          results[3].selection+=(mixed?1:-1)*(start*weight-old)/n;
        }
        cell.refine=mixed;
        const sample=[c,l,children,mixed?children:c];
        for(let j=0;j<4;j++){
          const t=results[j],value=sample[j];
          t.P+=value.P/n;t.M[i]+=value.M/n;t.W+=value.W/n;t.I+=value.I/n;
        }
      }
    }
    for(const [j,t] of results.entries())t.series[i].push(t.M[i]-before[j]);
  }
  for(const cell of cells){
    const coarse=cell.center.E,fine=cell.sub.reduce((s,p)=>s+p.E,0)/(m*m);
    results[0].E+=coarse/n;results[1].E+=cell.lattice.E/n;results[2].E+=fine/n;
    results[3].E+=(cell.refine?fine:coarse)/n;
  }
}
for(const t of results){
  // Quadrature changes the sampled storage at a switch. It is not heat.
  t.capacityGap=expected-t.I;
  t.defect=t.W-t.P-t.E+t.selection;
  assert.ok(t.P>=0&&Number.isFinite(t.defect));
}
assert.ok(stats.cap<1e-8&&stats.mixed>0&&stats.mixed<stats.wet);
console.log(JSON.stringify({hash,speed:opts.speed,nx,ny,m,h,slots,stats,results}));

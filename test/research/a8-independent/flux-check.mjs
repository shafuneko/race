// Constant motion, no stress updates. Integrated residence times on
// all incoming streamlines should reproduce the patch area and pressure.
// Resolve grazing errors independently of material or vehicle time steps.
import assert from 'node:assert/strict';
import { A, B, arc, exitAt, seeds, shape } from './path.mjs';
function steady(nx,k) {
  const U=-8, dt=.001;
  const end=arc(U,k,0,2.1*A/(-U-Math.abs(k)*B));
  let area=0, front=0, sides=0, pressure=0;
  const cache=new Map();
  seeds([{U,k,dt}],nx,nx*3/8,(_,offset,x,y,w)=>{
    if (offset===0) return; // no initial transient in this stationary check
    const key=x+':'+y;
    if (!cache.has(key)) {
      const X=end.C*x-end.S*y+end.dx, Y=end.S*x+end.C*y+end.dy;
      const t=exitAt(x,y,X,Y,U,k,end.h);
      assert.ok(t>0 && Number.isFinite(t));
      // Simpson in physical time for the smooth shape on each single arc.
      let integral=0;
      for (let j=0;j<=64;j++) {
        const p=arc(U,k,0,j*t/64);
        const X=p.C*x-p.S*y+p.dx, Y=p.S*x+p.C*y+p.dy;
        const factor=j===0||j===64 ? 1 : (j%2 ? 4 : 2);
        integral+=factor*shape(X,Y);
      }
      cache.set(key,{t,S:t*integral/(64*3)});
    }
    const {t,S}=cache.get(key);
    area+=w*t/dt; pressure+=w*S/dt;
    if (x===A) front+=w*t/dt;
    else sides+=w*t/dt;
  });
  return {nx,k,area,pressure,front,sides};
}
const rows=[];
for (const n of [64,128,256,512,1024]) {
  const a=steady(n,0), b=steady(n,3), c=steady(n,-3);
  assert.ok(Math.abs(a.area-1)<1e-10 && Math.abs(a.pressure-1)<1e-10);
  assert.ok(Math.abs(b.area-c.area)<1e-10 && Math.abs(b.pressure-c.pressure)<1e-10);
  assert.ok(b.sides>0);
  rows.push(a,b,c);
}
console.log(JSON.stringify(rows,null,2));

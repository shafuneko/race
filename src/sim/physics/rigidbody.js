import { G, tmpA, tmpB } from './scratch.js';

export function integrateBody(dt) {
    // angular: transactional midpoint + Cayley with frozen world torque
    const X=this.I.x,Y=this.I.y,Z=this.I.z;
    const q0=new this.q.constructor().copy(this.q), v0=new this.angVel.constructor().copy(this.angVel);
    const finite=(...v)=>v.every(Number.isFinite);
    if (!(dt>0&&X>0&&Y>0&&Z>0) || !finite(dt,X,Y,Z,q0.x,q0.y,q0.z,q0.w,v0.x,v0.y,v0.z,this.torque.x,this.torque.y,this.torque.z) || Math.abs(Math.hypot(q0.x,q0.y,q0.z,q0.w)-1)>2e-7) throw Error('invalid angular input');
    const integrateChecked=(q,w,h)=>{
      const hx=w.x*h*.5,hy=w.y*h*.5,hz=w.z*h*.5,{x,y,z,w:qw}=q;
      const a=x+(hx*qw+hy*z-hz*y),b=y+(hy*qw+hz*x-hx*z),c=z+(hz*qw+hx*y-hy*x),d=qw+(-hx*x-hy*y-hz*z);
      const n2=a*a+b*b+c*c+d*d;
      if(!(n2>0)||!finite(n2))throw Error('invalid angular normalization');
      q.integrate(w,h);
      if(!finite(q.x,q.y,q.z,q.w)||Math.abs(Math.hypot(q.x,q.y,q.z,q.w)-1)>1e-12)throw Error('nonunit angular output');
      return q;
    };
    const vec=()=>new this.angVel.constructor();
    const solve=(q,w,h)=>{
      if(!(h>0)||!finite(h))throw Error('invalid angular substep');
      const a=q.irotate(w,vec()), t=q.irotate(this.torque,vec());
      let x=a.x,y=a.y,z=a.z,res=Infinity;
      const cross=(x,y,z,u,v,w)=>[y*w-z*v,z*u-x*w,x*v-y*u];
      let l0=[X*a.x,Y*a.y,Z*a.z], l1;
      const tol=1e-12*(1+Math.hypot(...l0)+h*Math.hypot(t.x,t.y,t.z));
      if(!finite(a.x,a.y,a.z,t.x,t.y,t.z,...l0,tol))throw Error('nonfinite angular setup');
      for(let it=0;it<=20;it++){
        const mt=cross(x,y,z,t.x,t.y,t.z), T=[t.x-h*mt[0]/2,t.y-h*mt[1]/2,t.z-h*mt[2]/2];
        const ml=cross(x,y,z,X*x,Y*y,Z*z);
        l1=[X*(2*x-a.x),Y*(2*y-a.y),Z*(2*z-a.z)];
        res=Math.hypot(...l1.map((v,i)=>v-l0[i]+h*ml[i]-h*T[i]));
        if(!finite(...mt,...T,...ml,...l1,res))throw Error('nonfinite angular residual');
        if(res<=tol){
          const m=vec().set(x,y,z), qi=integrateChecked(new this.q.constructor().copy(q),q.rotate(m,vec()),h);
          const wi=qi.rotate(vec().set(l1[0]/X,l1[1]/Y,l1[2]/Z),vec());
          if(!finite(qi.x,qi.y,qi.z,qi.w,wi.x,wi.y,wi.z))throw Error('invalid angular output');
          return {q:qi,w:wi,res,it};
        }
        x=a.x+h*(T[0]-ml[0])/(2*X);y=a.y+h*(T[1]-ml[1])/(2*Y);z=a.z+h*(T[2]-ml[2])/(2*Z);
        if(!finite(x,y,z,res))throw Error('nonfinite angular iteration');
      }
      return null;
    };
    let next=solve(q0,v0,dt), route=0;
    if(!next){
      const first=solve(q0,v0,dt/2);
      if(!first) route=2;
      else {next=solve(first.q,first.w,dt/2); route=next?1:3;}
    }
    if(!next){
      const qLegacy=q0,wLegacy=v0;
    const tb = qLegacy.irotate(this.torque, tmpA);
    const wb = qLegacy.irotate(wLegacy, tmpB);
    const I = this.I;
    const Lx = I.x * wb.x, Ly = I.y * wb.y, Lz = I.z * wb.z;
    const cx = wb.y * Lz - wb.z * Ly, cy = wb.z * Lx - wb.x * Lz, cz = wb.x * Ly - wb.y * Lx;
    wb.x += (tb.x - cx) / I.x * dt;
    wb.y += (tb.y - cy) / I.y * dt;
    wb.z += (tb.z - cz) / I.z * dt;
    qLegacy.rotate(wb, wLegacy);
    integrateChecked(qLegacy,wLegacy,dt);

      if(!finite(qLegacy.x,qLegacy.y,qLegacy.z,qLegacy.w,wLegacy.x,wLegacy.y,wLegacy.z))throw Error('nonfinite legacy angular fallback');
      next={q:qLegacy,w:wLegacy};
    }
    // --- integrate body (anisotropic mass: sprung along up, total in-plane) ---
    // gravity on sprung body (unsprung gravity handled in wheel DOF, its in-plane part here)
    const gUp = -G * this.up.y; // g · up
    // in-plane gravity on total mass, along-up gravity on sprung mass
    this.force.x += this.mTot * (0 - gUp * this.up.x) + this.mSpr * gUp * this.up.x;
    this.force.y += this.mTot * (-G - gUp * this.up.y) + this.mSpr * gUp * this.up.y;
    this.force.z += this.mTot * (0 - gUp * this.up.z) + this.mSpr * gUp * this.up.z;
    if(this.forceTrace) this.forceTrace.record('gravity','重力（車体方程式）',null,this.pos,{
      x:this.mTot*(0-gUp*this.up.x)+this.mSpr*gUp*this.up.x,
      y:this.mTot*(-G-gUp*this.up.y)+this.mSpr*gUp*this.up.y,
      z:this.mTot*(0-gUp*this.up.z)+this.mSpr*gUp*this.up.z
    });
    const Fu = this.force.dot(this.up);
    const ax = (this.force.x - Fu * this.up.x) / this.mTot + Fu * this.up.x / this.mSpr;
    const ay = (this.force.y - Fu * this.up.y) / this.mTot + Fu * this.up.y / this.mSpr;
    const az = (this.force.z - Fu * this.up.z) / this.mTot + Fu * this.up.z / this.mSpr;
    this.prevVel.copy(this.vel);
    this.vel.x += ax * dt; this.vel.y += ay * dt; this.vel.z += az * dt;
    this.acc.set(ax, ay + G, az); // proper acceleration (for G meter)
    this.pos.addScaled(this.vel, dt);
    this.q.copy(next.q);this.angVel.copy(next.w);
    return route;
}

// Continuous piecewise affine interpolation of the parabolic pressure in
// each row. End faces vanish. Normalize its integral to one, including ny.
import {projectStress} from './brush-memory.mjs';

export function facePressure(nx,ny){
  if(!Number.isInteger(nx)||nx<2)throw Error('face pressure needs at least two cells');
  const left=[],right=[],mean=[];
  for(let j=0;j<ny;j++){
    const u=(j+.5)/ny,lat=6*u*(1-u)/(1+.5/(ny*ny));
    const value=i=>lat*6*i*(nx-i)/(nx*nx-1);
    for(let i=0;i<nx;i++){
      const l=value(i),r=value(i+1);
      left.push(l);right.push(r);mean.push((l+r)/2);
    }
  }
  return {left,right,mean};
}

// First find the nearest admissible linear field in compliance L2.
// The endpoint basis mass matrix is [2,1;1,2]/6. Restore the mean
// where the free face and the dissipation inequality allow it.
// Each block minimization is an H projection. Nonexpansiveness yields
// contraction by 1/4 per full sweep in the second block.
export function fitFaces(p,x,y,bx,by,L,R){
  const a=x-bx/2,b=y-by/2,c=x+bx/2,d=y+by/2;
  if(Math.hypot(a,b)<=L&&Math.hypot(c,d)<=R)return {x,y,bx,by,loss:0};
  let l=a,m=b,r=c,s=d;
  for(let k=0;k<40;k++){
    const oldR=r,oldS=s;
    [l,m]=projectStress(p,a+(c-r)/2,b+(d-s)/2,L);
    [r,s]=projectStress(p,c+(a-l)/2,d+(b-m)/2,R);
    if(Math.hypot(r-oldR,s-oldS)<=1e-13*Math.max(1,L,R)){
      // Recover as much of the original mean as possible in the direction
      // of its deficit, using free capacity on the opposite face. Require
      // that the final field is passive relative to the unfitted field:
      // <f, raw-f> >= 0. Thus loss is at least the squared fit error.
      const dl=a+c-l-r,dm=b+d-m-s;
      const freeL=Math.hypot(a+(c-r)/2,b+(d-s)/2)<L,freeR=Math.hypot(c+(a-l)/2,d+(b-m)/2)<R;
      if(freeL!==freeR){
        const admissible=t=>{
          const u=l+(freeL?t*dl:0),v=m+(freeL?t*dm:0);
          const U=r+(freeR?t*dl:0),V=s+(freeR?t*dm:0);
          if(freeL?Math.hypot(u,v)>L:Math.hypot(U,V)>R)return false;
          return ((2*u+U)*(a-u)+(2*U+u)*(c-U))/p.kx+
                 ((2*v+V)*(b-v)+(2*V+v)*(d-V))/p.ky>=0;
        };
        let lo=0,hi=1;
        if(admissible(hi))lo=hi;
        else for(let j=0;j<45;j++){
          const t=(lo+hi)/2;
          if(admissible(t))lo=t;else hi=t;
        }
        if(freeL){l+=lo*dl;m+=lo*dm;}else {r+=lo*dl;s+=lo*dm;}
      }
      // Difference of the quadratic forms evaluated without subtracting
      // large total energies. The convex feasible set contains zero.
      const dx=a-l,dy=b-m,ex=c-r,ey=d-s;
      const loss=((dx*(2*(a+l)+c+r)+ex*(2*(c+r)+a+l))/p.kx+
                  (dy*(2*(b+m)+d+s)+ey*(2*(d+s)+b+m))/p.ky)/12;
      return {x:(l+r)/2,y:(m+s)/2,bx:r-l,by:s-m,loss};
    }
  }
  throw Error('face return did not converge');
}

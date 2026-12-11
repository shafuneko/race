// Research only. Solve the same compliance-weighted Coulomb return as R5g.
// Normalize the multiplier by min(kx,ky) to avoid poor scaling.
export function returnMultiplier(tx,ty,kx,ky,lim){
  const norm=Math.hypot(tx,ty);
  if(norm<=lim)return 0;
  const k=Math.min(kx,ky),a=kx/k,b=ky/k;
  const r=norm/lim;
  let lo=(r-1)/Math.max(a,b),hi=r-1;
  const px=tx/norm,py=ty/norm;
  // f=|projected force|/norm - lim/norm, decreasing and convex.
  // Newton starts at the analytic lower bound; keep a feasible upper bracket.
  const target=lim/norm;
  let u=lo;
  for(let i=0;i<12;i++){
    const ax=1+a*u,by=1+b*u,xx=px/ax,yy=py/by;
    const h=Math.hypot(xx,yy),f=h-target;
    if(f>0)lo=u;else hi=u;
    if(Math.abs(f)<=1e-14*target){
      const safe=u+2e-14*(1+u);
      if(Math.hypot(tx/(1+a*safe),ty/(1+b*safe))<=lim)return safe/k;
    }
    if(hi-lo<=1e-14*(1+hi))return hi/k;
    const slope=-(a*xx*xx/ax+b*yy*yy/by)/h;
    const v=u-f/slope;
    u=v>lo&&v<hi?v:(lo+hi)*.5;
  }
  // Same conservative bracket refinement as the reference, only on hard cases.
  for(let i=0;i<64;i++){
    const mid=(lo+hi)*.5;
    if(Math.hypot(tx/(1+a*mid),ty/(1+b*mid))>lim)lo=mid;else hi=mid;
    if(hi-lo<=1e-14*(1+hi))break;
  }
  return hi/k;
}

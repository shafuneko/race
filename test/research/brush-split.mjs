// Research only. Steady brush with separate adhesion and sliding friction limits.
// Same parabolic pressure and elastic stiffness assumptions as brush-steady.mjs.
// No input-dependent modes; friction depends on local contact regime.
export function splitBrush(vx,vy,tread,Cx,Cy,Ds,Dk){
  if(!(Ds>=Dk&&Dk>=0&&Cx>0&&Cy>0))throw Error('invalid friction parameters');
  const sx=tread-vx,sy=-vy,s=Math.hypot(sx,sy),transport=Math.abs(tread);
  if(Ds===0||s===0)return {fx:0,fy:0,a:Ds>0?1:0};
  const ex=Cx*sx,ey=Cy*sy;
  const a=transport>0?Math.max(0,1-Math.hypot(ex,ey)/(3*Ds*transport)):0;
  const elastic=a>0?a*a/transport:0;
  const slide=Dk*(1-a)**2*(1+2*a)/s;
  return {fx:ex*elastic+sx*slide,fy:ey*elastic+sy*slide,a};
}

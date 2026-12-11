// Research-only quasi-steady brush law. No production imports.
// x forward, y left. Positive slip here means the force-producing direction.
// Cx,Cy: initial slip stiffness [N]; D: friction limit [N].
// Parabolic normal pressure, uniform tread stiffness along normalized patch,
// isotropic Coulomb sliding, no spin/camber or transient carcass state.
export function brushForce(vx,vy,tread,Cx,Cy,D){
  const sx=tread-vx, sy=-vy, s=Math.hypot(sx,sy);
  const ex=Cx*sx, ey=Cy*sy, e=Math.hypot(ex,ey);
  const transport=Math.abs(tread);
  if(D<=0||s===0)return {fx:0,fy:0,adhesion: s===0&&D>0?1:0,slideLoad:0};
  // a is the adhesion length fraction, derived by comparing elastic stress
  // 2*C*sigma*t to Coulomb stress 6*D*t*(1-t).
  // Avoid dividing by transport in the full sliding limit.
  const a=transport>0?Math.max(0,1-e/(3*D*transport)):0;
  const adhesionScale=a>0?a*a/transport:0;
  const slideLoad=(1-a)*(1-a)*(1+2*a);
  const slideForce=D*slideLoad/s;
  return {fx:ex*adhesionScale+sx*slideForce,fy:ey*adhesionScale+sy*slideForce,adhesion:a,slideLoad};
}

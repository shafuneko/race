// Independent steady continuum reference for forward translation, with
// nonnegative twist. Flux quadrature on physical inflow faces only.
// No periodic repositioning, pressure normalization, production trial
// map, or production root routine. The inlet frame is the support frame.
export function inflowReference(c,strips,samples,frame='tread'){
  const {speed,gamma,sx,sy,yaw=0}=c;
  const a=.075,b=.095,kx=1.2e6,ky=1e6,q=Math.sin(gamma)/.3;
  const twist=q*speed,spin=yaw+twist;
  if(!(speed>0&&q>=0&&q*b<1&&q*a*a<4*b))throw Error('reference domain');
  let Fx=0,Fy=0,Mz=0,area=0,visits=0,rotation=0;
  // The invariant is (1+qY)^2+(qX)^2. Split the front inlet at the
  // trajectory grazing the upper edge. The bottom inlet exits the same
  // edge at -X0. The upper inlet has negative X0 and exits at -a.
  function path(x0,y0,xe,flux){
    const rho=Math.hypot(1+q*y0,q*x0);
    const duration=q?(Math.asin(q*x0/rho)-Math.asin(q*xe/rho))/twist:(x0-xe)/speed;
    const n=Math.ceil(samples*duration*speed/(2*a)),dt=duration/n;
    const weight=flux*dt/(4*a*b);
    area+=weight*n;
    visits+=n;
    const phi=(frame==='tread'?spin:0)*dt;
    const cr=Math.cos(phi),sr=Math.sin(phi);
    let dx=0,dy=0;
    for(let j=1;j<=n;j++){
      const t=j*dt,theta=twist*t,m=theta-twist*dt/2;
      const x=q?x0*Math.cos(theta)-(1/q+y0)*Math.sin(theta):x0-speed*t;
      const y=q?y0*Math.cos(theta)+x0*Math.sin(theta)-2*Math.sin(theta/2)**2/q:y0;
      const xm=q?x0*Math.cos(m)-(1/q+y0)*Math.sin(m):x+speed*dt/2;
      const ym=q?y0*Math.cos(m)+x0*Math.sin(m)-2*Math.sin(m/2)**2/q:y0;
      const vx=sx+spin*ym,vy=sy-spin*xm;
      // Exact free spin plus a midpoint sample of the source in a
      // stationary basis, transformed to the endpoint material frame.
      const angle=frame==='tread'?m+phi/2:0,C=Math.cos(angle),S=Math.sin(angle);
      const tx=kx*(cr*dx+sr*dy+dt*(C*vx+S*vy));
      const ty=ky*(cr*dy-sr*dx+dt*(C*vy-S*vx));
      const D=j===n?0:3300*2.25*(1-(x/a)**2)*(1-(y/b)**2);
      if(D<0)throw Error('reference left patch');
      let fx=tx,fy=ty;
      if(D===0){fx=fy=0;}
      else if(tx*tx+ty*ty>D*D){
        let lo=0,hi=Math.hypot(tx/kx,ty/ky)/D;
        for(let j=0;j<44;j++){
          const r=(lo+hi)/2,gx=tx/(1+r*kx),gy=ty/(1+r*ky);
          if(gx*gx+gy*gy>D*D)lo=r;else hi=r;
        }
        fx=tx/(1+hi*kx);fy=ty/(1+hi*ky);
      }
      dx=fx/kx;dy=fy/ky;
      const u=frame==='tread'?theta:0;
      const f=Math.cos(u)*fx-Math.sin(u)*fy,g=Math.sin(u)*fx+Math.cos(u)*fy;
      const couple=frame==='tread'?dx*fy-dy*fx:0;
      Fx+=weight*f;Fy+=weight*g;Mz+=weight*(x*g-y*f+couple);
      rotation+=weight*couple;
    }
  }
  const cut=q?(Math.sqrt((1+q*b)**2-(q*a)**2)-1)/q:b;
  for(let j=0;j<strips;j++)for(const s of [-1,1]){
    const u=(j+.5+s/Math.sqrt(12))/strips,w=1/(2*strips);
    const y=-b+(b+cut)*u;
    path(a,y,-a,w*(cut+b)*speed*(1+q*y));
    if(!q)continue;
    const z=cut+u*(b-cut),end=Math.sqrt(a*a-(b-z)*(2+q*(z+b))/q);
    path(a,z,end,w*(b-cut)*speed*(1+q*z));
    const x=a*u;
    path(x,-b,-x,w*a*twist*x);
    path(-x,b,-a,w*a*twist*x);
  }
  return {Fx,Fy,Mz,rotation,area,visits};
}

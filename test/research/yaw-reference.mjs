// Independent reference for a stationary rectangular footprint yawing
// about its center. No material transport, normalized point pressure,
// rotating-stress discretization or return routine from the test subject.
// Integrate in rays from the center to either positive face, with the
// opposite half supplied by central symmetry. Area fraction = t dt du/2.
const a=.075,b=.095,kx=1.2e6,ky=1e6,D0=2.25*1.1*30000;
const omega=3,theta=.04*omega;
function bisect(hi,above){
  let lo=0;
  for(let j=0;j<48;j++){
    const x=.5*(hi+lo);
    if(above(x))hi=x;else lo=x;
  }
  return hi;
}
function nodes(n){
  return Array.from({length:2*n},(_,i)=>(1+2*Math.floor(i/2)+(i%2?1:-1)/Math.sqrt(3))/(2*n));
}
export function yawReference(n,steps){
  let impulse=0,plastic=0,energy=0;
  const quad=nodes(n);
  for(const xFace of [true,false])for(const s of quad){
    const u=2*s-1,X=a*(xFace?1:u),Y=b*(xFace?u:1);
    const D=t=>D0*(1-t*t)*(1-u*u*t*t);
    const fx=h=>kx*((Math.cos(h)-1)*X+Math.sin(h)*Y);
    const fy=h=>ky*((Math.cos(h)-1)*Y-Math.sin(h)*X);
    const strength=h=>Math.hypot(fx(h),fy(h));
    // The free force norm is increasing on (0,.12] for kx/ky=1.2.
    // At the final angle the intersection separates the elastic core.
    const peak=strength(theta),edge=bisect(1,t=>t*peak>D(t));
    const elastic=.5*(fx(theta)**2/kx+fy(theta)**2/ky)*edge**4/(4*quad.length);
    energy+=elastic;
    impulse-=elastic/omega;
    for(const z of quad){
      const t=edge+(1-edge)*z,w=t*(1-edge)/quad.length**2;
      const x=t*X,y=t*Y,cap=D(t);
      const hit=bisect(theta,h=>t*strength(h)>cap);
      const h=(theta-hit)/steps,c=Math.cos(h),sn=Math.sin(h);
      let dx=t*fx(hit)/kx,dy=t*fy(hit)/ky;
      const torque=()=>(x+dx)*ky*dy-(y+dy)*kx*dx;
      let m=torque(),I=-.5*(kx*dx*dx+ky*dy*dy)/omega,P=0;
      for(let j=0;j<steps;j++){
        // Hold the road tip fixed and rotate the root exactly. Return
        // by scalar bisection in compliance coordinates when it slides.
        const tx=c*(x+dx)+sn*(y+dy)-x,ty=c*(y+dy)-sn*(x+dx)-y;
        const f=kx*tx,g=ky*ty;
        const l=f*f+g*g<=cap*cap?0:bisect(Math.hypot(tx,ty)/cap,
          a=>(f/(1+kx*a))**2+(g/(1+ky*a))**2<=cap*cap);
        dx=tx/(1+kx*l);dy=ty/(1+ky*l);
        P+=l*cap*cap;
        const next=torque();
        I+=.5*(m+next)*h/omega;
        m=next;
      }
      energy+=.5*w*(kx*dx*dx+ky*dy*dy);
      impulse+=w*I;
      plastic+=w*P;
    }
  }
  return {n,steps,impulse,plastic,energy,balance:omega*impulse+plastic+energy};
}

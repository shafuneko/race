// Research only: lagged local friction capacity, using the R5e elastic brush.
import {TransientBrush} from './brush-transient.mjs';
import {returnMultiplier} from './brush-return-fast.mjs';

export class FastWeakeningBrush extends TransientBrush {
  constructor({length=.15,cells=32,Cx,Cy,ratio=.75,v0=.25,tau=.005,auditEnergy=false}){
    super({length,cells,Cx,Cy});
    if(!(ratio>0&&ratio<=1&&v0>0&&tau>0))throw Error('invalid friction law');
    this.auditEnergy=auditEnergy;this.ratio=ratio;this.v0=v0;this.tau=tau;
    this.z=new Float64Array(cells).fill(1);
  }
  step(dt,vx,vy,tread,Ds){
    if(!(dt>0&&Ds>=0&&[dt,vx,vy,tread,Ds].every(Number.isFinite)))throw Error('invalid contact input');
    const n=this.cells,sx=tread-vx,sy=-vy,c=dt*Math.abs(tread)*n/this.length,h=dt/(1+c);
    let upstreamX=0,upstreamY=0,upstreamZ=1,fx=0,fy=0,sliding=0,capacity=0,meanZ=0,plasticPower=0;
    let temporal=0,upwind=0,outflow=0;
    for(let j=0;j<n;j++){
      const i=tread<0?n-1-j:j;
      const tx=(this.x[i]+dt*this.kx*sx+c*upstreamX)/(1+c);
      const ty=(this.y[i]+dt*this.ky*sy+c*upstreamY)/(1+c);
      const advZ=(this.z[i]+c*upstreamZ)/(1+c);
      // The yield limit uses the transported old friction state. Lagged weakening
      // avoids solving a possibly nonmonotone instantaneous velocity-weakening return.
      const lim=Ds*this.p[i]*(this.ratio+(1-this.ratio)*advZ);
      let x=tx,y=ty;
      if(lim===0){x=0;y=0;}
      else if(Math.hypot(tx,ty)>lim){
        const lambda=returnMultiplier(tx,ty,this.kx,this.ky,lim);
        x=tx/(1+lambda*this.kx);y=ty/(1+lambda*this.ky);sliding+=this.p[i]/n;
      }
      const px=(tx-x)/(this.kx*h),py=(ty-y)/(this.ky*h);
      const vp=Math.hypot(px,py);
      const target=1/(1+(vp/this.v0)**2);
      // Bounded state recovery/weakening; incoming tread is fresh, z=1.
      const z=Ds===0?1:(advZ+(h/this.tau)*target)/(1+h/this.tau);
      if(this.auditEnergy){
        // End-step stress dotted with the discrete deformation equation.
        // Separate time increment, spatial upwind jump and trailing flux.
        temporal+=.5*((x-this.x[i])**2/this.kx+(y-this.y[i])**2/this.ky)/n;
        upwind+=.5*c*((x-upstreamX)**2/this.kx+(y-upstreamY)**2/this.ky)/n;
        if(j===n-1)outflow=.5*c*(x*x/this.kx+y*y/this.ky)/n;
      }
      this.x[i]=upstreamX=x;this.y[i]=upstreamY=y;this.z[i]=upstreamZ=z;
      fx+=x/n;fy+=y/n;capacity+=lim/n;meanZ+=this.p[i]*z/n;
      plasticPower+=(x*px+y*py)/n;
    }
    return {fx,fy,sliding,energy:this.energy(),capacity,meanZ,plasticPower,...(this.auditEnergy?{energyAudit:{plastic:dt*plasticPower,temporal,upwind,outflow}}:{})};
  }
}

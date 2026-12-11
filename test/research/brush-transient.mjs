// Research only: distributed elastic-perfectly-plastic brush on a rectangular patch.
// All forces are density per normalized patch length. Positive slip produces positive force.
// No driver input, wheel-lock switch, carcass dynamics, camber or velocity-dependent mu.
export class TransientBrush {
  constructor({length=.15,cells=32,Cx,Cy}){
    if(!(length>0&&Number.isInteger(cells)&&cells>0&&Cx>0&&Cy>0))throw Error('invalid brush parameters');
    this.length=length;this.cells=cells;
    this.kx=2*Cx/length;this.ky=2*Cy/length;
    this.x=new Float64Array(cells);this.y=new Float64Array(cells);
    this.p=new Float64Array(cells);
    let sum=0;
    for(let i=0;i<cells;i++){const t=(i+.5)/cells;this.p[i]=6*t*(1-t);sum+=this.p[i];}
    for(let i=0;i<cells;i++)this.p[i]*=cells/sum;
  }
  energy(){
    let e=0;for(let i=0;i<this.cells;i++)e+=.5*(this.x[i]**2/this.kx+this.y[i]**2/this.ky);
    return e/this.cells;
  }
  step(dt,vx,vy,tread,D){
    if(!(dt>0&&D>=0&&[dt,vx,vy,tread,D].every(Number.isFinite)))throw Error('invalid contact input');
    const n=this.cells,sx=tread-vx,sy=-vy,c=dt*Math.abs(tread)*n/this.length;
    let upstreamX=0,upstreamY=0,fx=0,fy=0,sliding=0;
    for(let j=0;j<n;j++){
      const i=tread<0?n-1-j:j;
      // Implicit first-order upwind transport; incoming tread has no stored shear.
      const tx=(this.x[i]+dt*this.kx*sx+c*upstreamX)/(1+c);
      const ty=(this.y[i]+dt*this.ky*sy+c*upstreamY)/(1+c);
      const lim=D*this.p[i];
      let x=tx,y=ty;
      if(lim===0){x=0;y=0;}
      else if(Math.hypot(tx,ty)>lim){
        // Associated plastic return: minimize compliance-weighted distance to trial stress.
        // With anisotropic stiffness a radial force projection is not the correct return.
        let lo=0,hi=Math.hypot(tx,ty)/(lim*Math.min(this.kx,this.ky));
        for(let k=0;k<48;k++){
          const m=(lo+hi)*.5;
          if(Math.hypot(tx/(1+m*this.kx),ty/(1+m*this.ky))>lim)lo=m;else hi=m;
        }
        x=tx/(1+hi*this.kx);y=ty/(1+hi*this.ky);sliding+=this.p[i]/n;
      }
      this.x[i]=upstreamX=x;this.y[i]=upstreamY=y;fx+=x/n;fy+=y/n;
    }
    return {fx,fy,sliding,energy:this.energy()};
  }
}

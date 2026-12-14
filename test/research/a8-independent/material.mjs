// All forces and energies here are per unit patch area ratio.
export const Kx = 1.2e6, Ky = 1e6, mu = 1.1;
const ix = 1/Kx, iy = 1/Ky, ratio = Kx/Ky - 1;
export const energy = (x,y) => .5*(ix*x*x+iy*y*y);

// Metric projection: f_i = trial_i/(1+alpha K_i). The bounded
// unknown q=1/(1+alpha Ky) avoids a divergent multiplier at exit.
export function project(tx, ty, C, out) {
  if (!C) { out.x = 0; out.y = 0; return; }
  let q = C/Math.sqrt(tx*tx+ty*ty);
  for (let i=0; i<6; i++) {
    const d = 1+ratio*(1-q), x = tx/d;
    const length = Math.sqrt(x*x+ty*ty);
    const step = (q*length-C)/(length + q*ratio*x*x/(length*d));
    q -= step;
    if (Math.abs(step) < 3e-15*q) break;
  }
  out.x = q*tx/(1+ratio*(1-q)); out.y = q*ty;
}

// Last elastic intersection of linearly interpolated trial stress and cap.
// A state on the circle may unload and then hit the opposite side.
export function onset(x,y,tx,ty,L,R) {
  const dx=tx-x, dy=ty-y, d=R-L, b=x*dx+y*dy-L*d;
  let c=x*x+y*y-L*L;
  if (c >= -2e-14*L*L) {
    if (b >= 0) return 0;
    c=0;
  }
  const a=dx*dx+dy*dy-d*d, root=Math.sqrt(Math.max(0,b*b-a*c));
  return Math.min(1, Math.max(0, b>=0 ? -c/(root+b) : (root-b)/a));
}

// state.x/y: force in material coordinates [N]; cm/sm: material rotation
// at midpoint; rx/ry: nominal support lever [m]. Work is integrated
// directly from slip, NOT recovered by adding stored and plastic energy.
export function advance(state, flow, sx,sy,O, cm,sm, rx,ry, L,R) {
  const { h,z,inv,spin } = flow;
  const x=state.x, y=state.y, ex=x*ix, ey=y*iy;
  const ux=sx+O*ry, uy=sy-O*rx;
  const a=cm*ux+sm*uy, b=cm*uy-sm*ux;
  const tx=Kx*inv*((1-z*z)*ex+2*z*ey+h*(a+z*b));
  const ty=Ky*inv*((1-z*z)*ey-2*z*ex+h*(b-z*a));
  let P=0, tau=0;
  if (tx*tx+ty*ty > R*R) {
    project(tx,ty,R,state);
    const px=(tx-state.x)*ix, py=(ty-state.y)*iy;
    tau=onset(x,y,tx,ty,L,R);
    // The Cayley trial was premultiplied by (1+zJ)^-1.
    // Undo its scale to get the physical plastic increment length.
    P=.5*(L+R+tau*(R-L))*spin*Math.sqrt(px*px+py*py);
    const excess=Math.sqrt(state.x*state.x+state.y*state.y)-R;
    if (excess > state.maxExcess) state.maxExcess=excess;
  } else {
    state.x=tx; state.y=ty;
  }
  // Piecewise-linear average with the first yield point inserted.
  const fx=.5*(x+state.x+tau*(tx-state.x)), fy=.5*(y+state.y+tau*(ty-state.y));
  const arm=(ix-iy)*fx*fy;
  const Fx=cm*fx-sm*fy, Fy=sm*fx+cm*fy;
  state.W=h*(a*fx+b*fy-O*arm);
  state.I=h*(rx*Fy-ry*Fx+arm);
  // Optional direct support-frame impulse [N s] on the wheel. F is the
  // same yield-aware average used in I, not a CSR/g.J velocity Jacobian.
  if (state.Jx!==undefined) {
    state.Jx=h*Fx;
    state.Jy=h*Fy;
  }
  state.P=P;
  const E=energy(state.x,state.y);
  state.absResidual=Math.abs(state.W-(E-state.E)-P);
  state.E=E;
}

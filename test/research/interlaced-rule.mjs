// Offline spatial candidate. Keep a uniform longitudinal phase. In
// each lateral strip, adjacent columns carry opposite two-point Gauss
// abscissae. Alternate the pairing across strips. Reflect both axes.
// This integrates univariate transverse cubics exactly at initialization.
// It is not a tensor Gauss formula for arbitrary bivariate integrands.
export function interlacedPoints({nx,ny,length,width}){
  if(nx%4||ny%2||nx<4||ny<2)throw Error('interlaced layout needs mirrored pairs');
  const X=[],Y=[];
  for(let j=0;j<ny/2;j++)for(let i=0;i<nx/2;i++){
    const x=(i+.5)/nx;
    const y=(j+.5+((i+j)%2?-1:1)/Math.sqrt(12))/ny;
    for(const sx of [-1,1])for(const sy of [-1,1]){
      X.push(sx*length*x);Y.push(sy*width*y);
    }
  }
  return {X,Y};
}

// Tensor control. Never alternate columns. Each adjacent pair of
// lateral strips is one Gauss interval, with a full roll phase per row.
export function transversePoints({nx,ny,length,width}){
  if(ny%2||ny<2)throw Error('transverse rule needs even strip count');
  const X=[],Y=[];
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    X.push(length*((i+.5)/nx-.5));
    Y.push(width*((2*Math.floor(j/2)+1+(j%2?1:-1)/Math.sqrt(3))/ny-.5));
  }
  return {X,Y};
}

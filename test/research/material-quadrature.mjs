// Equal-area material labels. Minimize the squared L2 star discrepancy
// in one quadrant over shifted rank-one rules, then reflect both axes.
// Neither the pressure law nor a trajectory enters the choice.
const rules=new Map();
export function quadrantRule(m){
  if(!Number.isSafeInteger(m)||m<2)throw Error('invalid quadrant size');
  if(rules.has(m))return rules.get(m);
  // X,Y are odd integers in (0,M). Up to a constant the integral of
  // (empirical rectangle fraction - rectangle area)^2 times 32 m^5
  // is 8m sum_ij (M-max Xi,Xj)(M-max Yi,Yj) - sum_i Xi² Yi².
  const M=2*m,X=Array.from({length:m},(_,i)=>2*i+1);
  const total=X.reduce((s,x)=>s+(M-x)*x,0); // sum_ij (M-max Xi,Xj)
  let best=Infinity,rule;
  for(let a=1;a<m;a++){
    let u=a,v=m;
    while(v)[u,v]=[v,u%v];
    if(u!==1)continue;
    const Y=X.map((_,i)=>2*(i*a%m)+1);
    let pairs=0;
    for(let i=0;i<m;i++){
      let sum=M-Y[i];
      for(let j=0;j<i;j++)sum+=2*(M-Math.max(Y[i],Y[j]));
      pairs+=(M-X[i])*sum;
    }
    for(let shift=0;shift<m;shift++){
      let product=0,r;
      for(let i=0;i<m;i++){
        product+=(X[i]*Y[i])**2;
        if(Y[i]===M-1)r=i;
      }
      const score=8*m*pairs-product;
      if(score<best){
        best=score;
        rule={a,shift};
      }
      // All ordinates increase by two. Only row and column r wrap.
      pairs+=M*(M-X[r])-2*total;
      for(let i=0;i<m;i++){
        pairs+=2*(M-Math.max(X[r],X[i]))*(M-1-Y[i]);
        Y[i]=i===r?1:Y[i]+2;
      }
    }
  }
  rules.set(m,Object.freeze(rule));
  return rule;
}

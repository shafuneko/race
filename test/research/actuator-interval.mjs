// The input timeline lives above the mechanical residual. Each command
// is right-continuous, held on [at,nextAt). Never quantize a switch to
// the next display/driver frame. Only physical actuator outputs cross.
import {resolvedInterval17} from './gradient-resolution.mjs';

export function actuatorInterval(p,y,patches,h,commands,start,end,options={},ticksPerSecond=1){
  if(!Number.isSafeInteger(ticksPerSecond)||ticksPerSecond<1||
    ![start,end].every(Number.isFinite)||end<=start||!Array.isArray(commands)||
    !commands.length||commands[0].at>start||commands.some((c,i)=>!Number.isFinite(c.at)||
      (i&&c.at<=commands[i-1].at)))throw Error('invalid actuator timeline');
  const segments=[];
  for(const [i,{at,torque,links}] of commands.entries()){
    const left=Math.max(start,at),right=Math.min(end,commands[i+1]?.at??end);
    if(right<=left)continue;
    const result=resolvedInterval17(p,y,patches,h,links,(right-left)/ticksPerSecond,torque,options);
    segments.push({left,right,torque,result});
    y=result.state;h=result.histories;
  }
  return {state:y,histories:h,segments};
}

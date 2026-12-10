// Isolated state regression, using original tractionControl. No game changes.
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const root=pathToFileURL(resolve(process.argv[2])+'/');const {tractionControl}=await import(new URL('src/sim/control/traction.js',root));const {atan}=await import(new URL('src/sim/dmath.js',root));
const b=20*Math.PI/180,tm={kPeak:.12,aPeak:.15};const wheels=[true,true,false,false].map(front=>({front,contact:true,kappa:.05,v:0}));
const c={spec:{relaxLat:1},wheels,tireF:tm,tireR:tm,driveAxles:[{w:wheels.slice(2)}],tc:true,tcSport:true,gear:2,vLocal:{z:18,x:18*Math.tan(b)},_angVelLocalY:()=>-.55,_bPrevTC:Math.abs(atan(Math.tan(b))),_tcI:0,_tcCut:.6};
for(let i=0;i<1000;i++){const ret=tractionControl.call(c,.001,.8);if([0,99,999].includes(i))console.log(JSON.stringify({ms:i+1,cut:c._tcCut,scale:ret.tcScale,kappa:wheels[2].kappa,target:wheels[2]._kT}));}

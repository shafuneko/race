// Frozen road-tangent, zero-camber wheel hypothesis only.
// Separate material advection from contact slip. World angular velocity is
// body omega; relative spin is the generalized rotor coordinate.
import {dot,mul,cross} from './suspension-jacobian.mjs';
export function tireKinematics(a,v,i,mode='absolute'){
 if(!['relative','absolute'].includes(mode))throw Error('unknown tread mode');
 const base=mul(a.J,v),contact=mul(a.full,v),relative=v[11+i];
 const axialBody=dot(a.axle,v.slice(3,6)),absolute=relative+axialBody;
 const tread=a.R*(mode==='absolute'?absolute:relative);
 // For offset -R*n and axle=n cross fwd, longitudinal contact velocity
 // = center longitudinal velocity - R*absolute. Preserve slip exactly
 // when changing the material transport speed.
 const vx=mode==='absolute'?dot(contact,a.fwd)+tread:dot(base,a.fwd);
 const vy=dot(contact,a.axle);
 return {vx,vy,tread,relative,absolute,slipX:tread-vx,slipY:-vy};
}

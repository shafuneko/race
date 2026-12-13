// Lightweight LIVE opponent voices: use velocity of the displayed source
// and camera, not of the ephemeral wrapper objects pushed to the audio bus.
const C = 343;
const valid = p => !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
const copy = p => ({x:p.x,y:p.y,z:p.z});
const limit = n => Math.max(-120,Math.min(120,n));
function speed(old,p,dt) {
  if (!old || !(dt >= .004 && dt <= .20)) return null;
  const x=(p.x-old.x)/dt, y=(p.y-old.y)/dt, z=(p.z-old.z)/dt;
  // A respawn/teleport isn't a supersonic acoustic event.
  return Math.hypot(x,y,z) <= 160 ? {x,y,z} : null;
}

export function rivalDoppler(source, listener, range, sv, lv) {
  if (!sv || !lv || !(range > 1)) return 1;
  // n points from the source to the listener. A moving source closes
  // wavefront spacing; a moving listener changes the rate it meets them.
  const nx=(listener.x-source.x)/range, ny=(listener.y-source.y)/range, nz=(listener.z-source.z)/range;
  const radial = v => limit(nx*v.x + ny*v.y + nz*v.z);
  return (C-radial(lv))/(C-radial(sv));
}

export function makeRivalObservations() {
  let previous=null, positions=new Map();
  function sample(list, listener, time, cameraKey, listenerEpoch, transport = listener) {
    if (!valid(listener) || !valid(transport) || !Number.isFinite(time)) { reset(); return []; }
    const dt=previous && previous.key===cameraKey && previous.epoch===listenerEpoch ? time-previous.time : 0;
    // The virtual camera can orbit in place when looking back. Use the
    // player's scene translation for listener speed, but keep the actual
    // rendered camera point for the ray, range, and pan.
    const lv=speed(previous,transport,dt);
    const next=new Map(), candidates=[];
    for(const car of list) {
      if (car.id == null || !valid(car.pos) || next.has(car.id)) continue;
      const pos={...copy(car.pos),epoch:car.epoch};
      next.set(car.id,pos);
      const d=Math.hypot(pos.x-listener.x,pos.y-listener.y,pos.z-listener.z);
      if (d>260) continue;
      const old=positions.get(car.id);
      const sv=old?.epoch===car.epoch ? speed(old,pos,dt) : null;
      candidates.push({car,d,doppler:rivalDoppler(pos,listener,d,sv,lv)});
    }
    previous={...copy(transport),time,key:cameraKey,epoch:listenerEpoch};
    positions=next;
    return candidates.sort((a,b)=>a.d-b.d).slice(0,3);
  }
  function reset() { previous=null; positions.clear(); }
  return {sample,reset};
}

// One native, phase-continuous oscillator pair per slot. Do not change a
// slot's spectral/spatial ownership while it is audible.
const DOWN = .010, SETTLE = .012, QUIET = .00001;
const gainShape = (from,to,at,tau) => ({from,to,at,tau});

export function rivalVoiceControl(voice) {
  const g=voice.g.gain, shape=[voice.o1.frequency,voice.o2.frequency,voice.lp.frequency,voice.pan?.pan];
  let owner=null, fade=null, gain=gainShape(0,0,0,.05);
  const levelAt = t => fade ? fade.from*Math.max(0,Math.min(1,(fade.cut-t)/(fade.cut-fade.at)))
    : gain.to+(gain.from-gain.to)*Math.exp(-Math.max(0,t-gain.at)/gain.tau);
  const clearSnap = at => { for(const p of shape) p?.cancelScheduledValues(at); };
  const write = (c,t,snap) => {
    const values=[c.primary,c.secondary,c.cutoff,c.pan];
    for(let j=0;j<shape.length;j++){
      const p=shape[j];
      if(!p) continue;
      if(snap) p.setValueAtTime(values[j],t);
      else p.setTargetAtTime(values[j],t,j<2?.03:.05);
    }
  };
  const anchor = (value,t) => {
    g.cancelScheduledValues(t);
    g.setValueAtTime(value,t);
    gain=gainShape(value,value,t,.05);
  };
  function entry(id,c,cut,attack) {
    clearSnap(cut);
    write(c,cut,true);
    g.cancelScheduledValues(attack);
    g.setTargetAtTime(c.level,attack,.05);
    if(fade) { fade.id=id;fade.target=c.level; }
    else { owner=id;gain=gainShape(0,c.level,attack,.05); }
  }
  function ownerAt(t) {
    if(fade && t>=fade.cut) {
      owner=fade.id;
      gain=gainShape(0,fade.target,fade.attack,.05);
      fade=null;
    }
    return owner;
  }
  function target(level,t,tau) {
    if(gain.to===level && gain.tau===tau) return;
    const at=Math.max(gain.at,t), base=levelAt(t);
    // During the post-cut quiet window, revise only the future attack.
    if(at>t) g.cancelScheduledValues(at);
    g.setTargetAtTime(level,at,tau);
    gain=gainShape(base,level,at,tau);
  }
  function update(id,c,t) {
    ownerAt(t);
    if(fade) {
      if(id!==owner) {
        // Latest reservation wins, but don't extend the already-running fade.
        entry(id,c,fade.cut,fade.attack);
        return;
      }
      // The just-deselected source returned before silence: revive it from
      // the current fade level, cancelling the other actor's future snap.
      const level=levelAt(t);
      clearSnap(fade.cut);
      fade=null;
      anchor(level,t);
    }
    if(id===owner) {
      write(c,t,false);
      target(c.level,t,.05);
      return;
    }
    const level=levelAt(t);
    if(level<=QUIET) {
      anchor(0,t);
      entry(id,c,t,t+SETTLE);
      return;
    }
    // Fade old source with its own old parameters, snap the new source at
    // zero, and let the reused filter settle while still muted.
    const cut=t+DOWN;
    anchor(level,t);
    g.linearRampToValueAtTime(0,cut);
    fade={at:t,from:level,cut,attack:cut+SETTLE,id:null,target:0};
    entry(id,c,cut,fade.attack);
  }
  function release(t,forget=false,tau=.10) {
    ownerAt(t);
    if(fade || gain.at>t) {
      const level=levelAt(t);
      if(fade) clearSnap(fade.cut);
      fade=null;
      anchor(level,t);
    }
    target(0,t,tau);
    if(forget) owner=null;
  }
  return {ownerAt,update,release};
}

// Preserve audible owners first, then still-valid future reservations.
// Unclaimed slots follow the existing nearest-three ordering.
export function assignRivalVoices(voices,near,t) {
  const desired=new Set(near.map(r=>r.car.id)), taken=new Set();
  const reserve=id=> {
    if(!desired.has(id)||taken.has(id)) return null;
    taken.add(id);return id;
  };
  const next=voices.map(v=>reserve(v.control.ownerAt(t)));
  for(let i=0;i<voices.length;i++) if(next[i]===null) next[i]=reserve(voices[i].id);
  for(const {car:{id}} of near) if(!taken.has(id)) {
    const free=next.indexOf(null);
    if(free!==-1) next[free]=reserve(id);
  }
  for(let i=0;i<voices.length;i++) voices[i].id=next[i];
}

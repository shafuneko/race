// What is heard in town: the 86 GT and the click of its winkers, bells and trains at the crossing, horns,
// and whoever drives past. Everything but the car's own engine is made here from noise and a few tones.
import { CarAudio } from '../audio.js';
import { resolveEngineAudioMode } from '../enginesound/rate.js';
import { TRAIN, TRAIN_LENGTH } from '../../sim/town/signals.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), GATE = {}, RUNS = [], Q = {}, VOICES = 5, BEAT = 60 / 130;
// How the engines of the others sound: pitch at tick-over, how much it climbs, and how loud they are.
const HUM = { bus: [38, 1.5, 1.7], lorry: [42, 1.6, 1.5], truck: [58, 2.3, 1], cargo: [52, 2, 1.1], scooter: [86, 4.2, 1.2], moto: [70, 3.6, 1.5], kei: [62, 2.5, .85], tall: [60, 2.4, .85] };

export class TownSound {
  constructor(context, { engineSynth, volume = .8 } = {}) {
    const a = this.car = new CarAudio(context); a.setSynth(resolveEngineAudioMode(engineSynth)); a.volume = volume; this.speed = 0; this.voices = []; this.bells = new Map(); this.lamp = false; this.bird = 4; this.back = 0; this.joint = new Map(); this.look = 0; this.dead = false;
  }
  start() { const a = this.car; a.start(); if (a.ctx && !this.out) this.#build(a.ctx, a.master); }
  setVolume(v) { this.car.setVolume(v); }
  toggleMute() { this.car.toggleMute(); return this.car.muted; }
  dispose() { this.dead = true; this.car.dispose(); }

  #build(ctx, master) {
    const G = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; }, F = (type, f, q, to) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; }; this.G = G; this.F = F; this.ctx = ctx;
    // The street comes in through the windows; what belongs to the cabin does not.
    this.out = G(0, master); this.glass = F('lowpass', 1500, .5, this.out); this.street = G(1, this.glass); this.cabin = G(1, master);
    const strike = this.strike = ctx.createBuffer(1, Math.round(ctx.sampleRate * BEAT), ctx.sampleRate), d = strike.getChannelData(0), sr = ctx.sampleRate;
    // One stroke of a crossing bell: two close tones with their overtones, dying away.
    for (let i = 0; i < d.length; i++) { const t = i / sr, e = Math.min(1, t / .002); d[i] = e * (.5 * Math.sin(6.2832 * 702 * t) * Math.exp(-t * 7) + .5 * Math.sin(6.2832 * 747 * t) * Math.exp(-t * 7.6) + .3 * Math.sin(6.2832 * 1438 * t) * Math.exp(-t * 12) + .22 * Math.sin(6.2832 * 2210 * t) * Math.exp(-t * 18) + .12 * Math.sin(6.2832 * 3390 * t) * Math.exp(-t * 30)) * .5; }
    const fade = Math.round(sr * .004); for (let i = 0; i < fade; i++) d[d.length - 1 - i] *= i / fade;
    // The road under other people's wheels, and the train under its own.
    for (let i = 0; i < VOICES; i++) { const pan = ctx.createStereoPanner(); pan.connect(this.street); const g = G(0, pan), road = F('bandpass', 700, .55, g), n = this.car._noise(); n.connect(road); const hum = ctx.createOscillator(); hum.type = 'sawtooth'; const low = F('lowpass', 260, .8, G(.5, g)); hum.connect(low); hum.frequency.value = 60; hum.start(); this.voices.push({ pan, g, road, hum, low, id: null }); }
    { const pan = ctx.createStereoPanner(); pan.connect(this.street); const g = G(0, pan), low = F('lowpass', 240, .7, G(1.5, g)), hiss = F('bandpass', 1500, .6, G(.35, g)), n = this.car._noise(); n.connect(low); n.connect(hiss); const m = ctx.createOscillator(); m.type = 'triangle'; const mg = G(.16, g); m.connect(mg); m.start(); this.train = { pan, g, low, hiss, m, mg }; }
    // The road under the learner's own.
    { const g = this.roll = G(0, master), n = this.car._noise(); this.rollLow = F('lowpass', 240, .5, G(1.3, g)); this.rollHiss = F('bandpass', 950, .5, G(.16, g)); n.connect(this.rollLow); n.connect(this.rollHiss); }
    // One continuous contact surface, with a rough lower band and a
    // narrower metallic resonance that follows sliding speed.
    const pan = ctx.createStereoPanner(); pan.connect(master);
    const scrape = this.scrape = G(0, pan);
    this.scrapePan = pan;
    this.grind = F('bandpass', 600, .65, scrape);
    this.rasp = F('bandpass', 1700, 4, G(.68, scrape));
    const grit = this.car._noise();
    grit.connect(this.grind); grit.connect(this.rasp);
    const sirenPan = ctx.createStereoPanner(); sirenPan.connect(this.street);
    const siren = this.siren = { pan: sirenPan, gain: G(0, sirenPan), voice: ctx.createOscillator() };
    siren.voice.type = 'triangle';
    siren.voice.connect(siren.gain); siren.voice.start();
    // The town far away.
    const far = F('lowpass', 330, .3, this.far = G(0, this.street)); this.car._noise().connect(far);
    // The learner's own horn sounds as long as it is pressed.
    { const g = this.beep = G(0, F('lowpass', 2600, .6, master)); for (const f of [415, 522]) { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(G(.5, g)); o.start(); } }
  }
  // Loudness and side of something at (x, z), for the ear.
  #hear(x, z, near = 7) { const e = this.ear, dx = x - e.x, dz = z - e.z, d = Math.hypot(dx, dz); return { d, k: near / (near + d), pan: clamp((dx * e.rx + dz * e.rz) / Math.max(d, 1.5) * .85, -.85, .85) }; }
  #shot(to, { type = 'sine', f = 800, f1 = f, sec = .1, level = .1, at = 0, noise = false, q = 1, attack = .002, pan = 0 }) {
    const { ctx } = this, t = ctx.currentTime + at, g = ctx.createGain(); g.gain.value = 0; g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(.0002, level), t + attack); g.gain.exponentialRampToValueAtTime(.0001, t + sec); let end = to; if (pan) { end = ctx.createStereoPanner(); end.pan.value = pan; end.connect(to); } g.connect(end);
    if (noise) { const s = this.car._noise(), b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; s.connect(b).connect(g); s.stop(t + sec + .02); } else { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (f1 !== f) o.frequency.exponentialRampToValueAtTime(f1, t + sec); o.connect(g); o.start(t); o.stop(t + sec + .02); }
  }

  // ---- moments ----
  knock(v, event = {}) {
    if (!this.out || v < .35) return;
    const t = this.ctx.currentTime;
    if (t < this.nextHit && v <= this.lastHit * 1.25) return;
    this.nextHit = t + .095; this.lastHit = v;
    const panel = event.type === 'hit' || event.tag === 'parked';
    const steel = panel || ['pole','rail','guard','signal','gate','mesh'].includes(event.tag);
    const k = clamp((v / 12) ** .75, .1, 1.25);
    const pan = this.ear && Number.isFinite(event.x) ? this.#hear(event.x,event.z).pan : 0;
    const shot = options => this.#shot(this.cabin, { pan, ...options });
    // Initial body thump, a short resonant buckle, then rattling fittings.
    shot({ type:'triangle', f:115 + Math.random()*25, f1:41, sec:.23, level:.42*k });
    shot({ noise:true, f:steel ? 880 : 460, q:.55, sec:.16, level:1.35*k });
    if (event.type === 'person') return;
    shot({ noise:true, f:panel ? 225 : 340, q:1.3, sec:.27+k*.24, level:1.6*k, at:.017 });
    if (steel) shot({ f:panel ? 315 : 570, f1:panel ? 176 : 470, sec:.36, level:.085*k, at:.012 });
    for (let i=0; i<Math.min(8, Math.floor(v*.65)); i++) {
      shot({ noise:true, f:(steel ? 1800 : 900) + Math.random()*2500, q:1.3 + Math.random()*4,
        sec:.045 + Math.random()*.11, level:.46*k/(1+i*.2), at:.03 + i*.043 + Math.random()*.026 });
    }
  }

  #contacts(W, set, inside) {
    const c = W.car, h = c.scrape || c.wallContact;
    const slip = h?.t > 0 ? Math.min(1, h.vt / 14) : 0;
    const metal = h?.tag === 'panel' || ['rail','pole','guard','mesh'].includes(h?.tag || c.wallTag);
    const rough = .86 + .14*Math.sin(W.trip*34) + Math.random()*.14;
    set(this.scrape.gain, Math.sqrt(slip)*rough*(inside ? .36 : .51), slip ? .018 : .07);
    if (slip) {
      set(this.scrapePan.pan,this.#hear(h.x,h.z).pan,.03);
      set(this.grind.frequency,(metal ? 460 : 240) + 690*slip,.03);
      set(this.rasp.frequency,((metal ? 1800 : 940) + 1350*slip)*rough,.018);
    }
    let closest, patrol;
    for (const car of W.traffic.list) if (car.chasing) {
      const h = this.#hear(car.px,car.pz,14);
      if (!closest || h.d < closest.d) { closest = h; patrol = car; }
    }
    const s = this.siren;
    set(s.gain.gain, closest ? .14 * closest.k : 0, .13);
    if (!closest) return;
    const dx = patrol.px-this.ear.x, dz = patrol.pz-this.ear.z;
    const closing = (dx*(c.vel.x-patrol.fx*patrol.v)+dz*(c.vel.z-patrol.fz*patrol.v))/Math.max(1,closest.d);
    set(s.pan.pan,closest.pan,.08);
    set(s.voice.frequency,(715 - 245*Math.cos(W.time*3.2)) * clamp(1+closing/343,.86,1.14),.045);
  }
  chime(kind) { if (!this.out) return; const c = this.cabin; if (kind === 'rule') { this.#shot(c, { f: 880, sec: .16, level: .05 }); this.#shot(c, { f: 660, sec: .22, level: .05, at: .13 }); } else this.#shot(c, { f: 740, sec: .16, level: .04 }); }
  honk(x, z, long) { if (!this.out) return; const h = this.#hear(x, z, 10), sec = long ? 1.1 : .28; for (const f of [398, 500]) this.#shot(this.street, { type: 'square', f, sec: sec + .06, level: .1 * h.k, attack: .015, pan: h.pan || .01 }); }
  crash(x, z, v) { if (!this.out) return; const h = this.#hear(x, z, 12), k = clamp(v / 9, .15, 1) * h.k; this.#shot(this.street, { noise: true, f: 240, q: .5, sec: .5, level: 1.1 * k, pan: h.pan || .01 }); this.#shot(this.street, { noise: true, f: 2700, q: .7, sec: .32, level: .4 * k, pan: h.pan || .01 }); }

  // Once a frame. `rate` is how fast the town runs just now; at 0 it is silent.
  step(dt, W, camera, { inside, rate, paused }) {
    const a = this.car; if (!this.out || this.dead) return; const { ctx } = this, t = ctx.currentTime, set = (p, v, k = .06) => p.setTargetAtTime(v, t, k), on = !paused && rate > 0; const m = camera.matrixWorld.elements; this.ear = { x: camera.position.x, z: camera.position.z, rx: m[0], rz: m[2] }; { const l = Math.hypot(m[0], m[2]) || 1; this.ear.rx /= l; this.ear.rz /= l; }
    a.ext = inside ? .25 : 1; const v = Math.abs(W.car.vLocal.z), L = this.at ||= {}; L.dist = clamp(42 - 28 * (W.car.throttleEff || 0) - Math.max(0, W.car.rpm - 900) / 130, 9, 42) * (inside ? 1 : 1.25); a.listen = L; if ((this.look -= dt) <= 0) { this.look = .12; const { pos: p, left: l } = W.car, m = Math.hypot(l.x, l.z) || 1, x = l.x / m, z = l.z / m, dl = W.S.ray(p.x, p.z, x, z, 9), dr = W.S.ray(p.x, p.z, -x, -z, 9); a.env = { wall: Math.max(.3, Math.min(dl, dr) - .85), side: dl < dr ? 1 : -1, tunnel: false }; } a.update(W.car, !on, true, dt * rate);
    set(this.out.gain, on ? (inside ? 1.5 : 2.3) * (rate < 1 ? .5 : 1) : 0, on ? .08 : .03); set(this.glass.frequency, (inside ? 1500 : 15000) * (rate < 1 && on ? .35 : 1), .1); set(this.cabin.gain, on ? 1 : 0, .02); set(this.beep.gain, on && W.driver.horn ? .19 : 0, .012); set(this.far.gain, .03, .5); set(this.roll.gain, on ? .65 * clamp(v / 14, 0, 1.6) ** 1.25 * (inside ? 1 : .7) : 0, .06); set(this.rollLow.frequency, 170 + v * 9, .1); set(this.rollHiss.frequency, 700 + v * 24, .1); if (!on) { set(this.scrape.gain, 0, .02); return; }
    this.#contacts(W, set, inside);
    const D = W.driver; if (D.lampOn !== this.lamp) { this.lamp = D.lampOn; if (inside) { this.#shot(this.cabin, { noise: true, f: D.lampOn ? 2900 : 2100, q: 2.2, sec: .03, level: .18 }); this.#shot(this.cabin, { f: D.lampOn ? 1250 : 940, sec: .022, level: .03 }); } }
    if (inside && W.car.lever === 'R') { if ((this.back -= dt) <= 0) { this.back = .95; this.#shot(this.cabin, { f: 1040, sec: .42, level: .022, attack: .01 }); } } else this.back = 0;
    this.#crossings(W, set); this.#trains(W, set, dt); this.#others(W, set, dt); for (const e of W.traffic.events) if (e.type === 'honk') this.honk(e.x, e.z, e.long); W.traffic.events.length = 0;
    if ((this.bird -= dt) <= 0) { this.bird = 2.5 + Math.random() * 9; const pan = Math.random() * 1.6 - .8, n = 2 + Math.floor(Math.random() * 4), f = 3300 + Math.random() * 1400; for (let i = 0; i < n; i++) this.#shot(this.street, { f, f1: f * (1.15 + Math.random() * .25), sec: .07, level: .012, at: i * .13, attack: .012, pan }); }
  }
  // Bells: one loop for each crossing within earshot.
  #crossings(W, set) {
    for (const c of W.T.crossings) { const h = this.#hear(c.x, c.z, 9), g = W.railway.gate(c.i, W.time, GATE), loud = g.ringing && h.d < 190 ? .5 * h.k * (g.down > .97 ? .6 : 1) : 0; let b = this.bells.get(c.i); if (!b) { if (!loud) continue; const { ctx } = this, pan = ctx.createStereoPanner(), gain = this.G(0, pan), s = ctx.createBufferSource(); pan.connect(this.street); s.buffer = this.strike; s.loop = true; s.connect(gain); s.start(); this.bells.set(c.i, b = { s, gain, pan }); } set(b.gain.gain, loud, .03); set(b.pan.pan, h.pan, .1); if (!g.ringing) { const { s, gain } = b; this.bells.delete(c.i); setTimeout(() => { try { s.stop(); gain.disconnect(); } catch {} }, 300); } }
  }
  #trains(W, set, dt) {
    const R = W.railway, e = this.ear; let best = 1e9, pan = 0, v = 0; for (const r of R.active(W.time, RUNS)) {
      const w = R.ways[r.track]; w.line.locate(e.x, e.z, Q); const here = w.dir > 0 ? Q.s : w.length - Q.s, head = r.head(W.time), x = clamp(here, head - TRAIN_LENGTH, head), side = Q.d; w.line.at(w.dir > 0 ? x : w.length - x, Q); const h = this.#hear(Q.x, Q.z); if (h.d < best) { best = h.d; pan = h.pan; v = r.speed(W.time); }
      // Each axle strikes the joint nearest to the ear: four beats to a coach.
      if (side < 70 && here < head + 8 && here > head - TRAIN_LENGTH - 8 && v > 2) { const a = this.joint.get(r) ?? head - here, b = head - here, L = TRAIN.car, hits = [2.2, 4.3, L - 4.3, L - 2.2]; for (const q of hits) if (Math.floor((b - q) / L) > Math.floor((a - q) / L) && b > 0 && b < TRAIN_LENGTH + 4) this.#shot(this.street, { noise: true, f: 310, q: 1.1, sec: .13, level: .55 * 12 / (12 + side), pan: h.pan || .01 }); this.joint.set(r, b); } else this.joint.delete(r);
    }
    const T = this.train, k = best < 240 ? 11 / (11 + best) : 0; set(T.g.gain, k * clamp(v / 14, .06, 1.25) * .62, .12); set(T.pan.pan, pan, .15); set(T.low.frequency, 170 + v * 14, .2); set(T.m.frequency, 90 + v * 34, .1); set(T.mg.gain, v > .5 && v < 17 ? .14 : .03, .3);
  }
  // The nearest few of the others that are moving.
  #others(W, set, dt) {
    const e = this.ear, near = []; for (const c of W.traffic.list) { const d = Math.hypot(c.px - e.x, c.pz - e.z), v = c.state === 'loose' ? Math.hypot(c.vx, c.vz) : c.v; if (d > 75 || c.cycle || c.state === 'parked' && !c.hazard || c.state === 'wreck') continue; near.push({ c, d, v: Math.abs(v), k: (1.2 + Math.abs(v)) / (6 + d) }); } near.sort((a, b) => b.k - a.k); near.length = Math.min(near.length, VOICES);
    for (const v of this.voices) if (!near.some((n) => n.c.id === v.id)) v.id = null; for (const n of near) { let v = this.voices.find((q) => q.id === n.c.id); if (!v) { v = this.voices.find((q) => q.id === null); if (!v) continue; v.id = n.c.id; v.d = n.d; } n.voice = v; }
    for (const v of this.voices) { const n = near.find((q) => q.voice === v); if (!n) { set(v.g.gain, 0, .12); continue; } const { c } = n, [f0, up, loud] = HUM[c.kind] || [54, 2.1, 1], h = this.#hear(c.px, c.pz, 5), rate = clamp((n.d - v.d) / Math.max(dt, .008), -30, 30), dop = 1 - rate / 340; v.d = n.d; const pull = c.a > .3 ? 1.35 : 1; set(v.g.gain, h.k * loud * (.05 + .3 * clamp(n.v / 13, 0, 1.3)), .08); set(v.pan.pan, h.pan, .08); set(v.road.frequency, (420 + n.v * 46) * dop, .1); set(v.hum.frequency, (f0 + n.v * up * 3.2 % 70 + n.v * up) * dop, .15); set(v.low.frequency, 200 + n.v * 18 * pull, .15); if (c.back > 0 && (c.kind === 'lorry' || c.kind === 'truck' || c.kind === 'cargo')) { if ((v.pip = (v.pip || 0) - dt) <= 0) { v.pip = .9; this.#shot(this.street, { f: 1250, sec: .4, level: .07 * h.k, attack: .01, pan: h.pan || .01 }); } } else v.pip = 0; }
  }
}

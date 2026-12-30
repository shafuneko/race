// Gives the walkers and riders of the town a body, clothes and something to carry, and moves them as they go.
import * as THREE from 'three';
import { Pose, joints, look, mix, ride, sample, socket, sprawl, topple, J } from './pose.js';
import { Movers, stand } from './movers.js';
import { FOLK } from '../../sim/town/walkers.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }, rnd = (id, k) => { const v = Math.sin(id * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
// Dyes for the upper garment, as light reflected.
const C = { white: [.62, .61, .58], grey: [.2, .2, .205], coal: [.045, .047, .052], navy: [.022, .032, .07], sax: [.3, .42, .58], beige: [.45, .37, .27], khaki: [.17, .155, .09], brown: [.1, .06, .038], wine: [.13, .02, .032], pink: [.58, .36, .36], mint: [.33, .5, .42], black: [.016, .016, .018], mustard: [.42, .26, .05], blue: [.05, .13, .36], red: [.34, .03, .03], cream: [.6, .54, .42] };
const WARDROBE = { Male_Adult_01: 'own navy sax grey', Male_Adult_02: 'own grey navy wine khaki', Male_Adult_08: 'own white navy coal', Male_Adult_09: 'own white khaki wine grey', Male_Adult_10: 'own navy black blue', Male_Adult_20: 'own grey navy khaki black', Business_Male_06: 'own sax own', Male_Adult_03: 'own brown coal', Male_Adult_14: 'own navy wine beige khaki', Female_Adult_02: 'own pink sax black', Female_Adult_05: 'own white navy beige', Female_Adult_08: 'own white black mint wine', Female_Adult_09: 'own grey navy cream', Female_Adult_12: 'own wine navy grey', Female_Adult_14: 'own grey wine cream navy', Business_Female_04: 'own grey white', Business_Female_02: 'own navy coal', Business_Female_03: 'own grey navy', Male_Child_01: 'own red mint mustard grey', Female_Child_01: 'own white mint sax mustard' };
const WALK = { man: ['walkM1', 'walkM2'], suit: ['walkM2', 'walkM1'], oldman: ['slowM'], woman: ['walkF1', 'walkF2'], oldwoman: ['slowF'], boy: ['walkM1'], girl: ['walkF1'] }, HERS = new Set(['woman', 'oldwoman', 'girl']);
// What they carry, and how often.
const CARRY = { suit: [['case', .62], ['pack', .2]], man: [['pack', .26], ['shop', .1]], woman: [['tote', .46], ['shop', .14], ['pack', .08]], oldwoman: [['shop', .34], ['tote', .3]], oldman: [['shop', .16]], boy: [['school', .75]], girl: [['school', .75]] };
const TINT = { case: [0x1d1a19, 0x2a1d16, 0x23262c], pack: [0x1d2027, 0x2b3140, 0x3a3d38, 0x59221f, 0x6f6a5c], tote: [0xcbbd9f, 0x23211f, 0x6b4630, 0x9a9384, 0x3b4a5c], shop: [0xe9e6dc, 0xd9dfe4, 0x5c7a5a, 0xc7a15b], school: [0x8d1c20, 0x1c1c20, 0x8d1c20, 0x5e3a26, 0x6f8fb5, 0x9a86b4, 0x1c1c20], phone: [0x15161a, 0xd8d8da, 0x2b3a55], jet: [0xe9e9e6, 0x1b1c1f, 0x8d9094, 0x5e1b20, 0xc9b48b], full: [0x18191c, 0xe6e6e3, 0x6b1a1e, 0x24344f] };
const BIKES = { cycle: [0xc3c6c8, 0x1f2124, 0xb9bcbf, 0x6b1b26, 0x26426b, 0xe5e3da, 0x3b4f43, 0xcdb98f, 0x86a5a8], scooter: [0xe8e8e4, 0xb4b7b9, 0x1b1c1f, 0x7a1a1f, 0x23314d, 0x36453c, 0xc7b9a0], moto: [0x17181a, 0x7c171b, 0x9ea2a5, 0x20365e, 0x2f4034] };
const RIDER = { cycle: [['woman', .34], ['man', .25], ['oldwoman', .1], ['oldman', .1], ['suit', .09], ['boy', .06], ['girl', .06]], scooter: [['man', .5], ['woman', .28], ['oldman', .12], ['suit', .1]], moto: [['man', .85], ['woman', .15]] };
const pick = (list, u) => { for (const [k, p] of list) if ((u -= p) < 0) return k; return null; }, tints = {}; for (const [k, l] of [...Object.entries(TINT), ...Object.entries(BIKES)]) tints[k] = l.map((c) => new THREE.Color(c));
const BLINK = .7 * .52, GAIT = .35;

// The soft dark patch where feet and wheels meet the ground, too small for the sun's shadow map.
class Shade {
  constructor(scene, room = 96) {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false, toneMapped: false }); m.onBeforeCompile = (sh) => { sh.vertexShader = 'attribute float dark; varying float vDark; varying vec2 vAt;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vDark=dark; vAt=position.xz*2.;'); sh.fragmentShader = 'varying float vDark; varying vec2 vAt;\n' + sh.fragmentShader.replace('#include <color_fragment>', 'float r=max(0.,1.-dot(vAt,vAt)); diffuseColor.a=vDark*r*r;'); }; m.customProgramCacheKey = () => 'town-shade';
    this.mesh = new THREE.InstancedMesh(g, m, room); this.dark = new THREE.InstancedBufferAttribute(new Float32Array(room), 1); g.setAttribute('dark', this.dark); for (const a of [this.mesh.instanceMatrix, this.dark]) a.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; this.room = room; this.n = 0; this.g = {}; scene.add(this.mesh);
  }
  put(x, z, fx, fz, w, l, dark, S) { const i = this.n; if (i >= this.room) return; this.n++; const e = this.mesh.instanceMatrix.array, o = i * 16, g = S.terrain(x, z, this.g); e[o] = fz * w; e[o + 1] = (g.gx * fz - g.gz * fx) * w; e[o + 2] = -fx * w; e[o + 3] = 0; e[o + 4] = -g.gx; e[o + 5] = 1; e[o + 6] = -g.gz; e[o + 7] = 0; e[o + 8] = fx * l; e[o + 9] = (g.gx * fx + g.gz * fz) * l; e[o + 10] = fz * l; e[o + 11] = 0; e[o + 12] = x; e[o + 13] = S.height(x, z) + .012; e[o + 14] = z; e[o + 15] = 1; this.dark.array[i] = dark; }
  end() { this.mesh.count = this.n; this.mesh.visible = this.n > 0; this.mesh.instanceMatrix.needsUpdate = this.dark.needsUpdate = true; }
}

export class Crowd {
  constructor(world, scene, people, gear, { low = false } = {}) {
    this.w = world; this.people = people; this.gear = gear; this.low = low; this.looks = new Map(); this.used = new Int16Array(people.data.people.length); this.kin = {}; people.data.people.forEach((p, i) => (this.kin[p.folk] ||= []).push(i)); this.clips = people.data.clips;
    this.shade = new Shade(scene); this.a = new Pose(); this.b = new Pose(); this.m = new Float64Array(12); this.M = new THREE.Matrix4(); this.R = new THREE.Matrix4(); this.S = new THREE.Vector3(); this.p = {}; this.tick = 0;
  }
  // A body for whoever comes along, the one seen least at the moment.
  #look(key, id, folk, H) {
    let l = this.looks.get(key); if (l) { l.seen = this.tick; return l; } const kin = this.kin[folk]; let who = kin[0], best = 1e9; kin.forEach((i, j) => { const u = this.used[i] + rnd(id, 20 + j) * .9; if (u < best) { best = u; who = i; } }); this.used[who]++; const f = this.people.data.people[who], w = (WARDROBE[f.name] || 'own').split(' '), carry = pick(CARRY[folk], rnd(id, 3));
    l = { who, fig: f.figure, folk, size: H / f.height, H, dress: C[w[Math.floor(rnd(id, 1) * w.length)]] || null, walk: this.clips[WALK[folk][Math.floor(rnd(id, 2) * WALK[folk].length)]], carry, tint: carry ? tints[carry][Math.floor(rnd(id, 4) * tints[carry].length)] : null, sex: HERS.has(folk) ? 'F' : 'M', idle: rnd(id, 5), y: null, crank: rnd(id, 6) * 6.28, rest: 0, bank: 0, fell: -1, seen: this.tick }; this.looks.set(key, l); return l;
  }
  #level(d2) { return this.low ? (d2 < 90 ? 1 : 2) : d2 < 190 ? 0 : d2 < 1900 ? 1 : 2; }

  draw(camera, k, dt, back = 16) {
    const e = camera.matrixWorld.elements, x = e[12], z = e[14], fx = -e[8], fz = -e[10], W = this.w, p = this.p; this.tick++; this.t = W.time; this.shade.n = 0;
    const out = (dx, dz, d) => dx * fx + dz * fz < -back || d > 36000;
    for (const c of W.walkers.list) { Movers.mid(c, k, p); const dx = p.x - x, dz = p.z - z, d = dx * dx + dz * dz; if (out(dx, dz, d)) continue; this.#walker(c, p, k, dt, this.#level(d)); }
    for (const c of W.traffic.list) { if (!c.two) continue; Movers.mid(c, k, p); const dx = p.x - x, dz = p.z - z, d = dx * dx + dz * dz; if (out(dx, dz, d)) continue; this.#rider(c, p, k, dt, this.#level(d)); }
    this.shade.end();
    if (this.tick % 240 === 0) for (const [key, l] of this.looks) if (this.tick - l.seen > 3000) { this.used[l.who]--; this.looks.delete(key); }
  }
  #frame(x, y, z, fx, fz, s) { const m = this.m; m[0] = fz * s; m[1] = 0; m[2] = fx * s; m[3] = x; m[4] = 0; m[5] = s; m[6] = 0; m[7] = y; m[8] = -fx * s; m[9] = 0; m[10] = fz * s; m[11] = z; return m; }
  #ease(l, y, dt) { l.y = l.y === null || Math.abs(y - l.y) > .6 ? y : l.y + (y - l.y) * Math.min(1, dt * 11 + (dt ? 0 : 1)); return l.y; }

  #walker(c, p, k, dt, level) {
    const l = this.#look(c.id, c.id, c.folk, c.H), S = this.w.S, a = this.a, b = this.b, clips = this.clips, fig = l.fig, y = this.#ease(l, S.height(p.x, p.z), dt);
    if (c.state === 'down') {
      const t = c.fallT, up = t - (c.stay - 1.4); sample(l.walk, fig, c.step / (l.walk.stride * fig.hip * l.size) * l.walk.n, a); sprawl(fig, b, c.id); mix(a, b, smooth(0, .4, t) * (up > 0 ? 1 - smooth(0, 1.2, up) : 1)); joints(fig, a); topple(t, up, p.x, y, p.z, p.fx, p.fz, c.away[0], c.away[1], l.H, l.size, this.m); this.people.put(l.who, a, this.m, level, l.dress); this.#carried(l, a, level, true); return;
    }
    const v = c.v, step = c.step - v * .02 * (1 - k), going = c.state === 'walk' ? smooth(.04, GAIT, v) : 0; let phone = false;
    if (going < 1) { const u = l.idle, name = c.state === 'stand' ? (u < .45 ? 'text' : u < .8 ? 'rest' : 'look') : u < .16 ? 'text' : u < .7 ? 'rest' : 'look', clip = clips[name + l.sex]; phone = name === 'text'; sample(clip, fig, (this.t + u * 91) * clip.fps, a); }
    if (going > 0) { const run = smooth(1.8, 2.5, v), one = (clip, into) => sample(clip, fig, step / (clip.stride * fig.hip * l.size) * clip.n, into); if (going < 1) { one(l.walk, b); mix(a, b, going); } else one(l.walk, a); if (run > 0) { one(clips.run, b); mix(a, b, run); } }
    // Eyes on the traffic while waiting and on the first steps of a crossing.
    if (!phone || going > .5) { const wait = c.state === 'walk' && c.next?.kind === 'cross' && going < .6, cross = c.state === 'walk' && c.link?.kind === 'cross' && !c.link.light; if (wait || cross) look(a, Math.sin(this.t * (.9 + l.idle * .5) + c.id * 1.7) * (wait ? .95 : .7) * (.3 + .7 * c.care)); }
    joints(fig, a); const m = this.#frame(p.x, y, p.z, p.fx, p.fz, l.size); this.people.put(l.who, a, m, level, l.dress); this.shade.put(p.x, p.z, p.fx, p.fz, .62, .72, .55, S); if (phone && going < .5 && level < 2) { socket(fig, a, m, J.handR, ...PHONE, this.M.elements); this.gear.put('phone', level, this.M, tints.phone[Math.floor(l.idle * 97) % 3]); } else if (l.carry) this.#carried(l, a, level, false);
  }
  #carried(l, a, level, down) {
    const g = l.carry; if (!g || level > 1 && g !== 'school' && g !== 'pack') return; const E = this.M.elements, m = this.m; if (g === 'school' || g === 'pack') { socket(l.fig, a, m, J.chest, 0, -.02, 0, E); this.gear.put(g, level ? 1 : 0, this.M, l.tint); return; } if (down) return;
    // Bags hang from the hand by their own weight.
    socket(l.fig, a, m, J.handL, .035, -.075, .012, E); const x = E[12], y = E[13], z = E[14]; this.M.set(m[0], 0, m[2], x, 0, l.size, 0, y, m[8], 0, m[10], z, 0, 0, 0, 1); this.gear.put(g, level ? 1 : 0, this.M, l.tint);
  }

  #rider(c, p, k, dt, level) {
    let l = this.looks.get('r' + c.id); if (!l) { const folk = pick(RIDER[c.kind], rnd(c.who, 7)) || 'man', f = FOLK.find((q) => q[0] === folk); l = this.#look('r' + c.id, c.who, folk, f[2] * (.96 + rnd(c.who, 8) * .08)); l.frame = folk === 'boy' || folk === 'girl' ? .82 : 1; l.paint = tints[c.kind][Math.floor(c.tint * tints[c.kind].length)]; const carry = rnd(c.who, 9); l.carry = c.kind === 'cycle' && folk === 'suit' ? null : carry < .16 ? 'pack' : null; l.tint = tints.pack[c.who % tints.pack.length]; l.load = c.kind === 'cycle' && carry > .5 ? (carry > .8 ? 'shop' : 'tote') : null; l.hat = c.kind === 'moto' ? 'full' : c.kind === 'scooter' ? (rnd(c.who, 10) < .75 ? 'jet' : 'full') : null; l.lid = l.hat && tints[l.hat][Math.floor(rnd(c.who, 11) * tints[l.hat].length)]; } l.seen = this.tick;
    const S = this.w.S, a = this.a, b = this.b, fig = l.fig, v = c.v, on = c.beat < BLINK, left = on && (c.hazard || c.side > 0) ? 1 : 0, right = on && (c.hazard || c.side < 0) ? 1 : 0, still = c.state === 'drive' && v < .25 && !c.fallen;
    // Leaning into bends, upright otherwise; a foot down when standing.
    const w = Math.asin(clamp(c.ofz * c.fx - c.ofx * c.fz, -.2, .2)) / .02, lean = clamp(Math.atan(v * w / 9.81), -.6, .6); if (dt) { l.bank += (lean - l.bank) * Math.min(1, dt * 5); l.rest += clamp((still ? 1 : 0) - l.rest, -dt * 3.2, dt * 2.6); if (!c.brake && v > .3 && c.a > -.35) l.crank = (l.crank + v * dt / (.33 * l.frame * 2.15)) % 6.2831853; } const tilt = { cycle: .085, scooter: .06, moto: .05 }[c.kind] * smooth(0, 1, l.rest);
    const down = c.fallen ? Math.abs(c.tip) : 0; stand(S, p.x, p.z, p.fx, p.fz, c.af, c.ar, this.R, c.fallen ? c.tip : l.bank + tilt, down > .2 ? .2 : 0); const R = this.R; if (l.frame !== 1) R.scale(this.S.set(l.frame, l.frame, l.frame));
    this.gear.put(c.kind, level ? 1 : 0, R, l.paint, c.brake && !c.fallen ? 1 : 0, left, right, c.roll, c.steer, l.crank); const E = R.elements, s = l.size / l.frame;
    if (l.load && level < 2 && !c.fallen) { this.M.makeScale(.8, .8, .8).setPosition(0, 1.155, .56).premultiply(R); this.gear.put(l.load, 1, this.M, tints[l.load][c.who % tints[l.load].length]); }
    const gaze = clamp(c.steer * 1.3 + c.side * .5 * (Math.sin(this.t * 1.9 + c.id) > .2 ? 1 : 0) + Math.sin(this.t * .37 + c.id * 2.1) * .22, -1, 1); ride(fig, a, c.kind, { size: s, turn: l.crank, steer: c.steer, rest: smooth(0, 1, l.rest), gaze });
    const m = this.m; for (let r = 0; r < 3; r++) { for (let q = 0; q < 3; q++) m[r * 4 + q] = E[q * 4 + r] * s; m[r * 4 + 3] = E[12 + r]; }
    if (c.fallen) {
      if (l.fell < 0) l.fell = this.t; const t = Math.max(0, this.t - l.fell), g = smooth(0, .5, t), side = Math.sign(c.fallen), ax = p.fz * side * .8 + p.fx * .6, az = -p.fx * side * .8 + p.fz * .6, r = .55 * g; const q = Float64Array.from(m); sprawl(fig, b, c.id); mix(a, b, g); joints(fig, a); topple(t, 0, p.x + p.fz * side * r, S.height(p.x + p.fz * side * r, p.z - p.fx * side * r), p.z - p.fx * side * r, p.fx, p.fz, ax, az, l.H, l.size, m); if (t < .5) for (let i = 0; i < 12; i++) m[i] = q[i] * (1 - g) + m[i] * g;
    } else l.fell = -1;
    if (!c.fallen) this.shade.put(p.x, p.z, p.fx, p.fz, .36, c.L * 1.05, .5, S); this.people.put(l.who, a, m, level, l.dress); if (l.hat) { const h = l.fig.height / 1.8; socket(fig, a, m, J.head, 0, 0, 0, this.M.elements); if (h < .99) this.M.scale(this.S.set(h, h, h)); this.gear.put(l.hat, level ? 1 : 0, this.M, l.lid); } if (l.carry) this.#carried(l, a, level, false);
  }
}
const PHONE = [-.045, -.085, .03];

// Puts everything the map lists into the scenery tiles, and builds the parts that move.
import * as THREE from 'three';
import { Face, blend } from './kit.js';
import { bay, carport, fence, gate, side } from './lots.js';
import { hedge, shrub, tree } from './plants.js';
import { SignalLamps, Wires, busStop, guardPipe, hangWires, lamp, mirror, pole, sign, signalPost, thing, vending, walkPost } from './street.js';
import { CrossingGear, Trains, canopyRoof, crossingPosts, deck, footbridge, hangLine, mast, platform, railFence, stationHouse, trackPanel, trackPanels } from './rail.js';
import { PAINTS } from './cars.js';
import { ringArea, seeded } from '../../sim/town/map.js';
import { SHAPES } from '../../sim/town/vehicles.js';

const middle = (line, q = {}) => { line.at(line.length / 2, q); return { x: q.x, z: q.z }; };
const centre = (r) => { let x = 0, z = 0; const n = r.length / 2; for (let i = 0; i < r.length; i += 2) { x += r[i] / n; z += r[i + 1] / n; } return { x, z }; };
const outward = (r) => ringArea(r) < 0 ? r : (() => { const out = []; for (let i = r.length - 2; i >= 0; i -= 2) out.push(r[i], r[i + 1]); return out; })();

// Long runs are cut so that each piece belongs to the tile it stands in.
function cut(line, most, Line) { const n = Math.ceil(line.length / most); if (n < 2) return [line]; const out = []; for (let i = 0; i < n; i++) { const a = line.length * i / n, b = line.length * (i + 1) / n, p = [], q = {}; line.at(a, q); p.push(q.x, q.z); for (let k = 0; k < line.n; k++) if (line.s[k] > a + .02 && line.s[k] < b - .02) p.push(line.p[2 * k], line.p[2 * k + 1]); line.at(b, q); p.push(q.x, q.z); out.push(new Line(p)); } return out; }

// Distant buildings beyond the drivable square: plain masses with window bands.
const FAR = [0xd8d3c8, 0xcfc9ba, 0xe2ded5, 0xbfb8aa, 0xc9c3b8, 0xb6ad9f], ROOF = [0x5d6064, 0x6d5a4d, 0x4c5259, 0x77716a, 0x8a5a44];
function distant(kit, V, b) {
  const r = b.ring, n = r.length, c = b, y = V.terrain(c.x, c.z).y, rnd = seeded(Math.round(c.x * 7 + c.z * 13) + 99), wall = FAR[Math.floor(rnd() * FAR.length)], tall = b.h > 9.5; kit.ground = y;
  for (let i = 0; i < n; i += 2) { const j = (i + 2) % n, f = new Face(kit, [r[i], r[i + 1]], [r[j], r[j + 1]], y); if (f.w < .1) continue; kit.use('smooth', wall, 1, 0); f.rect(0, f.w, -2, b.h, 0); if (f.w > 4) { kit.use('smooth', blend(wall, 0x2c343c, .72), .2, 0); for (let v = 1; v + 1.6 < b.h; v += 2.9) f.rect(f.w * .1, f.w * .9, v, v + 1.2, .03); } }
  const colour = ROOF[Math.floor(rnd() * ROOF.length)]; kit.use('smooth', tall ? 0xa9a69e : colour, .8, 0); if (tall) kit.flat(r, y + b.h); else { const top = [c.x, y + b.h + 1.5, c.z]; for (let i = 0; i < n; i += 2) { const j = (i + 2) % n; kit.tri([r[i], y + b.h, r[i + 1]], [r[j], y + b.h, r[j + 1]], top); } }
}

// A car too far away for the instanced models.
const paintOf = (c) => { const list = PAINTS[c.kind]; return list[Math.floor(c.tint * list.length)]; };
function blob(kit, V, c) { const s = SHAPES[c.kind], y = V.terrain(c.x, c.z).y + .1, colour = paintOf(c), fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), cab = s.bed ? .28 : -.06; kit.ground = y; kit.use('smooth', colour, .3, 0, 6); kit.box(c.x, y + .2, c.z, s.W - .04, s.H * .52 - .2, s.L - .1, c.yaw); kit.use('smooth', 0x15181b, .1, 0, 6); kit.box(c.x + fx * s.L * cab, y + s.H * .52, c.z + fz * s.L * cab, s.W * .84, s.H * .38, s.L * (s.bed ? .3 : .6), c.yaw); kit.use('smooth', colour, .3, 0, 6); kit.box(c.x + fx * s.L * cab, y + s.H * .9, c.z + fz * s.L * cab, s.W * .82, s.H * .08, s.L * (s.bed ? .28 : .52), c.yaw); }
// Parked cars near the driver, as instances: full shapes within reach, lighter ones beyond.
export class Parked {
  constructor(cars, V, scenery, fine) { this.fine = fine; const m = new THREE.Matrix4(), up = new THREE.Vector3(), f = new THREE.Vector3(), l = new THREE.Vector3(), g = {}; this.cars = cars.map((c) => { V.terrain(c.x, c.z, g); const y = g.y + .1; up.set(-g.gx, 1, -g.gz).normalize(); f.set(Math.sin(c.yaw), 0, Math.cos(c.yaw)); l.crossVectors(up, f).normalize(); f.crossVectors(l, up); m.makeBasis(l, up, f); m.setPosition(c.x, y, c.z); return { c, tile: scenery.tile(c.x, c.z), matrix: m.clone(), colour: new THREE.Color(paintOf(c)) }; }); }
  draw(fleet, camera, back = 14) { const e = camera.matrixWorld.elements, x = e[12], z = e[14], fx = -e[8], fz = -e[10], near = this.fine * this.fine; for (const p of this.cars) { if (p.c.gone || !p.tile.near) continue; const dx = p.c.x - x, dz = p.c.z - z, d = dx * dx + dz * dz; if (dx * fx + dz * fz < -back) continue; fleet.put(p.c.kind, d < near ? 0 : 1, p.matrix, p.colour); } }
}

const BIKES = [0x8d9ba6, 0x7b2a2a, 0x3b5a49, 0xc7c9c6, 0x24282c, 0x34507f, 0xb79b66, 0xd9d3c4].map((c) => new THREE.Color(c));
// Rows of parked bicycles by the station and the shops.
function cycleRacks(T, S) {
  const out = []; for (const t of T.things) if (t.kind === 'cycles') { const rnd = seeded(Math.round(t.x * 5 + t.z * 3) + 500); let yaw = 0; for (let i = 0, best = -1; i < 12; i++) { const a = i / 12 * Math.PI, d = S.ray(t.x, t.z, Math.sin(a), Math.cos(a), 12) + S.ray(t.x, t.z, -Math.sin(a), -Math.cos(a), 12); if (d > best) { best = d; yaw = a; } }
    const ax = Math.sin(yaw), az = Math.cos(yaw); for (let i = -7; i <= 7; i++) { if (rnd() < .22) continue; const x = t.x + ax * i * .58, z = t.z + az * i * .58; if (S.at(x, z) === 1 || S.wallAt(x, z)) continue; out.push({ x, z, yaw: yaw + Math.PI / 2 + (rnd() - .5) * .16, colour: BIKES[Math.floor(rnd() * 8)], steer: (rnd() - .5) * .3, lean: .05 }); } }
  // One or two beside many front doors.
  T.plots.forEach((p, i) => { if (!p.gate) return; const b = T.buildings[p.building], rnd = seeded(i * 71 + 3); if (!b || rnd() > .34) return; const c = centre(b.p), dx = c.x - p.gate.x, dz = c.z - p.gate.z, l = Math.hypot(dx, dz) || 1, yaw = Math.atan2(dx, dz) + (rnd() < .5 ? .35 : -.35), s = rnd() < .5 ? 1 : -1; for (let k = 0; k < 1 + (rnd() < .4); k++) { const x = p.gate.x + dx / l * 1.5 + dz / l * s * (1.5 + k * .6), z = p.gate.z + dz / l * 1.5 - dx / l * s * (1.5 + k * .6), at = S.at(x, z); if (at === 1 || at === 2 || S.wallAt(x, z) || S.postsNear(x, z, 1).some((q) => Math.hypot(q.x - x, q.z - z) < .7) || T.cars.some((q) => Math.hypot(q.x - x, q.z - z) < 2.6) || T.shrubs.some((q) => Math.hypot(q.x - x, q.z - z) < .8 + q.r) || [-.95, -.5, .5, .95].some((d) => S.wallAt(x + Math.sin(yaw) * d, z + Math.cos(yaw) * d))) continue; out.push({ x, z, yaw, colour: BIKES[Math.floor(rnd() * 8)], steer: .1 + rnd() * .5, lean: .11 }); } });
  return out;
}
// Drawn like the ones that are ridden, as far as one can tell them apart.
export class Racks {
  constructor(T, S, V) { const m = new THREE.Matrix4(), r = new THREE.Matrix4(); this.list = cycleRacks(T, S).map((b) => { m.makeRotationY(b.yaw).multiply(r.makeRotationZ(-b.lean)).setPosition(b.x, V.terrain(b.x, b.z).y + Math.max(.02, V.lift(b.x, b.z)), b.z); return { ...b, matrix: m.clone() }; }); }
  draw(gear, camera, back = 14, reach = 80) { const e = camera.matrixWorld.elements, x = e[12], z = e[14], fx = -e[8], fz = -e[10], far = reach * reach; for (const b of this.list) { const dx = b.x - x, dz = b.z - z, d = dx * dx + dz * dz; if (d > far || dx * fx + dz * fz < -back) continue; gear.put('cycle', d < 130 ? 0 : 1, b.matrix, b.colour, 0, 0, 0, b.x, b.steer, b.z); } }
}

export function furnish({ T, S, V, X, scenery, sheet, Line }) {
  const lines = (list, most) => list.flatMap((f) => cut(f.line, most, Line).map((line) => ({ ...f, line, ...middle(line) }))), ringed = (list) => list.map((p) => ({ ring: outward(p), ...centre(p) }));
  scenery.add((k, f, near) => fence(k, V, f, near), lines(T.fences, 24)); scenery.add((k, f, near) => near && side(k, V, f, near), lines(T.sides, 30)); scenery.add((k, g, near) => near && gate(k, V, g, near), X.gates); scenery.add((k, p, near) => carport(k, V, p, near), T.ports); scenery.add((k, b, near) => bay(k, V, b, near), T.bays);
  scenery.add((k, t, near) => tree(k, V, t, near, 'garden'), T.trees); scenery.add((k, t, near) => tree(k, V, t, near, 'street'), T.avenue); scenery.add((k, t, near) => tree(k, V, t, near, 'wood'), T.wood); scenery.add((k, t, near) => (near || t.r > .5) && shrub(k, V, t, near), T.shrubs); scenery.add((k, h, near) => hedge(k, V, h.line, .9, near, h.seed, .5), lines(T.hedges.map((line, seed) => ({ line, seed })), 20));
  scenery.add((k, p, near) => pole(k, V, p, near, sheet), T.poles); scenery.add((k, p, near) => lamp(k, V, p, near), T.lamps); scenery.add((k, s, near) => sign(k, V, s, near, sheet), T.signs); scenery.add((k, s, near) => busStop(k, V, s, near, sheet), T.busStops); scenery.add((k, g, near) => guardPipe(k, V, g, near), lines(T.guard.map((line) => ({ line })), 24)); scenery.add((k, m, near) => mirror(k, V, m, near), X.mirrors); scenery.add((k, m, near) => vending(k, V, m, near, sheet), X.vending); scenery.add((k, t, near) => thing(k, V, t, near, sheet), X.things);
  scenery.add((k, h, near) => signalPost(k, V, h, near, sheet), T.heads); scenery.add((k, w, near) => walkPost(k, V, w, near), T.walkers);
  scenery.add((k, c, near) => near || c.gone || blob(k, V, c), X.parked);
  // Railway.
  V.town = T; scenery.add((k, p, near) => trackPanel(k, V, p, near, T.crossings), trackPanels(T)); scenery.add((k, c, near) => deck(k, V, c, near), T.crossings); scenery.add((k, g, near) => crossingPosts(k, V, g, near, sheet), X.gear.map((g) => ({ ...g, x: g.c.x, z: g.c.z }))); scenery.add((k, m, near) => mast(k, V, m, near), X.masts); scenery.add((k, f, near) => railFence(k, V, f.line, near), lines(T.railFence.map((line) => ({ line })), 24));
  scenery.add((k, p, near) => platform(k, V, p.ring, near), ringed(T.platforms)); const over = T.buildings.filter((b) => b.bridge), roofs = over.filter((b) => b.h < 8); scenery.add((k, b, near) => canopyRoof(k, V, { p: b.ring }, near, sheet), ringed(roofs.map((b) => b.p))); const [ax, az, bx, bz] = T.station.passage; scenery.add((k, st, near) => stationHouse(k, V, st, near, sheet), [{ ...T.station, x: (ax + bx) / 2, z: (az + bz) / 2 }]);
  const fb = T.footbridge; scenery.add((k, f, near) => footbridge(k, V, f, near), [{ ...fb, x: (fb.deck[0] + fb.deck[2]) / 2, z: (fb.deck[1] + fb.deck[3]) / 2 }]); scenery.add((k, b, near) => distant(k, V, b, near), T.far.map((b) => ({ ring: outward(b.p), h: b.h, ...centre(b.p) })));
}

// Wires, lamps, crossing bars and trains.
export function animate({ T, V, X, S, sheet, texture, mats, signals, railway }) {
  const group = new THREE.Group(), W = new Wires(); hangWires(T, V, W); hangLine(T, V, X.masts, W); group.add(W.quilt()); const lamps = new SignalLamps(T, V, signals, sheet, texture), gear = new CrossingGear(T, V, X.gear, railway, mats.kit, mats.solid), trains = new Trains(railway, S, mats.kit, mats.solid); group.add(lamps.group, gear.group, trains.group);
  return { group, gear, trains, update(t) { lamps.update(t); gear.update(t); trains.update(t, T.view); } };
}

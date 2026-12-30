// Draws the vehicles of the street between two steps of the clock, standing on the ground as it slopes.
import * as THREE from 'three';
import { PAINTS } from './cars.js';

const M = new THREE.Matrix4(), F = new THREE.Vector3(), L = new THREE.Vector3(), U = new THREE.Vector3(), Q = new THREE.Quaternion(), G = {}, BLINK = .7 * .52;
const paints = Object.fromEntries(Object.entries(PAINTS).map(([k, l]) => [k, l.map((c) => new THREE.Color(c))]));
export const paintOf = (kind, tint) => paints[kind][Math.min(paints[kind].length - 1, Math.floor(tint * paints[kind].length))];

// Frame of a body at (x, z) heading (fx, fz), its axles `af` ahead and `ar` behind the origin. `tip` lays it on its side.
export function stand(S, x, z, fx, fz, af, ar, out, tip = 0, half = 0) {
  const yf = S.height(x + fx * af, z + fz * af), yr = S.height(x + fx * ar, z + fz * ar), run = af - ar, s = (yf - yr) / run, g = S.terrain(x, z, G); F.set(fx, s, fz).normalize(); L.set(fz, g.gx * fz - g.gz * fx, -fx).normalize(); U.crossVectors(F, L).normalize(); L.crossVectors(U, F);
  let y = yr - s * ar; if (tip) { Q.setFromAxisAngle(F, -tip); L.applyQuaternion(Q); U.applyQuaternion(Q); y += Math.abs(Math.sin(tip)) * half; }
  out.makeBasis(L, U, F); out.setPosition(x, y, z); return out;
}

const PATROL = new THREE.Color(2, 2, 2);
function lightBar(scene) {
  const root = new THREE.Group();
  root.matrixAutoUpdate = false;
  scene.add(root);
  function box(x, y, z, width, height, depth, mat) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
    mesh.position.set(x, y, z); root.add(mesh); return mesh;
  }
  const dark = new THREE.MeshStandardMaterial({ color: 0x19191b });
  box(0, 1.49, -.18, 1.07, .07, .23, dark);
  box(0, 1.58, -.18, .39, .115, .22, dark);
  const lamps = [];
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 64;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.font = 'bold 49px sans-serif'; g.textAlign = 'center';
  g.fillText('警 視 庁',128,50);
  const decal = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true });
  for (const side of [-1, 1]) {
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(.85,.21), decal);
    tag.rotation.y = side * Math.PI / 2; tag.position.set(.853 * side,.57,.08); root.add(tag);
    const lens = new THREE.MeshStandardMaterial({ color:0x9e0010, emissive:0xff0801 });
    box(side*.37,1.58,-.18,.37,.13,.23,lens);
    box(side*.29,.54,2.17,.14,.075,.045,lens);
    lamps.push(lens);
  }
  return { root, lamps };
}

export class Movers {
  constructor(world, fleet, { fine = 30, low = false } = {}) { this.w = world; this.fleet = fleet; this.bars = []; this.fine = fine; this.low = low; this.at = new THREE.Vector3(); }
  // Where a vehicle or walker is at the moment of drawing.
  static mid(c, k, out) { let fx = c.ofx + (c.fx - c.ofx) * k, fz = c.ofz + (c.fz - c.ofz) * k; const l = Math.hypot(fx, fz) || 1; out.x = c.ox + (c.px - c.ox) * k; out.z = c.oz + (c.pz - c.oz) * k; out.fx = fx / l; out.fz = fz / l; return out; }
  // `back`: how far behind the camera vehicles are drawn too, for the mirrors.
  draw(camera, k, back = 16) {
    const e = camera.matrixWorld.elements, x = e[12], z = e[14], fx = -e[8], fz = -e[10], S = this.w.S, near = this.fine * this.fine, p = P;
    let used = 0;
    for (const c of this.w.traffic.list) {
      if (c.two) continue; Movers.mid(c, k, p); const dx = p.x - x, dz = p.z - z, d = dx * dx + dz * dz; if (dx * fx + dz * fz < -back || d > 90000) continue; stand(S, p.x, p.z, p.fx, p.fz, c.af, c.ar, M);
      if (c.patrol) {
        const bar = this.bars[used++] ||= lightBar(this.fleet.scene);
        bar.root.visible = true;
        bar.root.matrix.copy(M);
        bar.root.matrixWorldNeedsUpdate = true;
        const phase = Math.floor(this.w.time * 8) % 2;
        bar.lamps.forEach((l, i) => { l.emissiveIntensity = c.chasing ? (phase === i ? 6 : .5) : .04; });
      }
      const on = c.beat < BLINK, left = on && (c.hazard || c.side > 0) ? 1 : 0, right = on && (c.hazard || c.side < 0) ? 1 : 0; this.fleet.put(c.kind, d < near ? 0 : 1, M, c.patrol ? PATROL : paintOf(c.kind, c.tint), c.brake && c.state !== 'parked' && c.state !== 'wreck' ? 1 : 0, left, right, c.roll, c.steer);
    }
    for (; used < this.bars.length; used++) this.bars[used].root.visible = false;
  }
}
const P = {};

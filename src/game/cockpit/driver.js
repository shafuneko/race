import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const { clamp, smoothstep } = THREE.MathUtils;
const REST = .19, RADIUS = .172;
const FORWARD = new THREE.Vector3(0, 0, 1);

// Angles are measured upwards from 9 and 3 o'clock on the two half-rims.
// The supporting glove follows the rotating rim, sliding at the limit of
// reach. A single free hand can open, lift, travel and close at a time.
export class Grip {
  constructor() {
    this.hands = [1, -1].map(side => ({ side, angle: REST, open: 0 }));
    this.previous = 0;
    this.free = null;
  }
  step(dt, rotation, held = true) {
    const delta = rotation - this.previous;
    this.previous = rotation;
    if (!held) {
      this.free = null;
      for (const h of this.hands) {
        h.open += (.52 - h.open) * (1 - Math.exp(-dt * 19));
        h.angle += (-.10 - h.angle) * (1 - Math.exp(-dt * 8));
      }
      return;
    }
    const centred = Math.abs(rotation) < .09 && Math.abs(delta) < .02;
    for (const h of this.hands) {
      if (h === this.free) continue;
      h.open *= Math.exp(-dt * 34);
      h.angle = clamp(h.angle + h.side * delta, -1.04, 1.03);
      if (centred && Math.abs(h.angle - REST) < .085)
        h.angle += (REST - h.angle) * (1 - Math.exp(-dt * 15));
    }
    if (!this.free) {
      const h = this.hands.find(h => centred ? Math.abs(h.angle - REST) >= .085 :
        h.angle > .78 && h.side * delta > 0 || h.angle < -.78 && h.side * delta < 0);
      if (!h) return;
      this.free = h;
      this.from = h.angle;
      this.to = centred ? REST : h.angle > 0 ? -.57 : .62;
      this.elapsed = 0;
      this.duration = centred ? .23 : clamp(.88 * dt / Math.max(.001, Math.abs(delta)), .145, .30);
    }
    const h = this.free;
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    h.open = smoothstep(t, 0, .32) * (1 - smoothstep(t, .68, 1));
    h.angle = this.from + (this.to - this.from) * smoothstep(t, .13, .87);
    if (t === 1) this.free = null;
  }
}

// A sequence of elliptical cross sections along local Z. Each row is
// [depth, half width, half height, centre X, centre Y].
function loft(rows, n = 22) {
  const positions = [], index = [];
  rows.forEach(([z, rx, ry, x = 0, y = 0], i) => {
    for (let j = 0; j < n; j++) {
      const a = j * Math.PI * 2 / n;
      positions.push(x + rx * Math.cos(a), y + ry * Math.sin(a), z);
      if (i) {
        const b = i*n + j, c = i*n + (j+1)%n;
        index.push(b-n,c-n,b, b,c-n,c);
      }
    }
  });
  const last = (rows.length-1)*n;
  for (let j = 1; j < n-1; j++) index.push(0,j+1,j,last,last+j,last+j+1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// Curved leather panels and finger seams. The fingers share a knuckle pivot.
function tube(points, radius) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, 14, radius, 10);
  g.deleteAttribute('uv');
  return g;
}
function ball(x, y, z, a, b, c) {
  const g = new THREE.SphereGeometry(1, 14, 10).scale(a,b,c).translate(x,y,z);
  g.deleteAttribute('uv');
  return g;
}
function part(parent, material, ...parts) {
  const g = parts.length === 1 ? parts[0] : mergeGeometries(parts);
  if (parts.length > 1) for (const p of parts) p.dispose();
  const mesh = new THREE.Mesh(g, material);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function glove(parent, materials) {
  const { leather, pad, red, piping } = materials;
  // Local +X faces outwards, +Y points to the index finger.
  part(parent, leather, loft([
    [-.112,.031,.032,.020,-.017],[-.085,.029,.032,.019,-.013],
    [-.067,.026,.035,.019,-.011],[-.042,.027,.044,.021,-.006],
    [-.024,.023,.046,.028,-.003],[-.009,.018,.045,.034],
    [.003,.014,.043,.034],[.010,.009,.036,.031],
  ]));
  const fingers = new THREE.Group();
  fingers.position.set(.034,0,-.005);
  parent.add(fingers);
  const digits = [], pads = [], seams = [];
  for (let i=0; i<4; i++) {
    const y = .032 - .021*i, r = [.0105,.011,.010,.009][i];
    const end = [-.050,-.056,-.051,-.043][i];
    const arc = [[0,y,-.008],[-.002,y,.011],[-.011,y,.024],
      [-.028,y,.033],[end,y,.029]];
    digits.push(tube(arc,r), ball(end,y,.029,r,r,r));
    pads.push(ball(.009,y,-.007,.006,r*.9,.014));
    seams.push(tube([[.010,y-.006,.002],[.009,y,.006],[.009,y+.006,.002]],.00085));
  }
  part(fingers,leather,...digits);
  part(fingers,pad,...pads);
  part(fingers,piping,...seams);
  const thumb = new THREE.Group();
  thumb.position.set(.011,.020,-.047);
  parent.add(thumb);
  part(thumb,leather,
    tube([[.006,0,0],[-.016,.006,.009],[-.035,.016,.017],[-.043,.029,.027]],.014),
    ball(-.043,.029,.027,.014,.014,.014),
    ball(-.008,.005,.007,.023,.020,.018));
  part(thumb,pad,tube([[-.017,.009,-.004],[-.035,.018,.004],[-.046,.028,.014]],.004));
  part(parent,pad,loft([[-.113,.034,.036,.020,-.017],[-.11,.036,.037,.020,-.017],
    [-.081,.034,.036,.020,-.013],[-.077,.031,.033,.020,-.013]]),
    ball(.042,-.004,-.036,.011,.036,.026));
  part(parent,red,loft([[-.102,.036,.038,.020,-.016],[-.097,.036,.038,.020,-.016]]),
    tube([[.018,-.041,-.065],[.016,-.033,-.045],[.019,-.028,-.030],[.021,-.037,-.021]],.0026),
    tube([[.026,.021,-.073],[.028,.035,-.045],[.032,.041,-.016]],.002));
  part(parent,piping,tube([[.014,-.038,-.063],[.010,-.029,-.046],[.010,-.023,-.036]],.001));
  return { fingers, thumb };
}

function sleeve(material, upper) {
  const widths = upper ? [.058,.072,.069,.061,.059,.050] : [.047,.055,.051,.046,.040,.033];
  const rows = [];
  for (let i=0; i<=32; i++) {
    const t=i/32, j=Math.min(4,Math.floor(t*5));
    const crease = .003*Math.sin(t*38)*Math.sin(t*15);
    const r=THREE.MathUtils.lerp(widths[j], widths[j+1], t*5-j)+crease;
    rows.push([t*1.08-.04,r,r*.97,.002*Math.sin(t*24)]);
  }
  // Twin stitched panels run along the sleeves, with a ribbed inner cuff.
  const g = loft(rows, 64), colors = [];
  for (let i=0; i<rows.length; i++) for (let j=0; j<64; j++) {
    const seam = j % 32, cuff = !upper && i >= 27;
    const shade = cuff ? (i % 2 ? .39 : .58) : seam < 3 ? .62 : seam < 10 ? 1.28 : 1;
    if (!upper && (seam === 1 || i === 26)) colors.push(6.8,.38,.31);
    else colors.push(shade,shade,shade);
  }
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  const m = new THREE.Mesh(g,material);
  m.castShadow = m.receiveShadow = true;
  return m;
}
function span(mesh, a, b, scratch) {
  mesh.position.copy(a);
  mesh.scale.z = scratch.subVectors(b,a).length();
  mesh.quaternion.setFromUnitVectors(FORWARD,scratch.normalize());
}

export class DriverArms {
  constructor(scene, wheel) {
    this.grip = new Grip();
    this.wheel = wheel;
    const fabric = (color, roughness) => new THREE.MeshStandardMaterial({color,roughness});
    const materials = { leather:fabric(0x44454a,.56), pad:fabric(0x18191d,.83),
      red:fabric(0xc52521,.48), piping:fabric(0xb7b6b1,.52), suit:fabric(0x303239,.91) };
    materials.suit.vertexColors = true;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.arms = this.grip.hands.map(h => {
      const hand = new THREE.Group(), upper = sleeve(materials.suit,true), lower = sleeve(materials.suit,false);
      hand.scale.x = h.side;
      this.root.add(hand,upper,lower);
      return { hand, upper, lower, ...glove(hand,materials),
        shoulder:new THREE.Vector3(wheel.position.x+h.side*.197,1.005,-.19),
        elbow:new THREE.Vector3(), wrist:new THREE.Vector3(), centre:new THREE.Vector3() };
    });
    this.dir = new THREE.Vector3();
    this.pole = new THREE.Vector3();
    this.scratch = new THREE.Vector3();
  }
  update(dt, rotation, held) {
    this.grip.step(dt,rotation,held);
    for (let i=0; i<2; i++) {
      const { side, angle, open } = this.grip.hands[i];
      const { hand, fingers, thumb, centre, wrist, shoulder, elbow, upper, lower } = this.arms[i];
      const r = RADIUS + .034*open;
      centre.set(side*r*Math.cos(angle),r*Math.sin(angle),-.052*open)
        .applyQuaternion(this.wheel.quaternion).add(this.wheel.position);
      hand.position.copy(centre);
      hand.quaternion.copy(this.wheel.quaternion);
      hand.rotateZ(side*angle);
      fingers.rotation.y = open*1.08;
      thumb.rotation.x = open*.64;
      wrist.set(side*.020,-.016,-.101).applyQuaternion(hand.quaternion).add(centre);
      // Two-link elbow solve, with the elbow pointing down and slightly out.
      const d = this.dir.subVectors(wrist,shoulder).length();
      this.dir.normalize();
      this.pole.set(side*.38,-1,-.32);
      this.pole.addScaledVector(this.dir,-this.pole.dot(this.dir)).normalize();
      const along = (d*d + .32**2 - .283**2)/(2*d);
      elbow.copy(shoulder).addScaledVector(this.dir,along)
        .addScaledVector(this.pole,Math.sqrt(Math.max(.002,.32**2-along**2)));
      span(upper,shoulder,elbow,this.scratch);
      span(lower,elbow,wrist,this.scratch);
    }
  }
  dispose() {
    const materials = new Set();
    this.root.traverse(o => { if (o.isMesh) { o.geometry.dispose(); materials.add(o.material); } });
    for (const m of materials) m.dispose();
    this.root.removeFromParent();
  }
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Original illustrative SUGO pit block; the official map establishes the pit location,
// not exact portal dimensions, cladding, text or garage numbering.
function facadeAtlas() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 512 });
  const g = canvas.getContext('2d');
  g.fillStyle = '#353f42'; g.fillRect(0, 0, 1024, 512);
  const grad = g.createLinearGradient(0, 0, 0, 255);
  grad.addColorStop(0, '#242b2d'); grad.addColorStop(1, '#838a82');
  g.fillStyle = grad; g.fillRect(0, 0, 1024, 256);
  for (let y = 8; y < 248; y += 7) {
    g.fillStyle = '#20292a65'; g.fillRect(0, y, 1024, 1);
    g.fillStyle = '#e7ebdf40'; g.fillRect(0, y + 1, 1024, 1);
  }
  g.fillStyle = '#afb6ad'; g.fillRect(0, 246, 1024, 5);
  g.fillStyle = '#e2ab63'; g.fillRect(16, 269, 10, 98);
  g.fillStyle = '#f6f0e5'; g.font = 'bold 63px sans-serif'; g.fillText('SUGO', 53, 342);
  g.fillStyle = '#c6cbbe'; g.font = 'bold 31px sans-serif'; g.fillText('PIT GARAGES', 275, 341);
  for (let i = 0; i < 6; i++) {
    const x = (i + .5) * 1024 / 6;
    g.fillStyle = '#526064'; g.fillRect(x - 60, 397, 120, 95);
    g.font = 'bold 60px monospace'; g.textAlign = 'center'; g.fillStyle = '#f4ddb1';
    g.fillText(String.fromCharCode(65 + i), x, 466);
  }
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}
export function pitFacade(p) {
  const group = new THREE.Group(); group.name = 'SUGO pit facade sample';
  group.position.set(p.x, p.y, p.z); group.rotation.y = p.yaw;
  const [stone, trim, deep, glass, decals] = Array.from({length: 5}, () => []);
  const box = (list, x, y, z, w, h, d) => list.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  const panel = (x, y, z, w, h, l, t, r, b) => {
    const g = new THREE.PlaneGeometry(w, h).translate(x, y, z), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (l + uv.getX(i) * (r - l)) / 1024, 1 - (b + uv.getY(i) * (t - b)) / 512);
    decals.push(g);
  };
  box(stone, 0, 3.26, -.5, 34, 6.52, 15);
  box(stone, 0, 6.73, 0, 34, .54, 16);
  box(stone, 0, 3.45, 7.48, 34, .50, 1.04);
  box(trim, 0, 3.19, 7.8, 34, .18, .4);
  box(deep, 0, .065, 7.52, 34, .13, .96);
  for (let i = 0; i < 7; i++) {
    const x = (i - 3) * 5.43;
    box(stone, x, 1.62, 7.45, .38, 3.25, 1.10);
    box(stone, x, 5.14, 7.19, .31, 2.0, .36);
    box(deep, x, .24, 7.76, .55, .48, .48);
  }
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * 5.43;
    box(deep, x, 1.64, 7.08, 5.04, 3.12, .38);
    panel(x, 1.28, 7.281, 4.56, 2.42, 4, 6, 1020, 250);
    const a = (i + .5) * 1024 / 6 - 57;
    panel(x, 2.9, 7.29, .73, .45, a, 400, a + 114, 489);
    box(glass, x, 5.14, 7.16, 5.09, 2, .29);
    for (const u of [-1.28, 0, 1.28]) box(trim, x + u, 5.14, 7.335, .066, 2, .072);
    box(trim, x, 5.23, 7.34, 5.09, .062, .072);
    box(trim, x, 4.15, 7.33, 5.14, .08, .19);
  }
  panel(0, 6.72, 8.011, 11.2, .43, 0, 264, 1024, 374);
  const batch = (list, material, cast = false) => {
    const m = new THREE.Mesh(mergeGeometries(list), material); m.castShadow = cast; m.receiveShadow = true; group.add(m);
    list.forEach(g => g.dispose());
  };
  for (const [list, color, roughness, cast] of [[stone, 0xc1c3b9, .8, true], [trim, 0x586264, .52], [deep, 0x333a38, .86], [glass, 0x4d666b, .32]])
    batch(list, new THREE.MeshStandardMaterial({ color, roughness }), cast);
  batch(decals, new THREE.MeshStandardMaterial({ map: facadeAtlas(), roughness: .77 }));
  return group;
}

export function pitApron(p, groundAt, clear) {
  // From the concrete threshold to weathered aggregate, dirt and a vegetated rim.
  // Grade down to the existing DRAWN terrain; stay outside the barrier throughout.
  const c = Math.cos(p.yaw), sn = Math.sin(p.yaw), X = 68, Z = 16;
  const pos = [], rgb = [], ix = [], color = new THREE.Color();
  const pal = [[0, 0x858786], [.37, 0x757774], [.56, 0x9a8f79], [.71, 0x736a58], [.89, 0x767852], [1, 0x676f48]].map(([t, k]) => [t, new THREE.Color(k)]);
  for (let v = 0; v <= Z; v++) for (let u = 0; u <= X; u++) {
    const a = u / X, b = v / Z, x = (a - .5) * 33.6;
    const z = 7.87 + 3.66 * b + (Math.sin(a * 34) * .13 + Math.sin(a * 12) * .22) * b;
    const tx = p.x + c * x + sn * z, tz = p.z - sn * x + c * z;
    if (!clear(tx, tz)) return null;
    const ground = groundAt(tx, tz);
    const edge = THREE.MathUtils.smoothstep(Math.min(a, 1 - a), 0, .12);
    const mix = Math.min(1 - THREE.MathUtils.smoothstep(b, .02, .83), 1 - b * (1 - edge));
    const y = Math.max(ground + .014, THREE.MathUtils.lerp(ground + .025, p.y + .02, mix));
    pos.push(x, y - p.y, z);
    const phase = THREE.MathUtils.clamp(b + .055 * Math.sin(u * .60) * Math.sin(b * Math.PI), 0, 1);
    const j = Math.max(1, pal.findIndex(([t]) => t >= phase)), [t0, c0] = pal[j - 1], [t1, c1] = pal[j];
    const n = Math.sin(u * 143.13 + v * 91.7) * .085 + Math.cos(u * 1.5 + v * 2.2) * .048;
    color.copy(c0).lerp(c1, (phase - t0) / (t1 - t0)).multiplyScalar(1 + n);
    rgb.push(color.r, color.g, color.b);
    if (u < X && v < Z) { const i = v * (X + 1) + u, q = i + X + 1; ix.push(i, q, i + 1, q, q + 1, i + 1); }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3)); geo.setIndex(ix); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .94 }));
  m.name = 'SUGO dry apron sample'; m.position.set(p.x, p.y, p.z); m.rotation.y = p.yaw; m.receiveShadow = true;
  return m;
}

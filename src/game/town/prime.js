// Orders every shader while the town is still being laid out. The graphics driver compiles them in the background, so the first picture need not wait for them.
import * as THREE from 'three';
import { Kit } from './kit.js';
import { Piece } from './quilt.js';

const BACK = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };

// Stand-ins for scenery that is not there yet: one box in every material.
export function samples(mats) {
  const g = new THREE.Group(); for (const name of ['kit', 'wire', 'print', 'leaf']) { const k = new Kit(64); k.use('smooth', 0xffffff, 0, 0).box(0, -90, 0, .1, .1, .1); const geo = k.geometry(); if (name === 'print') for (const a of ['paint', 'rise']) geo.deleteAttribute(a); g.add(new Piece(geo, mats[name], { kit: mats.solid, leaf: mats.leafShadow }[name])); } return g;
}

// Everything in a scene, for each of the pictures it is drawn into, and its shadows.
export function prime(renderer, camera, scene, targets) {
  const before = renderer.getRenderTarget(), casters = [], loose = new Map(), dark = new THREE.Scene(), blank = new THREE.WebGLRenderTarget(1, 1); for (const t of targets) { renderer.setRenderTarget(t); renderer.compile(scene, camera); }
  // The shadow pass sets these on a material by itself just before it is used. The number of lights is part of a program even where none shines.
  const shadow = (o, m) => { const side = m.shadowSide ?? BACK[m.side], test = m.alphaToCoverage ? .5 : m.alphaTest, key = [side, test, m.alphaMap?.uuid, m.map?.uuid].join(); let d = o.customDepthMaterial || loose.get(key); if (!d) loose.set(key, d = new THREE.MeshDepthMaterial()); d.side = side; d.alphaMap = m.alphaMap; d.map = m.map; d.alphaTest = test; return d; };
  scene.traverse((o) => { if (o.isLight) { const l = new o.constructor(); l.castShadow = o.castShadow; dark.add(l); } if (!o.isMesh || !o.castShadow) return; const m = o.material; casters.push([o, m, Array.isArray(m) ? m.map((n) => shadow(o, n)) : shadow(o, m)]); });
  if (casters.length) { for (const [o, , d] of casters) o.material = d; try { renderer.setRenderTarget(targets.find(Boolean) || blank); renderer.compile({ traverse(f) { for (const [o] of casters) f(o); }, traverseVisible() {} }, camera, dark); } finally { for (const [o, m] of casters) o.material = m; } }
  renderer.setRenderTarget(before); blank.dispose();
}

// Full-screen passes.
export function primePasses(renderer, target, materials) { const g = new THREE.Group(), t = new THREE.PlaneGeometry(2, 2).deleteAttribute('normal'), before = renderer.getRenderTarget(); for (const m of materials) g.add(new THREE.Mesh(t, m)); renderer.setRenderTarget(target); renderer.compile(g, new THREE.OrthographicCamera()); renderer.setRenderTarget(before); t.dispose(); }

import * as THREE from 'three';
import masks from './car-glass.json';

function geometryView(source, ids) {
  // Share the original vertex streams; only the face indices differ.
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(source.attributes)) g.setAttribute(name, a);
  g.boundingBox = source.boundingBox;
  g.boundingSphere = source.boundingSphere;
  g.setIndex(new THREE.BufferAttribute(new source.index.array.constructor(ids), 1));
  g.userData.shared = true;
  return g;
}
const glassCache = new WeakMap();
const glassMaterial = new THREE.MeshPhysicalMaterial({
  color: 0x526b7c, roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.14,
  ior: 1.52, opacity: 0.40, transparent: true, depthWrite: false,
});
glassMaterial.userData.shared = true;

export function fitCarGlass(body, url) {
  const id = /^\.\/(car|gt86|mclaren|s15)\.json$/.exec(url)?.[1];
  const mask = id && masks[id];
  if (!mask || mask[0] !== body.geometry?.attributes.position.count || !body.geometry.index) return;
  let p = glassCache.get(body.geometry);
  if (!p) {
    const indices = body.geometry.index.array, selected = new Set();
    for (let i=0; i<mask[1].length; i+=3) selected.add(mask[1].slice(i,i+3).join(','));
    const shell=[], pane=[];
    for (let i=0; i<indices.length; i+=3) {
      const a=indices[i], b=indices[i+1], c=indices[i+2];
      (selected.has(a+','+b+','+c) ? pane : shell).push(a,b,c);
    }
    if (pane.length !== mask[1].length) return;
    p = { shell: geometryView(body.geometry, shell), pane: geometryView(body.geometry, pane) };
    glassCache.set(body.geometry, p);
  }
  body.geometry = p.shell;
  const material = glassMaterial.clone();
  material.userData.shared = false;
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float grazing = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
      float thickness = grazing * grazing;
      diffuseColor.a = .32 + .49 * thickness;
      outgoingLight *= mix(vec3(.88, .96, 1.), vec3(.67, .84, .91), thickness);
      #include <opaque_fragment>
    `);
  };
  const glass = new THREE.Mesh(p.pane, material);
  glass.receiveShadow = true;
  glass.name = 'transparent_glazing';
  body.add(glass);
}

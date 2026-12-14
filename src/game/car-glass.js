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
  opacity: 0.34, transparent: true, depthWrite: false,
});
glassMaterial.userData.shared = true;
// Laminated glass, not a dark sheet of paint: show the interior through the
// normal-incidence pane; retain a soft reflected edge at a grazing angle.
const gt86Glass = new THREE.MeshPhysicalMaterial({
  color: 0x9ba5a9, roughness: 0.16, metalness: 0, ior: 1.5,
  opacity: 0.18, transparent: true, depthWrite: false,
});
gt86Glass.onBeforeCompile = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
    float paneFacing = abs(dot(normalize(normal), normalize(vViewPosition)));
    float paneRim = pow(1.0 - clamp(paneFacing, 0.0, 1.0), 4.0);
    diffuseColor.a = mix(diffuseColor.a, 0.42, paneRim);
    #include <opaque_fragment>
  `);
};
gt86Glass.customProgramCacheKey = () => 'gt86-fresnel-pane-v1';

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
  // The drive session can bind its local reflection probe. Give this pane its own
  // instance so it cannot retain a disposed probe on a subsequent low-quality run.
  const material = id === 'gt86' ? gt86Glass.clone() : glassMaterial;
  if (id === 'gt86') {
    material.onBeforeCompile = gt86Glass.onBeforeCompile;
    material.customProgramCacheKey = gt86Glass.customProgramCacheKey;
  }
  const glass = new THREE.Mesh(p.pane, material);
  glass.receiveShadow = true;
  glass.name = 'transparent_glazing';
  body.add(glass);
}

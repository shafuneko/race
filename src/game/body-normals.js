import { BufferAttribute } from 'three';
// Filter only normals across shallow changes of curvature. Preserve panel
// creases, UVs, vertex positions and the triangle IDs used by glass masks.
const cache = new WeakMap();
export function smoothBody(geometry) {
  if (cache.has(geometry)) return cache.get(geometry);
  const { normal, position } = geometry.attributes;
  if (!geometry.index || !normal || !position) return geometry;
  const ids = geometry.index.array, count = position.count;
  const dst = normal.clone();
  let src = normal.array;
  const sum = new Float32Array(count * 3), weights = new Float32Array(count);
  // One-ring concavity estimates indirect-light loss in inset trim.
  const cavity = new Float32Array(count), samples = new Uint16Array(count);
  function edge(a,b) {
    const x = position.getX(b)-position.getX(a), y = position.getY(b)-position.getY(a), z = position.getZ(b)-position.getZ(a);
    const len = Math.sqrt(x*x+y*y+z*z);
    if (len < 1e-6) return;
    const rise = (x*src[a*3]+y*src[a*3+1]+z*src[a*3+2])/len;
    cavity[a] += Math.max(0, rise - 0.05);
    samples[a]++;
  }
  const seams = new Map();
  function pair(a, b, strength) {
    const i = 3*a, j = 3*b;
    const n = normal.array;
    const dot = n[i]*n[j] + n[i+1]*n[j+1] + n[i+2]*n[j+2];
    if (dot <= 0.88) return;
    const w = strength * Math.min(1, (dot - 0.88) / 0.09);
    weights[a] += w;
    weights[b] += w;
    for (let k = 0; k < 3; k++) {
      sum[i+k] += src[j+k]*w;
      sum[j+k] += src[i+k]*w;
    }
  }
  function filter(pass) {
    for (let i = 0; i < ids.length; i += 3) {
      if (!pass) for (let j = 0; j < 3; j++) {
        const a = ids[i+j], b = ids[i+(j+1)%3];
        edge(a,b); edge(b,a);
      }
      pair(ids[i], ids[i+1], 1);
      pair(ids[i+1], ids[i+2], 1);
      pair(ids[i+2], ids[i], 1);
    }
    for (let i = 0; i < count; i++) {
      const key = position.getX(i)+','+position.getY(i)+','+position.getZ(i);
      const twin = seams.get(key);
      if (twin === undefined) seams.set(key, i);
      else pair(i, twin, 12);
    }
    for (let i = 0; i < count; i++) {
      if (!pass) cavity[i] = 1 - Math.min(.5, 1.6*cavity[i]/Math.max(1,samples[i]));
      const k = i*3, self = Math.max(2, weights[i]*0.65);
      const x = src[k]*self+sum[k], y = src[k+1]*self+sum[k+1], z = src[k+2]*self+sum[k+2];
      const length = Math.hypot(x,y,z) || 1;
      dst.setXYZ(i,x/length,y/length,z/length);
    }
  }
  filter(0);
  src = dst.array.slice();
  sum.fill(0); weights.fill(0); seams.clear();
  filter(1);
  const result = new geometry.constructor();
  for (const [name, attr] of Object.entries(geometry.attributes)) result.setAttribute(name, attr);
  result.setIndex(geometry.index);
  result.boundingBox = geometry.boundingBox;
  result.boundingSphere = geometry.boundingSphere;
  result.setAttribute('normal', dst);
  result.setAttribute('bodyAO', new BufferAttribute(cavity, 1));
  result.userData = { ...geometry.userData, shared: true };
  cache.set(geometry, result);
  return result;
}

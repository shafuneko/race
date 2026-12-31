// Trackside things that never move, sewn together the way the town's streets are (town/quilt.js): one mesh per
// material and a single draw call each. Every picture - the view, the shadow map, a face of the reflection cube -
// leaves out the patches it cannot see and draws the rest nearest first.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Quilt, grain, patch, sewn } from './town/quilt.js';

const stock = THREE.Material.prototype.onBeforeCompile;

// Paint, plastic, cloth and bare metal: nothing sets these apart but numbers, and numbers can travel with the vertices.
const solid = (m) => m.type === 'MeshStandardMaterial' && m.onBeforeCompile === stock && !m.map && !m.normalMap && !m.alphaMap
  && !m.emissive.getHex() && !m.transparent && !m.polygonOffset && !m.userData.courseFinish;

// A texture is multiplied by the colour, so there it can travel as well. A shader of our own has to say so (userData.dye).
const dyed = (m) => m.type === 'MeshStandardMaterial' && (m.onBeforeCompile === stock || !!m.userData.dye);

// Parts whose materials share a key share a mesh.
function cloth(m) {
  if (solid(m)) return 'solid' + m.side;
  if (!dyed(m)) return m.uuid;
  return [m.customProgramCacheKey(), m.side, m.roughness, m.metalness, m.map?.uuid, m.normalMap?.uuid, m.alphaMap?.uuid,
    m.emissiveMap?.uuid, m.emissive.getHex(), m.transparent, m.opacity, m.polygonOffset, m.userData.courseFinish].join();
}

// three.js leaves the shader hooks out of a clone.
function twin(m) {
  const c = m.clone();
  c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey;
  return c;
}

function tailor(m) {
  if (solid(m)) {
    const c = new THREE.MeshStandardMaterial({ vertexColors: true, side: m.side });
    c.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute vec2 finish; varying vec2 vFinish;\n'
        + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFinish = finish;');
      sh.fragmentShader = 'varying vec2 vFinish;\n' + sh.fragmentShader
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.x;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;');
    };
    c.customProgramCacheKey = () => 'course-solid';
    return sewn(c);
  }
  const c = twin(m);
  if (dyed(m)) { c.color.set(0xffffff); c.vertexColors = true; }
  if (m.userData.rise) c.defines.RISE = '';
  return sewn(c);
}

// The vertices one material uses, and the triangles between them.
function cut(geometry, start, count) {
  const from = geometry.index?.array, end = Math.min(start + count, from ? from.length : geometry.attributes.position.count);
  const slot = new Map(), verts = [], index = [];
  for (let i = start; i < end; i++) {
    const v = from ? from[i] : i;
    let k = slot.get(v);
    if (k === undefined) { slot.set(v, k = verts.length); verts.push(v); }
    index.push(k);
  }
  return { verts, index };
}

const P = new THREE.Vector3(), N = new THREE.Vector3(), M3 = new THREE.Matrix3(), tint = new THREE.Color();

function sew(roll, depth) {
  let n = 0, m = 0;
  for (const { verts, index } of roll.pieces) { n += verts.length; m += index.length; }
  const first = roll.pieces[0].material, plain = solid(first), dye = dyed(first), mapped = !plain && !!(first.map || first.alphaMap || first.emissiveMap);
  const pos = new Float32Array(n * 3), nor = new Int16Array(n * 4), col = new Uint16Array(n * 4);
  const uv = mapped ? new Float32Array(n * 2) : null, fin = plain ? new Uint16Array(n * 2) : null, rise = first.userData.rise ? new Float32Array(n) : null;
  const idx = n > 65535 ? new Uint32Array(m) : new Uint16Array(m), patches = [];
  let v = 0, i = 0, v0 = 0, i0 = 0, prop = roll.pieces[0].prop;
  const close = () => { if (i > i0) patches.push(patch(pos, v0, v, i0, i - i0)); v0 = v; i0 = i; };
  for (const p of roll.pieces) {
    if (p.prop !== prop) { close(); prop = p.prop; }
    const { material: mat, matrix, geometry: { attributes: A } } = p, flip = matrix.determinant() < 0;
    M3.getNormalMatrix(matrix);
    for (let k = 0; k < p.index.length; k += 3) {
      idx[i++] = v + p.index[k];
      idx[i++] = v + p.index[k + (flip ? 2 : 1)];
      idx[i++] = v + p.index[k + (flip ? 1 : 2)];
    }
    for (const s of p.verts) {
      P.fromBufferAttribute(A.position, s);
      if (rise) rise[v] = P.y;
      P.applyMatrix4(matrix).toArray(pos, v * 3);
      N.fromBufferAttribute(A.normal, s).applyMatrix3(M3).normalize();
      nor[v * 4] = Math.round(N.x * 32767); nor[v * 4 + 1] = Math.round(N.y * 32767); nor[v * 4 + 2] = Math.round(N.z * 32767);
      if (dye) tint.copy(mat.color); else tint.set(0xffffff);
      if (mat.vertexColors && A.color) { tint.r *= A.color.getX(s); tint.g *= A.color.getY(s); tint.b *= A.color.getZ(s); }
      col[v * 4] = Math.round(tint.r * 65535); col[v * 4 + 1] = Math.round(tint.g * 65535); col[v * 4 + 2] = Math.round(tint.b * 65535); col[v * 4 + 3] = 65535;
      if (uv) { uv[v * 2] = A.uv.getX(s); uv[v * 2 + 1] = A.uv.getY(s); }
      if (fin) { fin[v * 2] = Math.round(mat.roughness * 65535); fin[v * 2 + 1] = Math.round(mat.metalness * 65535); }
      v++;
    }
  }
  close();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
  if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (fin) g.setAttribute('finish', new THREE.BufferAttribute(fin, 2, true));
  if (rise) g.setAttribute('rise', new THREE.BufferAttribute(rise, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return new Quilt(g, patches, roll.material, { depth: roll.cast ? depth : null, receive: roll.receive });
}

// Takes every plain mesh out of a group and returns the quilts that replace them, one patch per child of the group.
// Instanced meshes stay where they are.
export function stitch(group) {
  group.updateMatrixWorld(true);
  const rolls = new Map(), cloths = new Map(), loose = [];
  for (const prop of group.children) prop.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    loose.push(o);
    const many = Array.isArray(o.material), parts = many ? o.geometry.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
    for (const { start, count, materialIndex } of parts) {
      const material = many ? o.material[materialIndex] : o.material, kind = cloth(material), key = kind + '|' + o.castShadow + o.receiveShadow;
      if (!cloths.has(kind)) cloths.set(kind, tailor(material));
      if (!rolls.has(key)) rolls.set(key, { material: cloths.get(kind), cast: o.castShadow, receive: o.receiveShadow, pieces: [] });
      rolls.get(key).pieces.push({ prop, material, matrix: o.matrixWorld, geometry: o.geometry, ...cut(o.geometry, start, count) });
    }
  });
  const depth = sewn(new THREE.MeshDepthMaterial()), quilts = [...rolls.values()].map((roll) => sew(roll, depth));
  for (const o of loose) o.removeFromParent();
  for (const prop of group.children.slice()) if (!prop.isMesh && !prop.children.length) prop.removeFromParent();
  return quilts;
}

// Ribbons along the road, { geometry, cols, steps }, in one mesh and cut into lengths of so many rows. steps lists lighter versions that keep only
// every so many columns and rows: [columns, rows, err], err being the least to put in for colour and shading; the shape's own error is measured.
// Returns the geometry and the patches of each ribbon, so that materials can share it.
export function bands(ribbons, rows = 48) {
  const geometry = ribbons.length > 1 ? mergeGeometries(ribbons.map((r) => r.geometry)) : ribbons[0].geometry;
  const from = geometry.index.array, pos = geometry.attributes.position.array, spare = [];
  let i = 0;
  const lists = ribbons.map(({ geometry: g, cols, steps = [] }) => {
    const list = [], end = i + g.index.count, row = cols * 6, w = cols + 1;
    while (i < end) {
      const start = i, v = from[i], flip = from[i + 1] === v + 1;
      let n = 1;
      // The numbering jumps where one stretch of the ribbon ends and the next begins.
      for (i += row; n < rows && i < end && from[i] === v + n * w; i += row) n++;
      let p = patch(pos, v, v + (n + 1) * w, start, i - start);
      list.push(p);
      for (const [dc, dr, least] of steps) {
        const a = from.length + spare.length;
        let err = least;
        for (let r = 0; r < n; r += dr) for (let c = 0; c < cols; c += dc) {
          const h = Math.min(dr, n - r), l = Math.min(dc, cols - c), k = v + r * w + c, m = k + h * w;
          if (flip) spare.push(k, k + l, m, k + l, m + l, m); else spare.push(k, m, k + l, k + l, m, m + l);
          // How far the vertices left out lie from the face that replaces them.
          for (let y = 0; y <= h; y++) for (let x = 0; x <= l; x++) {
            const s = x / l, t = y / h, o = (k + y * w + x) * 3;
            let d = 0;
            for (let q = 0; q < 3; q++) d += (pos[o + q] - (pos[k * 3 + q] * (1 - s) + pos[(k + l) * 3 + q] * s) * (1 - t) - (pos[m * 3 + q] * (1 - s) + pos[(m + l) * 3 + q] * s) * t) ** 2;
            if (d > err * err) err = Math.sqrt(d);
          }
        }
        p = p.light = { start: a, count: from.length + spare.length - a, err };
      }
    }
    return list;
  });
  if (spare.length) {
    const index = new from.constructor(from.length + spare.length);
    index.set(from); index.set(spare, from.length);
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
  }
  return { geometry, lists };
}

// A grid of ground in squares of so many cells. steps lists lighter versions with only every so many vertices, [step, err], err being the least to put
// in for the colours. The rim of a square always keeps every vertex, so that it meets its neighbours whatever they are drawn with.
export function tiles(geometry, { cells = 16, steps = [[2, 2.3], [4, 4.6]] } = {}) {
  const { widthSegments: nx, heightSegments: nz } = geometry.parameters, pos = geometry.attributes.position.array, w = nx + 1;
  const index = [], patches = [];
  // One face of s cells a side, its sides split wherever they lie on the rim: a fan from a corner that touches none of those.
  const face = (x, z, s, x0, z0, x1, z1) => {
    const L = x === x0 ? 1 : s, B = z + s === z1 ? 1 : s, R = x + s === x1 ? 1 : s, T = z === z0 ? 1 : s, ring = [], corner = [];
    corner.push(0); for (let k = 0; k < s; k += L) ring.push((z + k) * w + x);
    corner.push(ring.length); for (let k = 0; k < s; k += B) ring.push((z + s) * w + x + k);
    corner.push(ring.length); for (let k = 0; k < s; k += R) ring.push((z + s - k) * w + x + s);
    corner.push(ring.length); for (let k = 0; k < s; k += T) ring.push(z * w + x + s - k);
    const n = ring.length, from = corner[L === s && B === s ? 1 : B === s && R === s ? 2 : R === s && T === s ? 3 : 0];
    for (let k = 1; k < n - 1; k++) index.push(ring[from], ring[(from + k) % n], ring[(from + k + 1) % n]);
  };
  for (let z0 = 0; z0 < nz; z0 += cells) for (let x0 = 0; x0 < nx; x0 += cells) {
    const x1 = Math.min(x0 + cells, nx), z1 = Math.min(z0 + cells, nz), boxes = [];
    for (let z = z0; z <= z1; z++) boxes.push(patch(pos, z * w + x0, z * w + x1 + 1).box);
    let start = index.length;
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) { const a = z * w + x, b = a + w; index.push(a, b, a + 1, b, b + 1, a + 1); }
    let p = { box: [0, 1, 2, 3, 4, 5].map((k) => Math[k < 3 ? 'min' : 'max'](...boxes.map((b) => b[k]))), start, count: index.length - start, shown: true };
    patches.push(p);
    for (const [s, least] of steps) {
      if ((x1 - x0) % s || (z1 - z0) % s || x1 - x0 < 2 * s || z1 - z0 < 2 * s) break;
      let err = least;
      start = index.length;
      for (let z = z0; z < z1; z += s) for (let x = x0; x < x1; x += s) {
        face(x, z, s, x0, z0, x1, z1);
        const h = (i, k) => pos[((z + k) * w + x + i) * 3 + 1], a = h(0, 0), b = h(0, s), c = h(s, s), d = h(s, 0);
        for (let k = 0; k <= s; k++) for (let i = 0; i <= s; i++) {
          if (!(x + i - x0) || !(z + k - z0) || x + i === x1 || z + k === z1) continue;
          const u = i / s, v = k / s, y = u + v <= 1 ? a + (d - a) * u + (b - a) * v : c + (b - c) * (1 - u) + (d - c) * (1 - v);
          err = Math.max(err, Math.abs(h(i, k) - y));
        }
      }
      p = p.light = { start, count: index.length - start, err };
    }
  }
  geometry.setIndex(pos.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(index), 1) : new THREE.BufferAttribute(new Uint16Array(index), 1));
  return patches;
}

// ---------- copies ----------
// Woods, posts, tufts: thousands of copies of a few small shapes. An instanced mesh takes a call for every tile of them. Here the index numbers
// every vertex of every copy and the shader looks up the rest, so that one quilt holds them all; the material still sees ordinary instances.
const WIDE = 1024;

function sheet(texels) {
  const rows = Math.ceil(texels.length / 4 / WIDE), data = new Float32Array(rows * WIDE * 4);
  data.set(texels);
  const t = new THREE.DataTexture(data, WIDE, rows, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
}

function copied(m, shapes, copies, bits, tinted) {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    before.call(m, sh, r);
    sh.uniforms.copyShapes = { value: shapes }; sh.uniforms.copyRows = { value: copies };
    sh.vertexShader = `#undef USE_BATCHING
      #define USE_INSTANCING
      ${tinted ? '#define USE_INSTANCING_COLOR' : ''}
      #ifndef HAS_NORMAL
        #define HAS_NORMAL
      #endif
      uniform highp sampler2D copyShapes, copyRows;
      mat4 instanceMatrix; vec3 instanceColor, copyPosition, copyNormal; vec2 copyUv;
      #define position copyPosition
      #define normal copyNormal
      #define uv copyUv
      ` + sh.vertexShader.replace('void main() {', `void main() {
      {
        int k = (gl_VertexID >> ${bits}) * 4; ivec2 at = ivec2(k % ${WIDE}, k / ${WIDE});
        vec4 a = texelFetch(copyRows, at, 0), b = texelFetch(copyRows, at + ivec2(1, 0), 0), c = texelFetch(copyRows, at + ivec2(2, 0), 0), d = texelFetch(copyRows, at + ivec2(3, 0), 0);
        instanceMatrix = mat4(vec4(a.xyz, 0.), vec4(b.xyz, 0.), vec4(c.xyz, 0.), vec4(d.xyz, 1.)); instanceColor = vec3(a.w, b.w, c.w);
        k = (int(d.w) + (gl_VertexID & ${(1 << bits) - 1})) * 2; at = ivec2(k % ${WIDE}, k / ${WIDE});
        a = texelFetch(copyShapes, at, 0); b = texelFetch(copyShapes, at + ivec2(1, 0), 0);
        copyPosition = a.xyz; copyNormal = b.xyz; copyUv = vec2(a.w, b.w);
      }`);
    if (tinted) sh.fragmentShader = '#ifndef USE_COLOR\n#define USE_COLOR\n#endif\n' + sh.fragmentShader;
  };
  m.customProgramCacheKey = () => key + '|copied' + bits + tinted;
  return m;
}

// The place of a point on a curve that visits every square of the map once: neighbours on it are neighbours on the ground.
function hilbert(x, y) {
  let d = 0;
  for (let s = 32768; s; s >>= 1) {
    const a = x & s ? 1 : 0, b = y & s ? 1 : 0;
    d = d * 4 + (3 * a ^ b);
    if (!b) { if (a) { x = 65535 - x; y = 65535 - y; } const t = x; x = y; y = t; }
  }
  return d;
}

// One quilt in place of many instanced meshes of one material. A patch is a group of up to `most` copies within `reach` metres; sway is how far
// the wind can carry them out of it. light lists ever simpler shapes, { geometry, err }, each for wherever err metres are lost.
export function plant(meshes, { most = 48, reach = 90, sway = .5, light = [], order = 0, sort = true } = {}) {
  const first = meshes[0], shapes = new Map(), table = [], half = new THREE.Vector3(), mid = new THREE.Vector3();
  let bits = 0, n = 0, m = 0;
  for (const { geometry: g, count } of meshes) {
    if (!shapes.has(g)) {
      const s = { base: table.length / 8, parts: [] };
      let v = 0;
      for (const { index, attributes: { position: p, normal, uv } } of [g, ...light.map((l) => l.geometry)]) {
        s.parts.push(Array.from(index ? index.array : { length: p.count }, (k, i) => v + (index ? k : i)));
        for (let i = 0; i < p.count; i++, v++) table.push(p.getX(i), p.getY(i), p.getZ(i), uv ? uv.getX(i) : 0, normal ? normal.getX(i) : 0, normal ? normal.getY(i) : 0, normal ? normal.getZ(i) : 0, uv ? uv.getY(i) : 0);
      }
      g.computeBoundingBox(); g.boundingBox.getCenter(s.mid = new THREE.Vector3()); g.boundingBox.getSize(s.half = new THREE.Vector3()).multiplyScalar(.5);
      bits = Math.max(bits, 32 - Math.clz32(v - 1)); shapes.set(g, s);
    }
    n += count; m += count * shapes.get(g).parts.reduce((a, p) => a + p.length, 0);
  }
  // Line the copies up along the curve.
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const { count, instanceMatrix: { array: a } } of meshes) for (let i = 0; i < count; i++) { const x = a[i * 16 + 12], z = a[i * 16 + 14]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  const scale = 65535 / Math.max(1, x1 - x0, z1 - z0), line = new Float64Array(n), whose = new Uint16Array(n), which = new Uint32Array(n);
  let c = 0;
  meshes.forEach((mesh, w) => { const a = mesh.instanceMatrix.array; for (let i = 0; i < mesh.count; i++, c++) { whose[c] = w; which[c] = i; line[c] = hilbert((a[i * 16 + 12] - x0) * scale | 0, (a[i * 16 + 14] - z0) * scale | 0) * 1048576 + c; } });
  line.sort();
  const rows = new Float32Array(n * 16), index = new Uint32Array(m), patches = [], tinted = !!first.instanceColor;
  let k = 0, from = 0, box = null;
  const close = (to) => {
    const start = k, write = (part) => { for (let j = from; j < to; j++) { const s = shapes.get(meshes[whose[line[j] % 1048576]].geometry); for (const v of s.parts[part]) index[k++] = j << bits | v; } };
    write(0); let p = { box: box.map((v, i) => i < 3 ? v - sway : v + sway), start, count: k - start, shown: true };
    patches.push(p);
    light.forEach(({ err }, i) => { const at = k; write(i + 1); p = p.light = { start: at, count: k - at, err }; });
    from = to; box = null;
  };
  for (let j = 0; j < n; j++) {
    const id = line[j] % 1048576, mesh = meshes[whose[id]], s = shapes.get(mesh.geometry), a = mesh.instanceMatrix.array, i = which[id] * 16, t = tinted ? mesh.instanceColor.array : null, r = j * 16;
    for (let q = 0; q < 4; q++) { rows[r + q * 4] = a[i + q * 4]; rows[r + q * 4 + 1] = a[i + q * 4 + 1]; rows[r + q * 4 + 2] = a[i + q * 4 + 2]; rows[r + q * 4 + 3] = q === 3 ? s.base : t ? t[which[id] * 3 + q] : 1; }
    const around = [0, 0, 0, 0, 0, 0];
    for (let q = 0; q < 3; q++) { const o = a[i + 12 + q] + a[i + q] * s.mid.x + a[i + 4 + q] * s.mid.y + a[i + 8 + q] * s.mid.z, e = Math.abs(a[i + q]) * s.half.x + Math.abs(a[i + 4 + q]) * s.half.y + Math.abs(a[i + 8 + q]) * s.half.z; around[q] = o - e; around[q + 3] = o + e; }
    const grown = box && box.map((v, q) => q < 3 ? Math.min(v, around[q]) : Math.max(v, around[q]));
    if (box && (j - from >= most || grown[3] - grown[0] > reach || grown[5] - grown[2] > reach)) { close(j); box = around; } else box = grown || around;
  }
  close(n);
  const g = new THREE.BufferGeometry(), shape = sheet(table), copies = sheet(rows), wear = (mat) => copied(mat, shape, copies, bits, tinted);
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(4), 4, true)); // unread, but without one three.js would shade every facet flat
  g.setIndex(new THREE.BufferAttribute(index, 1));
  const q = new Quilt(g, patches, wear(twin(first.material)), { depth: first.castShadow ? wear(new THREE.MeshDepthMaterial()) : null, receive: first.receiveShadow, order, sort });
  q.layers.mask = first.layers.mask;
  return q;
}

// Gives the shape of an instanced mesh lighter versions, { geometry, err }, each for every picture in which err metres are lost.
export function thin(geometry, light) {
  const all = [geometry, ...light.map((l) => l.geometry)], g = mergeGeometries(all), eye = new THREE.Vector3(), ranges = [];
  let from = 0;
  for (const { index, attributes } of all) { const { count } = index || attributes.position; ranges.push([from, count]); from += count; }
  const pick = (mesh, renderer, camera) => {
    let lost = grain(renderer, camera), k = 0;
    if (!camera.isOrthographicCamera) lost *= Math.max(0, mesh.boundingSphere.distanceToPoint(eye.setFromMatrixPosition(camera.matrixWorld)));
    while (k < light.length && light[k].err < lost) k++;
    g.setDrawRange(...ranges[k]);
  };
  g.setDrawRange(...ranges[0]);
  return (mesh) => {
    mesh.geometry = g;
    mesh.onBeforeRender = function (renderer, scene, camera) { pick(this, renderer, camera); };
    mesh.onBeforeShadow = function (renderer, object, camera, shadow) { pick(this, renderer, shadow); };
    return mesh;
  };
}

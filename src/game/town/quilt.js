// Still scenery sewn together: one mesh per material, however many patches it has. Each picture taken of it - the street,
// a mirror, the shadow map - draws only the patches it can see, nearest first, with a single call.
import * as THREE from 'three';

const V = new THREE.Matrix4(), F = new THREE.Frustum(), near = (a, b) => a.d - b.d;

// The bounds of vertices a to b.
function bounds(pos, a, b) { let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity; for (let i = a * 3; i < b * 3; i += 3) { const x = pos[i], y = pos[i + 1], z = pos[i + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; } return [x0, y0, z0, x1, y1, z1]; }
export const patch = (pos, v0, v1, start, count) => ({ box: bounds(pos, v0, v1), start, count, shown: true, d: 0 });

// Makes a material fit for patches: three.js would fetch a matrix for every one of them, and they have none.
export function sewn(m) {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey(); m.onBeforeCompile = (sh, r) => { before.call(m, sh, r); sh.vertexShader = '#undef USE_BATCHING\n' + sh.vertexShader; }; m.customProgramCacheKey = () => key + '|sewn'; return m;
}

// One loose mesh in such a material.
export class Piece extends THREE.Mesh {
  constructor(geometry, material, depth = null) { super(geometry, material); this.isBatchedMesh = true; this.receiveShadow = true; this.castShadow = !!depth; if (depth) this.customDepthMaterial = depth; this._multiDrawInstances = this._matricesTexture = this._indirectTexture = this._colorsTexture = null; this._multiDrawStarts = new Int32Array(1); this._multiDrawCounts = new Int32Array([geometry.index.count]); this._multiDrawCount = 1; }
}

export class Quilt extends THREE.Mesh {
  constructor(geometry, patches, material, { order = 0, depth = null, receive = true, sort = true } = {}) {
    super(geometry, material); this.isBatchedMesh = true; this.frustumCulled = false; this.matrixAutoUpdate = false; this.renderOrder = order; this.receiveShadow = receive; this.castShadow = !!depth; if (depth) this.customDepthMaterial = depth; this.patches = patches; this.sort = sort; this.list = [];
    this._multiDrawInstances = this._matricesTexture = this._indirectTexture = this._colorsTexture = null; this._multiDrawStarts = new Int32Array(patches.length); this._multiDrawCounts = new Int32Array(patches.length); this._multiDrawCount = 0;
    const b = new THREE.Box3(); for (const { box } of patches) { b.min.min(new THREE.Vector3(box[0], box[1], box[2])); b.max.max(new THREE.Vector3(box[3], box[4], box[5])); } geometry.boundingBox = b; geometry.boundingSphere = b.getBoundingSphere(new THREE.Sphere()); this.size = geometry.index.array.BYTES_PER_ELEMENT;
    for (const a of [geometry.index, ...Object.values(geometry.attributes)]) a.onUpload(function () { this.array = null; });
  }
  // Pieces of one kind in a row: { data: { name: [array, size, normalized] }, index }.
  static of(pieces, material, how) {
    let n = 0, m = 0; for (const p of pieces) { p.n = p.data.position[0].length / 3; n += p.n; m += p.index.length; } if (!m) return null;
    const g = new THREE.BufferGeometry(), index = n > 65535 ? new Uint32Array(m) : new Uint16Array(m), all = {}, patches = []; for (const [name, [a, size, norm]] of Object.entries(pieces[0].data)) { const T = Array.isArray(a) ? Float32Array : a.constructor; all[name] = new T(n * size); g.setAttribute(name, new THREE.BufferAttribute(all[name], size, norm)); }
    let v = 0, i = 0; for (const p of pieces) { for (const [name, [a, size]] of Object.entries(p.data)) all[name].set(a, v * size); for (let k = 0; k < p.index.length; k++) index[i + k] = p.index[k] + v; if (p.index.length) patches.push(patch(all.position, v, v + p.n, i, p.index.length)); v += p.n; i += p.index.length; } g.setIndex(new THREE.BufferAttribute(index, 1)); return new Quilt(g, patches, material, how);
  }
  #see(camera) {
    const list = this.list, S = this._multiDrawStarts, C = this._multiDrawCounts, e = camera.matrixWorld.elements, x = e[12], y = e[13], z = e[14]; F.setFromProjectionMatrix(V.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth); let n = 0;
    next: for (const p of this.patches) { if (!p.shown) continue; const b = p.box; for (const { normal: q, constant } of F.planes) if ((q.x > 0 ? b[3] : b[0]) * q.x + (q.y > 0 ? b[4] : b[1]) * q.y + (q.z > 0 ? b[5] : b[2]) * q.z + constant < 0) continue next; const dx = Math.max(b[0] - x, 0, x - b[3]), dy = Math.max(b[1] - y, 0, y - b[4]), dz = Math.max(b[2] - z, 0, z - b[5]); p.d = dx * dx + dy * dy + dz * dz; list[n++] = p; }
    list.length = n; if (this.sort) list.sort(near); for (let i = 0; i < n; i++) { S[i] = list[i].start * this.size; C[i] = list[i].count; } this._multiDrawCount = n;
  }
  onBeforeRender(renderer, scene, camera) { this.#see(camera); }
  onBeforeShadow(renderer, object, camera, light) { this.#see(light); }
}

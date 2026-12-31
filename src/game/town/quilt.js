// Still scenery sewn together: one mesh per material, however many patches it has. Each picture taken of it - the street,
// a mirror, the shadow map - draws only the patches it can see, nearest first, with a single call.
import * as THREE from 'three';

const V = new THREE.Matrix4(), F = new THREE.Frustum(), view = new THREE.Vector4(), BUNCH = 16, LAST = 2 ** 36;
// The planes of a frustum, eight numbers each: the normal, the constant, and which corner of a box lies furthest along the normal.
const planes = new Float64Array(48);

// How many metres one pixel of the current picture covers: at a distance of one metre from an eye, everywhere in a light's.
export const grain = (renderer, camera) => Math.abs(2 / (camera.projectionMatrix.elements[5] * renderer.getCurrentViewport(view).w));

// The bounds of vertices a to b.
function bounds(pos, a, b) { let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity; for (let i = a * 3; i < b * 3; i += 3) { const x = pos[i], y = pos[i + 1], z = pos[i + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; } return [x0, y0, z0, x1, y1, z1]; }
// A patch may have a lighter version of itself, { start, count, err }, for pictures in which the difference between them, err metres, is lost.
export const patch = (pos, v0, v1, start, count) => ({ box: bounds(pos, v0, v1), start, count, shown: true });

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
    super(geometry, material); this.isBatchedMesh = true; this.frustumCulled = false; this.matrixAutoUpdate = false; this.renderOrder = order; this.receiveShadow = receive; this.castShadow = !!depth; if (depth) this.customDepthMaterial = depth; this.patches = patches; this.sort = sort;
    this._multiDrawInstances = this._matricesTexture = this._indirectTexture = this._colorsTexture = null; this._multiDrawStarts = new Int32Array(patches.length); this._multiDrawCounts = new Int32Array(patches.length); this._multiDrawCount = 0;
    const b = new THREE.Box3(); for (const { box } of patches) { b.min.min(new THREE.Vector3(box[0], box[1], box[2])); b.max.max(new THREE.Vector3(box[3], box[4], box[5])); } geometry.boundingBox = b; geometry.boundingSphere = b.getBoundingSphere(new THREE.Sphere()); this.size = geometry.index.array.BYTES_PER_ELEMENT;
    // The boxes in a row, those of BUNCH neighbours at a time behind them; the visible ones as numbers that sort by distance.
    const n = patches.length, boxes = this.boxes = new Float64Array((n + Math.ceil(n / BUNCH)) * 6); this.dist = new Float64Array(n); this.keys = new Float64Array(n);
    patches.forEach(({ box }, i) => { const o = i * 6, u = (n + Math.floor(i / BUNCH)) * 6; for (let k = 0; k < 6; k++) { boxes[o + k] = box[k]; boxes[u + k] = i % BUNCH ? Math[k < 3 ? 'min' : 'max'](boxes[u + k], box[k]) : box[k]; } });
    for (const a of [geometry.index, ...Object.values(geometry.attributes)]) a.onUpload(function () { this.array = null; });
  }
  // Pieces of one kind in a row: { data: { name: [array, size, normalized] }, index }.
  static of(pieces, material, how) {
    let n = 0, m = 0; for (const p of pieces) { p.n = p.data.position[0].length / 3; n += p.n; m += p.index.length; } if (!m) return null;
    const g = new THREE.BufferGeometry(), index = n > 65535 ? new Uint32Array(m) : new Uint16Array(m), all = {}, patches = []; for (const [name, [a, size, norm]] of Object.entries(pieces[0].data)) { const T = Array.isArray(a) ? Float32Array : a.constructor; all[name] = new T(n * size); g.setAttribute(name, new THREE.BufferAttribute(all[name], size, norm)); }
    let v = 0, i = 0; for (const p of pieces) { for (const [name, [a, size]] of Object.entries(p.data)) all[name].set(a, v * size); for (let k = 0; k < p.index.length; k++) index[i + k] = p.index[k] + v; if (p.index.length) patches.push(patch(all.position, v, v + p.n, i, p.index.length)); v += p.n; i += p.index.length; } g.setIndex(new THREE.BufferAttribute(index, 1)); return new Quilt(g, patches, material, how);
  }
  #see(renderer, camera) {
    const { patches, boxes: b, dist, keys, sort } = this, S = this._multiDrawStarts, C = this._multiDrawCounts, e = camera.matrixWorld.elements, x = e[12], y = e[13], z = e[14], n = patches.length; let m = 0, grit = 0;
    F.setFromProjectionMatrix(V.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth); F.planes.forEach(({ normal: q, constant }, k) => { planes.set([q.x, q.y, q.z, constant, q.x > 0 ? 3 : 0, q.y > 0 ? 4 : 1, q.z > 0 ? 5 : 2, 0], k * 8); });
    // 0: outside, 1: across the edge, 2: inside.
    const look = (o, whole) => { let seen = 2; for (let k = 0; k < 48; k += 8) { const p = planes[k], q = planes[k + 1], r = planes[k + 2], s = planes[k + 3], i = planes[k + 4], j = planes[k + 5], l = planes[k + 6]; if (b[o + i] * p + b[o + j] * q + b[o + l] * r + s < 0) return 0; if (whole && b[o + 3 - i] * p + b[o + 5 - j] * q + b[o + 7 - l] * r + s < 0) seen = 1; } return seen; };
    for (let i = 0, u = n * 6; i < n; i += BUNCH, u += 6) {
      const seen = look(u, true); if (!seen) continue;
      for (let j = i, end = Math.min(n, i + BUNCH); j < end; j++) {
        const o = j * 6; if (!patches[j].shown || seen < 2 && !look(o, false)) continue;
        const dx = Math.max(b[o] - x, 0, x - b[o + 3]), dy = Math.max(b[o + 1] - y, 0, y - b[o + 4]), dz = Math.max(b[o + 2] - z, 0, z - b[o + 5]), d = dist[j] = dx * dx + dy * dy + dz * dz, at = Math.min(LAST, Math.floor(d * 64));
        keys[m++] = (sort ? sort === 'far' ? LAST - at : at : 0) * n + j;
      }
    }
    if (sort) keys.subarray(0, m).sort();
    for (let i = 0; i < m; i++) { const j = keys[i] % n; let p = patches[j]; if (p.light) { grit ||= grain(renderer, camera); const lost = camera.isOrthographicCamera ? grit : grit * Math.sqrt(dist[j]); while (p.light && p.light.err < lost) p = p.light; } S[i] = p.start * this.size; C[i] = p.count; } this._multiDrawCount = m;
  }
  onBeforeRender(renderer, scene, camera) { this.#see(renderer, camera); }
  onBeforeShadow(renderer, object, camera, light) { this.#see(renderer, light); }
}

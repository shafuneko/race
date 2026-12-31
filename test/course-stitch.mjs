// The scenery of a course, sewn together: nothing may be lost, moved or recoloured by it, no picture may miss a patch it can see,
// and a lighter version may stand in only where the difference is smaller than a pixel.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { bands, plant, stitch, thin, tiles } from '../src/game/stitch.js';
import { Quilt, grain, patch } from '../src/game/town/quilt.js';

let seed = 7;
const R = (a = 1, b = 0) => { seed = seed * 16807 % 2147483647; return b + (a - b) * seed / 2147483647; };
const renderer = { getCurrentViewport: (v) => v.set(0, 0, 1600, 900) };
const close = (a, b, e, what) => assert.ok(Math.abs(a - b) <= e, `${what}: ${a} is not ${b}`);
const drawn = (q, camera) => { q.onBeforeRender(renderer, null, camera); return Array.from({ length: q._multiDrawCount }, (_, i) => [q._multiDrawStarts[i] / q.size, q._multiDrawCounts[i]]); };
function camera(k) {
  const c = k % 4 === 3 ? new THREE.OrthographicCamera(-R(200, 5), R(200, 5), R(200, 5), -R(200, 5), 1, 2000)
    : new THREE.PerspectiveCamera(k % 4 === 2 ? -90 : R(90, 30), 16 / 9, .1, R(4000, 200)); // a face of a reflection cube has a negative angle
  c.position.set(R(1000, -1000), R(40, 1), R(1000, -1000)); c.rotation.set(R(.5, -.5), R(6.28), 0);
  if (c.isOrthographicCamera) { c.position.y = 700; c.lookAt(R(400, -400), 0, R(400, -400)); }
  c.updateProjectionMatrix(); c.updateMatrixWorld(); return c;
}

// ---------- what a picture is made of ----------
{
  const M = new THREE.Matrix4(), F = new THREE.Frustum(), box = new THREE.Box3(), index = () => new THREE.BufferAttribute(new Uint32Array(3), 1);
  let seen = 0, lighter = 0;
  for (const sort of [true, 'far', false]) for (const n of [1, 16, 17, 900]) {
    const patches = Array.from({ length: n }, (_, i) => {
      const x = R(1200, -1200), y = R(20), z = R(1200, -1200), w = R(60, 2);
      return { box: [x, y, z, x + w, y + R(15), z + w], start: i * 9, count: 9, shown: R() > .1, light: { start: 9000 + i * 9, count: 6, err: .1, light: { start: 18000 + i * 9, count: 3, err: .5 } } };
    });
    const q = new Quilt(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)).setIndex(index()), patches, new THREE.MeshBasicMaterial(), { sort });
    for (let k = 0; k < 24; k++) {
      const c = camera(k), got = drawn(q, c), eye = c.position, away = (p) => box.setFromArray(p.box).distanceToPoint(eye);
      F.setFromProjectionMatrix(M.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
      const want = new Set(patches.filter((p) => p.shown && F.intersectsBox(box.setFromArray(p.box))));
      let last = null;
      for (const [start, count] of got) {
        const p = patches[start % 9000 / 9], level = Math.floor(start / 9000), d = away(p), lost = grain(renderer, c) * (c.isOrthographicCamera ? 1 : d);
        assert.ok(want.delete(p), 'a patch is drawn once, and only if it can be seen');
        assert.equal(count, [9, 6, 3][level]);
        assert.ok(!level || [0, .1, .5][level] < lost, 'a lighter version shows');
        assert.ok(level === 2 || [.1, .5][level] >= lost, 'a version finer than any pixel is drawn');
        if (sort && last !== null) assert.ok(sort === 'far' ? d * d <= last + .02 : d * d >= last - .02, 'out of order');
        last = d * d; seen++; lighter += !!level;
      }
      assert.equal(want.size, 0, 'a patch in view is missing');
    }
  }
  assert.ok(seen > 5000 && lighter > 1000);
}

// ---------- props of many materials ----------
{
  const group = new THREE.Group(), map = new THREE.Texture(), mats = [
    new THREE.MeshStandardMaterial({ color: 0x336699, roughness: .3, metalness: .8 }), new THREE.MeshStandardMaterial({ color: 0xcc2200, roughness: .9 }),
    new THREE.MeshStandardMaterial({ map, color: 0xffffff }), new THREE.MeshStandardMaterial({ map, color: 0x808080 }), new THREE.MeshBasicMaterial({ color: 0x111111 }),
  ];
  // Every triangle in the world with the colour it is given, however it is stored.
  const list = [], P = new THREE.Vector3(), round = (v) => Math.round(Math.fround(v) * 200) || 0;
  const triangle = (points, colour) => { const s = points.map((p) => p.map(round).join()), k = s.indexOf([...s].sort()[0]); return [...s.slice(k), ...s.slice(0, k)].join(' ') + ' ' + colour; };
  for (let i = 0; i < 40; i++) {
    const prop = new THREE.Group(), g = [new THREE.BoxGeometry(1, 2, 3), new THREE.CylinderGeometry(.4, .6, 2, 7), new THREE.PlaneGeometry(2, 1).toNonIndexed()][i % 3];
    prop.position.set(R(300, -300), R(5), R(300, -300)); prop.rotation.y = R(6); prop.scale.set(i % 5 ? 1 : -1, R(2, .5), 1);
    const m = new THREE.Mesh(g, i % 3 === 0 ? [0, 1, 2, 3, 4, 0].map((k) => mats[k]) : mats[i % 5]); m.position.y = 1; m.castShadow = i % 2 === 0; m.receiveShadow = true; prop.add(m); group.add(prop);
    group.updateMatrixWorld(true);
    const A = g.attributes.position, ix = g.index?.array || Array.from({ length: A.count }, (_, k) => k), flip = m.matrixWorld.determinant() < 0;
    for (const { start, count, materialIndex } of Array.isArray(m.material) ? g.groups : [{ start: 0, count: ix.length, materialIndex: -1 }]) for (let k = start; k < start + count; k += 3) {
      const mat = materialIndex < 0 ? m.material : m.material[materialIndex], t = [0, flip ? 2 : 1, flip ? 1 : 2].map((o) => P.fromBufferAttribute(A, ix[k + o]).applyMatrix4(m.matrixWorld).toArray());
      list.push(triangle(t, mat.isMeshBasicMaterial ? 'basic' : mat.color.getHexString()));
    }
  }
  const still = new THREE.InstancedMesh(new THREE.BoxGeometry(), mats[0], 2); group.add(still);
  const quilts = stitch(group), found = [], tint = new THREE.Color();
  assert.deepEqual(group.children, [still], 'only the instanced mesh stays');
  assert.ok(quilts.length <= 6, 'one mesh a material, twice where only some cast a shadow');
  for (const q of quilts) {
    const { position: p, color } = q.geometry.attributes, ix = q.geometry.index.array; let end = 0;
    for (const { box: b, start, count } of q.patches) {
      assert.equal(start, end, 'patches lie end to end'); end += count;
      for (let k = start; k < end; k += 3) {
        const t = [0, 1, 2].map((o) => P.fromBufferAttribute(p, ix[k + o]).toArray());
        for (const v of t) assert.ok(v.every((x, a) => x >= b[a] - 1e-4 && x <= b[a + 3] + 1e-4), 'a corner outside its box');
        found.push(triangle(t, q.material.isMeshBasicMaterial ? 'basic' : tint.fromBufferAttribute(color, ix[k]).getHexString()));
      }
    }
    assert.equal(end, ix.length);
  }
  assert.deepEqual(found.sort(), list.sort(), 'the same triangles, facing the same way, in the same colours');
}

// ---------- ribbons along the road ----------
{
  const N = 400, cols = 8, w = cols + 1, pos = [], index = [];
  for (let r = 0; r <= N; r++) for (let c = 0; c < w; c++) { const a = r * .006; pos.push(Math.cos(a) * (300 + c * 1.5) + Math.sin(r * .5) * .02, Math.sin(r * .03) * 4 + Math.sin(c * 2) * .01, Math.sin(a) * (300 + c * 1.5)); }
  for (let r = 0; r < N; r++) for (let c = 0; c < cols; c++) { const k = r * w + c; index.push(k, k + w, k + 1, k + 1, k + w, k + w + 1); }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setIndex(index), whole = Array.from(g.index.array);
  const { geometry, lists: [list] } = bands([{ geometry: g, cols, steps: [[2, 4, .02], [8, 16, .1]] }], 48), ix = geometry.index.array;
  assert.deepEqual(Array.from(ix.subarray(0, whole.length)), whole, 'the full version is the ribbon as it was');
  assert.equal(list.reduce((n, p) => n + p.count, 0), whole.length);
  const T = new THREE.Triangle(), P = new THREE.Vector3(), Q = new THREE.Vector3(), at = (v, i) => v.fromArray(pos, i * 3);
  for (const p of list) for (let l = p.light, err = 0; l; l = l.light) {
    assert.ok(l.err >= err && l.count < p.count); err = l.err;
    const all = new Set(ix.subarray(p.start, p.start + p.count));
    for (const v of all) { // no vertex left out lies further from the lighter version than it says
      let best = Infinity; at(P, v);
      for (let k = l.start; k < l.start + l.count && best > 1e-9; k += 3) { at(T.a, ix[k]); at(T.b, ix[k + 1]); at(T.c, ix[k + 2]); best = Math.min(best, T.closestPointToPoint(P, Q).distanceTo(P)); }
      assert.ok(best <= l.err * 1.5 + 1e-4, `${best} from a version said to be within ${l.err}`);
    }
  }
}

// ---------- ground in squares ----------
{
  const nx = 48, nz = 40, g = new THREE.PlaneGeometry(480, 400, nx, nz).rotateX(-Math.PI / 2), p = g.attributes.position, w = nx + 1;
  for (let i = 0; i < p.count; i++) p.setY(i, 6 * Math.sin(p.getX(i) * .03) * Math.cos(p.getZ(i) * .04) + R(.2));
  const patches = tiles(g, { cells: 16 }), ix = g.index.array;
  assert.equal(patches.length, 9);
  for (const q of patches) {
    const rim = (a, b) => { const x = [a % w, b % w], z = [Math.floor(a / w), Math.floor(b / w)]; return x[0] === x[1] && (x[0] === X[0] || x[0] === X[1]) || z[0] === z[1] && (z[0] === Z[0] || z[0] === Z[1]); };
    const all = Array.from(ix.subarray(q.start, q.start + q.count)), X = [Math.min(...all.map((v) => v % w)), Math.max(...all.map((v) => v % w))], Z = [Math.min(...all.map((v) => Math.floor(v / w))), Math.max(...all.map((v) => Math.floor(v / w)))];
    let levels = 0;
    for (let l = q; l; l = l.light, levels++) {
      let area = 0, sides = 0;
      for (let k = l.start; k < l.start + l.count; k += 3) {
        const [a, b, c] = [ix[k], ix[k + 1], ix[k + 2]], s = (b % w - a % w) * (Math.floor(c / w) - Math.floor(a / w)) - (c % w - a % w) * (Math.floor(b / w) - Math.floor(a / w));
        assert.ok(s < 0, 'faces up'); area -= s / 2;
        for (const [u, v] of [[a, b], [b, c], [c, a]]) if (rim(u, v)) { assert.equal(Math.abs(u % w - v % w) + Math.abs(Math.floor(u / w) - Math.floor(v / w)), 1, 'a neighbour would show a crack'); sides++; }
      }
      assert.equal(area, (X[1] - X[0]) * (Z[1] - Z[0]), 'covers its square once'); assert.equal(sides, 2 * (X[1] - X[0] + Z[1] - Z[0]));
    }
    assert.equal(levels, 3);
  }
}

// ---------- copies ----------
{
  const tree = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0), bush = new THREE.ConeGeometry(.5, 1, 5), gone = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3)).setIndex([]);
  const M = new THREE.Matrix4(), q4 = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color(), P = new THREE.Vector3(), want = [], key = (p, c, u) => [...p, ...c, ...u].map((v) => Math.round(v * 100) || 0).join();
  const mat = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
  const woods = [tree, bush, tree].map((g, k) => {
    const im = new THREE.InstancedMesh(g, mat, 150 + k * 40); im.castShadow = true;
    for (let i = 0; i < im.count; i++) {
      im.setMatrixAt(i, M.compose(new THREE.Vector3(R(900, -900), R(9), R(900, -900)), q4.setFromAxisAngle(up, R(6)), new THREE.Vector3(R(8, 3), R(12, 4), R(8, 3)))); im.setColorAt(i, tint.setRGB(R(), R(), R()));
      im.getMatrixAt(i, M); im.getColorAt(i, tint); const { position, uv, index } = g.attributes, ix = g.index.array;
      for (const v of ix) want.push(key(P.fromBufferAttribute(position, v).applyMatrix4(M), tint.toArray(), [uv.getX(v), uv.getY(v)]));
    }
    return im;
  });
  const q = plant(woods, { most: 20, reach: 200, light: [{ geometry: gone, err: 2 }] }), sh = { uniforms: {}, vertexShader: 'void main() {', fragmentShader: '' };
  q.material.onBeforeCompile(sh);
  // Read it the way the shader does.
  const bits = +/gl_VertexID >> (\d+)/.exec(sh.vertexShader)[1], shapes = sh.uniforms.copyShapes.value.image.data, rows = sh.uniforms.copyRows.value.image.data, ix = q.geometry.index.array, got = [];
  for (const { box: b, start, count, light } of q.patches) {
    assert.equal(light.count, 0); const owners = new Set();
    for (let k = start; k < start + count; k++) {
      const r = (ix[k] >> bits) * 16, s = (rows[r + 15] + (ix[k] & (1 << bits) - 1)) * 8; owners.add(r);
      M.fromArray([0, 4, 8, 12].flatMap((o) => [rows[r + o], rows[r + o + 1], rows[r + o + 2], o === 12 ? 1 : 0])); P.fromArray(shapes, s).applyMatrix4(M);
      assert.ok(P.toArray().every((x, a) => x >= b[a] - 1e-3 && x <= b[a + 3] + 1e-3), 'a copy outside its box');
      got.push(key(P, [rows[r + 3], rows[r + 7], rows[r + 11]], [shapes[s + 3], shapes[s + 7]]));
    }
    assert.ok(owners.size <= 20 && b[3] - b[0] <= 202 && b[5] - b[2] <= 202, 'a patch of more than it may hold');
  }
  assert.deepEqual(got.sort(), want.sort(), 'every copy once, where and how it was');
  assert.ok(q.castShadow && q.customDepthMaterial);
}

// ---------- instanced meshes with lighter shapes ----------
{
  const fine = new THREE.SphereGeometry(1, 12, 8), rough = new THREE.BoxGeometry(), im = thin(fine, [{ geometry: rough, err: .3 }])(new THREE.InstancedMesh(null, new THREE.MeshBasicMaterial(), 1));
  im.setMatrixAt(0, new THREE.Matrix4()); im.computeBoundingSphere();
  const c = new THREE.PerspectiveCamera(60, 16 / 9, .1, 5000), range = (z) => { c.position.z = z; c.updateMatrixWorld(); im.onBeforeRender(renderer, null, c); return [im.geometry.drawRange.start, im.geometry.drawRange.count]; };
  assert.deepEqual(range(20), [0, fine.index.count]);
  assert.deepEqual(range(900), [fine.index.count, rough.index.count]);
  close(im.boundingSphere.radius, 1, .1, 'the sphere is that of the full shape');
  im.onBeforeShadow(renderer, null, null, new THREE.OrthographicCamera(-120, 120, 120, -120)); assert.equal(im.geometry.drawRange.start, 0);
}

console.log('PASS stitched course: same triangles and copies, no missing patch, nearest first, lighter versions within a pixel, no cracks');

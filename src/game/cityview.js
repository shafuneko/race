import * as THREE from 'three';
import { decodeChunk, CHUNK } from '../sim/city.js';
// Streams the baked PLATEAU city around the car: fetch -> inflate -> decode -> physics (ground) + meshes.
// Terrain per chunk carries the road mask; buildings are extruded footprints split into 250 m blocks so the
// shadow pass and frustum culling only touch what is near.

const SUB = 250;
const hash = (n) => { n = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); n ^= n >>> 13; n = Math.imul(n, 0xc2b2ae35); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };

function windowTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#e8e6e1'; g.fillRect(0, 0, 64, 64);
  const gr = g.createLinearGradient(0, 14, 0, 52); gr.addColorStop(0, '#5d6b7a'); gr.addColorStop(1, '#2c3540');
  g.fillStyle = gr; g.fillRect(9, 15, 46, 36);
  g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(9, 15, 46, 3);
  g.fillStyle = '#cfccc5'; g.fillRect(31, 15, 2, 36);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export class CityView {
  constructor(scene, ground, quality, base = 'city/', opts = {}) {
    this.scene = scene; this.ground = ground; this.base = base; this.quality = quality; this.opts = opts;
    this.group = new THREE.Group(); scene.add(this.group);
    this.items = new Map();          // key -> { state, cx, cz, meshes[], tex }
    this.queue = [];                 // decoded chunks waiting for meshes
    this.inflight = 0;
    this.radius = quality.level === 'low' ? 1300 : quality.level === 'mid' ? 1700 : 2100;
    this.wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: windowTexture(), roughness: 0.72, metalness: 0.08 });
    this.roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    // PLATEAU often holds the same wall twice (overlapping parts): pull each building toward the camera by a
    // per-building fraction so coplanar duplicates resolve cleanly instead of z-fighting into dot noise
    const bias = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nmvPosition.xyz *= 1.0 - fract(dot(color.rgb, vec3(91.7, 37.3, 13.1))) * 0.002; gl_Position = projectionMatrix * mvPosition;'); };
    this.wallMat.onBeforeCompile = bias;
    if (opts.night) {
      // night: a share of the windows lit (warm / cool office light), chosen per window cell and building colour
      this.wallMat.onBeforeCompile = (sh) => {
        bias(sh);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWin; varying vec3 vSeed;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvWin = uv; vSeed = color;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vWin; varying vec3 vSeed;\nfloat hw(vec2 p){return fract(sin(dot(p,vec2(27.13,91.71)))*43758.55);}')
          .replace('#include <emissivemap_fragment>', `
            vec2 cell = floor(vWin); vec2 f = fract(vWin);
            float glass = step(0.14, f.x) * step(f.x, 0.86) * step(0.23, f.y) * step(f.y, 0.8);
            float r = hw(cell + vSeed.xy * 97.0);
            float on = step(0.58, r) * step(0.5, vWin.y);
            vec3 lit = mix(vec3(1.0, 0.78, 0.48), vec3(0.75, 0.85, 1.0), step(0.85, r));
            float fw = max(fwidth(vWin.x), fwidth(vWin.y));
            vec3 near = glass * on * lit * (0.6 + 0.6 * hw(cell.yx));
            // far away the window grid is finer than a pixel: fade to its average glow (no shimmering)
            totalEmissiveRadiance += mix(near, vec3(1.0, 0.82, 0.58) * 0.16 * step(0.5, vWin.y), smoothstep(0.07, 0.3, fw));`);
      };
      this.wallMat.color.setScalar(0.55); this.roofMat.color.setScalar(0.4);
    }
    this.groundMats = [];
    // far ground under everything (hidden by terrain where chunks exist)
    const far = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6f716f, roughness: 1 }));
    far.position.y = -2; far.receiveShadow = false; this.group.add(far); this.far = far;
    this.error = null;
  }
  key(cx, cz) { return cx + ',' + cz; }
  treeGeo() {
    if (this._tree) return this._tree;
    const trunk = new THREE.CylinderGeometry(0.18, 0.26, 2.4, 5).translate(0, 1.2, 0);
    const crown = new THREE.IcosahedronGeometry(2.6, 0).scale(1, 1.15, 1).translate(0, 4.6, 0);
    const col = (g, r, gg, b) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = r; a[i * 3 + 1] = gg; a[i * 3 + 2] = b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g.toNonIndexed ? g : g; };
    const t1 = trunk.toNonIndexed(), t2 = crown.toNonIndexed(); col(t1, 0.3, 0.22, 0.15); col(t2, 0.17, 0.3, 0.12);
    const g = new THREE.BufferGeometry(), P = [], N = [], C = [];
    for (const q of [t1, t2]) { q.computeVertexNormals(); P.push(...q.attributes.position.array); N.push(...q.attributes.normal.array); C.push(...q.attributes.color.array); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    this.treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
    return (this._tree = g);
  }
  // true when the 3x3 chunks around (x, z) are in the physics ground
  ready(x, z) {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (this.ground.hasData(cx + i, cz + j) && !this.ground.loaded(cx + i, cz + j)) return false;
    return true;
  }
  progress(x, z) {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK); let n = 0, d = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (this.ground.hasData(cx + i, cz + j)) { n++; if (this.ground.loaded(cx + i, cz + j)) d++; }
    return n ? d / n : 1;
  }
  async _fetch(cx, cz) {
    const tag = `${cx}_${cz}`;
    const px = async (name) => {
      const r = await fetch(this.base + name); if (!r.ok) throw new Error(name + ' ' + r.status);
      const bmp = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
      const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, bmp.width, bmp.height); bmp.close && bmp.close();
      return d;
    };
    const [m, h, b] = await Promise.all([px(`m_${tag}.png`), px(`h_${tag}.png`), fetch(`${this.base}b_${tag}.json`).then((r) => { if (!r.ok) throw new Error('b ' + r.status); return r.json(); })]);
    return decodeChunk({ cx, cz, m: m.data, NR: m.width, h: h.data, b });
  }
  // call every frame with the car (or the pin) position
  update(x, z) {
    const R = this.radius, cx0 = Math.floor(x / CHUNK), cz0 = Math.floor(z / CHUNK), n = Math.ceil(R / CHUNK) + 1;
    const want = [];
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const cx = cx0 + i, cz = cz0 + j;
      if (!this.ground.hasData(cx, cz)) continue;
      const dx = Math.max(0, Math.abs(x - (cx + 0.5) * CHUNK) - CHUNK / 2), dz = Math.max(0, Math.abs(z - (cz + 0.5) * CHUNK) - CHUNK / 2);
      const d = Math.hypot(dx, dz);
      if (d < R && !this.items.has(this.key(cx, cz))) want.push([d, cx, cz]);
    }
    want.sort((a, b) => a[0] - b[0]);
    for (const [, cx, cz] of want) {
      if (this.inflight >= 3) break;
      const it = { state: 'load', cx, cz, meshes: [] }; this.items.set(this.key(cx, cz), it); this.inflight++;
      this._fetch(cx, cz).then((c) => { this.inflight--; if (it.state === 'dead') return; this.ground.add(c); it.state = 'decoded'; this.queue.push([it, c]); })
        .catch((e) => { this.inflight--; this.items.delete(this.key(cx, cz)); this.error = e; console.warn(e); });
    }
    // build at most one chunk's meshes per frame (nearest first)
    if (this.queue.length) {
      this.queue.sort((a, b) => Math.hypot(a[1].ox + 500 - x, a[1].oz + 500 - z) - Math.hypot(b[1].ox + 500 - x, b[1].oz + 500 - z));
      const [it, c] = this.queue.shift();
      if (it.state !== 'dead') { this._build(it, c); it.state = 'ready'; }
    }
    // unload far chunks (physics too)
    for (const [k, it] of this.items) {
      const dx = Math.max(0, Math.abs(x - (it.cx + 0.5) * CHUNK) - CHUNK / 2), dz = Math.max(0, Math.abs(z - (it.cz + 0.5) * CHUNK) - CHUNK / 2);
      if (Math.hypot(dx, dz) > R + 700 && it.state !== 'load') {
        it.state = 'dead';
        for (const m of it.meshes) { this.group.remove(m); if (m.isInstancedMesh) m.dispose(); else m.geometry.dispose(); }
        if (it.mat) it.mat.dispose(); if (it.tex) it.tex.dispose();
        this.ground.remove(it.cx, it.cz); this.items.delete(k);
      }
    }
    this.far.position.x = x; this.far.position.z = z;
  }
  _groundMaterial(tex) {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, map: tex });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nfloat h2(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}')
        .replace('#include <map_fragment>', `
          // signed distances (m, + inside): road, water, park
          vec3 sd = (texture2D(map, vMapUv).rgb * 255.0 - 128.0) / 40.0;
          float dr = sd.x, dw = sd.y, dp = sd.z;
          float aa = max(fwidth(dr), 0.015);
          float n1 = h2(floor(vWP.xz * 3.0)), n2 = h2(floor(vWP.xz * 0.25));
          vec3 asph = vec3(0.075, 0.077, 0.082) * (0.92 + 0.16 * n1) * (0.95 + 0.1 * n2);
          // pavement: concrete slabs with joints along the kerb, then the plot beyond
          vec2 sl = fract(vWP.xz * 0.5);
          float joint = 1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.05, min(min(sl.x, 1.0 - sl.x), min(sl.y, 1.0 - sl.y))));
          vec3 walk = vec3(0.42, 0.41, 0.39) * (0.94 + 0.1 * n1) * joint;
          vec3 lot = vec3(0.29, 0.285, 0.27) * (0.92 + 0.12 * n1) * (0.9 + 0.2 * n2);
          vec3 grass = vec3(0.15, 0.24, 0.08) * (0.8 + 0.3 * n2) * (0.9 + 0.15 * n1);
          vec3 off = mix(lot, walk, smoothstep(-3.0, -2.6, dr));
          off = mix(off, grass, smoothstep(-0.15, 0.15, dp));
          // kerb stone right at the edge
          off = mix(off, vec3(0.55, 0.54, 0.52), smoothstep(-0.25 - aa, -0.25 + aa, dr));
          float road = smoothstep(-aa, aa, dr);
          vec3 col = mix(off, asph, road);
          // white edge line 0.25-0.4 m inside the carriageway
          float line = smoothstep(0.25 - aa, 0.25 + aa, dr) * (1.0 - smoothstep(0.4 - aa, 0.4 + aa, dr));
          col = mix(col, vec3(0.78, 0.78, 0.76), line * 0.9);
          float wat = smoothstep(-aa, aa, dw);
          col = mix(col, vec3(0.045, 0.1, 0.13) * (0.9 + 0.2 * n2), wat);
          diffuseColor.rgb *= col * ${this.opts.night ? '0.6' : '1.0'};`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(0.95, 0.8, road), 0.1, wat);');
    };
    return m;
  }
  _build(it, c) {
    const HG = 126, HS = 8;
    // --- terrain ---
    const P = new Float32Array(HG * HG * 3), UV = new Float32Array(HG * HG * 2), I = new Uint32Array((HG - 1) * (HG - 1) * 6);
    for (let j = 0; j < HG; j++) for (let i = 0; i < HG; i++) {
      const k = j * HG + i; P[k * 3] = c.ox + i * HS; P[k * 3 + 1] = this.opts.carve ? this.opts.carve(c.ox + i * HS, c.oz + j * HS, c.h[k]) : c.h[k]; P[k * 3 + 2] = c.oz + j * HS;
      UV[k * 2] = (i * HS + 0.5) / CHUNK; UV[k * 2 + 1] = (j * HS + 0.5) / CHUNK;
    }
    let q = 0;
    for (let j = 0; j < HG - 1; j++) for (let i = 0; i < HG - 1; i++) { const a = j * HG + i; I[q++] = a; I[q++] = a + HG; I[q++] = a + 1; I[q++] = a + 1; I[q++] = a + HG; I[q++] = a + HG + 1; }
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.BufferAttribute(P, 3)); gg.setAttribute('uv', new THREE.BufferAttribute(UV, 2)); gg.setIndex(new THREE.BufferAttribute(I, 1));
    gg.computeVertexNormals();
    const rg = new Uint8Array(c.NR * c.NR * 4);
    for (let k = 0; k < c.NR * c.NR; k++) { rg[k * 4] = c.mask[k]; rg[k * 4 + 1] = c.water[k]; rg[k * 4 + 2] = c.park[k]; }
    const tex = new THREE.DataTexture(rg, c.NR, c.NR, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 8; tex.flipY = false; tex.needsUpdate = true;
    const mat = this._groundMaterial(tex);
    const gm = new THREE.Mesh(gg, mat); gm.receiveShadow = true;
    this.group.add(gm); it.meshes.push(gm); it.tex = tex; it.mat = mat;
    // --- trees in parks (instanced, deterministic per chunk) ---
    {
      const pts = [], R = CHUNK / c.NR;
      let s = (c.cx * 92821) ^ (c.cz * 68917);
      const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return (s >>> 0) / 4294967296; };
      for (let z = 3; z < CHUNK && pts.length < 2600; z += 7) for (let x = 3; x < CHUNK && pts.length < 2600; x += 7) {
        const jx = x + (rnd() - 0.5) * 6, jz = z + (rnd() - 0.5) * 6, k = Math.min(c.NR - 1, Math.floor(jz / R)) * c.NR + Math.min(c.NR - 1, Math.floor(jx / R));
        if (c.park[k] < 150 || c.mask[k] > 100 || c.water[k] > 100 || rnd() < 0.25) continue;
        const wx = c.ox + jx, wz = c.oz + jz;
        if (this.ground.wallAt(wx, wz)) continue;
        pts.push(wx, this.ground.height(wx, wz), wz, 0.7 + rnd() * 0.8, rnd() * 6.28);
      }
      if (pts.length) {
        const n = pts.length / 5, im = new THREE.InstancedMesh(this.treeGeo(), this.treeMat, n), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), Pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
        for (let i = 0; i < n; i++) { const o = i * 5; Q.setFromAxisAngle(up, pts[o + 4]); S.setScalar(pts[o + 3]); Pv.set(pts[o], pts[o + 1] - 0.2, pts[o + 2]); M.compose(Pv, Q, S); im.setMatrixAt(i, M); }
        im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
        this.group.add(im); it.meshes.push(im);
      }
    }
    // --- buildings, grouped in 250 m blocks ---
    const blocks = new Map();
    c.blds.forEach((b, bi) => { const k = Math.floor((b.x0 + b.x1) / 2 / SUB) + ',' + Math.floor((b.z0 + b.z1) / 2 / SUB); let a = blocks.get(k); if (!a) blocks.set(k, a = []); a.push([b, bi]); });
    const seed = (c.cx * 73856093) ^ (c.cz * 19349663);
    for (const list of blocks.values()) {
      let nw = 0, nr = 0, ni = 0; const seen = new Map();
      for (const [b] of list) { for (const L of b.loops) nw += L.length / 2; nr += b.loops.reduce((a, L) => a + L.length / 2, 0); ni += b.tri.length; }
      const wp = new Float32Array(nw * 4 * 3), wn = new Float32Array(nw * 4 * 3), wu = new Float32Array(nw * 4 * 2), wc = new Float32Array(nw * 4 * 3), wi = new Uint32Array(nw * 6);
      const rp = new Float32Array(nr * 3), rc = new Float32Array(nr * 3), ri = new Uint32Array(ni);
      let v = 0, w = 0, rv = 0, rw = 0;
      for (const [b, bi] of list) {
        const hgt = b.top - b.base, r = hash(seed + bi);
        // palette: tall = glass/steel, mid = concrete/tile, low = mixed houses
        let col;
        if (hgt > 60) col = r < 0.45 ? [0.46, 0.58, 0.7] : r < 0.7 ? [0.62, 0.66, 0.7] : r < 0.85 ? [0.38, 0.44, 0.5] : [0.72, 0.7, 0.66];
        else if (hgt > 15) col = r < 0.25 ? [0.84, 0.8, 0.72] : r < 0.45 ? [0.66, 0.6, 0.52] : r < 0.6 ? [0.56, 0.44, 0.36] : r < 0.8 ? [0.74, 0.75, 0.76] : [0.5, 0.56, 0.62];
        else col = r < 0.25 ? [0.88, 0.85, 0.78] : r < 0.45 ? [0.68, 0.56, 0.44] : r < 0.6 ? [0.55, 0.5, 0.46] : r < 0.8 ? [0.8, 0.8, 0.8] : [0.62, 0.58, 0.5];
        const shade = 0.88 + 0.12 * hash(seed + bi * 7 + 3);
        const cr = col[0] * shade, cg = col[1] * shade, cb = col[2] * shade;
        // walls
        for (const L of b.loops) {
          const n = L.length / 2; let per = 0;
          for (let i = 0; i < n; i++) {
            const j = (i + 1) % n, x0 = L[i * 2], z0 = L[i * 2 + 1], x1 = L[j * 2], z1 = L[j * 2 + 1];
            const ex = x1 - x0, ez = z1 - z0, el = Math.hypot(ex, ez) || 1e-6;
            // the same wall stored twice (overlapping PLATEAU parts) z-fights into dot noise: emit it once
            const ek = Math.round(Math.min(x0, x1) * 4) + ',' + Math.round(Math.min(z0, z1) * 4) + ',' + Math.round(Math.max(x0, x1) * 4) + ',' + Math.round(Math.max(z0, z1) * 4);
            if (seen.has(ek)) { const hb = seen.get(ek); if (hb >= hgt - 0.5) { per += el; continue; } }
            seen.set(ek, Math.max(seen.get(ek) || 0, hgt));
            let nx = ez / el, nz = -ex / el;
            // outward: probe just outside the edge midpoint must not be inside the footprint
            if (inside(b.loops, (x0 + x1) / 2 + nx * 0.05, (z0 + z1) / 2 + nz * 0.05)) { nx = -nx; nz = -nz; }
            const o = v * 3;
            wp.set([x0, b.base, z0, x1, b.base, z1, x1, b.top, z1, x0, b.top, z0], o);
            for (let k = 0; k < 4; k++) { wn[o + k * 3] = nx; wn[o + k * 3 + 1] = 0; wn[o + k * 3 + 2] = nz; wc[o + k * 3] = cr; wc[o + k * 3 + 1] = cg; wc[o + k * 3 + 2] = cb; }
            const u0 = per / 3.2, u1 = (per + el) / 3.2, vt = hgt / 3.4;
            wu.set([u0, 0, u1, 0, u1, vt, u0, vt], v * 2);
            per += el;
            // winding so the face points along (nx, nz): (x1-x0, up) cross must match
            const ccw = (ex * nz - ez * nx) > 0;
            if (ccw) wi.set([v, v + 1, v + 2, v, v + 2, v + 3], w); else wi.set([v, v + 2, v + 1, v, v + 3, v + 2], w);
            v += 4; w += 6;
          }
        }
        // roof
        const r0 = rv;
        for (const L of b.loops) for (let i = 0; i < L.length / 2; i++) { rp[rv * 3] = L[i * 2]; rp[rv * 3 + 1] = b.top; rp[rv * 3 + 2] = L[i * 2 + 1]; rc[rv * 3] = cr * 0.82; rc[rv * 3 + 1] = cg * 0.82; rc[rv * 3 + 2] = cb * 0.82; rv++; }
        for (let t = 0; t < b.tri.length; t += 3) {
          const a = r0 + b.tri[t], bb = r0 + b.tri[t + 1], cc = r0 + b.tri[t + 2];
          const ax = rp[a * 3], az = rp[a * 3 + 2], cross = (rp[bb * 3] - ax) * (rp[cc * 3 + 2] - az) - (rp[bb * 3 + 2] - az) * (rp[cc * 3] - ax);
          if (cross < 0) { ri[rw++] = a; ri[rw++] = bb; ri[rw++] = cc; } else { ri[rw++] = a; ri[rw++] = cc; ri[rw++] = bb; }
        }
      }
      const g1 = new THREE.BufferGeometry();
      g1.setAttribute('position', new THREE.BufferAttribute(wp, 3)); g1.setAttribute('normal', new THREE.BufferAttribute(wn, 3));
      g1.setAttribute('uv', new THREE.BufferAttribute(wu, 2)); g1.setAttribute('color', new THREE.BufferAttribute(wc, 3)); g1.setIndex(new THREE.BufferAttribute(wi.subarray(0, w), 1));
      g1.computeBoundingSphere();
      const m1 = new THREE.Mesh(g1, this.wallMat); m1.castShadow = true; m1.receiveShadow = true;
      const g2 = new THREE.BufferGeometry();
      g2.setAttribute('position', new THREE.BufferAttribute(rp, 3)); g2.setAttribute('color', new THREE.BufferAttribute(rc, 3));
      g2.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(rv * 3).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
      g2.setIndex(new THREE.BufferAttribute(ri.subarray(0, rw), 1)); g2.computeBoundingSphere();
      const m2 = new THREE.Mesh(g2, this.roofMat); m2.castShadow = true; m2.receiveShadow = true;
      this.group.add(m1, m2); it.meshes.push(m1, m2);
    }
  }
}
function inside(loops, x, z) {
  let c = false;
  for (const L of loops) { const n = L.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) { const xi = L[i * 2], zi = L[i * 2 + 1], xj = L[j * 2], zj = L[j * 2 + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } }
  return c;
}

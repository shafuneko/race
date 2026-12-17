// Skid marks (ring-buffer quads on the road) and tire smoke / dust particles.
import * as THREE from 'three';

export class SkidMarks {
  constructor(scene, max = 6000) {
    this.max = max;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 4 * 3);
    this.alpha = new Float32Array(max * 4);
    const idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) { const b = i * 4; idx.set([b, b + 1, b + 2, b + 2, b + 1, b + 3], i * 6); }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    // A new WebGL buffer uploads the full array, including queued ranges.
    for (const attribute of [g.attributes.position, g.attributes.alpha]) {
      attribute.onUpload(function () { this.clearUpdateRanges(); });
    }
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: 'attribute float alpha; varying float va; void main(){ va = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying float va; void main(){ gl_FragColor = vec4(0.04,0.04,0.045, va); }',
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.head = 0;
    this.last = [null, null, null, null];
    this.geo = g;
  }
  update(car) {
    const first = this.head;
    let written = 0;
    for (const w of car.wheels) {
      const on = w.contact && (w.surf === 0 || w.surf === 5 || w.surf === 4 || w.surf === 1);
      const inten = Math.min(1, Math.max(0, (w.slipVel - 2.2) / 6)) * Math.min(1, w.Fz / 2500);
      const p = w.cp;
      if (!on || inten < 0.02) { this.last[w.i] = null; continue; }
      const L = this.last[w.i];
      const lat = w.lat;
      const hw = 0.1;
      const cur = { x: p.x, y: p.y + 0.012, z: p.z, lx: lat.x * hw, lz: lat.z * hw, a: inten * 0.75 };
      if (L) {
        const dx = cur.x - L.x, dz = cur.z - L.z;
        if (dx * dx + dz * dz < 0.09) continue;
        const i = this.head; this.head = (this.head + 1) % this.max;
        const P = this.pos, b = i * 12;
        P[b] = L.x + L.lx; P[b + 1] = L.y; P[b + 2] = L.z + L.lz;
        P[b + 3] = L.x - L.lx; P[b + 4] = L.y; P[b + 5] = L.z - L.lz;
        P[b + 6] = cur.x + cur.lx; P[b + 7] = cur.y; P[b + 8] = cur.z + cur.lz;
        P[b + 9] = cur.x - cur.lx; P[b + 10] = cur.y; P[b + 11] = cur.z - cur.lz;
        const A = this.alpha; A[i * 4] = A[i * 4 + 1] = L.a; A[i * 4 + 2] = A[i * 4 + 3] = cur.a;
        written++;
      }
      this.last[w.i] = cur;
    }
    if (!written) return;
    const count = Math.min(written, this.max), tail = Math.min(count, this.max - first);
    for (const attribute of [this.geo.attributes.position, this.geo.attributes.alpha]) {
      const stride = 4 * attribute.itemSize;
      attribute.addUpdateRange(first * stride, tail * stride);
      if (count > tail) attribute.addUpdateRange(0, (count - tail) * stride);
      attribute.needsUpdate = true;
    }
  }
  clear() {
    this.alpha.fill(0);
    const attribute = this.geo.attributes.alpha;
    attribute.clearUpdateRanges();
    // Keep this as an explicit full range: new marks may be queued before upload.
    attribute.addUpdateRange(0, this.alpha.length);
    attribute.needsUpdate = true;
    this.last = [null, null, null, null];
  }
}

export class Smoke {
  constructor(scene, max = 700) {
    this.max = max;
    const g = new THREE.BufferGeometry();
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.size = new Float32Array(max); this.col = new Float32Array(max * 3); this.a = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('psize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcol', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('palpha', new THREE.BufferAttribute(this.a, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { scale: { value: 600 } },
      vertexShader: `attribute float psize; attribute vec3 pcol; attribute float palpha; varying vec3 vc; varying float va; uniform float scale;
        void main(){ vc=pcol; va=palpha; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = psize*scale/(-mv.z); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vc; varying float va; void main(){ vec2 c=gl_PointCoord-0.5; float r=dot(c,c)*4.0; float q = max(0.0, 1.0-r); float a = va*q*q; if(a<0.003) discard; gl_FragColor=vec4(vc,a); }`,
    });
    this.mat = mat;
    this.pts = new THREE.Points(g, mat); this.pts.frustumCulled = false;
    scene.add(this.pts);
    this.geo = g; this.head = 0; this.colorChanged = false;
  }
  emit(x, y, z, vx, vy, vz, size, r, gcol, b, alpha) {
    const i = this.head; this.head = (this.head + 1) % this.max;
    this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3);
    this.life[i] = 1; this.size[i] = size; this.col.set([r, gcol, b], i * 3); this.a[i] = alpha;
    this.colorChanged = true;
    this._a0 = this._a0 || new Float32Array(this.max); this._a0[i] = alpha;
    this._s0 = this._s0 || new Float32Array(this.max); this._s0[i] = size;
  }
  update(car, dt, viewH) {
    this.mat.uniforms.scale.value = viewH * 0.9;
    for (const w of car.wheels) {
      if (!w.contact) continue;
      const rough = w.surf === 2 || w.surf === 3;
      const s = w.slipVel;
      let rate = 0;
      if (!rough && s > 4) rate = Math.min(60, (s - 4) * 8) * Math.min(1, w.Fz / 2500);
      if (rough && car.speed > 3) rate = Math.min(80, car.speed * 2.2);
      const n = rate * dt + Math.random() * 0.999;
      for (let k = 0; k < Math.floor(n); k++) {
        const p = w.cp;
        if (rough) {
          const c = w.surf === 3 ? [0.72, 0.64, 0.5] : [0.45, 0.4, 0.3];
          this.emit(p.x, p.y + 0.15, p.z, car.vel.x * 0.3 + (Math.random() - 0.5) * 3, 1.0 + Math.random() * 1.6, car.vel.z * 0.3 + (Math.random() - 0.5) * 3, 0.9 + Math.random() * 0.9, c[0], c[1], c[2], 0.45);
        } else {
          this.emit(p.x, p.y + 0.2, p.z, car.vel.x * 0.25 + (Math.random() - 0.5), 0.5 + Math.random() * 0.6, car.vel.z * 0.25 + (Math.random() - 0.5), 0.5 + Math.random() * 0.3, 0.86, 0.86, 0.88, Math.min(0.45, 0.12 + (s - 4) * 0.02));
        }
      }
    }
    let moving = false, cleared = false;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) {
        if (this.a[i] !== 0) { this.a[i] = 0; cleared = true; }
        continue;
      }
      moving = true;
      this.life[i] -= dt / 2.2;
      const b = i * 3;
      this.v[b] *= 1 - dt * 1.5; this.v[b + 2] *= 1 - dt * 1.5; this.v[b + 1] = this.v[b + 1] * (1 - dt) + dt * 0.3;
      this.p[b] += this.v[b] * dt; this.p[b + 1] += this.v[b + 1] * dt; this.p[b + 2] += this.v[b + 2] * dt;
      const l = Math.max(0, this.life[i]);
      this.size[i] = this._s0[i] * (1 + (1 - l) * 5);
      this.a[i] = this._a0[i] * l;
    }
    const at = this.geo.attributes;
    if (moving) at.position.needsUpdate = at.psize.needsUpdate = true;
    if (moving || cleared) at.palpha.needsUpdate = true;
    // RGB changes only on emission; fading particles only change alpha.
    if (this.colorChanged) { at.pcol.needsUpdate = true; this.colorChanged = false; }
  }
}

// Sparks: short additive streaks thrown off where the body scrapes a barrier (or another car).
export class Sparks {
  // grinding sparks: each one a camera-facing streak along its velocity (motion-blurred over ~1/30 s), cooling
  // white -> yellow -> orange -> red, bouncing off the road; plus a flickering light + glow at the contact point
  constructor(scene, max = 700) {
    this.max = max; this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3); this.life = new Float32Array(max); this.life0 = new Float32Array(max); this.gy = new Float32Array(max); this.w = new Float32Array(max);
    const nv = max * 4;
    this.aPos = new Float32Array(nv * 3); this.aOth = new Float32Array(nv * 3); this.aCol = new Float32Array(nv * 4);
    const side = new Float32Array(nv), end = new Float32Array(nv), idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) {
      for (let k = 0; k < 4; k++) { side[i * 4 + k] = k & 1 ? 1 : -1; end[i * 4 + k] = k < 2 ? 0 : 1; }
      const v = i * 4; idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.aPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aOth', new THREE.BufferAttribute(this.aOth, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.aCol, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSide', new THREE.BufferAttribute(side, 1)); g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 aOth; attribute vec4 aCol; attribute float aSide; attribute float aEnd; varying vec4 vC; varying float vS;
        void main(){ vec3 d = aOth - position; float L = length(d); vec3 dir = L > 1e-4 ? d / L : vec3(0.,1.,0.);
          vec3 toC = normalize(cameraPosition - position); vec3 sd = cross(dir, toC); float sl = length(sd); sd = sl > 1e-4 ? sd / sl : vec3(1.,0.,0.);
          float depth = -(viewMatrix * vec4(position, 1.0)).z;
          float wid = max(aCol.a, depth * 0.0016) * mix(1.0, 0.45, aEnd);   // never thinner than ~1.5 px
          vec3 p = position + sd * aSide * wid;
          vC = vec4(aCol.rgb * mix(1.0, 0.35, aEnd), 1.0); vS = aSide;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `varying vec4 vC; varying float vS; void main(){ float a = 1.0 - vS * vS; gl_FragColor = vec4(vC.rgb * a * a, 1.0); }`,
    });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; scene.add(this.mesh);
    // contact glow + light
    const dot = document.createElement('canvas'); dot.width = dot.height = 64; { const c = dot.getContext('2d'), gr = c.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,240,210,1)'); gr.addColorStop(0.2, 'rgba(255,190,110,.6)'); gr.addColorStop(1, 'rgba(255,120,40,0)'); c.fillStyle = gr; c.fillRect(0, 0, 64, 64); }
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(dot), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, opacity: 0 }));
    this.glow.renderOrder = 3; scene.add(this.glow);
    this.light = new THREE.PointLight(0xffa860, 0, 9, 2); scene.add(this.light);
    this.head = 0; this.acc = 0; this.flash = 0;
  }
  emitAt(x, y, z, vx, vy, vz, n, gy) {
    for (let k = 0; k < n; k++) {
      const i = this.head; this.head = (this.head + 1) % this.max;
      this.p[i * 3] = x + (Math.random() - 0.5) * 0.3; this.p[i * 3 + 1] = y + (Math.random() - 0.5) * 0.15; this.p[i * 3 + 2] = z + (Math.random() - 0.5) * 0.3;
      const sp = 0.25 + Math.random() * 0.7, big = Math.random() < 0.12;   // between the wall (0) and the car (1)
      this.v[i * 3] = vx * sp + (Math.random() - 0.5) * 7; this.v[i * 3 + 1] = vy + Math.random() * (big ? 2.5 : 5); this.v[i * 3 + 2] = vz * sp + (Math.random() - 0.5) * 7;
      this.life[i] = this.life0[i] = big ? 0.7 + Math.random() * 0.6 : 0.2 + Math.random() * 0.45;
      this.w[i] = big ? 0.022 : 0.007 + Math.random() * 0.006;
      this.gy[i] = gy;
    }
  }
  update(car, dt) {
    const wc = car.wallContact;
    const gy = car.pos.y - (car.spec ? car.spec.cgHeight : 0.45) + 0.03;
    if (wc && wc.t > 0 && car.speed > 4) {
      // rate grows with sliding speed; sparks fly on along the car's motion, kicked off the barrier
      this.acc += Math.min(520, wc.vt * 16) * dt;
      const n = Math.floor(this.acc); this.acc -= n;
      if (n) this.emitAt(wc.x, wc.y, wc.z, car.vel.x * 0.8 + wc.nx * 2.5, 0.8, car.vel.z * 0.8 + wc.nz * 2.5, n, gy);
      this.flash = Math.max(this.flash, Math.min(1, wc.vt / 18));
      this.glow.position.set(wc.x, wc.y, wc.z);
      this.light.position.set(wc.x + wc.nx * 0.4, wc.y + 0.3, wc.z + wc.nz * 0.4);
    }
    if ((car.carHit || 0) > 2 && car.speed > 4) { this.emitAt(car.pos.x, car.pos.y + 0.1, car.pos.z, car.vel.x * 0.6, 0.8, car.vel.z * 0.6, Math.min(60, car.carHit * 4), gy); car.carHit = 0; }
    this.flash = Math.max(0, this.flash - dt * 6);
    const fl = this.flash * (0.6 + 0.4 * Math.random());
    this.light.intensity = fl * 45; this.glow.material.opacity = fl; this.glow.scale.setScalar(0.5 + fl * 0.9);
    const SH = 0.045;   // streak = 45 ms of travel (camera shutter)
    let changed = false;
    for (let i = 0; i < this.max; i++) {
      const b = i * 3, v4 = i * 4;
      if (this.life[i] <= 0) {
        if (this.aCol[v4 * 4 + 3] !== 0) {
          for (let k = 0; k < 4; k++) { const c = (v4 + k) * 4; this.aCol[c] = this.aCol[c + 1] = this.aCol[c + 2] = this.aCol[c + 3] = 0; }
          changed = true;
        }
        continue;
      }
      changed = true;
      this.life[i] -= dt;
      this.v[b + 1] -= 9.81 * dt; const dr = 1 - dt * 0.6; this.v[b] *= dr; this.v[b + 2] *= dr;
      this.p[b] += this.v[b] * dt; this.p[b + 1] += this.v[b + 1] * dt; this.p[b + 2] += this.v[b + 2] * dt;
      if (this.p[b + 1] < this.gy[i] && this.v[b + 1] < 0) { this.p[b + 1] = this.gy[i]; this.v[b + 1] *= -0.32; this.v[b] *= 0.72; this.v[b + 2] *= 0.72; this.life[i] *= 0.8; }
      const hx = this.p[b], hy = this.p[b + 1], hz = this.p[b + 2];
      const tx = hx - this.v[b] * SH, ty = hy - this.v[b + 1] * SH, tz = hz - this.v[b + 2] * SH;
      // cooling: t 1 -> 0 over its life (white-hot, yellow, orange, dull red)
      const t = Math.max(0, this.life[i] / this.life0[i]);
      const k = 1.6 + 4.5 * t * t;
      const r = k, gg = k * (0.28 + 0.62 * t), bb = k * (0.04 + 0.42 * t * t * t);
      for (let q = 0; q < 4; q++) {
        const vtx = v4 + q, o = vtx * 3, c = vtx * 4, head = q < 2;
        this.aPos[o] = head ? hx : tx; this.aPos[o + 1] = head ? hy : ty; this.aPos[o + 2] = head ? hz : tz;
        this.aOth[o] = head ? tx : hx; this.aOth[o + 1] = head ? ty : hy; this.aOth[o + 2] = head ? tz : hz;
        if (head) { this.aOth[o] = 2 * hx - tx; this.aOth[o + 1] = 2 * hy - ty; this.aOth[o + 2] = 2 * hz - tz; }
        this.aCol[c] = r; this.aCol[c + 1] = gg; this.aCol[c + 2] = bb; this.aCol[c + 3] = this.w[i];
      }
    }
    // Expired streaks still need one clearing upload; fully idle buffers do not.
    if (changed) {
      const A = this.geo.attributes; A.position.needsUpdate = true; A.aOth.needsUpdate = true; A.aCol.needsUpdate = true;
    }
  }
}

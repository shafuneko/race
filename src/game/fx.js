// Skid marks (ring-buffer quads on the road) and tire smoke / dust particles.
import * as THREE from 'three';

const unit = x => Math.max(0, Math.min(1, x));
const scatter = v => v + (Math.random() - 0.5) * 4;
const loose = w => w.surf === 2 || w.surf === 3;
// Same longitudinal and lateral friction work as the tire thermal model (W).
function heat(w) {
  return Math.abs(w.fx * (w.omega * w.Rl - w.Vx)) + Math.abs(w.fy * w.Vy);
}

// One world-space triangle per rubber fragment. Keep old deposits when an
// opponent leaves particle range and recycle the oldest entries at capacity.
export class RubberDebris {
  constructor(scene, capacity) {
    this.capacity = capacity;
    this.geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(capacity * 9), 3)
      .setUsage(THREE.DynamicDrawUsage);
    this.position.onUpload(function () { this.clearUpdateRanges(); });
    this.geometry.setAttribute('position', this.position);
    const mesh = new THREE.Mesh(this.geometry, new THREE.MeshBasicMaterial({
      color: 0x28272a, side: THREE.DoubleSide, polygonOffset: true,
      polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }));
    mesh.frustumCulled = false;
    mesh.layers.set(2);
    scene.add(mesh);
    this.clear();
  }

  clear() {
    this.energy = new WeakMap();
    this.head = this.count = 0;
    this.geometry.setDrawRange(0, 0);
    this.position.clearUpdateRanges();
    this.seed = 9321;
  }

  random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  update(car, dt) {
    for (const w of car.wheels) {
      if (!w.contact || w.Fz <= 0 || loose(w) || w.slipVel < .25) continue;
      const work = (this.energy.get(w) || 0) + heat(w) * dt;
      const pieces = Math.min(3, Math.floor(work / 2600));
      this.energy.set(w, work % 2600);
      for (let k = 0; k < pieces; k++) {
        const side = (w.Vy > 0 ? -1 : 1) * (.13 + .62 * this.random());
        const back = -.04 - .45 * this.random();
        const r = .009 + .021 * this.random();
        const skew = (this.random() - .5) * r;
        const p = w.cp, l = w.lat, f = w.fwd;
        const x = p.x + l.x * side + f.x * back;
        const y = p.y + l.y * side + f.y * back + .007;
        const z = p.z + l.z * side + f.z * back;
        const i = this.head * 3;
        this.position.setXYZ(i, x-r*l.x, y-r*l.y, z-r*l.z);
        this.position.setXYZ(i+1, x+r*l.x, y+r*l.y, z+r*l.z);
        this.position.setXYZ(i+2, x+skew*l.x+r*f.x, y+skew*l.y+r*f.y, z+skew*l.z+r*f.z);
        // Coalesce writes even if several simulation ticks precede a draw.
        const ranges = this.position.updateRanges;
        const tail = ranges[ranges.length - 1];
        if (tail && tail.start + tail.count === i * 3) tail.count += 9;
        else if (ranges.length < 2) this.position.addUpdateRange(i * 3, 9);
        else {
          this.position.clearUpdateRanges();
          this.position.addUpdateRange(0, this.position.array.length);
        }
        this.head = (this.head + 1) % this.capacity;
        this.count = Math.min(this.capacity, this.count + 1);
      }
    }
  }

  flush() {
    if (!this.position.updateRanges.length) return;
    this.geometry.setDrawRange(0, this.count * 3);
    this.position.needsUpdate = true;
  }
}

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
      side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: `
        attribute float alpha;
        varying float va;
        varying vec2 ground;
        void main() {
          va = alpha;
          ground = position.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying float va;
        varying vec2 ground;
        void main() {
          vec2 cell = floor(ground * 42.0);
          float grain = fract(52.982 * fract(dot(cell, vec2(0.06711, 0.00584))));
          bool sand = va < 0.0;
          vec3 tint = sand ? vec3(0.59,0.45,0.29) : vec3(0.04,0.04,0.045);
          float coverage = sand ? smoothstep(0.27, 0.6, grain) : 0.82 + 0.18 * grain;
          gl_FragColor = vec4(tint, abs(va) * coverage);
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.head = 0;
    this.last = [null, null, null, null];
    this.geo = g;
    this.used = 0;
    g.setDrawRange(0, 0);
  }
  update(car, last = this.last, dirt, spacing = 0.3) {
    const first = this.head;
    let written = 0;
    for (const w of car.wheels) {
      const on = w.contact && (w.surf === 0 || w.surf === 5 || w.surf === 4 || w.surf === 1);
      const load = unit(w.Fz / 3400), sand = dirt?.[w.i] || 0;
      const rubber = unit((w.slipVel - 1.8) / 7) * load;
      const deposit = sand > 0.04 && rubber < 0.2;
      const inten = deposit ? -sand * load * 0.42 : rubber * 0.72;
      if (!on || Math.abs(inten) < 0.015) { last[w.i] = null; continue; }
      const p = w.cp, lat = w.lat;
      const side = unit(Math.abs(w.Vy || 0) / Math.max(1, w.slipVel));
      const hw = (0.074 + load * 0.035 + side * 0.022) * (deposit ? 1.35 : 1);
      const cur = { x: p.x, y: p.y + 0.012, z: p.z, lx: lat.x * hw, ly: (lat.y || 0) * hw, lz: lat.z * hw, a: inten };
      const L = last[w.i];
      if (L && L.a * inten > 0) {
        const dx = cur.x - L.x, dz = cur.z - L.z;
        const dist2 = dx * dx + dz * dz;
        if (dist2 < spacing * spacing) continue;
        if (dist2 > 100) { last[w.i] = cur; continue; }
        // Keep the strip wide even when the tire travels almost sideways.
        const blend = side * 0.65, inv = hw * blend / Math.sqrt(dist2);
        const sign = dz * lat.x - dx * lat.z < 0 ? -1 : 1;
        cur.lx = cur.lx * (1 - blend) + sign * dz * inv;
        cur.lz = cur.lz * (1 - blend) - sign * dx * inv;
        const i = this.head; this.head = (this.head + 1) % this.max;
        const P = this.pos, b = i * 12;
        P[b] = L.x + L.lx; P[b + 1] = L.y + L.ly; P[b + 2] = L.z + L.lz;
        P[b + 3] = L.x - L.lx; P[b + 4] = L.y - L.ly; P[b + 5] = L.z - L.lz;
        P[b + 6] = cur.x + cur.lx; P[b + 7] = cur.y + cur.ly; P[b + 8] = cur.z + cur.lz;
        P[b + 9] = cur.x - cur.lx; P[b + 10] = cur.y - cur.ly; P[b + 11] = cur.z - cur.lz;
        const A = this.alpha; A[i * 4] = A[i * 4 + 1] = L.a; A[i * 4 + 2] = A[i * 4 + 3] = cur.a;
        written++;
      }
      last[w.i] = cur;
    }
    if (!written) return;
    const count = Math.min(written, this.max), tail = Math.min(count, this.max - first);
    // Draw only as far as marks have ever been laid.
    this.used = Math.max(this.used, Math.min(this.max, first + count));
    this.geo.setDrawRange(0, this.used * 6);
    for (const attribute of [this.geo.attributes.position, this.geo.attributes.alpha]) {
      const stride = 4 * attribute.itemSize;
      attribute.addUpdateRange(first * stride, tail * stride);
      if (count > tail) attribute.addUpdateRange(0, (count - tail) * stride);
      attribute.needsUpdate = true;
    }
  }
  clear() {
    this.used = 0;
    this.geo.setDrawRange(0, 0);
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
    this.floor = new Float32Array(max);
    this.duration = new Float32Array(max);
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
        varying float leaf;
        void main() {
          vc = pcol;
          va = psize < 0.0 ? -palpha : palpha;
          leaf = psize < -0.055 ? 1.0 : 0.0;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(abs(psize) * scale / max(0.1, -mv.z), 1.0, 180.0);
          gl_Position = va == 0.0 ? vec4(2.0,2.0,2.0,1.0) : projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vc;
        varying float va, leaf;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          if (leaf > 0.5) c.y = (c.y + c.x * 0.55) * 2.3;
          float q = max(0.0, 1.0 - dot(c,c) * 4.0);
          float a = va < 0.0 ? -va * min(1.0, q * 6.0) : va * q * q;
          if (a < 0.003) discard;
          gl_FragColor = vec4(vc, a);
        }`,
    });
    this.mat = mat;
    this.pts = new THREE.Points(g, mat); this.pts.frustumCulled = false;
    scene.add(this.pts);
    this.geo = g; this.head = 0; this.colorChanged = false;
  }
  emit(x, y, z, vx, vy, vz, size, r, gcol, b, alpha, duration = 2.2, floor = y) {
    const i = this.head; this.head = (this.head + 1) % this.max;
    this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3);
    this.floor[i] = floor; this.duration[i] = duration;
    this.life[i] = 1; this.size[i] = size; this.col.set([r, gcol, b], i * 3); this.a[i] = alpha;
    this.colorChanged = true;
    this._a0 = this._a0 || new Float32Array(this.max); this._a0[i] = alpha;
    this._s0 = this._s0 || new Float32Array(this.max); this._s0[i] = size;
  }
  // Negative size selects solid fragments in the same point batch.
  spawn(car, dt, weight = 1, dirt) {
    for (const w of car.wheels) {
      if (!w.contact) continue;
      const rough = loose(w), s = w.slipVel, p = w.cp;
      const load = unit(w.Fz / 2500), power = Number.isFinite(w.fx) ? unit(heat(w) / 34000) : unit((s - 4) / 7);
      const spin = w.omega * w.Rl || 0;
      const carry = dirt?.[w.i] || 0;
      const dust = rough || (carry > 0.04 && s < 3);
      const rate = dust ? unit((car.speed + Math.abs(spin) * 0.45 - 2) / 26) * 78 * load * (rough ? 1 : carry * 0.4)
        : unit((s - 2.8) / 5) * (10 + 43 * power) * load;
      const count = Math.floor(rate * dt * weight + Math.random());
      const wake = Math.min(12, car.speed * 0.23);
      const vx = car.vel.x * 0.32 - (car.fwd?.x || 0) * wake - (w.lat?.x || 0) * (w.Vy || 0) * 0.18;
      const vz = car.vel.z * 0.32 - (car.fwd?.z || 0) * wake - (w.lat?.z || 0) * (w.Vy || 0) * 0.18;
      for (let k = 0; k < count; k++) {
        const spread = dust ? 3 : 1.6;
        const x = vx + (Math.random() - 0.5) * spread, z = vz + (Math.random() - 0.5) * spread;
        if (dust) {
          const grass = w.surf === 2;
          this.emit(p.x,p.y+0.12,p.z,x,0.7+Math.random(),z,0.7,grass?0.48:0.72,grass?0.44:0.62,grass?0.29:0.46,0.32,1.55);
        } else {
          this.emit(p.x,p.y+0.14,p.z,x,0.5+Math.random()*0.6,z,0.48+power*0.3,0.86,0.86,0.88,0.12+power*0.29);
        }
      }
      if (!dirt) continue;
      const curb = w.surf === 1 && w.sv < -0.35;
      const bits = rough ? rate * 0.65 : curb ? 32 : power * unit((s - 5) / 5) * 12;
      if (bits > 0 && Math.random() < bits * dt * weight) {
        const kick = Math.max(-16, Math.min(16, spin * 0.45));
        const grass = w.surf === 2, stone = w.surf === 3 || curb;
        this.emit(p.x,p.y+0.06,p.z,scatter(vx)-w.fwd.x*kick,1+Math.random()*3,scatter(vz)-w.fwd.z*kick,
          grass?-0.065:stone?-0.045:-0.028,grass?0.27:stone?0.52:0.08,grass?0.42:stone?0.43:0.07,grass?0.09:stone?0.34:0.06,0.95,1,p.y);
      }
    }
  }
  update(car, dt, viewH) {
    this.spawn(car, dt);
    this.advance(dt, viewH);
  }
  advance(dt, viewH, wakes) {
    this.wakeFrame = ((this.wakeFrame || 0) + 1) % (wakes?.length || 1);
    if (viewH != null) this.mat.uniforms.scale.value = viewH * 0.9;
    let moving = false, cleared = false;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) {
        if (this.a[i] !== 0) { this.a[i] = 0; cleared = true; }
        continue;
      }
      moving = true;
      this.life[i] -= dt / this.duration[i];
      const b = i * 3;
      if (this._s0[i] < 0) {
        this.v[b+1] -= 9.81 * dt;
        this.p[b] += this.v[b]*dt; this.p[b+1] += this.v[b+1]*dt; this.p[b+2] += this.v[b+2]*dt;
        if (this.p[b+1] < this.floor[i]) {
          this.p[b+1] = this.floor[i]; this.v[b+1] *= -0.32; this.v[b] *= 0.56; this.v[b+2] *= 0.56;
        }
        this.a[i] = this._a0[i] * unit(this.life[i] * 4);
        continue;
      }
      // Sample one nearby wake per puff per frame, independent of grid size.
      if (wakes?.length && this.life[i] < 0.94) {
        const car = wakes[(i + this.wakeFrame) % wakes.length];
        const dx = this.p[b] - car.pos.x, dz = this.p[b+2] - car.pos.z;
        const behind = -(dx * car.fwd.x + dz * car.fwd.z);
        const side = dx * car.left.x + dz * car.left.z;
        if (behind > 0 && behind < 9 && Math.abs(side) < 2.5 && Math.abs(this.p[b+1] - car.pos.y) < 2) {
          const amount = unit(dt * wakes.length * 2) * (1 - behind / 9);
          this.v[b] += (car.vel.x * 0.22 + car.left.x * side - this.v[b]) * amount;
          this.v[b+2] += (car.vel.z * 0.22 + car.left.z * side - this.v[b+2]) * amount;
          this.v[b+1] += amount * 0.6;
        }
      }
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
    this.seen = new WeakSet(); this.head = 0; this.acc = 0; this.flash = 0;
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
  spawn(car, dt, weight = 1, state = this) {
    const wc = car.wallContact;
    const gy = car.pos.y - (car.spec ? car.spec.cgHeight : 0.45) + 0.03;
    if (wc && wc.t > 0 && car.speed > 4) {
      // rate grows with sliding speed; sparks fly on along the car's motion, kicked off the barrier
      state.acc += Math.min(520, wc.vt * 14 + (car.wallHit || 0) * 180) * dt * weight;
      const n = Math.floor(state.acc); state.acc -= n;
      if (n) this.emitAt(wc.x, wc.y, wc.z, car.vel.x * 0.8 + wc.nx * 2.5, 0.8, car.vel.z * 0.8 + wc.nz * 2.5, n, gy);
      this.flash = Math.max(this.flash, Math.min(1, wc.vt / 18));
      this.glow.position.set(wc.x, wc.y, wc.z);
      this.light.position.set(wc.x + wc.nx * 0.4, wc.y + 0.3, wc.z + wc.nz * 0.4);
    }
    const hit = car.impactFx;
    if (hit && !this.seen.has(hit)) {
      this.seen.add(hit);
      this.emitAt(hit.x, hit.y, hit.z, car.vel.x * 0.6, 0.8, car.vel.z * 0.6,
        Math.ceil(Math.min(60, hit.imp * 4) * weight), gy);
    }
    if (car.speed < 7) return;
    // Approximate floor contact past the bump stop, not a new collision force.
    for (const w of car.wheels || []) {
      if (!w.contact || loose(w)) continue;
      const scrape = unit((w.sBump - w.s + w.defl - 0.022) / 0.025);
      if (scrape > 0 && Math.random() < scrape * dt * 45 * weight) {
        const p = w.cp;
        this.emitAt(p.x - w.hp.x * car.left.x * 0.5, p.y + 0.05, p.z - w.hp.x * car.left.z * 0.5,
          car.vel.x * 0.45, 0.4, car.vel.z * 0.45, 4, p.y);
      }
    }
  }
  update(car, dt) {
    this.spawn(car, dt);
    this.advance(dt);
  }
  advance(dt) {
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

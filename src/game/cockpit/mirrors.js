// Room and door mirrors. Each is a window onto the street behind, drawn in turn at a low resolution.
import * as THREE from 'three';

const U = new THREE.Vector3(), M = new THREE.Matrix4();

// Mirror the rear-facing image. Project its rays onto the road and measure
// their distance from the turning centre at the rear axle. The expanded
// equations also cover straight backing without dividing by steering angle.
class RearMonitor {
  constructor(screen, image) {
    this.screen = screen;
    this.map = screen.material;
    this.video = new THREE.ShaderMaterial({
      uniforms: { image: { value: image }, path: { value: new THREE.Vector3() } },
      vertexShader: `
        varying vec2 picture;
        void main() {
          picture = vec2(1.-uv.x,uv.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }`,
      fragmentShader: `
        varying vec2 picture;
        uniform sampler2D image;
        uniform vec3 path;
        void main() {
          vec3 col = min(texture2D(image,picture).rgb, vec3(1.6)) * .82;
          vec2 ray = (picture-.5) * vec2(16.,9.) / 5.8;
          float down = sin(.45) - ray.y*cos(.45);
          vec2 p = vec2(ray.x, cos(.45)+ray.y*sin(.45)) * .745 / max(.001,down);
          float k = path.x, w = path.y, rear = path.z;
          float curve = p.x - .5*k*(dot(p,p)+2.*rear*p.y-w*w);
          if (down>0. && p.y>.4 && p.y<4.1) {
            float edge = abs(abs(curve)-w);
            float bar = min(abs(p.y-.5),min(abs(p.y-1.5),abs(p.y-3.)));
            float mark = min(edge,abs(curve)<w ? bar : 100.);
            vec3 tint = p.y<.8 ? vec3(1.,.04,.01) : p.y<2. ? vec3(1.,.72,.01) : vec3(.02,.9,.28);
            col = mix(col,tint,1.-smoothstep(.018,.035+.006*p.y,mark));
          }
          gl_FragColor = vec4(col,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
  }
  update(car) {
    const active = car?.lever === 'R' || car?.gear === -1;
    this.screen.material = active ? this.video : this.map;
    if (active) {
      const { wheelbase, dims } = car.spec;
      const steer = (car.wheels[0].steer + car.wheels[1].steer) / 2;
      this.video.uniforms.path.value.set(Math.tan(steer) / wheelbase, dims[1] / 2, (dims[0] - wheelbase) / 2);
    }
    return active;
  }
  dispose() { this.video.dispose(); }
}

// The outline of a glass, rounded like its housing, with the picture laid over it. +X of the car is the right edge of the picture.
function glass(w, h, power) {
  const n = 40, P = [0, 0, 0], T = [.5, .5], I = []; for (let i = 0; i < n; i++) { const t = i / n * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t), x = w / 2 * Math.sign(c) * Math.abs(c) ** (2 / power), y = h / 2 * Math.sign(s) * Math.abs(s) ** (2 / power); P.push(x, y, 0); T.push(x / w + .5, y / h + .5); I.push(0, 1 + (i + 1) % n, 1 + i); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); g.computeVertexNormals(); return g;
}

export class Mirrors {
  constructor(renderer, scene, cabin, own, { level = 'high' } = {}) {
    this.renderer = renderer; this.scene = scene; this.cabin = cabin; this.own = own; const k = level === 'high' ? 1 : level === 'mid' ? .7 : .5, { mirrors: [room], door: d } = cabin.head; this.turn = 0; this.list = []; this.surfaces = [];
    const make = (name, w, h, px, every, seat) => { const rt = new THREE.WebGLRenderTarget(Math.round(px * k), Math.round(px * k * h / w), { type: THREE.HalfFloatType, samples: level === 'high' ? 4 : level === 'mid' ? 2 : 0 }), cam = new THREE.PerspectiveCamera(); cam.matrixAutoUpdate = false; const m = { name, w, h, rt, cam, local: new THREE.Matrix4(), every, ready: false, ...seat }; if (name !== 'reverse') this.list.push(m); return m; };
    // The rear camera uses the same render budget as one of the door mirrors.
    if (cabin.cluster.screen) {
      const camera = this.reverse = make('reverse', 16, 9, 512, 1, {
        R: new THREE.Matrix4().makeRotationX(-.45),
        at: new THREE.Vector3(0, .86, -2.12), near: .08, far: 250, D: 5.8,
      });
      this.monitor = new RearMonitor(cabin.cluster.screen, camera.rt.texture);
    }
    const mat = (m, tint = 0xc9ced0) => { const k = new THREE.MeshBasicMaterial({ map: m.rt.texture, color: tint, fog: false }); k.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb=min(diffuseColor.rgb,vec3(1.6));'); }; k.customProgramCacheKey = () => 'town-mirror'; return k; }, put = (geo, material, matrix) => { const o = new THREE.Mesh(geo, material); o.matrixAutoUpdate = false; o.matrix.copy(matrix); this.surfaces.push(o); cabin.scene.add(o); return o; };
    // Room mirror: a flat glass, seen from where the driver's eyes are.
    const R = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(room.pitch, room.yaw, 0, 'YXZ')), w = room.w * .955, h = room.h * .955; this.room = make('room', w, h, 800, 2, { flat: true, at: new THREE.Vector3().fromArray(room.c), R, near: 0, far: 3000 }); const face = new THREE.Matrix4().copy(R).setPosition(new THREE.Vector3(0, 0, -.0037).applyMatrix4(R).add(this.room.at)); const g = glass(w, h, 4.2); put(g, mat(this.room), face);
    // Door mirrors: slightly domed, so they show more than their size. The rim of the car stays in view at the inner edge.
    this.doors = [-1, 1].map((s) => { const at = new THREE.Vector3(s * d.x, d.y, d.z - .038), gw = d.w * 2 * .93, gh = d.h * 2 * .93, fov = s < 0 ? 25 : 28, yaw = -s * .145, D = gw / 2 / Math.tan(fov * Math.PI / 360), m = make(s < 0 ? 'right' : 'left', gw, gh, 400, 1, { flat: false, at, near: D + .47, far: 3000 }); m.R = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-.050, yaw, 0, 'YXZ')); m.D = D; const q = glass(gw, gh, 3.6), lean = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(.05, s * .10, 0, 'YXZ')).setPosition(at); put(q, mat(m), lean); return m; });
    // The left mirror lies outside the view ahead: a small picture of it at the edge of the screen.
    this.inset = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { map: { value: this.doors[1].rt.texture }, uBox: { value: new THREE.Vector4() }, uAspect: { value: 1.3 } }, transparent: true, depthTest: false, depthWrite: false, toneMapped: true, vertexShader: 'uniform vec4 uBox; varying vec2 vP; void main(){ vP=position.xy; gl_Position=vec4(uBox.xy+position.xy*uBox.zw,0.,1.); }', fragmentShader: `uniform sampler2D map; uniform float uAspect; varying vec2 vP; void main(){ vec2 p=vP*vec2(uAspect,1.),b=vec2(uAspect,1.); vec2 q=abs(p)-b+.42; float d=length(max(q,0.))+min(max(q.x,q.y),0.)-.42,e=fwidth(d); vec3 c=texture2D(map,vec2(.5-vP.x*.5/.94,.5+vP.y*.5/.94)).rgb*.82; c=min(c,vec3(1.4)); float rim=smoothstep(-.075-e,-.075+e,d); c=mix(c,vec3(.018),rim); gl_FragColor=vec4(c,smoothstep(e,-e,d)); #include <tonemapping_fragment>\n #include <colorspace_fragment>\n }`.replace('; #include', ';\n #include') })); this.inset.frustumCulled = false; this.inset.renderOrder = 50; this.inset.visible = false; this.surfaces.push(this.inset); cabin.scene.add(this.inset);
  }
  // Which pictures are needed for what can be seen. `yaw`: how far the head is turned to the left.
  wanted(yaw, inset, car) { const L = []; if (this.monitor?.update(car)) L.push(this.reverse); if (yaw > -.75 && yaw < 1.35) L.push(this.room); if (yaw < .28 && yaw > -1.9) L.push(this.doors[0]); if (inset || yaw > .3 && yaw < 2) L.push(this.doors[1]); return L; }
  // Draws the next picture. The shadows of the frame are used again as they are.
  step(frame, eye, list) {
    if (!list.length) return;
    let m = list.find(k => !k.ready);
    if (!m) {
      // Spend every other frame on the rear view while parking.
      const reversing = list[0] === this.reverse;
      const focus = reversing ? this.reverse : this.room;
      if (list.length > 1 && list.includes(focus)) {
        const others = list.filter(camera => camera !== focus);
        m = this.turn % 2 === 0 ? focus : others[(this.turn >> 1) % others.length];
      } else m = list[this.turn % list.length];
      this.turn++;
    }
    const { renderer: r, cabin } = this, c = m.cam, L = m.local.copy(m.R); let z;
    if (m.flat) { const n = U.set(0, 0, -1).transformDirection(m.R), k = (eye.x - m.at.x) * n.x + (eye.y - m.at.y) * n.y + (eye.z - m.at.z) * n.z, x = eye.x - 2 * k * n.x, y = eye.y - 2 * k * n.y, e = eye.z - 2 * k * n.z; L.setPosition(x, y, e); const v = U.copy(m.at).applyMatrix4(M.copy(L).invert()); z = -v.z; c.projectionMatrix.makePerspective(v.x - m.w / 2, v.x + m.w / 2, v.y + m.h / 2, v.y - m.h / 2, z, m.far); }
    else { const back = m === this.reverse ? m.at : U.set(0, 0, m.D).transformDirection(m.R).multiplyScalar(m.D).add(m.at); L.setPosition(back); const a = m.near / m.D; c.projectionMatrix.makePerspective(-m.w / 2 * a, m.w / 2 * a, m.h / 2 * a, -m.h / 2 * a, m.near, m.far); }
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); c.matrix.multiplyMatrices(frame, L); c.matrixWorld.copy(c.matrix); c.matrixWorldInverse.copy(c.matrixWorld).invert(); c.position.setFromMatrixPosition(c.matrix); c.far = m.far; const auto = r.shadowMap.autoUpdate, hidden = this.own.hidden; r.shadowMap.autoUpdate = false; this.inset.visible = false;
    try { this.own.inside(m.flat || m === this.reverse); r.setRenderTarget(m.rt); r.render(this.scene, c); if (m.flat) { c.matrix.copy(L); c.matrixWorld.copy(L); c.matrixWorldInverse.copy(L).invert(); cabin.draw(c); } } finally { this.own.inside(hidden); r.shadowMap.autoUpdate = auto; r.setRenderTarget(null); m.ready = true; }
  }
  // Place of the small picture: from the left and lower edge, as shares of the screen height.
  place(show, aspect, { x = .03, y = .03, h = .215 } = {}) { const i = this.inset, m = this.doors[1]; i.visible = show && m.ready; const hy = h, hx = h * m.w / m.h / aspect; i.material.uniforms.uAspect.value = m.w / m.h; i.material.uniforms.uBox.value.set(-1 + x * 2 / aspect + hx, -1 + y * 2 + hy, hx, hy); }
  dispose() { for (const m of this.list) m.rt.dispose(); this.reverse?.rt.dispose(); this.monitor?.dispose(); for (const m of this.surfaces) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); } }
}

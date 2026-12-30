import { DriverArms } from './driver.js';
// The 86 GT interior uses the local frame defined in gt86.js. It is drawn
// over the road using the same sky, sun and exterior shadows.
import * as THREE from 'three';
import { Cluster } from './cluster.js';

const ORDER = ['P', 'R', 'N', 'D'], SLOT = [.17, .09, .02, -.06];

export async function fetchCabin(base, signal) {
  const got = async (url) => { const r = await fetch(url, { signal }); if (!r.ok) throw new Error(url + ' ' + r.status); return r; };
  const [buf, light] = await Promise.all([got(base + 'cabin.bin').then((r) => r.arrayBuffer()), got(base + 'cabin-light.webp').then((r) => r.blob()).then((b) => createImageBitmap(b, { imageOrientation: 'flipY', colorSpaceConversion: 'none' }))]);
  const n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))); let at = 4 + n; const take = (T, k) => { const a = new T(buf, at, k); at += Math.ceil(k * T.BYTES_PER_ELEMENT / 4) * 4; return a; };
  const p = Float32Array.from(take(Int16Array, head.v * 3), (v) => v / 15000); return { head, light, p, np: take(Int8Array, head.v * 4), uv: take(Uint16Array, head.v * 2), index: take(head.v > 65535 ? Uint32Array : Uint16Array, head.i) };
}

// Two small tiles in one texture: the grain of moulded plastic (rg) and the weave of cloth (ba), as slopes.
function drawGrain() {
  const N = 256, C = 30, h = [new Float32Array(N * N), new Float32Array(N * N)], rnd = (i, j, k) => { const v = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v); }, data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / N * C, v = y / N * C, i = Math.floor(u), j = Math.floor(v); let a = 9, b = 9; for (let dj = -1; dj < 2; dj++) for (let di = -1; di < 2; di++) { const p = (i + di + C) % C, q = (j + dj + C) % C, d = Math.hypot(i + di + rnd(p, q, 1) - u, j + dj + rnd(p, q, 2) - v); if (d < a) { b = a; a = d; } else if (d < b) b = d; } h[0][y * N + x] = Math.min(1, (b - a) * 2.4); const s = x / N * 24, t = y / N * 24, over = (Math.floor(s) + Math.floor(t)) % 2; h[1][y * N + x] = (over ? Math.sin((s % 1) * Math.PI) * .6 + .4 * Math.sin((t % 1) * Math.PI) : Math.sin((t % 1) * Math.PI) * .6 + .4 * Math.sin((s % 1) * Math.PI)) + .25 * rnd(x, y, 5); }
  const at = (a, x, y) => a[(y + N) % N * N + (x + N) % N], enc = (v) => Math.max(0, Math.min(255, Math.round(127.5 + v * 127.5))); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = (y * N + x) * 4; h.forEach((a, k) => { data[o + k * 2] = enc((at(a, x - 1, y) - at(a, x + 1, y)) * .9); data[o + k * 2 + 1] = enc((at(a, x, y - 1) - at(a, x, y + 1)) * .9); }); }
  const t = new THREE.DataTexture(data, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

const COMMON = `
varying vec3 vOwn,vOwnN,vCar; varying vec2 vLm; flat varying float vPart; flat varying vec3 vGx,vGy,vGz;
uniform sampler2D uLight,uGrain; uniform mat4 uStreet; uniform highp sampler2DShadow uShade; uniform vec4 uShadeInfo; uniform vec3 uSun,uPaint; uniform float uOpen,uHeading;
float cRough,cMetal,cGrain,cWeave;
// 0 soft pad, 1 hard plastic, 2 light trim, 3 gloss, 4 satin metal, 5 cloth, 6 rubber, 7 leather, 8 paint, 9 carpet, 10 lamp
const vec3 TONE[12]=vec3[12](vec3(.030,.030,.032),vec3(.040,.040,.043),vec3(.063,.062,.068),vec3(.007,.007,.008),vec3(.50,.50,.51),vec3(.050,.051,.056),vec3(.012),vec3(.021,.021,.022),vec3(.8),vec3(.022,.022,.024),vec3(.62,.60,.53),vec3(.58,.013,.009));
const float ROUGH[12]=float[12](.82,.56,.97,.07,.33,.98,.62,.50,.30,1.,.35,.63);
// Sun and shade of the street at this point, looked up beyond the car's own roof.
float streetLight(){
  vec4 c=uStreet*vec4(vCar+uSun*2.7,1.); vec3 q=c.xyz/c.w; if(min(q.x,q.y)<.002||max(q.x,q.y)>.998||q.z>1.) return 1.;
  float phi=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2831853,s=0.; for(int i=0;i<4;i++){ float r=sqrt((float(i)+.5)*.25)*uShadeInfo.z,a=float(i)*2.3999632+phi; s+=textureLod(uShade,vec3(q.xy+vec2(cos(a),sin(a))*r*uShadeInfo.xy,q.z-uShadeInfo.w),0.); } return s*.25;
}
// How much of the street a ray inside the car sees: through a side window, the windscreen or the rear window.
float opening(vec3 p, vec3 r, float k){
  vec3 q; float best=1e3,o=0.,t=((r.x>0.?.75:-.75)-p.x)/(abs(r.x)<1e-3?1e-3:r.x); if(t>0.){ best=t; q=p+r*t; o=smoothstep(.93-k,.93+k,q.y)*(1.-smoothstep(1.37-k,1.37+k,q.y))*smoothstep(-.96-k,-.96+k,q.z)*(1.-smoothstep(-k,k,q.z-.9+(q.y-.93)*1.45))*smoothstep(.05-k,.05+k+.01,abs(q.z+.425)); }
  if(r.y>0.){ t=(1.40-p.y)/r.y; if(t<best){ best=t; o=0.; } } else { t=(.55-p.y)/min(r.y,-1e-3); if(t<best){ best=t; o=0.; } }
  float d=dot(r.yz,vec2(.866,.5)); t=dot(vec2(.97,1.04)-p.yz,vec2(.866,.5))/d; if(d>0.&&t<best){ best=t; q=p+r*t; o=smoothstep(.96-k,.96+k,q.y)*(1.-smoothstep(1.36-k,1.36+k,q.y)); }
  d=dot(r.yz,vec2(.770,-.638)); t=dot(vec2(.945,-1.6)-p.yz,vec2(.770,-.638))/d; if(d>0.&&t<best){ q=p+r*t; o=smoothstep(.95-k,.95+k,q.y)*(1.-smoothstep(1.35-k,1.35+k,q.y)); }
  return o;
}
vec2 grainAt(vec2 p, vec2 k){ vec4 g=texture2D(uGrain,p)*2.-1.; return g.xy*k.x+g.zw*k.y; }
`;

function cabinMaterial(shared, open) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }), own = { uOpen: { value: open } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, own);
    sh.vertexShader = 'attribute float part; attribute vec2 lm; uniform mat4 uFrame; varying vec3 vOwn,vOwnN,vCar; varying vec2 vLm; flat varying float vPart; flat varying vec3 vGx,vGy,vGz;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vOwn=position; vOwnN=normal; vPart=part*127.; vLm=lm; vCar=(modelMatrix*vec4(position,1.)).xyz; vGx=normalMatrix[0]; vGy=normalMatrix[1]; vGz=normalMatrix[2];')
      // Clouds pass over the car as over everything else.
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n #ifdef USE_FOG\n vFogWorld=(uFrame*vec4(vCar,1.)).xyz;\n #endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + COMMON)
      .replace('#include <color_fragment>', `{ int k=int(vPart+.5); vec3 tone=TONE[k]; cRough=ROUGH[k]; cMetal=k==4?.92:0.; cGrain=k==0?1.:k==1?.62:k==7?.42:0.; cWeave=k==2?.5:k==5?1.:k==9?1.6:0.;
        if(k==5){ float a=abs(abs(vOwn.x)-.37); tone=mix(tone,vec3(.32,.013,.009),smoothstep(.128,.138,a)); } if(k==3 && vOwn.x>.144 && vOwn.x<.571 && vOwn.y>.81 && vOwn.y<.92 && vOwn.z>.604 && vOwn.z<.632) {
          vec2 tile = mat2(.707,.707,-.707,.707) * vOwn.xy * 330.;
          float weave=mod(floor(tile.x)+floor(tile.y),2.);
          float thread=mix(fract(tile.x),fract(tile.y),weave);
          tone=vec3(.024,.026,.029)*(.56+.44*sin(thread*3.14159)+.46*weave); cRough=.34;
        }
        if(k==8) tone=uPaint; diffuseColor.rgb=tone; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=cRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=cMetal;')
      .replace('#include <normal_fragment_maps>', `if(cGrain+cWeave>0.){ vec3 w=pow(abs(vOwnN),vec3(4.)); w/=w.x+w.y+w.z; vec2 k=vec2(cGrain,cWeave)*.34; float s=cGrain>0.?17.:21.; vec2 a=grainAt(vOwn.zy*s,k)*w.x,b=grainAt(vOwn.xz*s,k)*w.y,c=grainAt(vOwn.xy*s,k)*w.z; vec3 d=vec3(b.x+c.x,a.y+c.y,a.x+b.y); normal=normalize(normal+d.x*vGx+d.y*vGy+d.z*vGz); }`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n if(vPart>7.5&&vPart<8.5) material.specularColor=material.specularColorBlended=vec3(.05); float street=streetLight();')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', '$&\n directLight.color*=street*mix(.8,1.,uOpen);'))
      .replace('#include <aomap_fragment>', `{
        // Daylight that comes in through the windows was worked out beforehand; the sky gives its colour.
        float sky=texture2D(uLight,vLm).r; sky*=sky*1.2; vec3 up=normalize(normal+1.1*(viewMatrix*vec4(0.,1.,0.,0.)).xyz),amb=(getIBLIrradiance(up)*.55+getIBLIrradiance(normal)*.45)*RECIPROCAL_PI*mix(.86,1.,street); amb=mix(amb,vec3(dot(amb,vec3(.2126,.7152,.0722))),.45)*mix(2.65,1.,uOpen);
        reflectedLight.indirectDiffuse=diffuseColor.rgb*(1.-cMetal)*amb*sky; reflectedLight.directDiffuse+=diffuseColor.rgb*(1.-cMetal)*vec3(1.,.95,.88)*.057*street*(1.-uOpen);
        vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix); float seen=mix(opening(vCar,ray,.012+.34*cRough*cRough),1.,uOpen),houses=mix(.36,1.,smoothstep(.0,.34,ray.y));
        if(cRough>.6) seen=mix(seen,min(1.,sky*1.5),.8*(1.-uOpen)); vec3 f=mix(vec3(.04),diffuseColor.rgb,cMetal);
        reflectedLight.indirectSpecular=reflectedLight.indirectSpecular*seen*houses+f*amb*(1.-seen)*(ray.y>0.?.17:.03);
      }`)
      .replace('#include <emissivemap_fragment>', 'if(vPart>9.5&&vPart<10.5) totalEmissiveRadiance+=vec3(.10,.098,.09);').replace('#include <fog_fragment>', '');
  };
  m.customProgramCacheKey = () => 'town-cabin'; m.shadowSide = THREE.DoubleSide; return m;
}

export class Cabin {
  constructor(data, { renderer, world, day, navi, paint = 0xeceeec, low = false }) {
    const { head, p, np, uv, index } = data; this.head = head; this.renderer = renderer; this.day = day; this.world = world; const scene = this.scene = new THREE.Scene(), junk = this.junk = []; scene.environment = world.environment; scene.environmentIntensity = world.environmentIntensity; scene.fog = world.fog; this.camera = new THREE.PerspectiveCamera(60, 1, .02, 14); this.camera.matrixAutoUpdate = false;
    const light = new THREE.Texture(data.light); light.flipY = false; light.generateMipmaps = false; light.minFilter = THREE.LinearFilter; light.needsUpdate = true; const grain = drawGrain(), sun = day.sun; junk.push(light, grain);
    const U = this.uniforms = { uLight: { value: light }, uGrain: { value: grain }, uStreet: { value: new THREE.Matrix4() }, uFrame: { value: new THREE.Matrix4() }, uShade: { value: null }, uShadeInfo: { value: new THREE.Vector4(1 / sun.shadow.mapSize.x, 1 / sun.shadow.mapSize.y, 1.9, .00016) }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uPaint: { value: new THREE.Color(paint) } };
    const pos = new THREE.BufferAttribute(p, 3), pack = new THREE.InterleavedBuffer(np, 4), nor = new THREE.InterleavedBufferAttribute(pack, 4, 0, true), part = new THREE.InterleavedBufferAttribute(pack, 1, 3, true), lm = new THREE.BufferAttribute(uv, 2, true), inner = cabinMaterial(U, 0), outer = cabinMaterial(U, 1); junk.push(inner, outer);
    const piece = (name) => { const [a, n] = head.groups[name], g = new THREE.BufferGeometry(); g.setAttribute('position', pos); g.setAttribute('normal', nor); g.setAttribute('part', part); g.setAttribute('lm', lm); g.setIndex(new THREE.BufferAttribute(index.slice(a, a + n), 1)); const m = new THREE.Mesh(g, name === 'outside' ? outer : inner); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; junk.push(g); return m; };
    const hinge = (mesh, x, y, z) => { const g = new THREE.Group(), k = new THREE.Group(); g.position.set(x, y, z); k.position.set(-x, -y, -z); k.add(mesh); g.add(k); scene.add(g); return g; };
    this.body = piece('body'); this.outside = piece('outside'); scene.add(this.body, this.outside); const w = this.wheel = new THREE.Group(), W = head.wheel; w.position.fromArray(W.c); w.rotation.order = 'XYZ'; w.rotation.x = W.tilt; this.rim = piece('wheel'); w.add(this.rim); scene.add(w); this.axis = new THREE.Vector3(0, -Math.sin(W.tilt), Math.cos(W.tilt)); const root = new THREE.Vector3().fromArray(W.c).addScaledVector(this.axis, .068);
    this.turn = hinge(piece('turn'), root.x, root.y, root.z); this.wipe = hinge(piece('wipe'), root.x, root.y, root.z); this.lever = new THREE.Group(); this.lever.position.fromArray(head.lever); this.lever.add(piece('lever')); scene.add(this.lever);
    // The sun once more, close to the car, so that pillars and roof throw sharp shadows on the dashboard.
    const s = this.sun = new THREE.DirectionalLight(sun.color, sun.intensity), c = s.shadow.camera; s.castShadow = true; s.shadow.mapSize.setScalar(low ? 512 : 1024); c.left = c.bottom = -1.5; c.right = c.top = 1.5; c.near = .5; c.far = 6.5; s.shadow.bias = -.0006; s.shadow.normalBias = .003; s.shadow.radius = 1.6; s.target.position.set(0, .85, .2); scene.add(s, s.target);
    this.cluster = new Cluster(head, navi, this.rim); scene.add(this.cluster.group); junk.push(this.cluster); this.angle = 0; this.stalk = 0; this.slot = SLOT[0]; this.M = new THREE.Matrix4(); this.I = new THREE.Matrix4(); this.p = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.sunCar = U.uSun.value;
    // Drawn into the nearest hundredth of the depth range, in front of the whole street, but not while the shadows are made.
    this.arms = new DriverArms(scene, this.wheel); junk.push(this.arms);
    const gl = renderer.getContext(); scene.traverse((o) => { if (o.isMesh) { const old = o.onBeforeRender; o.onBeforeRender = (...a) => { old?.apply(o, a); gl.depthRange(0, .01); }; } });
  }
  // Follow the car: `frame` is its place in the town.
  update(dt, frame, car, driver, info) {
    const U = this.uniforms, { sunDir } = this.day; this.I.copy(frame).invert(); U.uFrame.value.copy(frame); this.sunCar.copy(sunDir).transformDirection(this.I); this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunCar, 3.4); const e = frame.elements; this.scene.environmentRotation.set(0, -Math.atan2(e[8], e[10]), 0);
    const steer = driver?.wheel ?? car.input.steer * car.spec.maxSteer;
    this.rim.rotation.z = -steer * car.spec.steerRatio;
    this.arms.update(dt, this.rim.rotation.z, driver?.steeringActive);
    const k = 1 - Math.exp(-dt * 16); this.stalk += ((driver?.side || 0) - this.stalk) * k; this.turn.quaternion.setFromAxisAngle(this.axis, -this.stalk * .115); this.slot += (SLOT[ORDER.indexOf(car.lever || (car.gear < 0 ? 'R' : car.gear ? 'D' : 'N'))] - this.slot) * k; this.lever.rotation.x = this.slot; this.cluster.update(dt, car, driver, info);
  }
  // Look at it through the eyes that look at the street.
  see(camera) { const c = this.camera; c.matrix.multiplyMatrices(this.I, camera.matrixWorld); c.matrix.decompose(c.position, c.quaternion, c.scale); c.matrixWorldNeedsUpdate = true; if (c.fov !== camera.fov || c.aspect !== camera.aspect) { c.fov = camera.fov; c.aspect = camera.aspect; c.updateProjectionMatrix(); } }
  // Draws over what the target already holds.
  draw(camera = this.camera) {
    const r = this.renderer, auto = r.autoClear, map = this.day.sun.shadow.map; if (!map) return; const U = this.uniforms; U.uShade.value = map.depthTexture || map.texture; U.uStreet.value.multiplyMatrices(this.day.sun.shadow.matrix, U.uFrame.value); r.autoClear = false; try { r.render(this.scene, camera); } finally { r.autoClear = auto; r.getContext().depthRange(0, 1); }
  }
  dispose() { for (const j of this.junk) j.dispose(); this.sun.shadow.map?.dispose(); }
}

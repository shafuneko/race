// Photographic daylight: a CC0 HDR sky (Poly Haven) lights the scene and is drawn as the sky,
// with height fog / aerial perspective that matches the sky's own horizon colour.
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

// Weather presets. The HDR supplies sky colour, cloud and the sun position;
// the numbers here only balance the analytic sun against the image-based fill.
export const WEATHER = {
  clear: { jp: '晴れ時々くもり', hdr: 'sky/kloofendal_48d_partly_cloudy_puresky.hdr', sun: 3.1, sunColor: 0xfff1df, env: 0.95, sky: 1.0, exposure: 0.92,
    fog: 0.00062, fall: 1 / 260, inscatter: 0.55, fogTint: [1.0, 1.0, 1.0], grade: { sat: 0.9, con: 1.04, lift: 0.012, toe: 0.06 } },
  overcast: { jp: 'くもり', hdr: 'sky/kloofendal_overcast_puresky.hdr', sun: 0.5, sunColor: 0xf0f2f5, env: 1.15, sky: 1.0, exposure: 0.8,
    fog: 0.0011, fall: 1 / 200, inscatter: 0.12, fogTint: [0.98, 1.0, 1.02], grade: { sat: 0.86, con: 1.03, lift: 0.016, toe: 0.05 } },
  mist: { jp: '霧', hdr: 'sky/kloofendal_overcast_puresky.hdr', sun: 0.3, sunColor: 0xf0f2f5, env: 1.15, sky: 1.0, exposure: 0.82,
    fog: 0.011, fall: 1 / 70, inscatter: 0.08, fogTint: [0.97, 0.99, 1.0], grade: { sat: 0.82, con: 1.0, lift: 0.02, toe: 0.04 } },
};

const FOG0 = ['fog_pars_vertex', 'fog_vertex', 'fog_pars_fragment', 'fog_fragment'].map((k) => [k, THREE.ShaderChunk[k]]);
export function restoreFog() { for (const [k, v] of FOG0) THREE.ShaderChunk[k] = v; }
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// Read the sky once: find the sun, average the horizon colour, and clamp the sun disc
// out of the copy used for image-based lighting (the directional light carries it instead).
function analyse(tex) {
  const { width: w, height: h, data } = tex.image;
  let best = -1, bi = 0;
  for (let i = 0; i < w * h; i++) { const L = lum(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]); if (L > best) { best = L; bi = i; } }
  const sx = bi % w, sy = Math.floor(bi / w);
  // rows are stored top (zenith) first; three's equirect: u = atan(z,x)/2π + .5, v = asin(y)/π + .5
  const el = (0.5 - (sy + 0.5) / h) * Math.PI, ph = ((sx + 0.5) / w - 0.5) * 2 * Math.PI;
  const sunDir = new THREE.Vector3(Math.cos(el) * Math.cos(ph), Math.sin(el), Math.cos(el) * Math.sin(ph)).normalize();
  // horizon band 1°..9° above the horizon, away from the sun
  const hz = [0, 0, 0]; let n = 0;
  for (let y = Math.floor(h * (0.5 - 9 / 180)); y < Math.floor(h * (0.5 - 1 / 180)); y++) for (let x = 0; x < w; x += 2) {
    const i = (y * w + x) * 4; if (lum(data[i], data[i + 1], data[i + 2]) > 20) continue; hz[0] += data[i]; hz[1] += data[i + 1]; hz[2] += data[i + 2]; n++;
  }
  const horizon = new THREE.Color(hz[0] / n, hz[1] / n, hz[2] / n);
  // IBL copy with the sun disc compressed: keeps its warm glow, drops the 10^4 spike
  const clamp = 24, env = new Float32Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2], L = lum(r, g, b), k = L > clamp ? (clamp + Math.log(L / clamp)) / L : 1;
    env[i] = r * k; env[i + 1] = g * k; env[i + 2] = b * k; env[i + 3] = 1;
  }
  return { sunDir, sunPeak: best, horizon, env };
}
// The photographed lower hemisphere ("puresky" images continue the sky below the horizon) is ~40% as bright
// as the sky; real ground returns ~10%. Replace it with the radiance of ground lit by this sky and sun
// (albedo ~0.12), so walls, trunks, guardrails and car sides are not lit from below by a second sky.
function groundHemisphere(A, w, h, sun, albedo = 0.12) {
  const env = A.env; let up = [0, 0, 0], n = 0;
  for (let y = 0; y < h / 2; y++) { const wt = Math.sin((y + 0.5) / h * Math.PI); for (let x = 0; x < w; x += 4) { const i = (y * w + x) * 4; up[0] += env[i] * wt; up[1] += env[i + 1] * wt; up[2] += env[i + 2] * wt; n += wt; } }
  const sunE = sun * Math.max(0, A.sunDir.y) / Math.PI, tint = [0.9, 1.0, 0.82];
  const g = up.map((v, c) => albedo * (v / n + sunE) * tint[c]);
  for (let y = Math.floor(h / 2 - h / 180 * 2); y < h; y++) {
    const el = (0.5 - (y + 0.5) / h) * 180, k = Math.min(1, Math.max(0, (2 - el) / 4)), t = k * k * (3 - 2 * k);
    for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; for (let c = 0; c < 3; c++) env[i + c] += (g[c] - env[i + c]) * t; }
  }
}

// Height fog with sun in-scatter, compiled into every lit material once.
// Density (fogDensity) and colour (fogColor) stay live uniforms; falloff, base height
// and the sun direction are fixed for the session.
function installFog({ base, fall, sunDir, sunColor, inscatter }) {
  const f = (x) => x.toFixed(6), S = THREE.ShaderChunk;
  S.fog_pars_vertex = `#ifdef USE_FOG
  varying float vFogDepth; varying vec3 vFogWorld;
#endif`;
  S.fog_vertex = `#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorld = (mvPosition.xyz - viewMatrix[3].xyz) * mat3(viewMatrix);
#endif`;
  S.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogWorld;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear; uniform float fogFar;
  #endif
#endif`;
  S.fog_fragment = `#ifdef USE_FOG
  #ifdef FOG_EXP2
  {
    vec3 rd = vFogWorld - cameraPosition; float dist = length(rd); rd /= max(dist, 1e-4);
    // optical depth through an exponential atmosphere (density halves every ln2/fall metres)
    float b = ${f(fall)}, k = dist * rd.y * b;
    float path = abs(k) < 1e-3 ? dist * (1.0 - 0.5 * k) : (1.0 - exp(-k)) / (rd.y * b);
    float tau = fogDensity * path;   // density is defined at the eye: thinner above, thicker in the valleys below
    float fogFactor = 1.0 - exp(-tau);
    // light scattered toward the eye from the sun side (forward Mie lobe)
    float mu = max(dot(rd, vec3(${f(sunDir.x)}, ${f(sunDir.y)}, ${f(sunDir.z)})), 0.0);
    vec3 haze = fogColor + vec3(${f(sunColor.r)}, ${f(sunColor.g)}, ${f(sunColor.b)}) * ${f(inscatter)} * (pow(mu, 8.0) * 0.8 + pow(mu, 48.0) * 1.6);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, haze, fogFactor);
  }
  #else
    float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
  #endif
#endif`;
}

// sky dome: the HDR as background, fading into the same haze at the horizon
function skyDome(tex, horizonColor, P, sunDir) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, intensity: { value: P.sky }, haze: { value: horizonColor }, sunDir: { value: sunDir } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform sampler2D map; uniform float intensity; uniform vec3 haze; uniform vec3 sunDir; varying vec3 vDir;
      #include <common>
      void main(){
        vec3 d = normalize(vDir);
        vec2 uv = vec2(atan(d.z, d.x) * RECIPROCAL_PI2 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * RECIPROCAL_PI + 0.5);
        vec3 c = texture2D(map, uv).rgb * intensity;
        // the photographed sky has no distant terrain haze: blend the lowest few degrees into the fog colour
        float h = smoothstep(-0.03, 0.16, d.y);
        float mu = max(dot(d, sunDir), 0.0);
        vec3 hz = haze * (1.0 + 0.6 * pow(mu, 8.0));
        c = mix(hz, c, h * h * (3.0 - 2.0 * h));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), mat);
  dome.frustumCulled = false; dome.renderOrder = -10; dome.name = 'photo-sky';
  dome.onBeforeRender = (r, s, cam) => { dome.position.copy(cam.position); dome.scale.setScalar(cam.far * 0.9); dome.updateMatrixWorld(); };
  return dome;
}

// CC0 photo surfaces (Poly Haven), shared with scene.js once loaded
export const photoTex = { ready: false };
async function loadPhotoTextures(url, renderer, signal) {
  const L = new THREE.TextureLoader(), aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const get = async (name, srgb) => { const t = await L.loadAsync(url('tex/' + name + '.jpg')); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
  const set = async (n, road = false) => {
    const maps = { map: await get(n + '_diff', true), normal: await get(n + '_nor_gl', false) };
    // Terrain and run-off shaders supply their own roughness. Only the two
    // road materials sample a roughness image.
    if (road) maps.rough = await get(n + '_rough', false);
    return maps;
  };
  const [grass, litter, rock, asphalt, track, gravel] = await Promise.all([
    set('leafy_grass'), set('forest_leaves_04'), set('rocky_terrain_02'),
    set('asphalt_02', true), set('asphalt_track', true), set('gravel_floor_02'),
  ]);
  const tl = async (n, srgb) => { const t = await L.loadAsync(url('tex/' + n + '.webp')); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; return t; };
  const [treeA, treeN, underA, underN] = await Promise.all([tl('trees_albedo', true), tl('trees_normal', false), tl('under_albedo', true), tl('under_normal', false)]);
  if (!signal?.aborted) Object.assign(photoTex, { grass, litter, rock, asphalt, asphaltMeanR: 0.1118, track, trackMeanR: 0.0135, gravel, trees: { map: treeA, normal: treeN }, under: { map: underA, normal: underN }, ready: true });
}

// TextureLoader and HDRLoader may finish after the context has been lost.
function awaitPhotoAssets(pending, signal) {
  if (!signal) return pending;
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    const finish = (settle, value) => {
      signal.removeEventListener('abort', abort);
      settle(value);
    };
    pending.then(value => finish(resolve, value), error => finish(reject, error));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
}

export async function buildPhotoDay(scene, renderer, quality, { weather = 'clear', baseY = 0, url = (p) => p, signal } = {}) {
  signal?.throwIfAborted();
  const P = WEATHER[weather] || WEATHER.clear;
  const assets = Promise.all([new HDRLoader().setDataType(THREE.FloatType).loadAsync(url(P.hdr)), photoTex.ready ? null : loadPhotoTextures(url, renderer, signal)]);
  const [hdr] = await awaitPhotoAssets(assets, signal);
  signal?.throwIfAborted();
  const A = analyse(hdr);
  groundHemisphere(A, hdr.image.width, hdr.image.height, P.sun);
  // a sky with no visible sun disc (overcast) keeps a high, soft sun for the shading direction
  const sunDir = A.sunPeak > 200 ? A.sunDir : A.sunDir.clone().setY(Math.max(A.sunDir.y, 0.6)).normalize();
  // background keeps the full photo (halved to save memory); lighting uses the clamped copy
  const bg = new THREE.DataTexture(A.env, hdr.image.width, hdr.image.height, THREE.RGBAFormat, THREE.FloatType);
  bg.colorSpace = THREE.LinearSRGBColorSpace; bg.mapping = THREE.EquirectangularReflectionMapping;
  bg.flipY = hdr.flipY; bg.magFilter = bg.minFilter = THREE.LinearFilter; bg.generateMipmaps = false; bg.needsUpdate = true;
  const sky = new THREE.DataTexture(hdr.image.data, hdr.image.width, hdr.image.height, THREE.RGBAFormat, THREE.FloatType);
  sky.flipY = hdr.flipY; sky.colorSpace = THREE.LinearSRGBColorSpace; sky.magFilter = sky.minFilter = THREE.LinearFilter; sky.generateMipmaps = false; sky.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(bg).texture; pmrem.dispose(); bg.dispose();
  scene.environmentIntensity = P.env;
  scene.background = null;
  const fogColor = A.horizon.clone().multiplyScalar(P.sky); fogColor.r *= P.fogTint[0]; fogColor.g *= P.fogTint[1]; fogColor.b *= P.fogTint[2];
  const sunColor = new THREE.Color(P.sunColor);
  installFog({ base: baseY, fall: P.fall, sunDir, sunColor: sunColor.clone().multiplyScalar(P.sun * 0.12), inscatter: P.inscatter });
  scene.fog = new THREE.FogExp2(fogColor, P.fog);
  scene.add(skyDome(sky, fogColor, P, sunDir));
  const sun = new THREE.DirectionalLight(sunColor, P.sun);
  sun.position.copy(sunDir).multiplyScalar(200); sun.castShadow = true;
  const sz = quality.level === 'high' ? 4096 : quality.level === 'mid' ? 2048 : 1024;
  sun.shadow.mapSize.set(sz, sz);
  const sc = sun.shadow.camera, ext = quality.level === 'high' ? 170 : quality.level === 'mid' ? 120 : 45;
  sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 50; sc.far = 1400;
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = quality.level === 'low' ? 0.05 : 0.08; sun.shadow.radius = 2.5;
  sun.userData.ext = ext;
  scene.add(sun); scene.add(sun.target);
  scene.userData.look = { weather, P, horizon: A.horizon, sunDir };
  return { sun, sunDir, exposure: P.exposure, grade: P.grade };
}

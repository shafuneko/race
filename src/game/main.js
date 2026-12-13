import * as THREE from 'three';
import { World, DT } from '../sim/world.js';
import { Controls } from './input.js';
import { setTractionMode } from '../sim/control/traction-mode.js';
import { CarAudio } from './audio.js';
import { resolveEngineAudioMode } from './enginesound/rate.js';
import { barrierCameraPan } from './enginesound/barrier-camera.js';
import { exteriorSourceGains, hasExteriorSources } from './enginesound/exterior.js';
import { recordedSourceDelay } from './enginesound/tv-propagation.js';
import { checkReplayBoost, recordedReplayBoost, readReplayBoost, replayBoostAt, checkReplayCuts, recordedReplayCuts, readReplayCuts, writeReplayStore, audioPeakTorque, engineAudioLoad, checkReplayLoad, recordedReplayLoad, readReplayLoad, replayLoadAt } from './enginesound/replay-source.js';
import { captureCutTransition, captureReplayCutStep, engineCutFlags, engineAudioCut } from './enginesound/replay-cut.js';
import { startReplayShaft, captureReplayShaftEdge, sampleReplayShaft, recordedReplayShaft, readReplayShaft, writeReplayShaft, checkReplayShaft, replayShaftAt } from './enginesound/replay-shaft.js';
import { buildWorld, buildSkyAndLights, grassTime } from './scene.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { CarView, setCarTextureQuality } from './carview.js';
import { SkidMarks, Smoke, Sparks } from './fx.js';
import { HUD, fmtTime } from './hud.js';
import { createUI } from './ui.js';
import { buildSpec, layoutCode, ENGINE_POS, DRIVE, SETUP_FIELDS } from '../sim/carspec.js';
import * as ENGINE_LIB from '../sim/engines.js';
import { CARS, CAR_ORDER, DEFAULT_CAR } from '../sim/cars.js';
import { P_OPT } from '../sim/thermal.js';
import { idealLap, medals } from '../sim/laptime.js';
import { AIDriver, AI_LEVELS } from '../sim/ai.js';
import { Race, NAMES } from '../sim/race.js';
import { Track, LAYOUTS, COURSE_ORDER, setOffTrack } from '../sim/track.js';
import { ENGINE_SOUNDS } from './enginesound/presets.js';
import { CityGround } from '../sim/city.js';
import { CityView } from './cityview.js';
import CITY_INDEX from '../data/city_index.json';
import { camModes, CAM_JP, CAMP } from './camera/presets.js';
import { updateDrivingCamera } from './camera/driving.js';
import { positionSun } from './camera/sun.js';
import { updateAttractCamera } from './camera/attract.js';

const inletRxP = new THREE.Vector3(), tailRxP = new THREE.Vector3();
const listenerLocal = new THREE.Vector3(), receiverInvQ = new THREE.Quaternion();
const audioHeading = new THREE.Vector3();
const COURSE_INFO = {
  kirishima: { desc: '標高差25mの山岳コース。下りで飛び込むT1、ブラインドの登りエス、560mのストレートが2本。', tag: '標高差25mの山岳サーキット。自分のゴーストと0.001秒を削るタイムアタックか、CPUとの周回レースか。' },
  wangan: { desc: '3車線の首都高速風ループ。壁は路肩のすぐ横、ランオフなし。1kmの直線2本とジャンクションのS字。', tag: '壁が迫る3車線の高速道路ループ。スリップストリームで並び、ジャンクションで仕掛ける。' },
  city: { desc: 'PLATEAUの3D都市モデルで再現した千代田・中央・港・新宿・渋谷。地図でピンを刺した場所から自由に走る。', tag: '実在の東京都心を自由にドライブ。地図でピンを刺した場所から走り出す。' },
  shiokaze: { desc: '平坦で高速な海沿いのコース。1.1kmのバックストレートの先のヘアピンが最大の抜きどころ。', tag: '平坦で高速な海沿いのサーキット。長いバックストレートからのヘアピンで、ブレーキングの勝負。' },
};

const courseInfo = (id) => COURSE_INFO[id] || { desc: (LAYOUTS[id] && LAYOUTS[id].desc) || '', tag: (LAYOUTS[id] && LAYOUTS[id].tag) || '' };
const STORE = 'kirishima_v2'; // v2: new layout (narrow, elevation) -> fresh records
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const params = new URLSearchParams(location.search);
function loadStore0() { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } }
const qLevel = params.get('q') || (loadStore0().settings || {}).quality || (isTouch ? 'low' : 'high');
const quality = { level: qLevel, low: qLevel === 'low' };
setCarTextureQuality(qLevel);

// ---------- persistence ----------
const b64 = {
  enc(f32) { const u = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); },
  dec(str) { const s = atob(str); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Float32Array(u.buffer); },
};
function loadStore() { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } }
function saveStore(o, optionalBoostRecord) {
  try {
    writeReplayStore(localStorage, STORE, o, optionalBoostRecord);
  } catch (e) { console.warn(e); }
}
const store = loadStore();
const settings = Object.assign({ driftAssist: true, offTrack: 'arcade', course: 'kirishima', rOpps: isTouch ? 3 : 5, rLaps: 3, rLevel: 'normal', rGrid: 'back', assistLevel: 'std', engine: 'F', drive: 'RWD', warmers: true, post: true, quality: qLevel, auto: true, abs: true, tc: true, steerAssist: true, tilt: false, camera: 0, volume: 0.8, ghost: true, exhaustIR: 'D', engineSynth: 'auto', motor: 'I6_NA', car: 'KAZE_GT' }, store.settings || {});

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: quality.level !== 'high', powerPreference: 'high-performance' });
const baseDPR = Math.min(devicePixelRatio, quality.level === 'high' ? 1.75 : quality.level === 'mid' ? 1.25 : 1);
let resScale = 1;
renderer.setPixelRatio(baseDPR);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;   // PBR Neutral: true-to-material colour and contrast (AgX looked flat / washed out)
renderer.toneMappingExposure = 0.62;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = quality.level === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
document.getElementById('app').appendChild(renderer.domElement);
// GPU reset (out of memory / driver timeout): don't sit on a dead black canvas - reload into the menu
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  const el = document.getElementById('tiLoad'); if (el) { el.style.display = ''; el.textContent = 'GPUがリセットされました。再読み込みします…'; }
  setTimeout(() => location.reload(), 1200);
}, false);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 8000);
addEventListener('resize', () => { needResize = true; });

// ---------- world ----------
// free drive in the real city (PLATEAU) or a circuit
if (settings.course === 'city') settings.course = 'kirishima';   // free drive retired
const CITY = false;
if (!CITY && !LAYOUTS[settings.course]) settings.course = 'kirishima';
const DEFAULT_PIN = { x: 520, z: 1700 };   // Tokyo Tower / Shiba
let ground = null;
if (CITY) { ground = new CityGround(CITY_INDEX); const pin = settings.cityPin || DEFAULT_PIN; ground.spawn = { x: pin.x, z: pin.z, yaw: 0 }; }
const LAY = CITY ? ground.layout : LAYOUTS[settings.course];
const world = new World(undefined, LAY, ground);
const car = world.car;
const track = world.track;
const NIGHT = !!LAY.night;
const { sun, sunDir } = buildSkyAndLights(scene, renderer, quality, NIGHT);
if (NIGHT) renderer.toneMappingExposure = 0.9;
let cityView = null, cityPending = null;
if (CITY) {
  cityView = new CityView(scene, ground, quality, 'city/');
  if (scene.fog) scene.fog.density = 0.00095;
  document.body.classList.add('free');
} else buildWorld(scene, track, quality);
// real expressway in the city: the PLATEAU buildings around it as the backdrop (visual only)
let backdrop = null;
if (LAY.city) {
  const bg = new CityGround(CITY_INDEX);
  const tun = LAY.tunnels || [], ph = { i: -1 }, pq = {};
  // open the ground where the road runs below it (cuttings, tunnel mouths) but keep it over the tunnels
  const carve = (x, z, y) => {
    const p = track.project(x, z, ph, pq); if (Math.abs(p.d) > track.hw[p.i] + 4) { ph.i = -1; return y; }
    if (tun.some(([a, b]) => p.s > a + 25 && p.s < b - 25)) return y;
    const ry = track.y[p.i] - 0.6; return Math.min(y, ry);
  };
  backdrop = new CityView(scene, bg, quality, 'city/', { night: NIGHT, carve });
}
// headlights at night
let headL = null, lampL = [];
if (NIGHT) {
  // the lamps nearest the car become real lights (the rest are only glow + pools on the road)
  for (let k = 0; k < 5; k++) { const l = new THREE.PointLight(0xffc88a, 0, 34, 1.6); l.castShadow = false; scene.add(l); lampL.push(l); }
  headL = new THREE.SpotLight(0xfff0dc, 90, 140, 0.48, 0.5, 1.4); headL.castShadow = false;
  scene.add(headL); scene.add(headL.target);
}
// city: (re)spawn waits until the chunks around the pin are streamed in; snaps to the nearest road
function cityGo(pin, keepRun) {
  cityPending = { x: pin.x, z: pin.z, keepRun };
  const el = document.getElementById('tiLoad'); if (el) { el.style.display = ''; el.textContent = '街を読み込み中…'; }
}
function cityTick() {
  if (!cityPending) return;
  const p = cityPending;
  cityView.update(p.x, p.z);
  const el = document.getElementById('tiLoad');
  if (!cityView.ready(p.x, p.z)) { if (el) el.style.display = '', el.textContent = `街を読み込み中… ${Math.round(cityView.progress(p.x, p.z) * 100)}%`; return; }
  const sp = ground.findRoad(p.x, p.z, 250) || { x: p.x, z: p.z, yaw: 0 };
  ground.spawn = sp; cityPending = null;
  world.respawn(0); skids.clear(); camState.init = false;
  if (el && carView && carView.loaded) el.style.display = 'none';
}
function respawnHome() {
  if (CITY) { const pin = settings.cityPin || DEFAULT_PIN; cityGo(pin); }
  else world.respawn(track.layout.spawnS);
}

// ---------- post-processing: MSAA HDR target -> bloom -> grade (vignette, CA, contrast) -> output ----------
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uVig: { value: 0.26 }, uCA: { value: 0.0012 }, uSat: { value: 0.9 }, uCon: { value: 1.06 }, uSpeed: { value: 0 }, uTime: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVig, uCA, uSat, uCon, uSpeed, uTime; varying vec2 vUv;
    void main(){
      vec2 c = vUv - 0.5; float r2 = dot(c,c);
      float ca = uCA * (1.0 + uSpeed * 1.5);
      vec3 col;
      vec3 c0 = texture2D(tDiffuse, vUv).rgb;
      if (!(c0.r == c0.r && c0.g == c0.g && c0.b == c0.b)) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
      col.r = texture2D(tDiffuse, vUv - c * ca * r2 * 4.0).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv + c * ca * r2 * 4.0).b;
      // subtle radial speed blur toward the edges
      // radial motion blur: the centre stays sharp, the edges stream outward with speed
      if (uSpeed > 0.01) {
        float m = smoothstep(0.025, 0.2, r2);
        vec3 acc = col; float ws = 1.0;
        for (int i = 1; i <= 8; i++) { float w = 1.0 - float(i) / 9.0; acc += texture2D(tDiffuse, vUv - c * float(i) * 0.0052 * uSpeed * (0.35 + r2 * 3.2)).rgb * w; ws += w; }
        col = mix(col, acc / ws, m * clamp(uSpeed * 1.1, 0.0, 1.0));
      }
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);
      col = (col - 0.45) * uCon + 0.45;
      // split toning: cool shadows, warm highlights
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col += mix(vec3(-0.008, 0.0, 0.018), vec3(0.02, 0.008, -0.015), smoothstep(0.2, 0.8, lum));
      col *= 1.0 - uVig * smoothstep(0.12, 0.62, r2 * 1.6);
      float n = fract(sin(dot(vUv * (uTime + 1.0), vec2(12.9898, 78.233))) * 43758.5453);
      col += (n - 0.5) * 0.012;
      col = clamp(col, 0.0, 1.0);
      if (!(col.r == col.r && col.g == col.g && col.b == col.b)) col = c0;
      gl_FragColor = vec4(col, 1.0);
    }`,
};
let composer = null, bloom = null, grade = null;
function setupPost() {
  if (!settings.post || quality.level !== 'high') { composer = null; return; }
  const rt = new THREE.WebGLRenderTarget(innerWidth * renderer.getPixelRatio(), innerHeight * renderer.getPixelRatio(), { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.07, 0.3, 6.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
}
setupPost();
let carView, ghostView;
camera.layers.enable(2);
camera.layers.enable(1);   // opponents
// dynamic reflection probe around the car: paint and glass mirror the real surroundings (sky, trees, fencing, track)
let probe = null;
if (quality.level !== 'low') {
  const rt = new THREE.WebGLCubeRenderTarget(quality.level === 'high' ? 256 : 128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const cc = new THREE.CubeCamera(0.4, 900, rt);
  probe = { rt, cc, n: 0 };
  scene.add(cc);
}
function updateProbe(force) {
  if (!probe || !carView || !carView.loaded) return;
  if (!force && (probe.n++ % (quality.level === 'high' ? 3 : 6)) !== 0) return;
  probe.cc.position.set(car.pos.x, car.pos.y + 0.3, car.pos.z);
  const v1 = carView.root.visible, v2 = ghostView.root.visible, v3 = carView.blobRoot ? carView.blobRoot.visible : false;
  carView.root.visible = false; ghostView.root.visible = false; if (carView.blobRoot) carView.blobRoot.visible = false;
  const au = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;   // reuse this frame's shadow map for all 6 faces
  probe.cc.update(renderer, scene);
  renderer.shadowMap.autoUpdate = au;
  probe.rt.texture.needsPMREMUpdate = true;
  carView.root.visible = v1; ghostView.root.visible = v2; if (carView.blobRoot) carView.blobRoot.visible = v3;
}
function applyProbe() {
  if (!probe || !carView) return;
  carView.root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m.isMeshStandardMaterial) continue;
      m.envMap = probe.rt.texture; m.envMapIntensity = m.isMeshPhysicalMaterial ? 1.0 : 0.6; m.needsUpdate = true;
    }
  });
}
function buildViews() {
  if (carView) { scene.remove(carView.root); carView.dispose(); }
  if (ghostView) { scene.remove(ghostView.root); ghostView.dispose(); }
  if (carView && carView.blobRoot) scene.remove(carView.blobRoot);
  const C = CARS[car.spec.carId] || CARS[DEFAULT_CAR];
  const glb = params.get('car') === 'none' ? null : (params.get('car') || C.model);
  const tl = document.getElementById('tiLoad'); if (tl) tl.style.display = '';
  carView = new CarView(car, { glb, paint: C.paint });
  carView.onReady = () => { const el = document.getElementById('tiLoad'); if (el) el.style.display = 'none'; carView.loaded = true; applyProbe(); updateProbe(true); };
  scene.add(carView.root);
  if (carView.blobRoot) scene.add(carView.blobRoot);
  ghostView = new CarView(car, { ghost: true, glb, paint: C.paint });
  ghostView.root.visible = false;
  scene.add(ghostView.root);
}
const skids = new SkidMarks(scene);
const smoke = new Smoke(scene);
const sparks = new Sparks(scene); window.__sparks = sparks;
const controls = new Controls();
controls.settings = settings;
const audio = new CarAudio();
audio.onPop = (st) => { if (carView) carView.fire(Math.min(1, st)); };
const hud = new HUD(track);
hud.resetSectors();

// driving styles: one choice instead of four aid switches ('custom' keeps the individual switches)
const STYLES = {
  grip: { abs: true, tc: true, driftAssist: false, assistLevel: 'std' },
  drift: { abs: true, tc: 'drift', driftAssist: true, assistLevel: 'std' },
  sim: { abs: true, tc: 'sport', driftAssist: false, assistLevel: 'light' },
};
if (!settings.style) settings.style = Object.keys(STYLES).find((k) => Object.entries(STYLES[k]).every(([a, v]) => settings[a] === v)) || (settings.driftAssist || settings.tc === 'sport' || settings.tc === 'drift' ? 'drift' : 'grip');
// R2: real off-track physics on every course; timing strictness remains course-specific.
const strictTiming = () => LAY.theme !== 'highway' && LAY.theme !== 'touge';
const tyreStart = () => (car.spec && car.spec.slick ? 85 : 45);
let engineAudioChoice;
const requestedEngineAudio = () => resolveEngineAudioMode(settings.engineSynth, car.spec?.sound, isTouch, navigator.hardwareConcurrency);
function prepareEngineAudio() {
  engineAudioChoice = settings.engineSynth;
  audio.setSynth(requestedEngineAudio());
}
function applySettings() {
  if (STYLES[settings.style]) Object.assign(settings, STYLES[settings.style]);
  settings.steerAssist = settings.assistLevel !== 'off';
  document.body.classList.toggle('at', !!settings.auto);
  for (const id of ['tele', 'scrimBl']) { const el = document.getElementById(id); if (el) el.style.display = settings.tele === false ? 'none' : ''; }
  car.auto = settings.auto; car.abs = settings.abs; setTractionMode(car, settings.tc); car.tireStartT = tyreStart();
  setOffTrack('real'); world.timing.strict = strictTiming();
  audio.setVolume(settings.volume); audio.setIR(settings.exhaustIR || 'D');
  // Automatic mode is latched while driving. Only an explicit menu choice
  // can change it mid-session; graphics/camera updates cannot restart audio.
  if (settings.engineSynth !== engineAudioChoice) prepareEngineAudio();
  store.settings = settings; saveStore(store);
}
applySettings();

// best lap + ghost per layout (migrate v1 single best -> FR)
store.bests = store.bests || {};
if (store.best) { store.bests.FR = store.best; delete store.best; for (const h of store.history || []) h.code = h.code || 'FR'; saveStore(store); }
let bestGhost = null;
let history = store.history || [];
// records per course (Kirishima keeps the original keys)
const coursePrefix = () => (settings.course && settings.course !== 'kirishima' ? settings.course + ':' : '');
const curCode = () => coursePrefix() + layoutCode(settings.engine, settings.drive, settings.motor, settings.car);
function loadBest() {
  bestGhost = null; bestReplayX = null; bestReplayBoost = null; bestReplayCut = null; bestReplayLoad = null; bestReplayShaft = null; world.timing.best = null;
  const b = store.bests[curCode()];
  if (!b) return;
  try {
    world.timing.best = { time: b.time, sectors: b.sectors, trace: b64.dec(b.trace) };
    bestGhost = b64.dec(b.ghost);
    bestReplayX = b.xr ? b64.dec(b.xr) : null;
    if (car.spec.turbo) bestReplayBoost = readReplayBoost(b.xb1, curCode(), bestGhost, bestReplayX, b64.dec);
    bestReplayCut = readReplayCuts(b.xc1, curCode(), bestGhost, bestReplayX, GHOST_HZ, b64.dec);
    bestReplayLoad = readReplayLoad(b.xl1, curCode(), bestGhost, bestReplayX, b64.dec);
    bestReplayShaft = readReplayShaft(b.xs1, curCode(), bestGhost, bestReplayX, GHOST_HZ, car.spec.gears.length);
  } catch (e) { console.warn('bad save', e); }
}
store.setups = store.setups || {};
let medalSet = [], lineMesh = null;
function buildLineMesh() {
  if (lineMesh) { scene.remove(lineMesh); lineMesh.geometry.dispose(); lineMesh = null; }
  if (!settings.line || CITY) return;
  const { v } = idealLap(track, car.spec);
  const rl = track.racingLine(), N = track.N;
  const P = [], C = [], I = [];
  for (let i = 0; i <= N; i++) {
    const k = i % N, n = (k + 4) % N;
    const acc = (v[n] * v[n] - v[k] * v[k]) / (2 * 4 * track.ds); // m/s² along the ideal lap
    const col = acc < -2 ? [1, 0.12, 0.08] : acc > 0.6 ? [0.15, 0.9, 0.35] : [1, 0.8, 0.1];
    for (const o of [-0.28, 0.28]) {
      const d = rl[k] + o;
      P.push(track.x[k] + track.lx[k] * d, track._heightAt(k, 0, d, k * track.ds, null) + 0.025, track.z[k] + track.lz[k] * d);
      C.push(...col);
    }
    if (i < N) { const b = i * 2; I.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
  lineMesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5 }));
  scene.add(lineMesh);
}
function medalFor(t) { for (const [name, mt] of medalSet) if (t <= mt) return name; return null; }
function applyLayout() {
  if (raceMode) clearRace();
  if (!CARS[settings.car]) settings.car = DEFAULT_CAR;
  const previousSound = car.spec?.sound;
  car.setSpec(buildSpec(settings.engine, settings.drive, store.setups[curCode()] || null, settings.motor, settings.car));
  // Garage can change the engine while paused; resolve before resuming.
  if (car.spec?.sound !== previousSound) prepareEngineAudio();
  car.auto = settings.auto; car.abs = settings.abs; setTractionMode(car, settings.tc); car.tireStartT = tyreStart();
  buildViews();
  loadBest();
  medalSet = CITY ? [] : medals(idealLap(track, car.spec).time);
  buildLineMesh();
  respawnHome();
  resetRun();
  if (typeof ui !== 'undefined' && ui) ui.refresh();
}

// ---------- ghost recording ----------
const GHOST_HZ = 30;
let rec = [], recX = [], recBoost = [], recCut = [], recLoad = [], recShaft = null;
let lastReplay = null, bestReplayX = null, bestReplayBoost = null, bestReplayCut = null, bestReplayLoad = null, bestReplayShaft = null, replay = null;
let recNext = 0;
function ghostSample(t) {
  if (!bestGhost) return null;
  const stride = 8; const n = bestGhost.length / stride;
  const f = t * GHOST_HZ; const i = Math.floor(f);
  if (i >= n - 1) return null;
  const a = i * stride, b = (i + 1) * stride, k = f - i;
  const L = (o) => bestGhost[a + o] + (bestGhost[b + o] - bestGhost[a + o]) * k;
  const qa = new THREE.Quaternion(bestGhost[a + 3], bestGhost[a + 4], bestGhost[a + 5], bestGhost[a + 6]);
  const qb = new THREE.Quaternion(bestGhost[b + 3], bestGhost[b + 4], bestGhost[b + 5], bestGhost[b + 6]);
  qa.slerp(qb, k);
  return { p: [L(0), L(1), L(2)], q: [qa.x, qa.y, qa.z, qa.w], steer: L(7) };
}

// ---------- camera ----------
const onboardCam = () => settings.camera >= 4;
if (settings.camVer !== 2) { settings.camera = 0; settings.camVer = 2; }
const camState = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, init: false, look: new THREE.Vector3() };
let lookBack = false;
function updateCamera(dt) {
  return updateDrivingCamera(dt, { camera, settings, car, camState, lookBack, CITY, ground, track, placeSun });
}
function placeSun(P) { return positionSun(P, camera, sun, sunDir); }
let orbitA = 0.6;
function attractCam(dt) {
  orbitA = updateAttractCamera(dt, orbitA, { car, camera, isTouch, placeSun, camState });
}

// ---------- game flow ----------
let paused = true, started = false;
// ---------- race mode (CPU opponents) ----------
let raceMode = null;
const OPP_COLORS = [0x1f5fd6, 0xe09a12, 0x1e9e5c, 0xc8262e, 0x7c3aa8, 0x0f9a9a, 0xe0558f, 0x8a929c];
function clearRace() {
  if (!raceMode) return;
  for (const e of raceMode.race.entrants) if (e.view) { scene.remove(e.view.root); if (e.view.blobRoot) scene.remove(e.view.blobRoot); e.view.dispose(); }
  world.clearOpps(); world.race = null; raceMode = null;
  document.body.classList.remove('racing');
  hud.raceClear(); audio.oppsOff(true);
  car.noReverse = false;
}
function startRace() {
  if (CITY) return;
  prepareEngineAudio(); audio.start();
  clearRace();
  const lvl = AI_LEVELS[settings.rLevel] || AI_LEVELS.normal;
  const n = Math.max(1, Math.min(7, settings.rOpps | 0 || 5)), laps = Math.max(1, settings.rLaps | 0 || 3);
  let a = (Date.now() & 0x7fffffff) || 7; const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  const names = NAMES.slice().sort(() => rnd() - 0.5);
  const kazeMotors = ['I6_NA', 'V8_FLAT', 'V10', 'I6_TURBO', 'F6_NA', 'V12', 'V8_CROSS'];
  const ents = [];
  for (let k = 0; k < n; k++) {
    const carId = CAR_ORDER[Math.floor(rnd() * CAR_ORDER.length)] || DEFAULT_CAR;
    const motor = carId === 'KAZE_GT' ? kazeMotors[Math.floor(rnd() * kazeMotors.length)] : undefined;
    const spec = buildSpec('F', 'RWD', null, motor || 'I6_NA', carId);
    const ai = new AIDriver({ grip: lvl.grip + (rnd() - 0.5) * 0.03, aggr: lvl.aggr, seed: k + 1 + (a & 255), name: names[k] });
    const o = world.addOpp(spec, ai); o.car.tireStartT = 85;
    const col = OPP_COLORS[k % OPP_COLORS.length];
    const C = CARS[carId];
    const view = new CarView(o.car, { glb: params.get('car') === 'none' ? null : C.model, paint: C.paint, tint: col });
    view.onReady = () => {
      view.loaded = true;
      view.root.traverse((m) => {
        m.layers.set(1);   // seen by the main and shadow cameras, skipped by the reflection probe (6 renders per update)
        if (probe && m.isMesh && m.material && m.material.isMeshStandardMaterial) { m.material.envMap = probe.rt.texture; m.material.envMapIntensity = m.material.isMeshPhysicalMaterial ? 1.0 : 0.6; }
      });
      if (view.blobRoot) view.blobRoot.traverse((m) => m.layers.set(1));
    };
    scene.add(view.root); if (view.blobRoot) scene.add(view.blobRoot);
    const nm = names[k];
    const cyl = (ENGINE_SOUNDS[spec.sound] || {}).cyl || 6;
    ents.push({ car: o.car, name: nm, short: nm.split(' ').pop(), o, color: '#' + col.toString(16).padStart(6, '0'), view, cyl, carLabel: carId === 'KAZE_GT' ? `KAZE GT ${ENGINE_LIB.ENGINES[motor] ? ENGINE_LIB.ENGINES[motor].short : ''}` : spec.carName });
  }
  const sp = car.spec;
  ents.push({ car, name: 'YOU', short: 'YOU', player: true, color: '#ffd23f', carLabel: sp.carId && sp.carId !== 'KAZE_GT' ? sp.carName : 'KAZE GT' });
  const race = new Race(world, { laps, entrants: ents, gridSlot: settings.rGrid, seed: a });
  world.race = race;
  raceMode = { race, level: lvl.name, laps, finished: false, resT: 0 };
  world.timing.reset();
  skids.clear(); rec = []; recX = []; recBoost = []; recCut = []; recLoad = []; recShaft = null; recNext = 0; hud.resetSectors(); camState.init = false;
  ghostView.root.visible = false;
  document.body.classList.add('racing');
  started = true; ui.close(); paused = false;
  hud.message(`${LAY.jp}　${laps}周レース`, '', 2.6);
}
function quitRace() { clearRace(); restart(); }
function raceResult() {
  if (!raceMode) return null;
  const R = raceMode.race, ord = R.order(), lead = ord[0];
  const rows = ord.map((e, i) => {
    let time;
    if (e.finish != null) time = i === 0 || lead.finish == null ? fmtTime(e.finish) : '+' + (e.finish - lead.finish).toFixed(3);
    else {
      const left = R.laps * R.L - e.progress, avg = Math.max(10, e.progress / Math.max(1, R.raceT));
      const est = R.raceT + left / avg;
      time = lead.finish != null ? `+${(est - lead.finish).toFixed(1)}（走行中）` : '走行中';
    }
    return { name: e.name, car: e.carLabel || '', time, best: e.best, color: e.color, me: !!e.player };
  });
  const me = ord.findIndex((e) => e.player);
  return { rows, playerPos: R.entrants.find((e) => e.player).finish != null ? me + 1 : 0, course: LAY.jp, laps: R.laps, level: raceMode.level };
}
let sprintBackT = 0;
function resetRun() { skids.clear(); rec = []; recX = []; recBoost = []; recCut = []; recLoad = []; recShaft = null; recNext = 0; hud.resetSectors(); camState.init = false; }
function restart() {
  if (raceMode) clearRace();
  if (CITY) { respawnHome(); skids.clear(); camState.init = false; return; }
  const beforeRpm = car.rpm;
  world.respawn(track.layout.spawnS);
  audio.livePitRestart(beforeRpm, car.rpm);
  skids.clear(); rec = []; recX = []; recBoost = []; recCut = []; recLoad = []; recShaft = null; recNext = 0; hud.resetSectors();
  camState.init = false;
  hud.message('アウトラップ ― スタートラインを越えると計測開始', '', 3);
}

function onEvent(e) {
  const tm = world.timing;
  if (raceMode) {
    const R = raceMode.race;
    if (e.type === 'raceGo') hud.message('GO', 'good', 1);
    else if (e.type === 'raceLap') {
      const me = R.entrants.find((q) => q.player), lt = me.lapTimes[me.lapTimes.length - 1];
      hud.message(`${e.lap === R.laps ? 'ファイナルラップ' : `${e.lap}周目`}　前の周 ${fmtTime(lt)}`, e.lap === R.laps ? 'best' : '', 2.2);
    } else if (e.type === 'finish' && e.player) {
      const pos = R.order().indexOf(e.who) + 1;
      hud.message(`${pos}位でフィニッシュ`, pos === 1 ? 'best' : 'good', 3.5);
      raceMode.finished = true; raceMode.resT = 4;
    }
    return;
  }
  if (e.type === 'start') {
    hud.resetSectors();
    rec = []; recX = []; recBoost = []; recCut = []; recLoad = []; recShaft = !raceMode ? startReplayShaft(car) : null; recNext = 0;
    captureCutTransition(recCut, 0, engineAudioCut(car));
    if (tm.lapCount === 1) hud.message('計測開始', '', 1.2);
  } else if (e.type === 'sector') {
    hud.sector(e.k, e.time, tm.best, (store.splits || {})[curCode()]);
  } else if (e.type === 'roadEnd') {
    resetRun(); hud.message('スタート地点へ戻りました', '', 2);
  } else if (e.type === 'lap') {
    const lap = e.lap;
    if (e.sprint) sprintBackT = 5;
    lastReplay = { g: new Float32Array(rec), x: new Float32Array(recX), time: lap.time };
    if (car.spec.turbo) lastReplay.boost = recordedReplayBoost(recBoost, curCode(), lastReplay.g, lastReplay.x);
    lastReplay.cut = recordedReplayCuts(recCut, curCode(), lastReplay.g, lastReplay.x, GHOST_HZ);
    lastReplay.load = recordedReplayLoad(recLoad, curCode(), lastReplay.g, lastReplay.x);
    lastReplay.shaft = recordedReplayShaft(recShaft, curCode(), lastReplay.g, lastReplay.x, GHOST_HZ, car.spec.gears.length);
    hud.sector(2, lap.time, lap.prevBest, (store.splits || {})[curCode()]);
    if (!lap.invalid) {
      // all-time best split per sector (purple)
      store.splits = store.splits || {};
      const prev = store.splits[curCode()] || [null, null, null];
      const sp = lap.sectors.map((t, k) => t - (k > 0 ? lap.sectors[k - 1] : 0));
      store.splits[curCode()] = sp.map((v, k) => (prev[k] == null || v < prev[k] ? v : prev[k]));
      saveStore(store);
    }
    hud.lapCard(lap, lap.prevBest ? lap.prevBest.time : null, lap.invalid ? null : medalFor(lap.time));
    history.unshift({ time: lap.time, invalid: lap.invalid, date: Date.now(), code: curCode() });
    history = history.slice(0, 50);
    store.history = history; saveStore(store);
  } else if (e.type === 'best') {
    const lap = e.lap;
    const prev = store.bests[curCode()] ? store.bests[curCode()].time : null;
    if (prev) hud.message('自己ベスト更新', 'best', 2.5);
    bestGhost = new Float32Array(rec);
    bestReplayX = new Float32Array(recX);
    const key = curCode();
    bestReplayBoost = car.spec.turbo ? recordedReplayBoost(recBoost, key, bestGhost, bestReplayX) : null;
    bestReplayCut = recordedReplayCuts(recCut, key, bestGhost, bestReplayX, GHOST_HZ);
    bestReplayLoad = recordedReplayLoad(recLoad, key, bestGhost, bestReplayX);
    bestReplayShaft = recordedReplayShaft(recShaft, key, bestGhost, bestReplayX, GHOST_HZ, car.spec.gears.length);
    const saved = store.bests[key] = { time: lap.time, sectors: lap.sectors, trace: b64.enc(lap.trace), ghost: b64.enc(bestGhost), xr: b64.enc(bestReplayX) };
    if (bestReplayBoost) saved.xb1 = { key, data: b64.enc(bestReplayBoost.samples), savedAt: Date.now() };
    if (bestReplayCut) saved.xc1 = { key, data: b64.enc(bestReplayCut.events), savedAt: Date.now() };
    if (bestReplayLoad) saved.xl1 = { key, data: b64.enc(bestReplayLoad.samples), savedAt: Date.now() };
    if (bestReplayShaft) saved.xs1 = { key, data: writeReplayShaft(bestReplayShaft) };
    saveStore(store, saved);
  } else if (e.type === 'invalid') {
    hud.message('トラックリミット違反 ― このラップは無効', 'bad', 2.5);
  }
}

// ---------- replay: trackside TV cameras / chase / onboard, engine audio from recorded rpm & throttle ----------
const tvCams = CITY ? [] : (() => {
  const list = [], R = (k) => (Math.sin(k * 91.7) * 0.5 + 0.5);
  for (let s = 0, k = 0; s < track.length; s += 105, k++) {
    const i = Math.floor(s / track.ds) % track.N;
    // outside of the local bend if there is one, else alternate
    let ks = 0; for (let j = 0; j < 60; j++) ks += track.k[(i + j) % track.N];
    const side = Math.abs(ks) > 0.02 ? (ks > 0 ? -1 : 1) : (k % 2 ? 1 : -1);
    const wall = side > 0 ? track.wallL[i] : track.wallR[i];
    const d = side * (wall + 3 + R(k) * 5);
    list.push({ s, x: track.x[i] + track.lx[i] * d, y: track._heightAt(i, 0, side * wall, s, null) + 2.5 + R(k + 3) * 5, z: track.z[i] + track.lz[i] * d });
  }
  return list;
})();
const RCAM = ['TV', 'CHASE', 'ONBOARD'];
const RCAM_JP = ['TVカメラ', '追従', '車載'];
function startReplay(kind) {
  const src = kind === 'best' ? (bestGhost ? { g: bestGhost, x: bestReplayX, boost: bestReplayBoost, cut: bestReplayCut, load: bestReplayLoad, shaft: bestReplayShaft, time: world.timing.best.time } : null) : lastReplay;
  if (!src || src.g.length < 16) { hud.message('リプレイできるラップがありません', 'bad', 1.5); return; }
  const boost = car.spec.turbo ? checkReplayBoost(src.boost, curCode(), src.g, src.x) : null;
  const cut = checkReplayCuts(src.cut, curCode(), src.g, src.x, GHOST_HZ);
  const load = checkReplayLoad(src.load, curCode(), src.g, src.x);
  const shaft = checkReplayShaft(src.shaft, curCode(), src.g, src.x);
  audio.resetCoastSource();
  replay = { ...src, boost, load, shaft, cutPlayback: cut ? {events:cut.events,time:0,loop:0} : null, t: 0, mode: 0, cam: -1, spin: 0, prevP: null, resetAudio: true, firstCutFrame:!!cut, kind };
  ui.close(); paused = false;
  document.body.classList.remove('driving'); document.body.classList.add('replay');
  ghostView.root.visible = false;
  skids.clear();
}
function stopReplay() {
  audio.stopReplayCut();
  audio.resetCoastSource();
  replay = null; document.body.classList.remove('replay'); camState.init = false;
  respawnHome(); ui.show('pause');
}
const rpShaftFrame = { shaft: 0, gear: 0 };
const rpProxy = { rpm: 1000, throttleEff: 0, engineT: 0, limiterCut: false, speed: 0, wheels: [] };
function replayFrame(dt) {
  if (camera.view && camera.view.enabled) camera.clearViewOffset();
  const r = replay;
  // Start a cut-bearing replay at sample zero, not one picture frame later.
  // This initializes the existing audio source and its clock together.
  if (r.firstCutFrame) { dt = 0; r.firstCutFrame = false; }
  r.t += dt;
  const n = r.g.length / 8;
  const wrapped = r.t * GHOST_HZ >= n - 1;
  if (wrapped) {
    r.t = 0; r.cam = -1;
    if (r.cutPlayback) r.cutPlayback.loop++;
    audio.resetCoastSource();
  }
  const oldCamera = r.cam;
  const f = r.t * GHOST_HZ, i = Math.floor(f), k = f - i, a = i * 8, b = (i + 1) * 8;
  const G = r.g, L = (o) => G[a + o] + (G[b + o] - G[a + o]) * k;
  const p = [L(0), L(1), L(2)];
  const qa = new THREE.Quaternion(G[a + 3], G[a + 4], G[a + 5], G[a + 6]).slerp(new THREE.Quaternion(G[b + 3], G[b + 4], G[b + 5], G[b + 6]), k);
  const X = r.x, xa = i * 4, xb = (i + 1) * 4, LX = (o) => (X ? X[xa + o] + (X[xb + o] - X[xa + o]) * k : 0);
  const speed = X ? LX(2) : (r.prevP ? Math.hypot(p[0] - r.prevP[0], p[2] - r.prevP[2]) / Math.max(dt, 1e-3) : 0);
  const vel = r.prevP && dt > 1e-4 ? [(p[0] - r.prevP[0]) / dt, (p[1] - r.prevP[1]) / dt, (p[2] - r.prevP[2]) / dt] : [0, 0, 0];
  r.prevP = p;
  r.spin += speed / car.spec.wheelRadius * dt;
  carView.updateReplay(p, [qa.x, qa.y, qa.z, qa.w], L(7), r.spin, X ? LX(3) : 0);
  // audio
  rpProxy.rpm = X ? LX(0) : 3000 + speed * 60; rpProxy.throttleEff = X ? LX(1) : 0.5; rpProxy.engineT = rpProxy.throttleEff * (audio.peakT || 400); rpProxy.speed = speed; rpProxy.boost = replayBoostAt(r.boost, i, k, car.spec.turbo, rpProxy.throttleEff);
  rpProxy.replayLoad = replayLoadAt(r.load, i, k);
  rpProxy.cutPlayback = r.cutPlayback;
  if (r.cutPlayback) r.cutPlayback.time = r.t;
  // camera
  const P = new THREE.Vector3(...p);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(qa);
  if (r.mode === 0) {
    // pick the TV camera ahead/around the car; switch with hysteresis
    let best = 0, bd = 1e18;
    tvCams.forEach((c, j) => { const d = (c.x - P.x) ** 2 + (c.z - P.z) ** 2 - (j === r.cam ? 900 : 0); if (d < bd) { bd = d; best = j; } });
    r.cam = best;
    const c = tvCams[best];
    camera.position.set(c.x, c.y, c.z);
    const dist = camera.position.distanceTo(P);
    camera.fov = Math.max(9, Math.min(55, 2 * Math.atan(3.6 / dist) * 180 / Math.PI));
    camera.up.set(0, 1, 0);
    camera.lookAt(P.x + fwd.x * 1.5, P.y + 0.3, P.z + fwd.z * 1.5);
  } else if (r.mode === 1) {
    const yaw = Math.atan2(fwd.x, fwd.z);
    const tgt = new THREE.Vector3(P.x - Math.sin(yaw) * 6, P.y + 1.9, P.z - Math.cos(yaw) * 6);
    if (r.cam !== -2) { camState.pos.copy(tgt); r.cam = -2; }
    camState.pos.lerp(tgt, Math.min(1, dt * 6));
    camera.position.copy(camState.pos); camera.up.set(0, 1, 0); camera.fov = 60;
    camera.lookAt(P.x + Math.sin(yaw) * 4, P.y + 0.7, P.z + Math.cos(yaw) * 4);
  } else {
    camera.position.copy(new THREE.Vector3(0, 0.66, 0.3).applyQuaternion(qa).add(P));
    camera.quaternion.copy(qa).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
    camera.fov = 70;
  }
  camera.updateProjectionMatrix();
  placeSun(P);
  // audio from the camera's point of view: TV cameras hear distance and Doppler, onboard hears the cabin
  {
    const dist = r.mode === 0 ? camera.position.distanceTo(P) : 0;
    let dop = 1;
    if (r.mode === 0 && dist > 0.5) {
      const dx = (camera.position.x - P.x) / dist, dy = (camera.position.y - P.y) / dist, dz = (camera.position.z - P.z) / dist;
      const vr = Math.max(-80, Math.min(80, vel[0] * dx + vel[1] * dy + vel[2] * dz)); // + = approaching
      dop = 343 / (343 - vr);
    }
    r.dop = (r.dop || 1) + (dop - (r.dop || 1)) * Math.min(1, dt * 8);
    const delay = r.mode === 0 && audio.mech
      ? recordedSourceDelay(r.g,GHOST_HZ,r.t,camera.position) : null;
    const tv = delay == null ? null : {delay, replayTime:r.t, cut:r.cam!==oldCamera, reset:wrapped || r.resetAudio};
    audio.listen = { dist, doppler: r.dop, tv };
    audio.ext = r.mode === 2 ? 0.25 : 1;
    // This layer goes straight to master, outside the TV distance/delay path.
    rpProxy.replayShaft = replayShaftAt(r.shaft, r.t, GHOST_HZ, r.mode !== 0, rpShaftFrame);
    rpProxy.spec = car.spec; audio.update(rpProxy, false);
    if (tv) r.resetAudio = false;
  }
  const rt = document.getElementById('rpTime');
  rt.textContent = `${r.kind === 'best' ? 'ベストラップ' : '直前のラップ'}  ${fmtTime(r.t)} / ${fmtTime(r.time)}  ${RCAM_JP[r.mode]}`;
}

// ---------- front-end ----------
document.body.classList.toggle('touch', isTouch);
const previews = {};
function coursePreview(id) {
  if (id === 'city') return { pts: [], length: 0 };
  if (!previews[id]) { const t = id === settings.course ? track : new Track(LAYOUTS[id]); const pts = []; for (let i = 0; i < t.N; i += 4) if (!t.hiddenI[i]) pts.push([t.x[i], t.z[i]]); pts.open = !!t.sprint; previews[id] = { pts, length: t.raceLength }; }
  return previews[id];
}
function startDriving(fromGarage) {
  if (raceMode) { clearRace(); fromGarage = true; }
  prepareEngineAudio(); audio.start();
  if (!started || fromGarage) { started = true; restart(); }
  ui.close();
  if (isTouch && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
}
const ui = createUI({
  settings, store, fmtTime, ENGINE_POS, DRIVE, SETUP_FIELDS, engines: ENGINE_LIB, cars: { CARS, CAR_ORDER }, isTouch, controls, car, world,
  saveStore: () => saveStore(store), applySettings, applyLayout, setupPost, buildLineMesh,
  engineAudioMode: () => audio.sim && !audio.mech ? 'classic' : audio.synth,
  curCode, codeOf: (e, d, m = settings.motor, c = settings.car) => layoutCode(e, d, m, c), medalSet: () => medalSet, history: () => history,
  isStarted: () => started, startDriving,
  quick: () => { if (CITY) return restart(); world.quickStart(); resetRun(); },
  restart: () => { restart(); },
  startReplay, stopReplay, cycleReplayCam: () => { if (replay) { replay.mode = (replay.mode + 1) % RCAM.length; replay.cam = -1; } },
  deleteRecords: () => { delete store.bests[curCode()]; if (store.splits) delete store.splits[curCode()]; history = history.filter((h) => (h.code || 'FR') !== curCode()); store.history = history; saveStore(store); bestGhost = null; bestReplayX = null; bestReplayBoost = null; bestReplayCut = null; bestReplayLoad = null; bestReplayShaft = null; world.timing.best = null; },
  toTitle: () => { clearRace(); started = false; audio.endDrive(); if (!CITY) world.respawn(track.layout.spawnS); resetRun(); },
  startRace, quitRace: () => quitRace(), isRacing: () => !!raceMode, raceResult,
  course: () => ({ id: settings.course, name: LAY.name, jp: LAY.jp, length: CITY ? 0 : track.length, tag: courseInfo(settings.course).tag }),
  courseList: () => [...COURSE_ORDER.map((id) => ({ id, name: LAYOUTS[id].name, jp: LAYOUTS[id].jp, length: coursePreview(id).length, desc: courseInfo(id).desc, real: !!LAYOUTS[id].real }))],
  city: CITY, cityIndex: CITY_INDEX,
  cityPos: () => (CITY ? { x: car.pos.x, z: car.pos.z, yaw: Math.atan2(car.fwd.x, car.fwd.z) } : null),
  cityPin: () => settings.cityPin || DEFAULT_PIN,
  pickCity: (x, z) => {
    settings.cityPin = { x: Math.round(x), z: Math.round(z) }; store.settings = settings; saveStore(store);
    if (!CITY) { settings.course = 'city'; store.settings = settings; saveStore(store); const tl = document.getElementById('tiLoad'); if (tl) { tl.style.display = ''; tl.textContent = '街を読み込み中…'; } location.reload(); return; }
    if (raceMode) clearRace();
    started = true; prepareEngineAudio(); audio.start(); cityGo(settings.cityPin); resetRun(); ui.close();
  },
  coursePreview: (id) => coursePreview(id).pts,
  selectCourse: (id) => { settings.course = id; store.settings = settings; saveStore(store); const tl = document.getElementById('tiLoad'); if (tl) { tl.style.display = ''; tl.textContent = 'コースを読み込み中…'; } location.reload(); },
  onMenu: (open) => { paused = open; },
});
applyLayout();
ui.show('title', false);

// ---------- main loop ----------
let last = performance.now(), acc = 0;
let popQueue = 0, popTimer = 0, lastThr = 0, rumbleT = 0, lowSec = 0, highSec = 0, needResize = false;
let fpsT = 0, fpsN = 0;
const fpsEl = document.getElementById('fps');
function applyResolution() {
  // resizing clears the canvas, so it must happen before this frame renders (never after)
  const pr = baseDPR * resScale;
  if (needResize || Math.abs(renderer.getPixelRatio() - pr) > 0.01) {
    renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight);
    if (composer) { composer.setPixelRatio(pr); composer.setSize(innerWidth, innerHeight); bloom.resolution.set(innerWidth / 2, innerHeight / 2); }
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    needResize = false;
  }
}
function frame(now) {
  requestAnimationFrame(frame);
  applyResolution();
  let dt = Math.min(0.1, (now - last) / 1000); last = now;
  controls.poll();
  if (replay) {
    for (const a of controls.take()) {
      if (a === 'pause') { stopReplay(); break; }
      if (a === 'camera') { replay.mode = (replay.mode + 1) % RCAM.length; replay.cam = -1; }
    }
  }
  for (const a of replay ? [] : controls.take()) {
    if (a === 'pause') { if (!ui.isOpen() && started) { ui.show('pause'); continue; } }
    if (paused) continue;
    if (a === 'shiftUp') { if (car.auto) { settings.auto = false; applySettings(); hud.message('マニュアル変速', '', 1); } car.shift(1); }
    if (a === 'shiftDown') { if (car.auto) { settings.auto = false; applySettings(); hud.message('マニュアル変速', '', 1); } car.shift(-1); }
    if (a === 'camera') { settings.camera = (settings.camera + 1) % camModes.length; applySettings(); hud.message(CAM_JP[settings.camera] + 'カメラ', '', 0.8); }
    if (a === 'reset' && CITY) { const sp = ground.findRoad(car.pos.x, car.pos.z, 80); if (sp) { ground.spawn = sp; world.respawn(0); } skids.last = [null, null, null, null]; camState.init = false; hud.message('道路に復帰', '', 1.2); continue; }
    if (a === 'reset') { world.recover(); skids.last = [null, null, null, null]; camState.init = false; hud.message('コースに復帰 ― このラップは無効', 'bad', 1.5); }
    if (a === 'restart' && !raceMode) restart();
    if (a === 'quick' && CITY) { restart(); continue; }
    if (a === 'quick' && !raceMode) { world.quickStart(); resetRun(); hud.message('クイックリトライ', '', 0.9); }
    if (a === 'mute') audio.toggleMute();
  }
  if (ui.isOpen()) ui.pollPad();
  lookBack = !!controls.lookHeld;
  if (replay) replayFrame(dt);
  if (CITY) { cityTick(); if (!cityPending) cityView.update(car.pos.x, car.pos.z); }
  if (backdrop) backdrop.update(car.pos.x, car.pos.z);
  if (lampL.length && scene.userData.lamps) {
    const Ls = scene.userData.lamps, px = car.pos.x, pz = car.pos.z, best = [];
    for (const p of Ls) { const d = (p[0] - px) ** 2 + (p[2] - pz) ** 2; if (d > 4900) continue; best.push([d, p]); }
    best.sort((a, b) => a[0] - b[0]);
    lampL.forEach((l, k) => { const b = best[k]; if (b) { l.position.set(b[1][0], b[1][1], b[1][2]); l.intensity = 300; } else l.intensity = 0; });
  }
  if (headL) { headL.position.set(car.pos.x + car.fwd.x * 1.9 + car.up.x * 0.1, car.pos.y + 0.25, car.pos.z + car.fwd.z * 1.9); headL.target.position.set(car.pos.x + car.fwd.x * 30, car.pos.y - 1.2 + car.fwd.y * 30, car.pos.z + car.fwd.z * 30); }
  // sprint (pass): a few seconds after the finish, back to the start for the next run
  if (sprintBackT > 0 && !paused && !replay && !raceMode) { sprintBackT -= dt; if (sprintBackT <= 0) { world.respawn(track.layout.spawnS); resetRun(); hud.message('スタート地点へ ― ラインを越えると計測開始', '', 2); } }
  if (!paused && !replay && !cityPending) {
    acc += dt;
    let n = Math.floor(acc / DT);
    if (n > 120) { n = 120; acc %= DT; }
    else acc -= n * DT;
    const gearBefore = car.gear;
    const manualShiftTarget = !car.auto && car.shiftTimer > 0 ? car.shiftTarget : gearBefore;
    const manualShiftEpoch = car.controlEpoch;
    for (let i = 0; i < n; i++) {
      controls.apply(car, DT);
      const tm = world.timing, recordCut = !raceMode && tm.lapActive;
      const from = tm.lapTime, lapStart = tm.lapStartT, cutEpoch = car.controlEpoch;
      const beforeCut = recordCut ? engineCutFlags(car) : 0;
      if (recordCut && recShaft && recShaft.epoch !== cutEpoch) captureReplayShaftEdge(recShaft, from, car);
      world.step();
      // Capture a completed tick before lap/Best/start events can replace
      // the current tape. The ordinary per-picture live audio is unchanged.
      if (recordCut) {
        const sameLap = tm.lapActive && tm.lapStartT === lapStart;
        const to = sameLap ? tm.lapTime : world.t - lapStart;
        captureReplayCutStep(recCut, from, to, beforeCut, engineCutFlags(car), car.controlEpoch === cutEpoch);
        if (sameLap) captureReplayShaftEdge(recShaft, to, car);
      }
      if (!raceMode && tm.lapActive && tm.lapTime >= recNext) {
        recNext += 1 / GHOST_HZ;
        rec.push(car.pos.x, car.pos.y, car.pos.z, car.q.x, car.q.y, car.q.z, car.q.w, car.wheels[0].steer);
        recX.push(car.rpm, car.throttleEff, car.speed, car.input.brake);
        if (car.spec.turbo) recBoost.push(car.boost);
        recLoad.push(engineAudioLoad(car.engineT,audioPeakTorque(car.spec)));
        sampleReplayShaft(recShaft, car);
      }
      if (world.events.length) { for (const e of world.events) onEvent(e); world.events.length = 0; }
    }
    // A respawn can also pick the requested gear, but is not a shift.
    if (car.gear !== gearBefore && (car.auto ||
      (car.controlEpoch === manualShiftEpoch && car.gear === manualShiftTarget))) audio.shiftClick();
    // afterfire: the engine-sound sim decides when the exhaust lights (fuel x pipe heat, per engine) and reports
    // each bang via audio.onPop -> flames. This scripted fallback only runs without the worklet.
    if (!audio.sim) {
    if (car.gear < gearBefore && car.gear > 0) { popQueue += 2 + Math.floor(Math.random() * 3); }
    if (car.gear > gearBefore && gearBefore > 0 && car.rpm > 6000) { audio.pop(0.8); carView.fire(0.7); } // ignition-cut upshift bang
    if (lastThr > 0.6 && car.throttleEff < 0.05 && car.rpm > 5500) popQueue += 3 + Math.floor(Math.random() * 4);
    lastThr = car.throttleEff;
    popTimer -= dt;
    if (popQueue > 0 && popTimer <= 0 && car.rpm > 3000 && car.throttleEff < 0.2) {
      popQueue--; popTimer = 0.03 + Math.random() * 0.09;
      const st = 0.5 + Math.random() * 0.5; audio.pop(st); if (Math.random() < 0.6) carView.fire(st);
    } else if (car.throttleEff > 0.4) popQueue = 0;
    }
    // gamepad rumble
    if (controls.device === 'gamepad' && settings.rumble !== false) {
      rumbleT -= dt;
      if (rumbleT <= 0) {
        rumbleT = 0.08;
        let curb = 0, slip = 0;
        for (const w of car.wheels) { if (w.surf === 1) curb += 0.25; if (w.surf === 2 || w.surf === 3) curb += 0.07; slip = Math.max(slip, Math.min(1, (w.util - 0.9) * 2)); }
        const strong = Math.min(1, curb * Math.min(1, car.speed / 15) + car.wallHit * 2), weak = Math.min(1, Math.max(0, slip) * 0.7 + car.rpm / 9000 * 0.08);
        for (const p of navigator.getGamepads ? navigator.getGamepads() : []) if (p && p.vibrationActuator && (strong > 0.02 || weak > 0.05)) p.vibrationActuator.playEffect('dual-rumble', { duration: 100, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
      }
    }
    if (car.wallHit > 0.15 && (car.lastWallImpact || 0) > 2) { audio.impact(car.lastWallImpact / 10); car.lastWallImpact = 0; }
    skids.update(car);
    smoke.update(car, dt, innerHeight);
    sparks.update(car, dt);
    // what the car hears around it: nearest barrier (distance, side) and whether it is inside a tunnel
    if (!CITY) {
      const i = world.proj.i | 0, d = world.d || 0, dl = track.wallL[i] - d, dr = track.wallR[i] + d;
      const tn = (LAY.tunnels || []).some(([a, b]) => world.s >= a && world.s <= b);
      audio.env = { wall: Math.max(0.3, Math.min(dl, dr) - 0.9), side: dl < dr ? 1 : -1, tunnel: tn };
    }
  }
  if (!replay) carView.update();
  const rivalSounds = raceMode && !paused && !replay ? [] : null;
  if (raceMode) {
    const R = raceMode.race, others = [];
    for (const e of R.entrants) if (e.view) {
      e.view.update();
      const far = Math.hypot(e.car.pos.x - car.pos.x, e.car.pos.z - car.pos.z) > 70;
      if (e.view.farShadow !== far) { e.view.farShadow = far; e.view.root.traverse((m) => { if (m.isMesh) m.castShadow = !far; }); }
      others.push({ x: e.car.pos.x, z: e.car.pos.z, color: e.color });
      if (rivalSounds) rivalSounds.push({ id:e.car, epoch:e.car.controlEpoch, pos:e.car.pos, rpm:e.car.rpm, thr:e.car.throttleEff, cyl:e.cyl });
    }
    hud.others = others;
    const me = R.entrants.find((q) => q.player);
    hud.raceUpdate(dt, R, me, (e) => e.car.speed);
    if (raceMode && raceMode.finished && !paused) { raceMode.resT -= dt; if (raceMode.resT <= 0) { raceMode.finished = false; ui.show('result'); } }
  }
  // ghost
  let gp = null;
  if (replay) { /* replay drives the car view */ } else if (settings.ghost && !raceMode && world.timing.lapActive && bestGhost) {
    const g = ghostSample(world.timing.lapTime);
    if (g) { ghostView.updateGhost(g.p, g.q, g.steer); gp = g.p; }
    ghostView.root.visible = !!g;
  } else ghostView.root.visible = false;
  if (!replay) {
    if (window.__camOverride) window.__camOverride(camera, car);
    else if (!started) attractCam(dt);
    else updateCamera(dt);
    const wallListener = !CITY && !paused ? audio.env : null;
    const f = wallListener || (rivalSounds && !paused) ? camera.getWorldDirection(audioHeading) : null;
    if (rivalSounds && !paused) {
      audio.opps(rivalSounds,camera.position,{x:-f.z,z:f.x},now/1000,2*settings.camera+Number(lookBack),car.controlEpoch,car.pos);
    } else if (raceMode) audio.oppsOff();
    const nearBumper = camModes[settings.camera] === 'BUMPER';
    audio.ext = onboardCam() ? 0.25 : 1; audio.listen = nearBumper ? { nearBumper } : null;
    if ((!onboardCam() || nearBumper) && audio.receiver && hasExteriorSources(car.spec)) {
      const pose = carView.root;
      listenerLocal.copy(camera.position).sub(pose.position).applyQuaternion(receiverInvQ.copy(pose.quaternion).invert());
      audio.listen = { nearBumper, exterior: exteriorSourceGains(car.spec, listenerLocal, CAMP.WIDE) };
    } else if (car.spec.sound === 'I4_TURBO') {
      // Nominal front snorkel and rear tail outlet points, not measured
      // chassis mounts. Compute source distances at the current camera.
      const len = car.spec.dims?.[0] ?? 4.44, h = car.spec.cgHeight;
      const pose = carView.root;
      inletRxP.set(0.22, 0.15 - h, 0.43 * len).applyQuaternion(pose.quaternion).add(pose.position);
      tailRxP.set(0, 0.21 - h, -0.49 * len).applyQuaternion(pose.quaternion).add(pose.position);
      audio.listen = { inletM: camera.position.distanceTo(inletRxP), tailM: camera.position.distanceTo(tailRxP),
        nearBumper };
    } else if (car.spec.sound === 'V8_FLAT_TT') {
      // The 720S feeds through both rear-quarter inlets. Use an equivalent
      // equal-power distance for the shared acoustic stem, not a second DSP.
      // The positions are dimension-relative estimates, not measured mounts.
      const [len, width] = car.spec.dims, h = car.spec.cgHeight;
      const pose = carView.root;
      inletRxP.set(0.42 * width, 0.72 - h, -0.20 * len).applyQuaternion(pose.quaternion).add(pose.position);
      const left = Math.max(0.5, camera.position.distanceTo(inletRxP));
      inletRxP.set(-0.42 * width, 0.72 - h, -0.20 * len).applyQuaternion(pose.quaternion).add(pose.position);
      const right = Math.max(0.5, camera.position.distanceTo(inletRxP));
      tailRxP.set(0, 0.68 - h, -0.48 * len).applyQuaternion(pose.quaternion).add(pose.position);
      audio.listen = { inletM: Math.SQRT2 / Math.hypot(1 / left, 1 / right), tailM: camera.position.distanceTo(tailRxP), nearBumper };
    }
    if (wallListener) {
      const i = world.proj.i | 0;
      (audio.listen ||= {}).barrierPan = barrierCameraPan(wallListener.side, track.lx[i], track.lz[i], f.x, f.z);
    }
    audio.update(car, paused, !cityPending, DT);
  }
  updateProbe(false);
  hud.update(dt, world, gp, settings, controls);
  { // next medal to chase
    const bt = world.timing.best ? world.timing.best.time : Infinity; let nx = null;
    for (let k = medalSet.length - 1; k >= 0; k--) if (bt > medalSet[k][1]) { nx = medalSet[k]; break; }
    const el = document.getElementById('target'), lb = document.getElementById('tgLabel');
    const txt = nx ? fmtTime(nx[1]) : '達成';
    const lab = nx ? ({ PLATINUM: 'プラチナ', GOLD: 'ゴールド', SILVER: 'シルバー', BRONZE: 'ブロンズ' })[nx[0]] : 'メダル';
    if (el.textContent !== txt) el.textContent = txt; if (lb.textContent !== lab) lb.textContent = lab;
  }
  grassTime.value += dt;
  if (scene.userData.sky && scene.userData.sky.material.uniforms.time) scene.userData.sky.material.uniforms.time.value += dt;
  if (composer) {
    grade.uniforms.uSpeed.value = Math.max(0, Math.min(1, (car.speed - 22) / 55)) * (CAMP[camModes[settings.camera]] ? CAMP[camModes[settings.camera]].blur : 0.9);
    grade.uniforms.uTime.value = (grade.uniforms.uTime.value + dt) % 100;
    composer.render(dt);
  } else renderer.render(scene, camera);
  fpsN++; fpsT += dt;
  if (fpsT > 1) {
    const fps = fpsN / fpsT;
    // dynamic resolution: keep ~60 fps by scaling the render resolution
    if (!paused) {
      lowSec = fps < 50 ? lowSec + 1 : 0;
      highSec = fps > 58.5 ? highSec + 1 : 0;
      if (lowSec >= 2 && resScale > 0.6) { resScale = Math.max(0.6, resScale - 0.1); lowSec = 0; }
      else if (highSec >= 4 && resScale < 1) { resScale = Math.min(1, resScale + 0.1); highSec = 0; }
    }
    fpsEl.textContent = Math.round(fps) + ' fps · ' + Math.round(resScale * 100) + '%'; fpsN = 0; fpsT = 0;
  }
}
// initial camera / render behind title
camState.init = false;
updateCamera(0.016);
requestAnimationFrame(frame);
window.__tone = (v) => {
  const T = { base: [THREE.AgXToneMapping, 0.72, 1.14, 1.06], aces: [THREE.ACESFilmicToneMapping, 0.62, 1.05, 1.04], agxg: [THREE.AgXToneMapping, 0.74, 1.32, 1.16], neutral: [THREE.NeutralToneMapping, 0.62, 1.12, 1.1] }[v];
  if (!T) return; renderer.toneMapping = T[0]; renderer.toneMappingExposure = T[1]; if (grade) { grade.uniforms.uSat.value = T[2]; grade.uniforms.uCon.value = T[3]; }
  scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
};
window.__game = { world, car, settings, controls, audio, renderer, get raceMode() { return raceMode; }, ui, get carView() { return carView; }, camera, scene, setReplay: (d) => { lastReplay = d; }, startReplay };

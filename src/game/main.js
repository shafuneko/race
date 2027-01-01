import { DriveTraffic } from './drive-traffic.js';
import { installFilm } from './film.js';
import { TrackReflection } from './track-reflection.js';
import * as THREE from 'three';
import { World, DT } from '../sim/world.js';
import { sprintReturnDue } from './sprint-return.js';
import { Controls } from './input.js';
import { playRumble, rumbleEffect, rumbleLevel } from '../input/rumble.js';
import { DRIVING_DEFAULTS, applyDrivingStyle, configureDriving } from '../sim/control/driving-style.js';
import { CarAudio } from './audio.js';
import { resolveEngineAudioMode } from './enginesound/rate.js';
import { barrierCameraPan } from './enginesound/barrier-camera.js';
import { exteriorSourceGains, hasExteriorSources, LEVEL_POSE } from './enginesound/exterior.js';
import { recordedSourceDelay } from './enginesound/tv-propagation.js';
import { checkReplayBoost, recordedReplayBoost, readReplayBoost, replayBoostAt, checkReplayCuts, recordedReplayCuts, readReplayCuts, writeReplayStore, audioPeakTorque, engineAudioLoad, checkReplayLoad, recordedReplayLoad, readReplayLoad, replayLoadAt } from './enginesound/replay-source.js';
import { advanceReplayClock, replayDuration, replayIndex } from './replay-clock.js';
import { captureCutTransition, captureReplayCutStep, engineCutFlags, engineAudioCut } from './enginesound/replay-cut.js';
import { startReplayShaft, captureReplayShaftEdge, sampleReplayShaft, recordedReplayShaft, readReplayShaft, writeReplayShaft, checkReplayShaft, replayShaftAt } from './enginesound/replay-shaft.js';
import { setWindTime } from './wind.js';
import { buildWorld, buildSkyAndLights } from './scene.js';
import { createFrameRateMeter } from './frame-rate.js';
import { renderReflectionFaces } from './reflection-faces.js';
import { prime, primePasses } from './town/prime.js';
import { keepShadows } from './still-shadows.js';
import { buildPhotoDay, restoreFog, WEATHER } from './look.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { MeteredGrade } from './metered-grade.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { CarView, setCarTextureQuality, resetCarViews } from './carview.js';
import { RaceEffects } from './race-effects.js';
import { HUD, fmtTime } from './hud.js';
import { makeForceTrace, makePhysicsDebug } from './physics-debug.js';
import { createUI } from './ui.js';
import { courseKeys } from './course-keys.js';
import { buildSpec, ENGINE_POS, DRIVE, SETUP_FIELDS } from '../sim/carspec.js';
import * as ENGINE_LIB from '../sim/engines.js';
import { CARS, CAR_ORDER, DEFAULT_CAR } from '../sim/cars.js';
import { P_OPT } from '../sim/thermal.js';
import { idealLap, medals } from '../sim/laptime.js';
import { AIDriver, AI_LEVELS } from '../sim/ai.js';
import { Race, NAMES } from '../sim/race.js';
import { setOffTrack } from '../sim/track-core.js';
import { ENGINE_SOUNDS } from './enginesound/presets.js';
import { camModes, CAM_JP, CAMP } from './camera/presets.js';
import { updateDrivingCamera } from './camera/driving.js';
import { positionSun } from './camera/sun.js';
import { updateAttractCamera } from './camera/attract.js';

import { STORE, modelFor, isR5LaunchContext, isR5TestLaunchContext, r5RackMode, validateLaunchContext, launchPreferences } from './launch-data.js';
const inletRxP = new THREE.Vector3(), tailRxP = new THREE.Vector3();
const listenerLocal = new THREE.Vector3(), receiverInvQ = new THREE.Quaternion();
const audioHeading = new THREE.Vector3();

export async function mountGame({ draft, layout: LAY, terrain, catalog, signal, onExit, registerCleanup, audioContext, launchContext, sessionStorage, persistence, preferenceOverrides }) {
validateLaunchContext(launchContext);
const r5 = isR5LaunchContext(launchContext);
const r5test = isR5TestLaunchContext(launchContext);
if (r5 && (!sessionStorage || (r5test && draft.mode !== 'timeattack'))) throw new Error('Invalid R5 mount');
const storeKey = r5 ? launchContext.store : STORE;
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const params = new URLSearchParams(location.search);
const fixedResolution = params.get('resolution') === 'fixed';
function loadStore0() { try { return JSON.parse((r5 ? sessionStorage : localStorage).getItem(storeKey)) || {}; } catch { return {}; } }
const preRace = launchPreferences(preferenceOverrides);
const queryQuality = launchPreferences({quality:params.get('q')}).quality;
const preferredQuality = preRace.quality ?? launchPreferences(loadStore0().settings).quality;
const qLevel = queryQuality || preferredQuality || (isTouch ? 'low' : 'high');
const quality = { level: qLevel, low: qLevel === 'low' };
setCarTextureQuality(qLevel);

// ---------- persistence ----------
const b64 = {
  enc(f32) { const u = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); },
  dec(str) { const s = atob(str); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Float32Array(u.buffer); },
};
function loadStore() { try { return JSON.parse((r5 ? sessionStorage : localStorage).getItem(storeKey)) || {}; } catch { return {}; } }
function saveStore(o, optionalBoostRecord, changedSettings = [], removedBestKey = null, lapUpdate = null) {
  let payload = o;
  const latestStore = loadStore();
  if (o.settings) {
    // The active tab keeps its own mix. Persist this tab's explicit audio
    // edits, but don't copy stale volume/mode over another tab's choices.
    const latest = launchPreferences(latestStore.settings);
    for (const key of ['volume', 'engineSynth']) {
      if (changedSettings.includes(key) || latest[key] === undefined || latest[key] === o.settings[key]) continue;
      if (payload === o) payload = { ...o, settings: { ...o.settings } };
      payload.settings[key] = latest[key];
    }
  }
  if (!persistence?.isVolatile() && latestStore.bests && o.bests) {
    // History/settings writes must not republish this tab's stale PBs.
    const bests = { ...latestStore.bests };
    const archived = { ...latestStore.incompleteBests, ...o.incompleteBests };
    if (latestStore.best && o.bests.FR && !bests.FR) bests.FR = o.bests.FR;
    for (const [key, old] of Object.entries(archived)) {
      const current = bests[key];
      if (old && current?.time === old.time && current?.ghost === old.ghost) delete bests[key];
    }
    const incoming = optionalBoostRecord && Object.entries(o.bests).find(([, r]) => r === optionalBoostRecord);
    if (incoming) {
      const [key, record] = incoming;
      if (!Number.isFinite(bests[key]?.time) || record.time < bests[key].time) bests[key] = record;
      else o.bests[key] = bests[key];
    }
    if (removedBestKey !== null) {
      delete bests[removedBestKey];
      delete archived[removedBestKey];
    }
    payload = { ...payload, bests };
    if (Object.keys(archived).length || latestStore.incompleteBests || o.incompleteBests) payload.incompleteBests = archived;
  }
  // Merge only this action into the saved history and sector minima. A tab
  // changing settings has no timing changes to write back.
  if (Array.isArray(latestStore.history) || Array.isArray(o.history) || lapUpdate?.row || removedBestKey !== null) {
    let rows = latestStore.history || o.history || [];
    if (removedBestKey !== null) rows = rows.filter(h => (h.code || 'FR') !== removedBestKey);
    if (lapUpdate?.row) rows = [lapUpdate.row, ...rows].slice(0, 50);
    o.history = rows;
  }
  if (latestStore.splits || o.splits || lapUpdate?.splits || removedBestKey !== null) {
    const splits = { ...(latestStore.splits || o.splits) };
    if (removedBestKey !== null) delete splits[removedBestKey];
    if (lapUpdate?.splits) {
      const { key, values } = lapUpdate.splits;
      let previous = splits[key];
      const archived = o.incompleteBests?.[key] || latestStore.incompleteBests?.[key];
      if (archived && previous?.length === 1 && previous[0] === archived.time) previous = null;
      splits[key] = values.map((v, i) => previous?.[i] == null ? v : Math.min(previous[i], v));
    }
    o.splits = splits;
  }
  if (payload !== o) {
    if (o.history) payload.history = o.history;
    if (o.splits) payload.splits = o.splits;
  }
  try {
    persistence?.beginWrite();
    writeReplayStore(r5 ? sessionStorage : localStorage, storeKey, payload, optionalBoostRecord);
    return !persistence?.isVolatile();
  } catch (error) {
    console.warn(error);
    // Serialization/program errors are not storage failures. Let native quota retry first.
    if (persistence?.isBackingWriteError(error) && persistence.enterVolatile()) {
      try { writeReplayStore(sessionStorage, storeKey, payload, optionalBoostRecord); }
      catch (retryError) { console.warn(retryError); }
    }
    return false;
  }
}
const store = loadStore();
const settings = Object.assign({ ...DRIVING_DEFAULTS, offTrack: 'arcade', course: 'kirishima', rOpps: isTouch ? 3 : 5, rLaps: 3, rLevel: 'normal', rGrid: 'back', engine: 'F', drive: 'RWD', warmers: true, post: true, camera: 0, gFeel: 'mid', volume: 0.8, ghost: true, turnGuide: true, engineSynth: 'auto', motor: 'I6_NA', car: 'KAZE_GT' }, store.settings || {}, preRace, draft.race, { course: draft.course, car: draft.car, quality: preferredQuality ?? '' });
const rackMode = r5RackMode(launchContext);
if (rackMode) settings.driftRack = rackMode;
else delete settings.driftRack;

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: quality.level !== 'high', powerPreference: 'high-performance' });
const baseDPR = Math.min(devicePixelRatio, quality.level === 'high' ? 1.75 : quality.level === 'mid' ? 1.25 : 1);
let resScale = 1;
renderer.setPixelRatio(baseDPR);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.62;
const PHOTO = params.get('look') !== 'classic';
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.getElementById('app').appendChild(renderer.domElement);
let frameId = 0, scene, sceneNeedsFrame = true;
const disposers = [];
registerCleanup(() => {
  cancelAnimationFrame(frameId);
  for (const dispose of disposers.reverse()) dispose();
  renderer.domElement.remove();
  // Release the old GPU context after returning the DOM to the menu.
  // Software or mobile drivers can make the context-loss call block.
  setTimeout(() => {
    renderer.dispose();
    renderer.forceContextLoss();
    scene?.traverse((o) => {
      o.geometry?.dispose();
      for (const material of [].concat(o.material || [])) material.dispose();
      o.shadow?.map?.dispose();
    });
    scene?.environment?.dispose();
  }, 0);
  resetCarViews();
  delete window.__game;
  delete window.__tone;
  delete window.__sparks;
  document.getElementById('menu').classList.remove('show');
  document.body.classList.remove('driving', 'racing', 'replay', 'on-title', 'free-drive');
});
// The Photo load awaits assets before the live garage state exists.
let contextLossDraft = () => draft;
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  onExit({ draft: contextLossDraft(), error: '描画が途切れました。設定を選び直して再試行してください。' });
}, { signal });
scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 8000);
addEventListener('resize', () => { needResize = true; }, { signal });

// C1 is retired. The selected session supplies its only layout.
const CITY = false;
const ground = null;
const world = new World(undefined, LAY, ground, { tireMode: r5 ? 'r5' : 'mf' });
const car = world.car;
if (r5 && car.previewTire !== 'r5') throw new Error('R5 World backend mismatch');
const track = world.track;
const driveNight=draft.mode==='drive' && LAY.id==='wangan' && draft.timeOfDay==='night';
const NIGHT = !!LAY.night || driveNight;
scene.userData.night=NIGHT;
let photo = null;
setWindTime(0);
restoreFog();
if (PHOTO && !LAY.night) {
  const sky=params.get('sky');
  const weather = driveNight ? 'night' : WEATHER[sky] && sky!=='night' ? sky : 'clear';
  let baseY = Infinity; for (let i = 0; i < track.y.length; i++) baseY = Math.min(baseY, track.y[i]);
  photo = await buildPhotoDay(scene, renderer, quality, { weather, baseY: Number.isFinite(baseY) ? baseY : 0, signal });
  renderer.toneMappingExposure = photo.exposure;
}
const { sun, sunDir } = photo || buildSkyAndLights(scene, renderer, quality, NIGHT);
if (NIGHT && !photo) renderer.toneMappingExposure = 0.9;
disposers.push(installFilm(renderer, photo?.balance));
let cityView = null, cityPending = null;
const traffic = draft.mode === 'drive' && LAY.id === 'wangan' ? new DriveTraffic(track, scene, quality.low) : null;
world.freeDrive = !!traffic;
const { highway } = buildWorld(scene, track, quality, terrain, world.freeDrive);
if (highway) disposers.push(()=>highway.dispose());
if (traffic) disposers.push(()=>traffic.dispose());
// On a course nothing moves but the cars of the race.
else disposers.push(keepShadows(renderer, scene, sun, sunDir, () => [carView, ...(raceMode?.race.entrants.map((e) => e.view) || [])].filter(Boolean).map((v) => v.root)));
document.body.classList.toggle('free-drive', !!traffic);
let backdrop = null;
// headlights at night
let headL = null, lampL = [];
if (NIGHT) {
  // the lamps nearest the car become real lights (the rest are only glow + pools on the road)
  for (let k = 0; k < (quality.low?1:2); k++) { const l = new THREE.PointLight(0xffdfb5, 0, 34, 1.6); l.castShadow = false; scene.add(l); lampL.push(l); }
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
  world.respawn(0); effects.reset(); camState.init = false;
  if (el && carView && carView.loaded) el.style.display = 'none';
}
function respawnHome() {
  world.respawn(track.layout.spawnS);
}

// ---------- post-processing: MSAA HDR target -> bloom -> linear lens effects -> output ----------
const GradeShader = {
  uniforms: { tContact: { value: null }, tDepth: { value: null }, uLens: { value: new THREE.Vector4() }, uExposure: { value: null }, uHeat: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, tDiffuse: { value: null }, uVig: { value: 0.14 }, uSat: { value: 1 }, uCon: { value: 1 }, uSpeed: { value: 0 }, uTime: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `uniform vec4 uHeat[4]; uniform sampler2D tDiffuse, uExposure, tDepth, tContact; uniform vec4 uLens; uniform float uVig, uSat, uCon, uSpeed, uTime; varying vec2 vUv;
    void main(){
      vec2 uv = vUv;
      float haze = 0.0;
      for (int i = 0; i < 4; i++) {
        vec4 spot = uHeat[i];
        if (spot.w <= 0.0) continue;
        vec2 offset = (vUv - spot.xy) * vec2(1.65, 1.0) / spot.z;
        haze += spot.w * max(0.0, 1.0 - dot(offset, offset));
      }
      if (haze > 0.0) uv.x += 0.002 * min(haze, 1.0) * sin(uv.y * 370.0 - uTime * 17.0 + sin(uv.x * 97.0));
      vec2 c = vUv - 0.5; float r2 = dot(c,c);
      // Slight barrel distortion, with subpixel lateral colour at the rim.
      vec2 pixel = 1. / vec2(textureSize(tDiffuse, 0));
      uv -= c * (.009 * r2);
      vec3 col = texture2D(tDiffuse, uv).rgb;
      if (r2 > .085) {
        vec2 fringe = c * pixel * (.55 * smoothstep(.085,.48,r2));
        col.r = texture2D(tDiffuse, uv + fringe).r;
        col.b = texture2D(tDiffuse, uv - fringe).b;
      }
      // Perspective depth is linear in reciprocal distance. Share one
      // six-sample aperture with motion blur, keeping in-focus pixels sharp.
      float invZ = mix(uLens.x, uLens.y, texture2D(tDepth, uv).r);
      float coc = min(3.6, max(0.,abs(invZ-uLens.z)*uLens.w - .52));
      float focusBand = smoothstep(.04,.34,abs(invZ-uLens.z)/uLens.z);
      float motion = smoothstep(.025,.21,r2) * uSpeed * focusBand;
      if (coc > .06 || motion > .015) {
        const vec2 disk[6] = vec2[6](vec2(.92,.12),vec2(-.92,-.12),
          vec2(-.41,.72),vec2(.41,-.72),vec2(-.26,-.46),vec2(.26,.46));
        vec2 trail = c * (.031 * motion * (.35 + r2 * 3.2));
        vec3 acc = col;
        float ws = 1.;
        for (int i=0; i<6; ++i) {
          float tap = (float(i)+.5)/6.;
          vec2 offset = disk[i] * pixel * coc - trail * tap;
          vec3 sampleRGB = texture2D(tDiffuse,uv+offset).rgb;
          float w = 1. - motion * tap;
          // Reject foreground colours when filtering a distant background.
          if (coc > .6) {
            float other = mix(uLens.x,uLens.y,texture2D(tDepth,uv+offset).r);
            w *= 1. - smoothstep(.015,.065,other-invZ);
          }
          acc += sampleRGB*w;
          ws += w;
        }
        col = mix(col,acc/ws,max(smoothstep(.06,1.05,coc),motion));
      }
      // Stay linear until OutputPass. Preserve HDR values above 1 for the
      // highlight shoulder, and reject non-finite samples before grading.
      if (any(isnan(col)) || any(isinf(col))) col = vec3(0.);
      // Keep sky, brake lamps and bright specular highlights clean.
      vec2 contact = texture2D(tContact,(uv/pixel-.5) / (2.*vec2(textureSize(tContact,0)))).rg;
      float mismatch = abs(contact.g-invZ) / max(invZ,.001);
      float ao = contact.r * (1.-smoothstep(.025,.105,mismatch));
      col *= 1. - ao * (1.-smoothstep(.32,1.1,max(col.r,max(col.g,col.b))));
      float l = dot(col, vec3(.2126, .7152, .0722));
      col = mix(vec3(l), col, uSat);
      col = (col - .18) * uCon + .18;
      float exposure = texture2D(uExposure,vec2(.5)).r;
      // Cosine-fourth lens falloff, softened for the wide driving camera.
      float lens = 1. + uVig * dot(c * vec2(1.12,.85), c * vec2(1.12,.85));
      col *= exposure / (lens * lens);
      // Fine monochrome grain in midtones. Freeze it when replay pauses.
      float noise = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711,.005837)) + floor(uTime*24.)*.013));
      col *= 1. + (noise - .5) * .012 * (1. - smoothstep(.28, 1.2, l));
      gl_FragColor = vec4(max(col, vec3(0.)), 1.);
    }`,
};
let composer = null, bloom = null, grade = null;
// Inverse-distance focus with a 24 mm sensor height and a bounded aperture.
function focusLens(subject) {
  const distance = camera.position.distanceTo(subject);
  const focal = .012 * camera.projectionMatrix.elements[5];
  const focus = distance < 3 ? 18 : distance;
  const radius = composer.readBuffer.height * focal*focal / (.048 * 2.4);
  grade.ao.uniforms.focalPixels.value = .5 * composer.readBuffer.height * camera.projectionMatrix.elements[5];
  grade.uniforms.uLens.value.set(1/camera.near,1/camera.far,1/focus,radius);
}
function disposePost() {
  if (!composer) return;
  // EffectComposer only owns its two targets and copy pass. Release the added
  // passes too, including the bright filter omitted by UnrealBloomPass r187.
  bloom.materialHighPassFilter.dispose();
  for (const pass of composer.passes) pass.dispose();
  composer.dispose();
  composer = bloom = grade = null;
}
disposers.push(disposePost);
function setupPost() {
  const enabled = !!settings.post && quality.level === 'high';
  if (enabled === !!composer) return;
  sceneNeedsFrame = true;
  if (!enabled) { disposePost(); return; }
  const rt = new THREE.WebGLRenderTarget(innerWidth * renderer.getPixelRatio(), innerHeight * renderer.getPixelRatio(), { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, rt);
  // The supplied target is already in device pixels. Set logical dimensions
  // before adding passes so the composer applies the pixel ratio only once.
  composer.setSize(innerWidth, innerHeight);
  // Grade and output both swap buffers, so only the scene target needs
  // sampled depth. Bloom blends in place without writing depth.
  const read = composer.readBuffer;
  // Only the scene pass rasterizes geometry. The grade covers every pixel
  // once and the output pass then restores the original buffer order.
  composer.writeBuffer.samples = 0;
  composer.writeBuffer.depthBuffer = false;
  read.depthTexture = new THREE.DepthTexture(read.width, read.height);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.14, 0.29, 1.48);
  bloom.highPassUniforms.smoothWidth.value = .74;
  composer.addPass(bloom);
  grade = new MeteredGrade(GradeShader);
  grade.uniforms.tDepth.value = read.depthTexture;
  composer.addPass(grade);
  composer.addPass(new OutputPass());
}
setupPost();
let carView, ghostView;
camera.layers.enable(2);
camera.layers.enable(1);   // opponents
// dynamic reflection probe around the car: paint and glass mirror the real surroundings (sky, trees, fencing, track)
let probe = null;
const localReflection = photo && quality.level === 'high' ? new TrackReflection() : null;
localReflection?.attachCourse(scene);
disposers.push(() => localReflection?.dispose());
disposers.push(() => probe?.rt.dispose());
// The photo look lights everything, car included, from the same HDR sky: a separate probe of the
// scene made the car read darker than the road beside it.
if (quality.level !== 'low' && !photo) {
  const rt = new THREE.WebGLCubeRenderTarget(quality.level === 'high' ? 256 : 128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const cc = new THREE.CubeCamera(0.4, 900, rt);
  probe = { rt, cc, n: 0 };
  scene.add(cc);
}
function updateProbe(force) {
  if ((!probe && !localReflection) || !carView || !carView.loaded) return;
  if (probe && !force && (probe.n++ % (quality.level === 'high' ? 3 : 6)) !== 0) return;
  probe?.cc.position.set(car.pos.x, car.pos.y + 0.3, car.pos.z);
  const v1 = carView.root.visible, v2 = ghostView.root.visible, v3 = carView.blobRoot ? carView.blobRoot.visible : false;
  carView.root.visible = false; ghostView.root.visible = false; if (carView.blobRoot) carView.blobRoot.visible = false;
  try {
    if (localReflection) return localReflection.update(renderer, scene, carView.root.position, force);
    renderReflectionFaces(renderer, scene, probe.cc);
    probe.rt.texture.needsPMREMUpdate = true;
  } finally {
    carView.root.visible = v1; ghostView.root.visible = v2; if (carView.blobRoot) carView.blobRoot.visible = v3;
  }
}
function applyProbe() {
  if (localReflection) return localReflection.attach(carView);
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
  const glb = modelFor(C, params);
  const tl = document.getElementById('tiLoad'); if (tl) tl.style.display = '';
  carView = new CarView(car, { glb, paint: C.paint });
  carView.onReady = () => { if (signal.aborted) return; const el = document.getElementById('tiLoad'); if (el) el.style.display = 'none'; carView.loaded = true; sceneNeedsFrame = true; applyProbe(); updateProbe(true); };
  scene.add(carView.root);
  if (carView.blobRoot) scene.add(carView.blobRoot);
  ghostView = new CarView(car, { ghost: true, glb, paint: C.paint });
  ghostView.root.visible = false;
  scene.add(ghostView.root);
}
const effects = new RaceEffects(scene, quality.low);
window.__sparks = effects.sparks;
// Order every shader the scene has so far. The driver compiles them side by side while the cars load; the first frame would wait for one after the other.
function orderShaders() {
  const cube = localReflection?.target || probe?.rt;
  prime(renderer, camera, scene, composer ? [composer.readBuffer] : cube ? [null, cube] : [null]);
}
orderShaders();
if (composer) primePasses(renderer, composer.readBuffer, [bloom.materialHighPassFilter, ...bloom.separableBlurMaterials, bloom.compositeMaterial, bloom.blendMaterial, grade.meter.material, grade.ao.material, grade.material]);
const controls = new Controls(signal);
controls.settings = settings;
const audio = new CarAudio(audioContext);
disposers.push(() => audio.dispose());
audio.onPop = (st) => { if (carView) carView.fire(Math.min(1, st)); };
const hud = new HUD(track, signal);
persistence?.onVolatile(() => hud.message('記録を保存できません', 'bad', 3));
hud.resetSectors();

// R2: real off-track physics on every course; timing strictness remains course-specific.
const strictTiming = () => LAY.theme !== 'highway' && LAY.theme !== 'touge';
let engineAudioChoice;
const requestedEngineAudio = () => resolveEngineAudioMode(settings.engineSynth);
function prepareEngineAudio() {
  engineAudioChoice = settings.engineSynth;
  audio.setSynth(requestedEngineAudio());
}
function applySettings(changedSettings = []) {
  applyDrivingStyle(settings);
  document.body.classList.toggle('at', !!settings.auto);
  for (const id of ['tele', 'scrimBl']) { const el = document.getElementById(id); if (el) el.style.display = settings.tele === false ? 'none' : ''; }
  configureDriving(car, settings);
  setOffTrack('real'); world.timing.strict = strictTiming();
  audio.setVolume(settings.volume); audio.setIR('D');
  // Automatic mode is latched while driving. Only an explicit menu choice
  // can change it mid-session; graphics/camera updates cannot restart audio.
  if (settings.engineSynth !== engineAudioChoice) prepareEngineAudio();
  if (launchReady) { store.settings = settings; saveStore(store, undefined, changedSettings); }
}
let launchReady = false;
applySettings();

// best lap + ghost per layout (migrate v1 single best -> FR)
store.bests = store.bests || {};
if (store.best) { store.bests.FR = store.best; delete store.best; for (const h of store.history || []) h.code = h.code || 'FR'; saveStore(store); }
let bestGhost = null;
const { curCode, codeOf, setupCode } = courseKeys(LAY, settings);
function visibleHistory() {
  return (store.history || []).filter(h => h.time !== store.incompleteBests?.[h.code || 'FR']?.time);
}
function bestSplits() {
  const key = curCode(), splits = store.splits?.[key], incomplete = store.incompleteBests?.[key];
  // The old start-line bug could store the whole attempt as one split.
  return incomplete && splits?.length === 1 && splits[0] === incomplete.time ? undefined : splits;
}
function loadBest() {
  bestGhost = null; bestReplayX = null; bestReplayBoost = null; bestReplayCut = null; bestReplayLoad = null; bestReplayShaft = null; world.timing.best = null;
  const key = curCode(), b = store.bests[key];
  if (!b) return;
  try {
    const tm = world.timing, trace = b64.dec(b.trace);
    // Quarantine only the identifiable old start-line loop: a single end split
    // and no trace at any sector gate on the matching course geometry.
    if (tm.sectorS.length && Number.isFinite(b.time) && b.time > 0 &&
        Array.isArray(b.sectors) && b.sectors.length === 1 && b.sectors[0] === b.time &&
        trace.length === Math.ceil(tm.L) + 2 && tm.sectorS.every(s => {
          const m = Math.floor(tm.rel(s));
          return ![m - 1, m, m + 1].some(i => Number.isFinite(trace[i]));
        })) {
      store.incompleteBests ||= {};
      // Keep one original payload per key. Do not overwrite a prior quarantine.
      if (!store.incompleteBests[key]) {
        store.incompleteBests[key] = b;
        delete store.bests[key];
      }
      return;
    }
    world.timing.best = { time: b.time, sectors: b.sectors, trace };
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
  if (!settings.line || CITY || traffic) return;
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
  const lapCode = curCode();
  if (lapCode !== activeLapCode) {
    // Do not display or play another vehicle's in-memory lap with this model.
    activeLapCode = lapCode;
    lastReplay = null;
    world.timing.lastLap = null;
  }
  const previousSound = car.spec?.sound;
  car.setSpec(buildSpec(settings.engine, settings.drive, store.setups[setupCode()] || null, settings.motor, settings.car));
  // Garage can change the engine while paused; resolve before resuming.
  if (car.spec?.sound !== previousSound) prepareEngineAudio();
  configureDriving(car, settings);
  buildViews();
  loadBest();
  const ideal = CITY ? null : idealLap(track, car.spec);
  medalSet = CITY || traffic ? [] : medals(ideal.time);
  if (ideal) hud.guide.pace(ideal.v);
  buildLineMesh();
  respawnHome();
  resetRun();
  if (typeof ui !== 'undefined' && ui) ui.refresh();
}

// ---------- ghost recording ----------
const GHOST_HZ = 30;
let rec = [], recX = [], recBoost = [], recCut = [], recLoad = [], recShaft = null;
let activeLapCode = null;
let lastReplay = null, bestReplayX = null, bestReplayBoost = null, bestReplayCut = null, bestReplayLoad = null, bestReplayShaft = null, replay = null;
let recNext = 0;
function recordReplaySample() {
  rec.push(car.pos.x, car.pos.y, car.pos.z, car.q.x, car.q.y, car.q.z, car.q.w, car.wheels[0].steer);
  recX.push(car.rpm, car.throttleEff, car.speed, car.input.brake);
  if (car.spec.turbo) recBoost.push(car.boost);
  recLoad.push(engineAudioLoad(car.engineT,audioPeakTorque(car.spec)));
  sampleReplayShaft(recShaft, car);
}
function ghostSample(t) {
  if (!bestGhost) return null;
  const stride = 8; const n = bestGhost.length / stride;
  const duration = replayDuration(world.timing.best?.time, n, GHOST_HZ);
  if (n < 2 || t >= duration) return null;
  const f = replayIndex(t, duration, n, GHOST_HZ), i = Math.min(n - 2, Math.floor(f));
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
  return updateDrivingCamera(dt, { camera, settings, car, camState, lookBack, viewStick: paused ? null : controls.viewStick, CITY, ground, track, placeSun });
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
  if (r5test) return;
  if (CITY) return;
  prepareEngineAudio(); audio.start();
  clearRace();
  const lvl = AI_LEVELS[settings.rLevel] || AI_LEVELS.normal;
  const n = Math.max(1, Math.min(7, settings.rOpps | 0 || 5)), laps = track.sprint ? 1 : Math.max(1, settings.rLaps | 0 || 3);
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
      if (signal.aborted || view.disposed) return;
      view.loaded = true;
      localReflection?.attach(view);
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
  effects.reset(); rec = []; recX = []; recBoost = []; recCut = []; recLoad = []; recShaft = null; recNext = 0; hud.resetSectors(); camState.init = false;
  ghostView.root.visible = false;
  document.body.classList.add('racing');
  started = true; ui.close(); paused = false;
  hud.message(`${LAY.jp}　${track.sprint ? "スプリント" : `${laps}周レース`}`, '', 2.6);
}
function quitRace() { clearRace(); restart(); }
function raceResult() {
  if (!raceMode) return null;
  const R = raceMode.race, ord = R.order(), lead = ord[0];
  const rows = ord.map((e, i) => {
    let time;
    if (e.finish != null) time = i === 0 || lead.finish == null ? fmtTime(e.finish) : '+' + (e.finish - lead.finish).toFixed(3);
    else {
      // A sprint ends before the hidden connector that closes the track loop.
      const finishProgress = R.sprint ? R.rel(R.sprint.finishS) : R.laps * R.L;
      const left = finishProgress - e.progress, avg = Math.max(10, e.progress / Math.max(1, R.raceT));
      const est = R.raceT + left / avg;
      time = lead.finish != null ? `+${(est - lead.finish).toFixed(1)}（走行中）` : '走行中';
    }
    return { name: e.name, car: e.carLabel || '', time, best: e.best, color: e.color, me: !!e.player };
  });
  const me = ord.findIndex((e) => e.player);
  return { rows, playerPos: R.entrants.find((e) => e.player).finish != null ? me + 1 : 0, course: LAY.jp, laps: R.laps, level: raceMode.level };
}
function resetRun() { effects.reset(); rec = []; recX = []; recBoost = []; recCut = []; recLoad = []; recShaft = null; recNext = 0; hud.resetSectors(); camState.init = false; }
function restart() {
  if (raceMode) clearRace();
  if (CITY) { respawnHome(); effects.reset(); camState.init = false; return; }
  const beforeRpm = car.rpm;
  world.respawn(track.layout.spawnS, traffic ? traffic.center(1) : 0);
  if (traffic) { traffic.reset(track.layout.spawnS); traffic.draw(track.layout.spawnS); }
  audio.livePitRestart(beforeRpm, car.rpm);
  effects.reset(); rec = []; recX = []; recBoost = []; recCut = []; recLoad = []; recShaft = null; recNext = 0; hud.resetSectors();
  camState.init = false;
  hud.message(traffic ? '湾岸ドライブ ― 一般車との接触判定なし' : 'アウトラップ ― スタートラインを越えると計測開始', '', 3);
}

let lapWithSavedHistory = null;
function onEvent(e) {
  if (traffic) return;
  const tm = world.timing;
  if (raceMode) {
    const R = raceMode.race;
    if (e.type === 'raceGo') hud.message('GO', 'good', 1);
    else if (e.type === 'raceLap') {
      const me = R.entrants.find((q) => q.player), lt = me.lapTimes[me.lapTimes.length - 1];
      hud.message(`${e.lap === R.laps ? 'ファイナルラップ' : `${e.lap}周目`}　前の周 ${fmtTime(lt)}`, e.lap === R.laps ? 'best' : '', 2.2);
    } else if (e.type === 'finish' && e.player) {
      const pos = R.order().indexOf(e.who) + 1;
      hud.message(`${pos}位でゴール`, pos === 1 ? 'best' : 'good', 3.5);
      raceMode.finished = true; raceMode.resT = 4;
    }
    return;
  }
  if (e.type === 'start' || e.type === 'lapAbort') {
    hud.resetSectors();
    rec = []; recX = []; recBoost = []; recCut = []; recLoad = []; recShaft = null; recNext = 0;
    if (e.type === 'lapAbort') {
      hud.message('計測中断 ― スタートラインを越えると再開', '', 2);
      return;
    }
    recShaft = startReplayShaft(car);
    recNext = 1 / GHOST_HZ;
    captureCutTransition(recCut, 0, engineAudioCut(car));
    recordReplaySample(); // capture the start tick, not the following step
    if (tm.lapCount === 1) hud.message('計測開始', '', 1.2);
  } else if (e.type === 'sector') {
    hud.sector(e.k, e.time, tm.best, bestSplits());
  } else if (e.type === 'roadEnd') {
    resetRun(); hud.message('スタート地点へ戻りました', '', 2);
  } else if (e.type === 'lap') {
    const lap = e.lap;
    // Seal the actual crossing before a best/start event reuses the recorder.
    captureReplayShaftEdge(recShaft, lap.time, car);
    recordReplaySample();
    lastReplay = { g: new Float32Array(rec), x: new Float32Array(recX), time: lap.time };
    if (car.spec.turbo) lastReplay.boost = recordedReplayBoost(recBoost, curCode(), lastReplay.g, lastReplay.x);
    lastReplay.cut = recordedReplayCuts(recCut, curCode(), lastReplay.g, lastReplay.x, GHOST_HZ);
    lastReplay.load = recordedReplayLoad(recLoad, curCode(), lastReplay.g, lastReplay.x);
    lastReplay.shaft = recordedReplayShaft(recShaft, curCode(), lastReplay.g, lastReplay.x, GHOST_HZ, car.spec.gears.length);
    hud.sector(2, lap.time, lap.prevBest, bestSplits());
    if (!lap.invalid) {
      // all-time best split per sector (purple)
      const values = lap.sectors.map((t, k) => t - (k > 0 ? lap.sectors[k - 1] : 0));
      saveStore(store, undefined, [], null, { splits: { key: curCode(), values } });
    }
    const row = { time: lap.time, invalid: lap.invalid, date: Date.now(), code: curCode() };
    const historySaved = saveStore(store, undefined, [], null, { row });
    if (tm.best === lap) {
      // Timing emits 'best' just after this 'lap'. Wait for its replay write
      // before telling the driver what survived.
      lapWithSavedHistory = historySaved ? lap : null;
    } else showLapResult(lap, historySaved ? 'saved' : 'session');
  } else if (e.type === 'best') {
    const lap = e.lap;
    const prev = store.bests[curCode()] ? store.bests[curCode()].time : null;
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
    const persisted = saveStore(store, saved);
    const newBest = store.bests[key] === saved;
    if (!newBest) {
      loadBest();
      lap.prevBest = tm.best;
    }
    showLapResult(lap, persisted ? 'saved' : lapWithSavedHistory === lap ? 'history' : 'session');
    lapWithSavedHistory = null;
    if (prev && persisted && newBest) hud.message('自己ベスト更新', 'best', 2.5);
  } else if (e.type === 'invalid') {
    hud.message('トラックリミット違反 ― このラップは無効', 'bad', 2.5);
  }
}

function showLapResult(lap, saveState) {
  hud.lapCard(lap, lap.prevBest ? lap.prevBest.time : null, lap.invalid ? null : medalFor(lap.time), saveState);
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
  // A replay owns its listener. The live car's barrier and tunnel
  // snapshot are unrelated to the recorded pose, and are not on the tape.
  audio.env = null;
  audio.resetCoastSource();
  replay = { ...src, boost, load, shaft, cutPlayback: cut ? {events:cut.events,time:0,loop:0} : null, t: 0, mode: 0, cam: -1, spin: 0, prevP: null, resetAudio: true, firstCutFrame:!!cut, kind };
  ui.close(); paused = false;
  document.body.classList.remove('driving'); document.body.classList.add('replay');
  ghostView.root.visible = false;
  effects.reset();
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
  const n = r.g.length / 8;
  const duration = replayDuration(r.time, n, GHOST_HZ);
  const wrapped = advanceReplayClock(r, dt, duration);
  if (wrapped) {
    r.cam = -1;
    if (r.cutPlayback) r.cutPlayback.loop++;
    audio.resetCoastSource();
  }
  const oldCamera = r.cam;
  const f = replayIndex(r.t, duration, n, GHOST_HZ), i = Math.min(n - 2, Math.floor(f));
  const k = f - i, a = i * 8, b = (i + 1) * 8;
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
    // Studio includes the shaft in the delayed stereo pair. Legacy whine is direct only.
    rpProxy.replayShaft = replayShaftAt(r.shaft, r.t, GHOST_HZ, audio.fo || r.mode !== 0, rpShaftFrame);
    rpProxy.spec = car.spec; audio.update(rpProxy, false);
    if (tv) r.resetAudio = false;
  }
  const rt = document.getElementById('rpTime');
  rt.textContent = `${r.kind === 'best' ? 'ベストラップ' : '直前のラップ'}  ${fmtTime(r.t)} / ${fmtTime(r.time)}  ${RCAM_JP[r.mode]}`;
}

// ---------- front-end ----------
document.body.classList.toggle('touch', isTouch);
const coursePreview = (id) => {
  const c = catalog.find((item) => item.id === id);
  if (!c) return [];
  const pts = [...c.pts]; pts.open = c.sprint; return pts;
};
function startDriving(fromGarage) {
  if (raceMode) { clearRace(); fromGarage = true; }
  prepareEngineAudio(); audio.start();
  if (!started || fromGarage) { started = true; restart(); }
  ui.close();
}
const currentDraft = (course = settings.course) => ({
  timeOfDay: driveNight ? 'night' : 'day',
  mode: traffic && course === 'wangan' ? 'drive' : raceMode ? 'race' : 'timeattack', course, car: settings.car,
  race: { rOpps: settings.rOpps, rLaps: settings.rLaps, rLevel: settings.rLevel, rGrid: settings.rGrid },
});
contextLossDraft = currentDraft;
const ui = createUI({
  settings, store, fmtTime, ENGINE_POS, DRIVE, SETUP_FIELDS, engines: ENGINE_LIB, cars: { CARS, CAR_ORDER }, isTouch, controls, car, world,
  saveStore: () => saveStore(store), applySettings, applyLayout, setupPost, buildLineMesh,
  effectiveQuality: qLevel,
  engineAudioMode: () => !audio.ctx ? null : !audio.sim ? 'fallback' : audio.fo ? 'mech' : audio.mech ? 'lite' : 'classic',
  curCode, codeOf, setupCode, medalSet: () => medalSet,
  history: visibleHistory,
  isStarted: () => started, startDriving,
  quick: () => { if (CITY || traffic) return restart(); world.quickStart(); resetRun(); },
  restart: () => { restart(); },
  startReplay, stopReplay, cycleReplayCam: () => { if (replay) { replay.mode = (replay.mode + 1) % RCAM.length; replay.cam = -1; } },
  deleteRecords: () => { delete store.bests[curCode()]; if (store.incompleteBests) delete store.incompleteBests[curCode()]; saveStore(store, undefined, [], curCode()); bestGhost = null; bestReplayX = null; bestReplayBoost = null; bestReplayCut = null; bestReplayLoad = null; bestReplayShaft = null; world.timing.best = null; },
  toTitle: () => onExit({ draft: currentDraft() }),
  startRace, quitRace: () => quitRace(), isRacing: () => !!raceMode, raceResult,
  course: () => ({ id: settings.course, name: LAY.name, jp: LAY.jp, length: track.raceLength, tag: catalog.find((c) => c.id === LAY.id)?.tag || '' }),
  courseList: () => catalog,
  city: false, cityIndex: null,
  coursePreview,
  selectCourse: (id) => onExit({ draft: currentDraft(id), step: 2 }),
  signal,
  onMenu: (open) => { paused = controls.menuOpen = open; if (open) audio.oppsOff(); },
});
applyLayout();

let inspector = null, deferredInspector = false, lastTrace = null;
const clearInspectInput = () => { controls.keys.clear(); controls.take(); };
addEventListener('keydown', (e) => {
  if (inspector?.open) {
    if (e.code !== 'F8' && e.code !== 'Escape') return; // buttons keep keyboard accessibility
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) inspector.hide();
    return;
  }
  if (e.code !== 'F8' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat
      || !launchReady || !started || replay || cityPending || signal.aborted || controls.capture
      || e.target?.closest?.('input,select,textarea,[contenteditable]')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!inspector) {
    inspector = makePhysicsDebug({ onClose: () => {
      // A button first pressed while the inspector was open is not a new
      // driving or menu action. Poll only to refresh the button histories.
      controls.poll();
      clearInspectInput();
      if (ui.isOpen()) ui.syncMenuPad();
      controls.menuOpen = ui.isOpen();
      sceneNeedsFrame = true;
    } });
    disposers.push(() => inspector.destroy());
  }
  if(paused||ui.isOpen()){
    const sameState=lastTrace?.t===world.t&&lastTrace.epoch===car.controlEpoch;
    showInspector(sameState?lastTrace.trace:null);
  }
  else deferredInspector=true;
}, { capture: true, signal });
function showInspector(trace){
  deferredInspector=false;
  clearInspectInput(); controls.menuOpen = true;
  audio.oppsOff(true); audio.update(car, true);
  carView.update();
  inspector.show(world,carView.body,trace);
}

// ---------- main loop ----------
let last = performance.now(), acc = 0;
let popQueue = 0, popTimer = 0, lastThr = 0, rumbleT = 0, lowSec = 0, highSec = 0, needResize = false;
const frameRate = createFrameRateMeter();
document.addEventListener('visibilitychange', frameRate.reset, { signal });
const fpsEl = document.getElementById('fps');
function applyResolution() {
  // resizing clears the canvas, so it must happen before this frame renders (never after)
  const pr = baseDPR * resScale;
  if (needResize || Math.abs(renderer.getPixelRatio() - pr) > 0.01) {
    renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight);
    if (composer) { composer.setPixelRatio(pr); composer.setSize(innerWidth, innerHeight); bloom.resolution.set(innerWidth / 2, innerHeight / 2); }
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    needResize = false;
    sceneNeedsFrame = true;
  }
}
function frame(now) {
  frameId = requestAnimationFrame(frame);
  // The inspector is an opaque, frozen canvas. Never step the world, update camera/FX,
  // or render the normal (textured) scene while it is open. Do not change the pause menu.
  if (inspector?.open) { last = now; frameRate.reset(); return; }
  applyResolution();
  // A rAF timestamp can predate a performance.now() taken during a long first frame; never step backwards.
  let dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = Math.max(last, now);
  controls.poll();
  if (replay) {
    for (const a of controls.take()) {
      if (a === 'pause') { stopReplay(); break; }
      if (a === 'mute') audio.toggleMute();
      if (a === 'camera') { replay.mode = (replay.mode + 1) % RCAM.length; replay.cam = -1; }
    }
  }
  for (const a of replay ? [] : controls.take()) {
    if (a === 'pause') { if (!ui.isOpen() && started) { ui.show('pause'); continue; } }
    if (paused) continue;
    if (a === 'padShiftUp') car.paddleShift(1);
    if (a === 'padShiftDown') car.paddleShift(-1);
    if (a === 'shiftUp') { if (car.auto) { settings.auto = false; applySettings(); hud.message('マニュアル変速', '', 1); } car.shift(1); }
    if (a === 'shiftDown') { if (car.auto) { settings.auto = false; applySettings(); hud.message('マニュアル変速', '', 1); } car.shift(-1); }
    if (a === 'camera') { settings.camera = (settings.camera + 1) % camModes.length; applySettings(); hud.message(CAM_JP[settings.camera] + 'カメラ', '', 0.8); }
    if (a === 'reset' && CITY) { const sp = ground.findRoad(car.pos.x, car.pos.z, 80); if (sp) { ground.spawn = sp; world.respawn(0); } effects.reset(car); camState.init = false; hud.message('道路に復帰', '', 1.2); continue; }
    if (a === 'reset') { world.recover(); effects.reset(car); camState.init = false; hud.message(traffic ? '道路に復帰' : 'コースに復帰 ― このラップは無効', 'bad', 1.5); }
    if (a === 'restart' && !raceMode) restart();
    if (a === 'quick' && (CITY || traffic)) { restart(); continue; }
    if (a === 'quick' && !raceMode) { world.quickStart(); resetRun(); hud.message('クイックリトライ', '', 0.9); }
    if (a === 'mute') audio.toggleMute();
  }
  if (ui.isOpen()) ui.pollPad();
  if (signal.aborted) return;
  if (paused && ui.isOpen() && !sceneNeedsFrame) {
    audio.update(car, true);
    frameRate.reset();
    return; // keep the backdrop, not the GPU loop, while navigating a paused menu
  }
  sceneNeedsFrame = false;
  lookBack = !!controls.lookHeld;
  if (replay) replayFrame(dt);
  if (CITY) { cityTick(); if (!cityPending) cityView.update(car.pos.x, car.pos.z); }
  if (backdrop) backdrop.update(car.pos.x, car.pos.z);
  if (lampL.length && scene.userData.lamps) {
    const Ls = scene.userData.lamps, px = car.pos.x, pz = car.pos.z, best = [];
    for (const p of Ls) { const d = (p[0] - px) ** 2 + (p[2] - pz) ** 2; if (d > 4900) continue; best.push([d, p]); }
    best.sort((a, b) => a[0] - b[0]);
    // Fade a light before its slot moves to a different pole, including
    // at the short interval where the loop joins back onto itself.
    const nextDist=best[lampL.length]?.[0]??4900;
    lampL.forEach((l,k)=>{
      const b=best[k];
      if(!b) { l.intensity=0; return; }
      l.position.set(...b[1]);
      const handoff=THREE.MathUtils.smoothstep(nextDist-b[0],0,210);
      l.intensity=105*handoff*(1-THREE.MathUtils.smoothstep(b[0],225,quality.low?529:1600));
    });
  }
  if (headL) { headL.position.set(car.pos.x + car.fwd.x * 1.9 + car.up.x * 0.1, car.pos.y + 0.25, car.pos.z + car.fwd.z * 1.9); headL.target.position.set(car.pos.x + car.fwd.x * 30, car.pos.y - 1.2 + car.fwd.y * 30, car.pos.z + car.fwd.z * 30); }
  // sprint (pass): a few seconds after the finish, back to the start for the next run
  if (!paused && !replay && !raceMode && sprintReturnDue(world.timing, world.t)) {
    world.respawn(track.layout.spawnS);
    resetRun();
    hud.message('スタート地点へ ― ラインを越えると計測開始', '', 2);
  }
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
      const tm = world.timing, recordCut = !traffic && !raceMode && tm.lapActive;
      const from = tm.lapTime, lapStart = tm.lapStartT, cutEpoch = car.controlEpoch;
      const beforeCut = recordCut ? engineCutFlags(car) : 0;
      if (recordCut && recShaft && recShaft.epoch !== cutEpoch) captureReplayShaftEdge(recShaft, from, car);
      const trace=deferredInspector?makeForceTrace():null;
      const traceEpoch=trace?car.controlEpoch:null;
      if(trace){car.forceTrace=trace;try{world.step();}finally{car.forceTrace=null;}}
      else world.step();
      // Capture a completed tick before lap/Best/start events can replace
      // the current tape. The ordinary per-picture live audio is unchanged.
      if (recordCut) {
        const sameLap = tm.lapActive && tm.lapStartT === lapStart;
        const to = sameLap ? tm.lapTime : world.t - lapStart;
        captureReplayCutStep(recCut, from, to, beforeCut, engineCutFlags(car), car.controlEpoch === cutEpoch);
        if (sameLap) captureReplayShaftEdge(recShaft, to, car);
      }
      if (recordCut && tm.lapActive && tm.lapStartT === lapStart && tm.lapTime >= recNext) {
        recNext += 1 / GHOST_HZ;
        recordReplaySample();
      }
      if (world.events.length) { for (const e of world.events) onEvent(e); world.events.length = 0; }
      // Recovering or restarting can reset the car during or between ticks.
      if(trace){lastTrace=traceEpoch===car.controlEpoch?{t:world.t,epoch:traceEpoch,trace}:null;
        acc=0;showInspector(lastTrace?.trace??null);return;
      }
    }
    if (traffic && n) {
      traffic.advance(n * DT, { s: world.s, d: world.d, v: car.speed });
      traffic.draw(world.s);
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
    if (controls.device === 'gamepad' && rumbleLevel(settings.rumble) !== 'off') {
      rumbleT -= dt;
      if (rumbleT <= 0) {
        rumbleT = 0.08;
        let curb = 0, slip = 0;
        for (const w of car.wheels) { if (w.surf === 1) curb += 0.25; if (w.surf === 2 || w.surf === 3) curb += 0.07; slip = Math.max(slip, Math.min(1, (w.util - 0.9) * 2)); }
        const strong = Math.min(1, curb * Math.min(1, car.speed / 15) + car.wallHit * 2), weak = Math.min(1, Math.max(0, slip) * 0.7 + car.rpm / 9000 * 0.08);
        playRumble(controls.pads(), rumbleEffect(settings.rumble, strong, weak));
      }
    }
    if (car.wallHit > 0.15 && (car.lastWallImpact || 0) > 2) { audio.impact(car.lastWallImpact / 10); car.lastWallImpact = 0; }
    effects.update(car, carView, raceMode?.race.entrants, dt, innerHeight);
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
      const far = Math.hypot(e.car.pos.x - car.pos.x, e.car.pos.z - car.pos.z) > 70;
      e.view.update(null, far);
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
  if (replay) { /* replay drives the car view */ } else if (settings.ghost && !traffic && !raceMode && world.timing.lapActive && bestGhost) {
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
      audio.listen = { nearBumper, exterior: exteriorSourceGains(car.spec, listenerLocal, LEVEL_POSE) };
    } else if (car.spec.sound === 'I4_TURBO') {
      // Nominal front snorkel and rear tail outlet points, not measured
      // chassis mounts. Compute source distances at the current camera.
      const len = car.spec.dims?.[0] ?? 4.44, h = car.spec.cgHeight;
      const pose = carView.root;
      inletRxP.set(0.22, 0.15 - h, 0.43 * len).applyQuaternion(pose.quaternion).add(pose.position);
      tailRxP.set(0, 0.21 - h, -0.49 * len).applyQuaternion(pose.quaternion).add(pose.position);
      const tailM = camera.position.distanceTo(tailRxP), mode = camModes[settings.camera];
      audio.listen = { inletM: camera.position.distanceTo(inletRxP), tailM, nearBumper };
      const customOrbit = !!controls.viewStick || Math.abs(camState.stickYaw || 0) > .002;
      if (started && !lookBack && !customOrbit && !window.__camOverride && car.spec.carId === 'NIS_S15' &&
          (mode === 'WIDE' || mode === 'CHASE')) audio.listen.s15Tail = { mode, metres: tailM };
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
  setWindTime(replay ? replay.t : world.t);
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
  if (scene.userData.sky && scene.userData.sky.material.uniforms.time) scene.userData.sky.material.uniforms.time.value += dt;
  if (composer) {
    effects.projectHeat(camera, grade.uniforms.uHeat.value);
    grade.uniforms.uSpeed.value = Math.max(0, Math.min(1, (car.speed - 22) / 55)) * (CAMP[camModes[settings.camera]] ? CAMP[camModes[settings.camera]].blur : 0.9);
    grade.uniforms.uTime.value = (grade.uniforms.uTime.value + dt) % 100;
    focusLens(carView.root.position);
    composer.render(dt);
  } else renderer.render(scene, camera);
  const fps = frameRate.sample(now);
  if (fps != null) {
    // dynamic resolution: keep ~60 fps by scaling the render resolution
    if (!paused && !fixedResolution) {
      lowSec = fps < 50 ? lowSec + 1 : 0;
      highSec = fps > 58.5 ? highSec + 1 : 0;
      if (lowSec >= 2 && resScale > 0.6) { resScale = Math.max(0.6, resScale - 0.1); lowSec = 0; }
      else if (highSec >= 4 && resScale < 1) { resScale = Math.min(1, resScale + 0.1); highSec = 0; }
    }
    fpsEl.textContent = Math.round(fps) + ' fps · ' + Math.round(resScale * 100) + '%';
  }
}
// Do not advance the race clock until the selected session is actually ready.
const viewReady = (v) => v.ready || Promise.resolve();
  await Promise.all([viewReady(carView), viewReady(ghostView), highway?.ready, traffic?.ready]);
  if (signal.aborted) return;
  if (traffic) for (const slot of traffic.details) localReflection?.attach(slot.view);
  if (draft.mode === 'race') {
    startRace();
    await Promise.all(raceMode.race.entrants.map((entry) => entry.view && viewReady(entry.view)));
  } else startDriving(false);
  if (signal.aborted) return;
  camState.init = false;
  updateCamera(0.016);
  carView.update();
  if (raceMode) for (const e of raceMode.race.entrants) e.view?.update();
  // Draw once behind the loading overlay to avoid a blank first frame.
  orderShaders();
  applyResolution();
  if (composer) { focusLens(carView.root.position); composer.render(0); }
  else renderer.render(scene, camera);
  last = performance.now();
  launchReady = true;
  applySettings(Object.keys(preRace));
  frameId = requestAnimationFrame(frame);
window.__tone = (v) => {
  const T = { base: [THREE.AgXToneMapping, 0.72, 1.14, 1.06], aces: [THREE.ACESFilmicToneMapping, 0.62, 1.05, 1.04], agxg: [THREE.AgXToneMapping, 0.74, 1.32, 1.16], neutral: [THREE.NeutralToneMapping, 0.62, 1.12, 1.1] }[v];
  if (!T) return; renderer.toneMapping = T[0]; renderer.toneMappingExposure = T[1]; if (grade) { grade.uniforms.uSat.value = T[2]; grade.uniforms.uCon.value = T[3]; }
  scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
};
window.__game = { world, car, settings, controls, audio, renderer, get raceMode() { return raceMode; }, ui, get carView() { return carView; }, camera, scene, setReplay: (d) => { lastReplay = d; }, startReplay };

}

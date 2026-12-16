import * as THREE from 'three';
import { World, DT } from '../sim/world.js';
import { sprintReturnDue } from './sprint-return.js';
import { Controls } from './input.js';
import { playRumble, rumbleEffect, rumbleLevel } from '../input/rumble.js';
import { setTractionMode } from '../sim/control/traction-mode.js';
import { CarAudio } from './audio.js';
import { resolveEngineAudioMode } from './enginesound/rate.js';
import { barrierCameraPan } from './enginesound/barrier-camera.js';
import { exteriorSourceGains, hasExteriorSources } from './enginesound/exterior.js';
import { recordedSourceDelay } from './enginesound/tv-propagation.js';
import { checkReplayBoost, recordedReplayBoost, readReplayBoost, replayBoostAt, checkReplayCuts, recordedReplayCuts, readReplayCuts, writeReplayStore, audioPeakTorque, engineAudioLoad, checkReplayLoad, recordedReplayLoad, readReplayLoad, replayLoadAt } from './enginesound/replay-source.js';
import { advanceReplayClock, replayDuration, replayIndex } from './replay-clock.js';
import { captureCutTransition, captureReplayCutStep, engineCutFlags, engineAudioCut } from './enginesound/replay-cut.js';
import { startReplayShaft, captureReplayShaftEdge, sampleReplayShaft, recordedReplayShaft, readReplayShaft, writeReplayShaft, checkReplayShaft, replayShaftAt } from './enginesound/replay-shaft.js';
import { buildWorld, buildSkyAndLights, grassTime } from './scene.js';
import { createFrameRateMeter } from './frame-rate.js';
import { renderReflectionFaces } from './reflection-faces.js';
import { buildPhotoDay, restoreFog, WEATHER } from './look.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { CarView, setCarTextureQuality, resetCarViews } from './carview.js';
import { SkidMarks, Smoke, Sparks } from './fx.js';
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

import { STORE, modelFor, isR5LaunchContext, isR5TestLaunchContext, r5RackTrial, validateLaunchContext, launchPreferences } from './launch-data.js';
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
function saveStore(o, optionalBoostRecord) {
  try {
    persistence?.beginWrite();
    writeReplayStore(r5 ? sessionStorage : localStorage, storeKey, o, optionalBoostRecord);
  } catch (error) {
    console.warn(error);
    // Serialization/program errors are not storage failures. Let native quota retry first.
    if (persistence?.isBackingWriteError(error) && persistence.enterVolatile()) {
      try { writeReplayStore(sessionStorage, storeKey, o, optionalBoostRecord); }
      catch (retryError) { console.warn(retryError); }
    }
  }
}
const store = loadStore();
const settings = Object.assign({ driftAssist: true, offTrack: 'arcade', course: 'kirishima', rOpps: isTouch ? 3 : 5, rLaps: 3, rLevel: 'normal', rGrid: 'back', assistLevel: 'std', engine: 'F', drive: 'RWD', warmers: true, post: true, auto: true, abs: true, tc: true, steerAssist: true, tilt: false, camera: 0, volume: 0.8, ghost: true, engineSynth: 'auto', motor: 'I6_NA', car: 'KAZE_GT' }, store.settings || {}, preRace, draft.race, { course: draft.course, car: draft.car, quality: preferredQuality ?? '' });
const rackTrial = r5RackTrial(launchContext, params);
if (rackTrial) settings.driftRack = rackTrial;
else delete settings.driftRack;

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: quality.level !== 'high', powerPreference: 'high-performance' });
const baseDPR = Math.min(devicePixelRatio, quality.level === 'high' ? 1.75 : quality.level === 'mid' ? 1.25 : 1);
let resScale = 1;
renderer.setPixelRatio(baseDPR);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;   // PBR Neutral: true-to-material colour and contrast (AgX looked flat / washed out)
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
  document.body.classList.remove('driving', 'racing', 'replay', 'on-title');
});
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  onExit({ draft: currentDraft(), error: '描画が途切れました。設定を選び直して再試行してください。' });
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
const NIGHT = !!LAY.night;
let photo = null;
restoreFog();
if (PHOTO && !NIGHT) {
  const weather = WEATHER[params.get('sky')] ? params.get('sky') : 'clear';
  let baseY = Infinity; for (let i = 0; i < track.y.length; i++) baseY = Math.min(baseY, track.y[i]);
  photo = await buildPhotoDay(scene, renderer, quality, { weather, baseY: Number.isFinite(baseY) ? baseY : 0 });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = photo.exposure;
}
const { sun, sunDir } = photo || buildSkyAndLights(scene, renderer, quality, NIGHT);
if (NIGHT) renderer.toneMappingExposure = 0.9;
let cityView = null, cityPending = null;
buildWorld(scene, track, quality, terrain);
let backdrop = null;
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
  world.respawn(track.layout.spawnS);
}

// ---------- post-processing: MSAA HDR target -> bloom -> grade (vignette, CA, contrast) -> output ----------
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uVig: { value: 0.26 }, uCA: { value: 0.0012 }, uSat: { value: 0.9 }, uCon: { value: 1.06 }, uLift: { value: 0 }, uToe: { value: 0 }, uSpeed: { value: 0 }, uTime: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVig, uCA, uSat, uCon, uLift, uToe, uSpeed, uTime; varying vec2 vUv;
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
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722))…8170 tokens truncated…, isTouch, controls, car, world,
  saveStore: () => saveStore(store), applySettings, applyLayout, setupPost, buildLineMesh,
  effectiveQuality: qLevel,
  engineAudioMode: () => audio.sim && !audio.mech ? 'classic' : audio.synth,
  curCode, codeOf, setupCode, medalSet: () => medalSet,
  history: visibleHistory,
  isStarted: () => started, startDriving,
  quick: () => { if (CITY) return restart(); world.quickStart(); resetRun(); },
  restart: () => { restart(); },
  startReplay, stopReplay, cycleReplayCam: () => { if (replay) { replay.mode = (replay.mode + 1) % RCAM.length; replay.cam = -1; } },
  deleteRecords: () => { delete store.bests[curCode()]; if (store.incompleteBests) delete store.incompleteBests[curCode()]; if (store.splits) delete store.splits[curCode()]; history = history.filter((h) => (h.code || 'FR') !== curCode()); store.history = history; saveStore(store); bestGhost = null; bestReplayX = null; bestReplayBoost = null; bestReplayCut = null; bestReplayLoad = null; bestReplayShaft = null; world.timing.best = null; },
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
  if(paused||ui.isOpen()){showInspector(lastTrace?.t===world.t?lastTrace.trace:null);}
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
  let dt = Math.min(0.1, (now - last) / 1000); last = now;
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
    if (a === 'reset' && CITY) { const sp = ground.findRoad(car.pos.x, car.pos.z, 80); if (sp) { ground.spawn = sp; world.respawn(0); } skids.last = [null, null, null, null]; camState.init = false; hud.message('道路に復帰', '', 1.2); continue; }
    if (a === 'reset') { world.recover(); skids.last = [null, null, null, null]; camState.init = false; hud.message('コースに復帰 ― このラップは無効', 'bad', 1.5); }
    if (a === 'restart' && !raceMode) restart();
    if (a === 'quick' && CITY) { restart(); continue; }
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
    lampL.forEach((l, k) => { const b = best[k]; if (b) { l.position.set(b[1][0], b[1][1], b[1][2]); l.intensity = 300; } else l.intensity = 0; });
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
      const tm = world.timing, recordCut = !raceMode && tm.lapActive;
      const from = tm.lapTime, lapStart = tm.lapStartT, cutEpoch = car.controlEpoch;
      const beforeCut = recordCut ? engineCutFlags(car) : 0;
      if (recordCut && recShaft && recShaft.epoch !== cutEpoch) captureReplayShaftEdge(recShaft, from, car);
      const trace=deferredInspector?makeForceTrace():null;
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
      if(trace){lastTrace={t:world.t,trace};acc=0;showInspector(trace);return;}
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
  const fps = frameRate.sample(now);
  if (fps != null) {
    // dynamic resolution: keep ~60 fps by scaling the render resolution
    if (!paused) {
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
  await Promise.all([viewReady(carView), viewReady(ghostView)]);
  if (signal.aborted) return;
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
  applyResolution();
  if (composer) composer.render(0); else renderer.render(scene, camera);
  last = performance.now();
  launchReady = true;
  applySettings();
  frameId = requestAnimationFrame(frame);
window.__tone = (v) => {
  const T = { base: [THREE.AgXToneMapping, 0.72, 1.14, 1.06], aces: [THREE.ACESFilmicToneMapping, 0.62, 1.05, 1.04], agxg: [THREE.AgXToneMapping, 0.74, 1.32, 1.16], neutral: [THREE.NeutralToneMapping, 0.62, 1.12, 1.1] }[v];
  if (!T) return; renderer.toneMapping = T[0]; renderer.toneMappingExposure = T[1]; if (grade) { grade.uniforms.uSat.value = T[2]; grade.uniforms.uCon.value = T[3]; }
  scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
};
window.__game = { world, car, settings, controls, audio, renderer, get raceMode() { return raceMode; }, ui, get carView() { return carView; }, camera, scene, setReplay: (d) => { lastReplay = d; }, startReplay };

}

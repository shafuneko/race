// The town: a street map of its own, separate from the circuits and the bay road.
import * as THREE from 'three';
import { buildPhotoDay, restoreFog } from '../look.js';
import { installFilm } from '../film.js';
import { positionSun } from '../camera/sun.js';
import { setWindTime } from '../wind.js';
import { Line, readTown } from '../../sim/town/map.js';
import { TownSurface } from '../../sim/town/surface.js';
import { TownWorld } from '../../sim/town/world.js';
import { extras } from '../../sim/town/extras.js';
import { drawFinishes, kitMaterial } from './finishes.js';
import { Blocks, facets, buildGutters, buildPavements, buildRepairs, buildRoads, buildYards } from './ground.js';
import { buildMarks } from './marks.js';
import { Buildings } from './buildings.js';
import { drawPrint, printMaterial } from './print.js';
import { drawLeaves, leafMaterial, leafShadow } from './plants.js';
import { buildBed } from './rail.js';
import { Parked, Racks, animate, furnish } from './furnish.js';
import { Fleet } from './cars.js';
import { Scenery } from './scenery.js';
import { Quilt, sewn } from './quilt.js';
import { prime, primePasses, samples } from './prime.js';
import { Lensed } from './post.js';
import { Movers } from './movers.js';
import { OwnCar } from './own.js';
import { Eyes } from './eyes.js';
import { Hands } from './hands.js';
import { Pose, seatDriver } from './pose.js';
import { Cabin, fetchCabin } from '../cockpit/cabin.js';
import { Mirrors } from '../cockpit/mirrors.js';
import { Navi } from './navi.js';
import { People, fetchPeople } from './people.js';
import { Gear } from './bikes.js';
import { Crowd } from './crowd.js';
import { Hud } from './hud.js';
import { Story } from './story.js';
import { TownSound } from './sound.js';
import { loadPrefs, savePrefs, sharedControls } from './prefs.js';
import { playRumble, rumbleEffect } from '../../input/rumble.js';

const WARM = 14;
// How far along the loading is after each step, for the bar on the launch screen.
const STAGES = { canvas: .02, map: .1, traffic: .15, sky: .24, finishes: .24, sheets: .31, roads: .38, life: .39, cabin: .43, people: .46, orders: .56, yards: .68, blocks: .69, list: .7, far: .77, near: .81, rehearsal: .94, warm: .99 };

// `settings` are the main game's. `changed` are those set on the launch screen for this drive: they win over the town's own.
export async function mountTown({ draft, raw, tireMode = 'r5', base: files = './town/', signal, onExit, onProgress = () => {}, registerCleanup, audioContext, settings, changed = {}, touch = matchMedia('(pointer: coarse)').matches }) {
  const params = new URLSearchParams(location.search), prefs = loadPrefs(), shared = sharedControls(settings); for (const k of ['volume', 'quality']) if (k in changed) prefs[k] = null;
  const level = ['high', 'mid', 'low'].includes(params.get('q')) ? params.get('q') : prefs.quality || shared.quality || (touch ? 'low' : 'high'), low = level === 'low', quality = { level, low }, volume = prefs.volume ?? shared.volume ?? .8;
  const clock = [], mark = (name) => { signal?.throwIfAborted(); clock.push([name, performance.now()]); onProgress(STAGES[name] ?? +(name === 'ready')); };
  // The same with a pause in which the browser can draw the bar.
  const step = (name) => { mark(name); return new Promise((r) => requestAnimationFrame(() => setTimeout(r))); }; mark('start');
  const renderer = new THREE.WebGLRenderer({ antialias: level !== 'high', powerPreference: 'high-performance' }), base = Math.min(devicePixelRatio, level === 'high' ? 1.75 : level === 'mid' ? 1.25 : 1); let scale = 1, resize = false, frame = 0;
  renderer.setPixelRatio(base); renderer.setSize(innerWidth, innerHeight); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; document.getElementById('app').appendChild(renderer.domElement);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, .5, 3000), junk = [];
  registerCleanup(() => {
    cancelAnimationFrame(frame); for (const f of junk.reverse()) f(); renderer.domElement.remove(); delete window.__town;
    setTimeout(() => { scene.traverse((o) => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) m.dispose(); o.shadow?.map?.dispose(); }); scene.environment?.dispose(); renderer.dispose(); renderer.forceContextLoss(); }, 0);
  });
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onExit({ draft, error: '描画が途切れました。設定を選び直して再試行してください。' }); }, { signal });
  addEventListener('resize', () => { resize = true; }, { signal }); mark('canvas');

  const finishes = drawFinishes(renderer, low ? 256 : 512); finishes.catch(() => {});
  const inner = fetchCabin(files, signal), folk = fetchPeople(files, signal, low); inner.catch(() => {}); folk.catch(() => {}); const T = readTown(raw), S = new TownSurface(T), X = extras(T, S); await step('map');
  const mood = params.get('mood') || draft.mood;
  if (['calm', 'normal', 'chaos'].includes(mood)) prefs.mood = mood;
  const hands = new Hands(signal, shared);
  const W = new TownWorld(T, { S, X, tireMode, controls: hands.controls, seed: +params.get('seed') || 1 + Math.floor(Math.random() * 1e6), mood: prefs.mood, time: +params.get('t') || 30 }), { signals, railway } = W, free = { x: W.car.pos.x, y: 1.25, z: W.car.pos.z, yaw: Math.PI, pitch: 0, fov: 60 }; await step('traffic');
  setWindTime(0); restoreFog(); const day = await buildPhotoDay(scene, renderer, quality, { weather: 'clear', baseY: -12, signal }); junk.push(restoreFog); renderer.toneMappingExposure = day.exposure; junk.push(installFilm(renderer, day.balance)); mark('sky');
  const fin = await finishes; junk.push(() => fin.dispose()); mark('finishes');
  const sheet = drawPrint(); T.nodes.forEach((n) => { if (n.signal && n.name) sheet.write('node' + n.i, n.name, '#f3f4f1', '#1b2f6b'); }); for (const name of new Set(T.busStops.map((b) => b.name))) sheet.write('bus' + name, name, '#f7f8f5', '#1c3f74'); const texture = sheet.texture(), leaves = drawLeaves(low ? 512 : 1024);
  const mats = { kit: sewn(kitMaterial(fin, { low })), wire: sewn(kitMaterial(fin, { low, wire: true, side: THREE.DoubleSide })), print: sewn(printMaterial(texture)), leaf: sewn(leafMaterial(leaves)), leafShadow: sewn(leafShadow(leaves)), solid: sewn(new THREE.MeshDepthMaterial()) }, blocks = new Blocks(); junk.push(() => { texture.dispose(); leaves.dispose(); }); await step('sheets');
  const V = facets(S), roads = buildRoads(T, V, low), marks = buildMarks(T, V), repairs = buildRepairs(T, V, roads.material); scene.add(roads.mesh, repairs, marks); junk.push(() => marks.userData.dispose()); await step('roads');
  const life = animate({ T, V, X, S, sheet, texture, mats, signals, railway }), fleet = new Fleet(scene, { low }); scene.add(life.group); junk.push(() => fleet.dispose()); mark('life');
  const movers = new Movers(W, fleet, { low, fine: low ? 16 : 32 }), own = new OwnCar(scene, W.car, signal), eyes = new Eyes(camera, S); junk.push(() => own.dispose()); await own.ready; signal.throwIfAborted(); W.began = W.time; eyes.mode = prefs.mode;
  const navi = new Navi(T, { scale: low ? 1.4 : 2 }), cabin = new Cabin(await inner, { renderer, world: scene, day, navi, low, paint: own.view.tailMat?.userData.paintColor }), mirrors = new Mirrors(renderer, scene, cabin, own, { level }); junk.push(() => { mirrors.dispose(); cabin.dispose(); navi.dispose(); }); await step('cabin');
  const people = new People(await folk, scene, { low }), gear = new Gear(scene), crowd = new Crowd(W, scene, people, gear, { low }), racks = new Racks(T, S, V); junk.push(() => people.dispose()); mark('people');
  const driverId = 6, driverPose = new Pose(), driverFrame = new Float32Array(12);
  const drawDriver = f => {
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) driverFrame[r*4+c] = f.elements[c*4+r];
    people.put(driverId, seatDriver(people.data.people[driverId].figure, driverPose, cabin.arms), driverFrame, 0, [.04,.04,.05]);
  };
  let seated = false; const draw = (target) => { renderer.setRenderTarget(target); renderer.render(scene, camera); if (seated) cabin.draw(); };
  let lens = null; if (level === 'high') { lens = new Lensed(renderer, draw); junk.push(() => lens.dispose()); }
  fleet.rehearse(); gear.rehearse(); { const trial = samples(mats), to = [lens ? lens.composer.readBuffer : null, mirrors.room.rt]; scene.add(trial); prime(renderer, camera, scene, to); prime(renderer, cabin.camera, cabin.scene, to); if (lens) primePasses(renderer, to[0], lens.materials); scene.remove(trial); trial.traverse((o) => o.geometry?.dispose()); } await step('orders');
  buildYards(T, V, blocks); buildPavements(T, V, blocks); buildGutters(T, V, blocks); buildBed(T, V, blocks); await step('yards');
  scene.add(Quilt.of([...blocks.map.values()].flatMap((b) => Object.values(b.kits)).map((k) => k.data()), mats.kit)); blocks.map.clear(); mark('blocks');
  const homes = new Buildings(T, S), scenery = new Scenery(scene, mats, { low }); scenery.add((kit, b, near) => homes.raise(kit, b, near, sheet), homes.list); furnish({ T, S, V, X, scenery, sheet, Line }); mark('list'); scenery.far(); await step('far'); scenery.settle(free.x, free.z); const parked = new Parked(X.parked, V, scenery, low ? 14 : 26); await step('near');

  const look = new THREE.Vector3(), hook = {}; let last = 0, acc = 0, alpha = 0, view = 'car', paused = false;
  const place = () => { const y = S.height(free.x, free.z) + free.y; camera.position.set(free.x, y, free.z); look.set(free.x + Math.sin(free.yaw) * Math.cos(free.pitch), y + Math.sin(free.pitch), free.z + Math.cos(free.yaw) * Math.cos(free.pitch)); camera.lookAt(look); camera.fov = free.fov; camera.updateProjectionMatrix(); };
  // ---- the player's side of things: notes, accidents, sound, menu ----
  const canvas = renderer.domElement, sound = new TownSound(audioContext, { engineSynth: shared.engineSynth, volume }), leave = () => { savePrefs(prefs); onExit({ draft: { ...draft, mood: prefs.mood } }); }; junk.push(() => sound.dispose());
  const hud = new Hud({ world: W, navi, hands, prefs, touch, level, volume, on: (a, v) => act(a, v), signal }); junk.push(() => hud.dispose());
  const story = new Story(W, {
    toast: (kind, ...a) => { hud.toast(kind, ...a); sound.chime(kind); }, offer: (...a) => hud.offer(...a), dark: (k) => hud.dark(k), again: (...a) => hud.again(...a),
    hurt: (v, e) => { hud.hurt(v); sound.knock(v, e); eyes.hit(v); if (hands.controls.device === 'gamepad') playRumble(hands.controls.pads(), rumbleEffect(shared.rumble, v / 9, v / 5)); }, heard: (e) => { if (e.type === 'crash' || e.type === 'fall' || e.type === 'wall' && e.by !== W.car) sound.crash(e.x, e.z, e.v); },
  }); story.coach = prefs.coach; story.onBack = () => { eyes.fresh = true; };
  const pause = (on) => { if (paused === on || view === 'free') return; paused = on; hud.show(on); if (!on) savePrefs(prefs); };
  const act = (a, v) => {
    const D = W.driver, c = W.car; if (a === 'pause') return pause(!paused); if (a === 'mute') { hud.toast('info', sound.toggleMute() ? '消音しました' : '音を出します', '', 'mute'); return; } if (a === 'set') { if (v === 'volume') sound.setVolume(prefs.volume); else if (v === 'auto') { c.auto = prefs.auto; if (c.auto && !c.gear) c.gear = c.shiftTarget = 1; } else if (v === 'mood') W.temper(prefs.mood); else if (v === 'coach') story.coach = prefs.coach; savePrefs(prefs); return; }
    if (['resume', 'rewind', 'road', 'again', 'home'].includes(a)) pause(false); if (a === 'home') return leave(); if (a === 'resume') return; if (story.hold) return;
    if (a === 'signalL') D.signal(1); else if (a === 'signalR') D.signal(-1); else if (a === 'hazard') D.hazard = !D.hazard;
    else if (a === 'padShiftUp' || a === 'padShiftDown') c.paddleShift(a === 'padShiftUp' ? 1 : -1);
    else if (a === 'shiftUp' || a === 'shiftDown') {
      if (c.auto) { c.auto = false; hud.toast('info', 'マニュアル変速', 'メニューでATに戻せます', 'shift'); }
      c.shift(a === 'shiftUp' ? 1 : -1);
    }
    else if (a === 'camera') { prefs.mode = eyes.next(); savePrefs(prefs); } else if (a === 'rewind') story.back(); else if (a === 'road') story.cut(() => { W.toRoad(); eyes.fresh = true; }); else if (a === 'again') story.cut(() => { W.again(); eyes.fresh = true; });
  };
  // Dragging on the picture looks round.
  { let drag = null; const on = (n, f) => canvas.addEventListener(n, f, { signal }); on('pointerdown', (e) => { if (drag) return; drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; try { canvas.setPointerCapture(e.pointerId); } catch {} }); on('pointermove', (e) => { if (drag?.id !== e.pointerId) return; const k = 3.4 / Math.max(500, innerWidth); eyes.turn((e.clientX - drag.x) * k, (e.clientY - drag.y) * k * .7); drag.x = e.clientX; drag.y = e.clientY; }); const up = (e) => { if (drag?.id === e.pointerId) drag = null; }; on('pointerup', up); on('pointercancel', up); on('contextmenu', (e) => e.preventDefault()); }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(true); sound.step(.016, W, camera, { inside: true, rate: 0, paused: true }); } }, { signal });

  // Town time runs on in whole milliseconds; what is drawn lies between two steps of the traffic.
  const live = (dt) => { acc = Math.min(100, acc + dt * 1000); const n = Math.floor(acc); acc -= n; if (!n) return; const raw = hook.drive ? hook.drive(W, n) : hands.raw, how = hook.how; alpha = W.run(n, raw, how); };
  renderer.info.autoReset = false; const render = (dt) => {
    renderer.info.reset(); const f = own.place(W.car, W.driver); if (view === 'free') { place(); own.inside(false); } else { eyes.update(dt, f, W.car, W.driver, hands.look); own.inside(eyes.mode === 'seat'); free.x = camera.position.x; free.z = camera.position.z; }
    seated = view !== 'free' && eyes.mode === 'seat'; navi.patrols = W.traffic.list; navi.update(dt, W.car.pos.x, W.car.pos.z, Math.atan2(W.car.fwd.x, W.car.fwd.z)); cabin.update(dt, f, W.car, W.driver, W); if (seated) cabin.see(camera);
    scenery.update(free.x, free.z); life.update(W.time); fleet.begin(); movers.draw(camera, alpha, seated ? 130 : 16); parked.draw(fleet, camera, seated ? 90 : 16); fleet.end(); people.begin(); if (view === 'free' || eyes.mode === 'chase') drawDriver(f); gear.begin(); crowd.draw(camera, alpha, dt, seated ? 70 : 12); racks.draw(gear, camera, seated ? 40 : 12, low ? 45 : 80); people.end(); gear.end(); positionSun(camera.position, camera, day.sun, day.sunDir); if (seated) mirrors.place(prefs.inset && !low, camera.aspect, touch ? { y: .75 } : undefined); if (lens) lens.render(camera, dt, W.time, 0, seated); else draw(null);
    if (seated) mirrors.step(f, cabin.camera.position, mirrors.wanted(eyes.look, prefs.inset && !low, W.car));
  };
  // The first frame of everything while the loading screen is still up: shaders, mirrors, every kind of car.
  { const f = own.place(W.car, W.driver); eyes.update(0, f, W.car, W.driver); seated = true; cabin.update(0, f, W.car, W.driver, W); cabin.see(camera); positionSun(camera.position, camera, day.sun, day.sunDir); life.update(W.time); fleet.rehearse(); gear.rehearse(); people.begin(); crowd.draw(camera, 1, 0, 1e3); people.end(); renderer.info.reset(); if (lens) lens.render(camera, 0, W.time, 0, true); else draw(null); for (let i = 0; i < 3; i++) mirrors.step(f, cabin.camera.position, mirrors.list); eyes.fresh = true; mark('rehearsal'); }
  // Then a few ordinary ones, so that nothing stutters when the curtain rises.
  hud.dark(1); for (let i = 0; i < WARM; i++) { live(1 / 60); setWindTime(W.time); render(1 / 60); await new Promise((r) => requestAnimationFrame(r)); signal?.throwIfAborted(); } W.events.length = 0; mark('warm');
  // A phone held upright shows only the request to turn it: the town waits meanwhile.
  const tick = (now) => {
    frame = requestAnimationFrame(tick); const dt = Math.min(.1, (now - last) / 1000 || 0); last = now; for (const a of hands.poll()) act(a); const still = paused || touch && innerHeight > innerWidth; W.driver.horn = hands.horn && !still && !story.hold; if (!still) { story.step(dt); live(dt * story.rate); }
    if (resize) { resize = false; renderer.setPixelRatio(base * scale); renderer.setSize(innerWidth, innerHeight); lens?.size(base * scale); camera.aspect = innerWidth / innerHeight; }
    setWindTime(W.time); render(still ? 0 : dt * story.rate); const mode = view === 'free' ? 'free' : eyes.mode; hud.pollPad(); if (!still) hud.step(dt, { mode, blocked: story.hold }); sound.step(dt, W, camera, { inside: mode !== 'chase' && mode !== 'free', rate: story.rate, paused: still });
  };
  story.cut(() => {}, .001); sound.start(); hud.toast('info', '谷保駅前', W.car.auto ? '停車後もブレーキを押し続けると後退します' : 'マニュアル変速で出発します', 'start');
  mark('ready');
  if (params.has('townDebug')) window.__town = { T, S, X, V, scene, camera, renderer, free, clock, scenery, homes, life, fleet, parked, railway, signals, W, eyes, hands, own, movers, cabin, mirrors, navi, people, gear, crowd, hook, hud, story, sound, prefs, act, get time() { return W.time; }, get rate() { return story.rate; }, set paused(v) { paused = v; }, ride(mode) { view = 'car'; eyes.mode = mode; eyes.fresh = true; scenery.settle(W.car.pos.x, W.car.pos.z); }, view(o) { view = 'free'; Object.assign(free, o); scenery.settle(free.x, free.z); } };
  last = performance.now(); frame = requestAnimationFrame(tick);
}

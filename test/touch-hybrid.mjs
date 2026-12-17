// The same document can expose touch events, a keyboard and a standard gamepad.
import assert from 'node:assert/strict';
import { Controls } from '../src/game/input.js';
import { createUI } from '../src/game/ui.js';

const elements = new Map();
function element(id) {
  if (!elements.has(id)) {
    const left = id === 'tThr' ? 700 : 590;
    elements.set(id, Object.assign(new EventTarget(), {
      style: { setProperty(k, v) { this[k] = v; } },
      classList: { add() {}, remove() {}, contains() { return false; } },
      getBoundingClientRect: () => ({ left, right: left+96, top: 200, bottom: 332, height: 132, width: 240 }),
    }));
  }
  return elements.get(id);
}
const win = globalThis.window = new EventTarget();
globalThis.addEventListener = win.addEventListener.bind(win);
globalThis.document = Object.assign(new EventTarget(), { getElementById: element, querySelectorAll: () => [] });
globalThis.screen = { orientation: { angle: 90 } };
const fire = (el, type, data = {}) => el.dispatchEvent(Object.assign(new Event(type, {cancelable:true}), data));
const key = (type, code) => fire(win, type, {code});
const finger = (identifier, clientX, clientY = 210) => ({identifier, clientX, clientY});
const touch = (id, type, changedTouches, targetTouches, touches = targetTouches) =>
  fire(element(id), 'touch'+type, { changedTouches, targetTouches, touches });
const pad = { index:0, connected:true, mapping:'standard', id:'Test pad', axes:[0,0,0,0],
  buttons:Array.from({length:17},()=>({pressed:false,value:0})) };
const scope = new AbortController();
const c = new Controls(scope.signal);
c.pads = () => [pad];
createUI({ isTouch:true, controls:c, settings:c.settings, engines:{}, cars:{}, signal:scope.signal });
const failures=[];
const check = (name, ok) => { if (!ok) failures.push(name); };
c.poll();
check('touch settings available initially', c.device === 'touch');
key('keydown','KeyW'); key('keydown','KeyA'); c.poll();
check('W+A not masked by idle touchscreen', c.device === 'keyboard' && c.raw.throttle === 1 && c.raw.steer === 1);
const a = finger(1,750), b = finger(2,650), shared = finger(2,695);
touch('tBrk','start',[b],[b]); c.poll();
check('real brake touch overrides keys', c.device === 'touch' && c.raw.throttle === 0 && c.raw.brake === 1);
touch('tBrk','end',[b],[]); c.poll();
check('held keys resume on release', c.device === 'keyboard' && c.raw.throttle === 1 && c.raw.steer === 1);
key('keyup','KeyW'); key('keyup','KeyA');
pad.buttons[7].value = 1; pad.axes[0]=1; pad.axes[2]=1; c.poll();
check('RT, steering and camera not masked by idle touchscreen', c.device === 'gamepad' && c.raw.throttle === 1 && c.raw.steer === -1 && c.viewStick?.x === 1);
const center = finger(3,100), right = finger(3,190);
touch('tSteer','start',[center],[center]); c.poll();
check('even a centred finger claims steering', c.device === 'touch' && !c.raw.steer && !c.raw.throttle && !c.viewStick);
touch('tSteer','move',[right],[right]); c.poll();
check('drag still steers', c.raw.steer === -1);
touch('tSteer','cancel',[right],[]); c.poll();
check('pad resumes on cancellation', c.device === 'gamepad' && c.raw.throttle === 1 && c.viewStick?.x === 1);
pad.buttons[7].value=0; pad.axes.fill(0);
touch('tThr','start',[a],[a]); touch('tBrk','start',[b],[b],[a,b]); c.poll();
check('both pedals work independently', c.raw.throttle === 1 && c.raw.brake === 1);
touch('tBrk','move',[shared],[shared],[a,shared]);
touch('tThr','end',[a],[],[shared]); c.poll();
check('brake finger in overlapping margin does not hold throttle', c.raw.throttle === 0 && c.raw.brake === 1);
touch('tBrk','end',[shared],[]); c.poll();
check('no sticky pedal after all fingers lift', !c.raw.throttle && !c.raw.brake && !c.touch.throttle && !c.touch.brake);
touch('tThr','start',[a],[a]); touch('tSteer','start',[center],[center],[a,center]);
touch('tSteer','move',[right],[right],[a,right]); c.poll();
fire(win,'blur'); c.poll();
check('blur releases current gesture', !c.raw.throttle && !c.raw.steer);
touch('tThr','move',[a],[a]); touch('tSteer','move',[right],[right]); c.poll();
check('late motion cannot relatch an abandoned touch', !c.raw.throttle && !c.raw.steer);
touch('tThr','end',[a],[],[right]); touch('tSteer','end',[right],[]); c.poll();
const low = finger(4, 740, 310);
touch('tThr','start',[low],[low]); touch('tThr','start',[a],[a,low]); c.poll();
check('two fingers on one pedal take the greater depth', c.raw.throttle === 1);
touch('tThr','end',[a],[low]); c.poll();
check('remaining finger preserves its depth', c.raw.throttle === .3);
document.hidden = true; fire(document, 'visibilitychange'); c.poll();
check('hidden tab releases pedals', !c.raw.throttle && !c.touch.active);
document.hidden = false; fire(document, 'visibilitychange');
c.settings.tilt = true;
touch('tSteer','start',[center],[center]); touch('tSteer','move',[right],[right]); c.poll();
check('touch drag still works until a tilt sample arrives', c.raw.steer === -1);
touch('tSteer','end',[right],[]);
c.settings.tilt=true;
fire(win,'deviceorientation',{gamma:0,beta:14}); c.poll();
check('touch tilt works with no fingers down', c.device === 'touch' && c.raw.steer === -.5);
fire(win,'orientationchange'); c.poll();
check('screen rotation drops a sample measured on the old axis', c.raw.steer === 0);
fire(win,'deviceorientation',{gamma:0,beta:-14}); c.poll();
check('a fresh tilt sample restores steering', c.raw.steer === .5);
document.hidden = true; fire(document, 'visibilitychange');
fire(win,'deviceorientation',{gamma:0,beta:22});
document.hidden = false; fire(document, 'visibilitychange'); c.poll();
check('background tilt cannot steer on re-entry', c.raw.steer === 0);
key('keydown','KeyW'); c.poll();
check('keyboard can reclaim from tilt', c.device === 'keyboard' && c.raw.throttle === 1 && !c.raw.steer);
scope.abort(); c.take();
touch('tUp','start',[a],[a]);
check('old session does not receive touch shortcuts', !c.take().length);
assert.deepEqual(failures, []);
console.log('PASS: hybrid keyboard, synthetic pad, touch handoff, separate pedals, cancel, blur and tilt');

import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { playRumble, rumbleEffect, rumbleLevel } from '../src/input/rumble.js';

const effect = (strong, weak) =>
  ({ duration: 100, strongMagnitude: strong, weakMagnitude: weak });
const legacy = (strong, weak) =>
  strong > .02 || weak > .05 ? effect(strong, weak) : null;
let checks = 0;
function equal(actual, expected, why) {
  assert.deepStrictEqual(actual, expected, why);
  checks++;
}

for (const value of [undefined, true, 'standard', null, 'invalid']) {
  for (const [strong, weak] of [[0, 0], [.02, .05], [.021, 0], [0, .051], [.54, .29], [1, 1], [-0, .3]]) {
    equal(rumbleEffect(value, strong, weak), legacy(strong, weak), 'legacy output including signed zero');
  }
}
for (const value of [false, 'off']) {
  equal(rumbleLevel(value), 'off');
  equal(rumbleEffect(value, 1, 1), null);
}
equal(rumbleEffect('weak', .8, .4), effect(.4, .2));
equal(rumbleEffect('weak', .04, .10), null, 'threshold applied after scaling');
equal(rumbleEffect('weak', .041, 0), effect(.041 * .5, 0));
equal(rumbleEffect('strong', .014, .02), effect(.014 * 1.5, .02 * 1.5));
equal(rumbleEffect('strong', .9, .9), effect(1, 1));
equal(rumbleEffect('strong', -.1, .5), effect(0, .75));
for (const args of [['strong', Infinity, .4], ['standard', NaN, 0], ['weak', .4, -Infinity]]) {
  equal(rumbleEffect(...args), null);
}

const calls = [];
const pad = (name, outcome, effects) => ({
  vibrationActuator: {
    effects,
    playEffect(kind, request) {
      calls.push([name, kind, request, this]);
      return outcome();
    },
  },
});
const unsupported = pad('unsupported', () => {}, ['trigger-rumble']);
const sync = pad('sync', () => { throw new Error('sync fixture'); });
const async = pad('async', () => Promise.reject(new Error('async fixture')), ['dual-rumble']);
const ok = pad('ok', () => undefined);
playRumble([ok], null);
equal(calls, [], 'no effect never touches an actuator');
const request = rumbleEffect(true, .3, .4);
playRumble([null, {}, { vibrationActuator: {} }, unsupported, sync, async, ok], request);
await setImmediate(); // rejection must already have been handled at this point
equal(calls, [sync, async, ok].map(p => {
  const name = p === sync ? 'sync' : p === async ? 'async' : 'ok';
  return [name, 'dual-rumble', request, p.vibrationActuator];
}), 'skip unsupported and continue after both failure paths; preserve receiver');
console.log(`r48 controller rumble: ${checks} assertions passed`);

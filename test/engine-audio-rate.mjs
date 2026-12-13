import assert from 'node:assert/strict';
import { resolveEngineAudioMode as mode } from '../src/game/enginesound/rate.js';
for (const fixed of ['mech','lite','classic']) for (const sound of ['I4_TURBO','V8_FLAT_TT','V10','V12'])
  assert.equal(mode(fixed,sound,true,2), fixed);
for (const sound of ['V8_FLAT_TT','V10','V12']) assert.equal(mode('auto',sound,false,16),'lite');
assert.equal(mode('auto','V8_CROSS',false,8),'mech');
assert.equal(mode('auto','I4_TURBO',false,8),'mech');
assert.equal(mode('auto','I4_TURBO',true,16),'lite');
assert.equal(mode('auto','F4_NA',false,4),'lite');
assert.equal(mode('auto','I4_TURBO',false,undefined),'mech');
// Serialized manual selections survive unchanged through the default migration.
for (const explicit of ['mech','lite','classic']) {
 const stored = JSON.parse(JSON.stringify({ engineSynth: explicit }));
 const settings = Object.assign({ engineSynth: 'auto' }, stored);
 assert.equal(mode(settings.engineSynth, 'V8_FLAT_TT', true, 2), explicit);
}
console.log('PASS fixed audio choices, startup Auto/Light selection and fallback policy');

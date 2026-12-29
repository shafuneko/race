// Preserve stored mode keys. Auto now uses the native firing-order worklet
// for every engine. CarAudio selects Lite if WebAssembly cannot run.
export function resolveEngineAudioMode(choice) {
  return choice === 'lite' || choice === 'classic' ? choice : 'mech';
}

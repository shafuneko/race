// Conservative startup preference, not a measured CPU or glitch detector.
// Resolve before playback and latch for that run; manual choices always win.
export function resolveEngineAudioMode(choice, sound, touch, logicalCores) {
  if (choice === 'mech' || choice === 'lite' || choice === 'classic') return choice;
  const lowCore = Number.isFinite(logicalCores) && logicalCores > 0 && logicalCores <= 4;
  // The exact full worklet repeatedly exceeded a 128-frame deadline here.
  // Treat these larger cylinder-network families conservatively, even on PCs.
  const heavy = sound === 'V8_FLAT_TT' || sound === 'V10' || sound === 'V12';
  return touch || lowCore || heavy ? 'lite' : 'mech';
}

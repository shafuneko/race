// The former boolean setting is also accepted for older saves.
export function rumbleLevel(value) {
  if (value === false || value === 'off') return 'off';
  if (value === 'weak' || value === 'strong') return value;
  return 'standard';
}

const limit = value => Math.max(0, Math.min(1, value));

export function rumbleEffect(value, strong, weak) {
  const level = rumbleLevel(value);
  if (level === 'off' || !Number.isFinite(strong) || !Number.isFinite(weak)) return null;
  const scale = level === 'weak' ? .5 : level === 'strong' ? 1.5 : 1;
  const scaled = value => scale === 1 && value >= 0 && value <= 1 ? value : limit(value * scale);
  const strongMagnitude = scaled(strong), weakMagnitude = scaled(weak);
  if (!(strongMagnitude > .02 || weakMagnitude > .05)) return null;
  return { duration: 100, strongMagnitude, weakMagnitude };
}

export function playRumble(pads, effect) {
  if (!effect) return;
  for (const pad of pads) {
    const actuator = pad?.vibrationActuator;
    if (typeof actuator?.playEffect !== 'function') continue;
    if (Array.isArray(actuator.effects) && !actuator.effects.includes('dual-rumble')) continue;
    try { actuator.playEffect('dual-rumble', effect)?.catch?.(() => {}); } catch {}
  }
}

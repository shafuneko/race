// How the driver's head answers the G. The steady lean of the outside cameras is in driving.js; here is what makes a
// force felt: thrown at the onset, settling while it holds, swinging back when it goes, and the weight going on and
// off over dips and crests.
const G = 9.81, limit = (v, max) => Math.max(-max, Math.min(max, v));
// hold: the steady lean. hit: the throw and the heave.
const LEVELS = { weak: { hold: 0.5, hit: 0.4 }, mid: { hold: 1, hit: 1 }, strong: { hold: 1.2, hit: 1.7 } };
export const gFeel = (level) => LEVELS[level] ?? LEVELS.mid;

// A damped spring, stepped finely enough to move alike at any frame rate. It also drops the noise of kerbs and gears.
function spring(s, to, dt, w, z) {
  const n = Math.ceil(dt * 240), h = dt / n;
  for (let i = 0; i < n; i++) { s.v += (w * w * (to - s.x) - 2 * z * w * s.v) * h; s.x += s.v * h; }
}

// lonG: forward acceleration in G. Returns surge (G, negative while being thrown forward) and heave (m, up).
export function stepG(s, lonG, car, dt, fresh) {
  const lon = limit(lonG, 1.6), load = limit(car.acc.y / G - 1, 1.5);
  if (fresh || !s.neck) { s.neck = { x: lon, v: 0 }; s.held = lon; s.seat = { x: load, v: 0 }; }
  spring(s.neck, lon, dt, 14, 0.5);
  s.held += (lon - s.held) * (1 - Math.exp(-dt / 0.45));
  spring(s.seat, load, dt, 9, 0.55);
  s.surge = s.neck.x - s.held;
  s.heave = limit(-s.seat.x * 0.22, 0.16);
  return s;
}

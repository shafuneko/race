// The turns of a course, for the guidance on the screen: where each begins, which way it goes, how tight it is.
const TIGHT = 1 / 230, JOIN = 14, LEAST = .3;   // a turn is tighter than 230 m, bends of one direction less than 14 m apart are one, and it turns through at least 0.3 rad

export function findTurns(track) {
  const { N, ds, k, hiddenI } = track, out = [], bend = (i) => { let s = 0; for (let q = -4; q <= 4; q++) s += k[(i + q + N) % N]; return s / 9; };
  // The radius is that of the tightest 24 m, so that a kink in the surveyed line does not count as a corner of its own.
  const tightest = (a, b) => { const w = Math.min(b - a, Math.round(24 / ds)); let s = 0, most = 0; for (let i = a; i <= b; i++) { s += k[i % N]; if (i - a > w) s -= k[(i - w - 1) % N]; if (i - a >= w) most = Math.max(most, Math.abs(s) / (w + 1)); } return most; };
  let c = null; const close = () => { if (c && Math.abs(c.sum) >= LEAST) out.push({ s: c.a * ds, end: (c.b + 1) * ds, dir: c.dir, r: Math.round(1 / tightest(c.a, c.b)), deg: Math.round(Math.abs(c.sum) * 180 / Math.PI) }); c = null; };
  // On a closed course begin on a straight, so that no turn is cut in two.
  let from = 0; if (!track.sprint) while (from < N && Math.abs(bend(from)) > TIGHT) from++;
  for (let n = 0; n < N; n++) {
    const i = (from + n) % N; if (hiddenI?.[i]) { close(); continue; }
    const v = bend(i); if (Math.abs(v) <= TIGHT) continue; const at = from + n, dir = Math.sign(v);
    if (c && (dir !== c.dir || (at - c.b) * ds > JOIN)) close();
    if (!c) c = { a: at, b: at, dir, sum: 0 }; c.b = at; c.sum += v * ds;
  }
  close(); const L = N * ds; return out.map((t) => ({ ...t, s: t.s % L, end: t.s % L + t.end - t.s })).sort((a, b) => a.s - b.s);
}

export class TurnGuide {
  constructor(track) { this.track = track; this.turns = findTurns(track); this.length = track.N * track.ds; }
  // `v`: the speed all along the course of an ideal lap with this car.  A driver is told a little less.
  pace(v) { const { ds, N } = this.track; for (const t of this.turns) { let least = Infinity; for (let i = Math.floor(t.s / ds); i <= t.end / ds; i++) least = Math.min(least, v[i % N]); t.speed = Math.max(20, Math.round(least * .95 * 3.6 / 5) * 5); } }
  // The turn ahead of station `s`, or the one the car is in (distance 0), and the one after it.
  ahead(s, kmh, reach = 1200) {
    const { turns, length: L } = this, n = turns.length; if (!n) return null;
    let at = -1, d = Infinity; for (let i = 0; i < n; i++) { const t = turns[i]; let q = t.s - s; if (q < 0) q = -q < (t.end - t.s) * .5 ? 0 : this.track.sprint ? Infinity : q + L; if (q < d) { d = q; at = i; } }
    if (at < 0 || d > reach) return null; const turn = turns[at], after = turns[(at + 1) % n], gap = after.s - turn.end + (after.s < turn.s ? L : 0);
    const over = turn.speed && kmh > turn.speed + 4, room = over ? ((kmh / 3.6) ** 2 - (turn.speed / 3.6) ** 2) / 15 + kmh / 3.6 * .9 : 0;
    return { turn, distance: d, slow: over && d < room, then: n > 1 && gap < 160 && !(this.track.sprint && after.s < turn.s) ? after : null };
  }
}

// The arrow on the banner: up the road, then round by the angle of the turn.
export function turnArrow(dir, deg) {
  const a = Math.max(28, Math.min(180, deg)) * Math.PI / 180, r = a > 2.4 ? 17 : 13, x0 = 50 + 24 * Math.sin(Math.min(a, Math.PI / 2)) - (a > 2.4 ? 6 : 4), y0 = a > 2.4 ? 44 : 60, m = (x) => (dir > 0 ? x : 100 - x);
  const pts = [[x0, 97], [x0, y0]]; for (let i = 1; i <= 8; i++) { const f = a * i / 8; pts.push([x0 - r + r * Math.cos(f), y0 - r * Math.sin(f)]); }
  const [ex, ey] = pts[pts.length - 1], ux = -Math.sin(a), uy = -Math.cos(a), len = a > 2.4 ? 22 : 20, tx = ex + ux * len, ty = ey + uy * len; pts.push([tx, ty]);
  const wing = (s) => { const b = Math.PI * .75 * s, c = Math.cos(b), q = Math.sin(b); return [tx + ux * 4 + (ux * c - uy * q) * 27, ty + uy * 4 + (ux * q + uy * c) * 27]; }, line = (l) => 'M' + l.map(([x, y]) => m(x).toFixed(1) + ' ' + y.toFixed(1)).join('L');
  return line(pts) + line([wing(1), [tx + ux * 4, ty + uy * 4], wing(-1)]);
}
export const turnName = (t) => `${t.dir > 0 ? '左' : '右'}${t.deg >= 150 ? 'ヘアピン' : ''} R${t.r < 100 ? t.r : Math.round(t.r / 10) * 10}`;

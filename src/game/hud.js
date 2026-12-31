// HUD: the turn ahead, timing, live delta, sectors, the meter (canvas), tyre/G telemetry (canvas), the map, toasts, lap card.
// Everything lies on the plates of the navigation, in its day or night colours; the overlay sways slightly with g-forces.
import { TurnGuide, turnArrow, turnName } from './turn-guide.js';

export function fmtTime(t, sign = false) {
  if (t == null || !isFinite(t)) return '-:--.---';
  const neg = t < 0; t = Math.abs(t);
  // Round before splitting into minutes, including accumulated 1 ms tick error.
  const ms = Math.round(t * 1000), m = Math.floor(ms / 60000), s = (ms % 60000) / 1000;
  const str = m > 0 ? `${m}:${s.toFixed(3).padStart(6, '0')}` : s.toFixed(3);
  return (sign ? (neg ? '−' : '+') : neg ? '-' : '') + str;
}

// Body-plane speed, not the longitudinal component or driven-wheel speed.
// Approximates road-tangent speed while the chassis is aligned to the surface.
export function hudSpeedKmh(car) {
  return Math.round(Math.hypot(car.vLocal.x, car.vLocal.z) * 3.6);
}

// Separate engine torque-cut command from wheel-brake traction control.
export function tcIndicator(car) {
  const cut = car.tc ? Math.max(0, Math.min(1, (car._tcCut || 0) * (car.tcLegacy ? 0.9 : 1))) : 0;
  const brake = !!car.tc && car.wheels.some(w => (w.tcB || 0) > 5);
  const pct = Math.round(cut * 100);
  const label = (car.tc && car.tcDrift ? 'TC D' : car.tcSport && car.tc ? 'TC S' : 'TC') + (pct > 0 ? ' ' + pct + '%' : '') + (brake ? ' B' : '');
  return { label, active: cut > 0.05 || brake };
}

// Front-wheel self-alignment also acts in ordinary corners. Only highlight
// the drift assist when it is active in a substantial forward sideslip.
const DRIFT_CHIP_SLIP = Math.tan(Math.PI / 30); // 6 degrees
export function driftIndicator(car, settings, controls) {
  const on = !!settings.driftAssist;
  const {x, z} = car.vLocal;
  return { on, active: on && !!controls?.driftActive && z > 5 && Math.abs(x) > z * DRIFT_CHIP_SLIP };
}

export function tempColor(T, opt = 92) {
  // cold blue -> optimum green -> hot red (relative to the tyre's optimum)
  const d = T - opt;
  const stops = [[-60, 215, 70, 52], [-30, 195, 72, 54], [-10, 150, 62, 50], [10, 130, 60, 50], [25, 45, 95, 55], [45, 4, 88, 58]];
  if (d <= stops[0][0]) return `hsl(215,70%,52%)`;
  for (let i = 1; i < stops.length; i++) if (d <= stops[i][0]) {
    const a = stops[i - 1], b = stops[i], k = (d - a[0]) / (b[0] - a[0]);
    return `hsl(${a[1] + (b[1] - a[1]) * k},${a[2] + (b[2] - a[2]) * k}%,${a[3] + (b[3] - a[3]) * k}%)`;
  }
  return 'hsl(4,88%,58%)';
}

const $ = (id) => document.getElementById(id);
const FONT = '"BIZ UDPGothic", "Hiragino Kaku Gothic ProN", Meiryo, sans-serif';
// The plates' colours for the canvases, by day or by night.
function palette() {
  const c = getComputedStyle(document.body), v = (n) => c.getPropertyValue(n).trim();
  const dark = document.body.classList.contains('rr-night');
  return { ink: v('--ink'), mut: v('--mut'), pan: v('--pan'), rule: v('--rule'), sel: v('--sel'), key: v('--key'), hot: v('--hot'), good: v('--good'), bad: v('--bad'), amber: v('--amber'), route: v('--route'),
    land: dark ? '#22344a' : '#dbe6cc', road: dark ? '#4a6180' : '#ffffff', edge: dark ? '#16263a' : '#b9c4a6' };
}

function hiDPI(can, w, h) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  can.width = Math.round(w * dpr); can.height = Math.round(h * dpr);
  const g = can.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, dpr };
}

export class HUD {
  constructor(track, signal) {
    this.track = track;
    this.lapEl = $('lapTime'); this.bestEl = $('bestTime'); this.lastEl = $('lastTime');
    this.deltaEl = $('delta'); this.dBar = $('dBar');
    this.secEls = [0, 1, 2].map((k) => $('s' + (k + 1)));
    this.toastEl = $('toast'); this.card = $('lapCard');
    this.sway = $('sway');
    this.dash = $('dash'); this.tele = $('tele');
    this.map = $('minimap'); this.mCtx = this.map.getContext('2d');
    this.turnEl = $('turn'); this.turnNext = $('turnNext'); this.guide = track.layout.id === 'city' ? null : new TurnGuide(track);
    this.ink = palette();
    this._buildMap();
    this.toastT = 0; this.cardT = 0;
    this.gTrail = [];
    this.resetSectors();
    this._cache = {};
    this._sw = [0, 0]; this._gs = [0, 0]; this._rpmS = 0;
    this._dashKey = '';
    this._setupCanvases();
    addEventListener('resize', () => this._setupCanvases(), { signal });
    if (document.fonts) document.fonts.ready.then(() => { this._dashKey = ''; });
  }

  _setupCanvases() {
    this.ink = palette();
    this.dg = hiDPI(this.dash, 560, 150).g;
    this.tg = hiDPI(this.tele, 230, 128).g;
    this._dashKey = '';
  }

  // ---------- meter (bottom centre) ----------
  // The rev bar across the top (it turns magenta at the shift point), the speed big in the middle with the gear on its blue plate beside it,
  // brake / throttle columns at the two ends, driver aids along the bottom edge.
  _geom(spec) {
    const lim = spec.limiterRpm || spec.limiter || spec.redline + 200;
    return { W: 560, H: 150, x0: 62, x1: 498, maxR: Math.ceil((lim + 300) / 1000) * 1000 };
  }
  _dashStatic(spec) {
    const key = spec.redline + ':' + (spec.limiterRpm || spec.limiter);
    if (this._dashKey === key && this._dashBg) return this._dashBg;
    const dpr = Math.min(2, window.devicePixelRatio || 1), P = this.ink;
    const { W, H, x0, x1, maxR } = this._geom(spec);
    const c = this._dashBg || document.createElement('canvas');
    c.width = W * dpr; c.height = H * dpr;
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    // rpm numerals over the bar, every 1000
    g.font = `700 12px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    for (let r = 1000; r <= maxR; r += 1000) { g.fillStyle = r >= spec.redline ? P.bad : P.mut; g.fillText(String(r / 1000), x0 + (x1 - x0) * r / maxR, 17); }
    // the bar's groove, with the red zone marked
    const xr = x0 + (x1 - x0) * spec.redline / maxR;
    g.save(); g.beginPath(); g.roundRect(x0, 23, x1 - x0, 14, 7); g.clip(); g.fillStyle = P.rule; g.fillRect(x0, 23, x1 - x0, 14); g.fillStyle = P.hot; g.fillRect(xr, 23, x1 - xr, 14); g.restore();
    for (const x of [34, 526]) { g.fillStyle = P.rule; g.beginPath(); g.roundRect(x - 6, 24, 12, 96, 6); g.fill(); }
    g.font = `700 11px ${FONT}`; g.fillStyle = P.mut; g.fillText('BRK', 34, 136); g.fillText('THR', 526, 136);
    this._dashBg = c; this._dashKey = key;
    return c;
  }

  _drawDash(dt, car, settings, controls) {
    const g = this.dg, spec = car.spec, P = this.ink;
    const { W, H, x0, x1, maxR } = this._geom(spec);
    g.clearRect(0, 0, W, H);
    g.drawImage(this._dashStatic(spec), 0, 0, W, H);
    this._rpmS += (car.rpm - this._rpmS) * Math.min(1, dt * 30);
    const rpm = Math.max(0, Math.min(maxR, this._rpmS)), red = spec.redline;
    const flash = car.rpm > red - 150 && car.gear > 0;
    const blink = flash && (performance.now() % 120 < 60);
    // rev bar
    g.save(); g.beginPath(); g.roundRect(x0, 23, x1 - x0, 14, 7); g.clip();
    g.fillStyle = flash ? (blink ? P.route : P.hot) : rpm >= red - 2200 ? P.amber : P.key; g.fillRect(x0, 23, (x1 - x0) * rpm / maxR, 14); g.restore();
    // speed and gear
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = `700 70px ${FONT}`; g.fillStyle = P.ink; g.fillText(String(hudSpeedKmh(car)), 275, 108);
    g.font = `400 13px ${FONT}`; g.fillStyle = P.mut; g.textAlign = 'left'; g.fillText('km/h', 353, 107);
    const gear = car.gear === -1 ? 'R' : car.gear === 0 ? 'N' : String(car.gear);
    g.textAlign = 'center'; g.fillStyle = flash && blink ? P.route : P.key; g.beginPath(); g.roundRect(402, 50, 58, 60, 9); g.fill();
    g.font = `700 44px ${FONT}`; g.fillStyle = '#fff'; g.fillText(gear, 431, 96);
    g.font = `700 11px ${FONT}`; g.fillStyle = P.mut; g.textAlign = 'left'; g.fillText(car.auto ? 'AT' : 'MT', 467, 107);
    // engine speed, and boost where there is a turbo
    g.textAlign = 'right'; g.font = `700 19px ${FONT}`; g.fillStyle = P.ink; g.fillText(String(Math.round(this._rpmS / 10) * 10), 150, 70);
    g.font = `400 11px ${FONT}`; g.fillStyle = P.mut; g.textAlign = 'left'; g.fillText('rpm', 154, 70);
    if (spec.turbo) {
      const b = Math.max(0, Math.min(1, car.boost || 0));
      g.fillText('過給', 68, 101); g.fillText('bar', 154, 101); g.textAlign = 'right'; g.font = `700 15px ${FONT}`; g.fillStyle = P.ink; g.fillText((b * 1.1).toFixed(1), 150, 101);
      g.fillStyle = P.rule; g.beginPath(); g.roundRect(68, 79, 104, 6, 3); g.fill(); if (b > .03) { g.fillStyle = P.key; g.beginPath(); g.roundRect(68, 79, 104 * b, 6, 3); g.fill(); }
    }
    // pedal columns (amber while ABS / TC work)
    const thr = car.input.throttle, brk = car.input.brake;
    let absOn = false; for (const w of car.wheels) if (w.absP < 0.98) absOn = true;
    const tc = tcIndicator(car), tcOn = tc.active;
    for (const [x, v, col] of [[34, brk, absOn ? P.amber : P.bad], [526, thr, tcOn ? P.amber : P.good]]) if (v > .01) { g.save(); g.beginPath(); g.roundRect(x - 6, 24, 12, 96, 6); g.clip(); g.fillStyle = col; g.fillRect(x - 6, 120 - 96 * v, 12, 96 * v); g.restore(); }
    // aids along the bottom edge
    g.font = `700 11.5px ${FONT}`; g.textAlign = 'left';
    const chip = (x, txt, on, hot) => {
      const w = g.measureText(txt).width + 14;
      if (on || hot) { g.fillStyle = hot ? P.amber : P.sel; g.beginPath(); g.roundRect(x, 121, w, 19, 5); g.fill(); }
      g.globalAlpha = on || hot ? 1 : .55; g.fillStyle = hot ? '#17222d' : on ? P.ink : P.mut; g.fillText(txt, x + 7, 134.5); g.globalAlpha = 1; return x + w + 5;
    };
    const lvl = settings.steerAssist === false ? 'off' : settings.assistLevel;
    const lvlTxt = 'STEER ' + ({ strong: 'S', std: 'M', light: 'L', off: '–' })[lvl];
    const totalW = ['ABS', tc.label, 'DRIFT', lvlTxt].reduce((a, t) => a + g.measureText(t).width + 19, -5);
    let x = 280 - totalW / 2;
    x = chip(x, 'ABS', car.abs, absOn);
    x = chip(x, tc.label, car.tc, tcOn);
    const drift = driftIndicator(car, settings, controls);
    x = chip(x, 'DRIFT', drift.on, drift.active);
    chip(x, lvlTxt, lvl !== 'off', false);
  }

  // ---------- tyres (top view) + G ----------
  _drawTele(dt, car) {
    const g = this.tg, P = this.ink; g.clearRect(0, 0, 230, 128);
    // car outline
    const bx = 46, by = 17, bw = 42, bh = 94;
    g.strokeStyle = P.mut; g.lineWidth = 1.4;
    g.beginPath(); g.roundRect(bx, by, bw, bh, [16, 16, 8, 8]); g.stroke();
    const pos = { 0: [bx - 9, by + 8], 1: [bx + bw - 7, by + 8], 2: [bx - 9, by + bh - 36], 3: [bx + bw - 7, by + bh - 36] };
    for (const w of car.wheels) {
      const th = w.therm; const [x, y] = pos[w.i] || pos[0];
      const order = w.left ? [2, 1, 0] : [0, 1, 2];
      // shown temps follow the tread with ~0.5 s smoothing (flash heat in one corner shouldn't strobe the display)
      const sm = w._hudT || (w._hudT = [...th.zone]);
      for (let k = 0; k < 3; k++) sm[k] += (th.zone[k] - sm[k]) * 0.06;
      for (let k = 0; k < 3; k++) { g.fillStyle = tempColor(sm[order[k]], th.optT); g.fillRect(x + k * 5.4, y, 4.6, 28); }
      const u = Math.min(1.6, w.util);
      if (w.contact && u > 0.85) { g.strokeStyle = u > 1.05 ? P.bad : P.amber; g.lineWidth = 2; g.strokeRect(x - 2.5, y - 2.5, 20.5, 33); }
      const T = Math.round((sm[0] + sm[1] + sm[2]) / 3);
      g.textAlign = w.left ? 'right' : 'left'; g.fillStyle = P.ink;
      const tx = w.left ? x - 5 : x + 21;
      g.font = `700 13px ${FONT}`; g.fillText(T + '°', tx, y + 12);
      g.font = `400 11px ${FONT}`; g.fillStyle = P.mut; g.fillText((th.pressure / 100).toFixed(2), tx, y + 26);
    }
    // G (felt direction: left turn pushes the dot right, braking pushes it up)
    const cx = 178, cy = 56, Rg = 42, S = 2;
    g.strokeStyle = P.rule; g.lineWidth = 1.4;
    for (const r of [1, 2]) { g.beginPath(); g.arc(cx, cy, Rg * r / S, 0, 7); g.stroke(); }
    g.beginPath(); g.moveTo(cx - Rg, cy); g.lineTo(cx + Rg, cy); g.moveTo(cx, cy - Rg); g.lineTo(cx, cy + Rg); g.stroke();
    const a = car.acc;
    const lat = (a.x * car.left.x + a.y * car.left.y + a.z * car.left.z) / 9.81;
    const lon = (a.x * car.fwd.x + a.y * car.fwd.y + a.z * car.fwd.z) / 9.81;
    this._gs[0] += (lat - this._gs[0]) * Math.min(1, dt * 12); this._gs[1] += (lon - this._gs[1]) * Math.min(1, dt * 12);
    this.gTrail.push([this._gs[0], this._gs[1]]); if (this.gTrail.length > 40) this.gTrail.shift();
    g.globalAlpha = .4; g.fillStyle = P.key;
    for (const p of this.gTrail) g.fillRect(cx + p[0] / S * Rg - 1, cy + p[1] / S * Rg - 1, 2, 2);
    g.globalAlpha = 1; g.beginPath(); g.arc(cx + this._gs[0] / S * Rg, cy + this._gs[1] / S * Rg, 5, 0, 7); g.fill();
    g.font = `700 14px ${FONT}`; g.textAlign = 'center'; g.fillStyle = P.ink;
    g.fillText(Math.hypot(this._gs[0], this._gs[1]).toFixed(2) + ' G', cx, 119);
  }

  _buildMap() {
    const tr = this.track; const W = this.map.width, H = this.map.height;
    if (tr.layout.id === 'city') {
      // city: heading-up crop of the GSI map around the car (drawn per frame)
      this.city = tr.index.map; this.cityImg = new Image(); this.cityImg.src = 'city/map.webp';
      this.mapT = () => [W / 2, H / 2]; this.mapBg = null;
      return;
    }
    // The course as one line on the ground, for the map that turns with the car; and once more small, for its corner.
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9; const way = new Path2D(), step = Math.max(1, Math.round(3 / tr.ds)); let pen = false;
    for (let i = 0; i < tr.N; i += step) {
      if (tr.hiddenI && tr.hiddenI[i]) { pen = false; continue; }
      const x = tr.x[i], z = tr.z[i]; minx = Math.min(minx, x); maxx = Math.max(maxx, x); minz = Math.min(minz, z); maxz = Math.max(maxz, z); pen ? way.lineTo(x, z) : way.moveTo(x, z); pen = true;
    }
    if (!tr.sprint) way.closePath(); this.way = way;
    const size = 148, sc = Math.min((size - 24) / (maxx - minx), (size - 24) / (maxz - minz)), ox = W - 12 - size / 2 - (minx + maxx) / 2 * sc, oz = 12 + size / 2 - (minz + maxz) / 2 * sc;
    this.mapT = (x, z) => [ox + x * sc, oz + z * sc]; this.mapScale = sc; this.mapAt = [ox, oz]; this.mapSize = size;
    // sector boundaries, start and finish, as strokes across the road
    this.lines = []; const mark = (s, col) => { const p = tr.poseAt(s, 0); this.lines.push([p.x, p.z, Math.cos(p.yaw), -Math.sin(p.yaw), col]); };
    try { for (const s of tr.layout.sectors || []) mark(s, 0); mark(tr.layout.startS, 1); if (tr.sprint) mark(tr.sprint.finishS, 1); } catch (e) { /* layout without poses */ }
  }
  // Heading up, the car a third from the bottom; the whole course stays in the corner with everyone on it.
  _drawMap(m, car, ghostPos) {
    const W = this.map.width, H = this.map.height, P = this.ink, k = 1.05, cx = W / 2, cy = H * .7, turn = Math.atan2(car.fwd.x, car.fwd.z) + Math.PI, cs = Math.cos(turn), sn = Math.sin(turn);
    m.setTransform(1, 0, 0, 1, 0, 0); m.fillStyle = P.land; m.fillRect(0, 0, W, H); m.lineJoin = m.lineCap = 'round';
    m.setTransform(k * cs, k * sn, -k * sn, k * cs, cx - k * (car.pos.x * cs - car.pos.z * sn), cy - k * (car.pos.x * sn + car.pos.z * cs));
    m.strokeStyle = P.edge; m.lineWidth = 30; m.stroke(this.way); m.strokeStyle = P.road; m.lineWidth = 26; m.stroke(this.way); m.strokeStyle = P.route; m.lineWidth = 13; m.stroke(this.way);
    m.lineCap = 'butt'; for (const [x, z, a, b, main] of this.lines) { m.strokeStyle = main ? P.ink : P.road; m.lineWidth = main ? 6 : 4; m.beginPath(); m.moveTo(x - a * 14, z - b * 14); m.lineTo(x + a * 14, z + b * 14); m.stroke(); }
    m.setTransform(1, 0, 0, 1, 0, 0);
    const at = (x, z) => { const a = (x - car.pos.x) * k, b = (z - car.pos.z) * k; return [cx + a * cs - b * sn, cy + a * sn + b * cs]; }, dot = ([x, y], r, col) => { m.fillStyle = col; m.strokeStyle = '#fff'; m.lineWidth = r > 8 ? 4 : 2.5; m.beginPath(); m.arc(x, y, r, 0, 7); m.fill(); m.stroke(); };
    if (ghostPos) dot(at(ghostPos[0], ghostPos[2]), 11, '#3d9be0'); if (this.others) for (const o of this.others) dot(at(o.x, o.z), 11, o.color);
    m.save(); m.translate(cx, cy); m.beginPath(); m.moveTo(0, -28); m.lineTo(21, 22); m.lineTo(0, 10); m.lineTo(-21, 22); m.closePath(); m.fillStyle = P.amber; m.strokeStyle = '#17222d'; m.lineWidth = 5; m.lineJoin = 'round'; m.stroke(); m.fill(); m.restore();
    // the corner
    const z = this.mapSize, sc = this.mapScale; m.fillStyle = P.pan; m.globalAlpha = .93; m.beginPath(); m.roundRect(W - z - 12, 12, z, z, 10); m.fill(); m.globalAlpha = 1;
    m.setTransform(sc, 0, 0, sc, ...this.mapAt); m.strokeStyle = P.route; m.lineWidth = 5 / sc; m.lineCap = 'round'; m.stroke(this.way); m.setTransform(1, 0, 0, 1, 0, 0);
    if (ghostPos) dot(this.mapT(ghostPos[0], ghostPos[2]), 6, '#3d9be0'); if (this.others) for (const o of this.others) dot(this.mapT(o.x, o.z), 6, o.color); { const [x, y] = this.mapT(car.pos.x, car.pos.z); m.fillStyle = P.amber; m.strokeStyle = '#17222d'; m.lineWidth = 3; m.beginPath(); m.arc(x, y, 8, 0, 7); m.fill(); m.stroke(); }
  }
  // The banner of the turn ahead: how far, which way, and the speed to come down to.
  _turnBanner(world, car, settings) {
    const a = settings.turnGuide === false || !this.guide || car.gear === -1 ? null : this.guide.ahead(world.proj.s ?? world.proj.i * this.track.ds, hudSpeedKmh(car)), on = !!a;
    if (this._cache.tn !== on) { this._cache.tn = on; this.turnEl.classList.toggle('on', on); } const then = on && a.then ? 'そのあと　' + turnName(a.then) : ''; if (this._cache.tt !== then) { this._cache.tt = then; this.turnNext.textContent = then; this.turnNext.classList.toggle('on', !!then); } if (!on) return;
    if (this._cache.ta !== a.turn) { this._cache.ta = a.turn; $('turnWay').setAttribute('d', turnArrow(a.turn.dir, a.turn.deg)); }
    this._set($('turnD'), 'td', a.distance < 5 ? 0 : a.distance < 100 ? Math.round(a.distance / 5) * 5 : Math.round(a.distance / 10) * 10);
    this._set($('turnT'), 'tx', a.slow ? a.turn.speed + 'km/hまで減速' : turnName(a.turn) + (a.turn.speed ? '　目安' + a.turn.speed + 'km/h' : ''));
    if (this._cache.ts !== a.slow) { this._cache.ts = a.slow; this.turnEl.classList.toggle('slow', a.slow); }
  }

  // ---- race: position, lap, gaps to the cars around, standings tower, start lights ----
  raceUpdate(dt, race, me, speedOf) {
    const ord = race.order(), n = ord.length, pos = ord.indexOf(me) + 1;
    const pe = $('rpPos'); const key = pos + '/' + n;
    if (this._cache.rposk !== key) { this._cache.rposk = key; pe.innerHTML = `${pos}<small>/${n}位</small>`; }
    const lapTxt = me.finish != null ? 'ゴール' : race.state === 'grid' ? `0/${race.laps}` : `${race.lapOf(me)}/${race.laps}`;
    this._set($('rpLapN'), 'rlap', lapTxt);
    // time gaps ≈ distance gap / own speed (what a pit wall board would show)
    const v = Math.max(12, speedOf(me));
    const gap = (e) => Math.abs(e.progress - me.progress) / v;
    const fmtG = (t) => (t >= 100 ? Math.round(t) + '' : t.toFixed(1));
    const A = pos > 1 ? ord[pos - 2] : null, B = pos < n ? ord[pos] : null;
    this._set($('gapA'), 'gA', A && me.finish == null ? '+' + fmtG(gap(A)) : '—');
    this._set($('gapB'), 'gB', B && me.finish == null ? '-' + fmtG(gap(B)) : '—');
    const dr = me.car.draft || 0, de = $('draft');
    if ((dr > 0.12) !== de.classList.contains('on')) de.classList.toggle('on', dr > 0.12);
    if (dr > 0.12) $('draftBar').style.width = Math.round(Math.min(1, dr) * 100) + '%';
        // tower (4 Hz)
    this._towT = (this._towT || 0) - dt;
    if (this._towT <= 0) {
      this._towT = 0.25;
      const lead = ord[0], lv = Math.max(15, race.raceT > 1 ? lead.progress / race.raceT : 40);
      const rows = ord.slice(0, 10).map((e, i) => {
        let g;
        if (race.state === 'grid') g = '';
        else if (i === 0) g = e.finish != null ? fmtTime(e.finish) : 'LAP ' + race.lapOf(e);
        else if (e.finish != null && lead.finish != null) g = '+' + (e.finish - lead.finish).toFixed(1);
        else { const d = lead.progress - e.progress; g = d > race.L ? '+' + Math.floor(d / race.L) + ' LAP' : '+' + (d / lv).toFixed(1); }
        return `<li class="${e.player ? 'me' : ''}${e.finish != null ? ' fin' : ''}"><span>${i + 1}</span><i class="c" style="background:${e.color}"></i><span class="nm">${e.short}</span><span class="g">${g}</span></li>`;
      }).join('');
      if (this._cache.tow !== rows) { this._cache.tow = rows; $('tower').innerHTML = rows; }
    }
    // start lights
    const L = $('lights');
    if (race.state === 'grid') {
      if (!L.classList.contains('show')) { L.classList.add('show'); L.classList.remove('go'); }
      const k = race.lights; if (this._cache.lk !== k) { this._cache.lk = k; [...L.children].forEach((el, i) => el.classList.toggle('on', i < k)); }
    } else if (L.classList.contains('show')) {
      if (!L.classList.contains('go')) { L.classList.add('go'); for (const el of L.children) el.classList.remove('on'); this._goT = 0.9; }
      this._goT -= dt; if (this._goT <= 0) { L.classList.remove('show', 'go'); this._cache.lk = -1; }
    }
  }
  raceClear() { $('lights').classList.remove('show', 'go'); $('tower').innerHTML = ''; this._cache.tow = ''; this._cache.lk = -1; this.others = null; }

  message(text, cls = '', dur = 2.2) {
    this.toastEl.textContent = text; this.toastEl.className = 'plate show ' + cls; this.toastT = dur;
  }

  lapCard(lap, pbBefore, medal, saveState = 'saved') {
    $('lcTime').textContent = fmtTime(lap.time);
    const sub = $('lcSub');
    if (lap.invalid) sub.innerHTML = 'トラックリミット違反のため記録されません';
    else if (pbBefore == null) sub.innerHTML = '初めての計測ラップ' + (medal ? `<span class="medal ${medal.toLowerCase()}">${medal}</span>` : '');
    else {
      const d = lap.time - pbBefore;
      sub.innerHTML = `${d < 0 ? '自己ベスト更新' : 'ベストとの差'} <b class="${d < 0 ? 'neg' : 'pos'}">${fmtTime(d, true)}</b>` + (medal ? `<span class="medal ${medal.toLowerCase()}">${medal}</span>` : '');
    }
    if (!lap.invalid && saveState === 'session') sub.append(' ／ この走行のみ（保存できません）');
    if (!lap.invalid && saveState === 'history') sub.append(' ／ 自己ベスト・ゴーストは保存できません');
    this.card.classList.add('show'); this.cardT = 5;
  }

  // purple = all-time best split, green = faster than the best lap's split, yellow = slower
  sector(k, time, best, bestSplits) {
    const el = this.secEls[k];
    const myPrev = k > 0 ? this._sectorTimes[k - 1] : 0;
    const split = time - myPrev;
    let cls = 'g';
    if (best && best.sectors) { const prev = k > 0 ? best.sectors[k - 1] : 0; cls = split <= best.sectors[k] - prev ? 'g' : 'y'; }
    if (bestSplits && bestSplits[k] != null && split <= bestSplits[k]) cls = 'p';
    this._sectorTimes[k] = time;
    el.className = 'sec ' + cls;
    el.firstChild.textContent = split.toFixed(3);
  }
  resetSectors() { this._sectorTimes = []; for (const e of this.secEls) { e.className = 'sec'; e.firstChild.textContent = ''; } }

  _set(el, key, v) { if (this._cache[key] !== v) { this._cache[key] = v; el.textContent = v; } }

  update(dt, world, ghostPos, settings, controls) {
    const car = world.car, tm = world.timing;
    // the overlay sways a few px against acceleration (mounted-in-the-car feel)
    {
      const a = car.acc;
      const lat = (a.x * car.left.x + a.z * car.left.z) / 9.81, lon = (a.x * car.fwd.x + a.z * car.fwd.z) / 9.81;
      const k = Math.min(1, dt * 6);
      this._sw[0] += (Math.max(-2, Math.min(2, lat)) * 4 - this._sw[0]) * k;
      this._sw[1] += (Math.max(-2, Math.min(2, lon)) * 3 - this._sw[1]) * k;
      const tx = this._sw[0].toFixed(1), ty = this._sw[1].toFixed(1);
      if (this._cache.sw !== tx + ty) { this._cache.sw = tx + ty; this.sway.style.transform = `translate3d(${tx}px,${ty}px,0)`; }
    }
    // timing
    const active = tm.lapActive;
    this.lapEl.classList.toggle('out', !active);
    this._set(this.lapEl, 'lap', active ? fmtTime(tm.lapTime) : 'アウトラップ');
    this.lapEl.classList.toggle('invalid', active && tm.invalid);
    this._set(this.bestEl, 'best', tm.best ? fmtTime(tm.best.time) : '-:--.---');
    this._set(this.lastEl, 'last', tm.lastLap ? fmtTime(tm.lastLap.time) + (tm.lastLap.invalid ? ' ×' : '') : '-:--.---');
    const d = tm.delta();
    if (d == null) { this._set(this.deltaEl, 'dl', ''); this.dBar.style.width = '0'; }
    else {
      this._set(this.deltaEl, 'dl', fmtTime(d, true));
      this.deltaEl.className = 'n ' + (d <= 0 ? 'neg' : 'pos'); this.dBar.className = d <= 0 ? 'neg' : 'pos';
      const w = Math.min(1, Math.abs(d)) * 50;
      this.dBar.style.width = w + '%'; this.dBar.style.left = d <= 0 ? (50 - w) + '%' : '50%';
    }
    this._drawDash(dt, car, settings, controls);
    if (this.tele.offsetParent !== null) this._drawTele(dt, car);
    // minimap
    const m = this.mCtx;
    m.clearRect(0, 0, this.map.width, this.map.height);
    if (this.city) { this._cityMap(m, car); this._timers(dt); return; }
    this._drawMap(m, car, ghostPos); this._turnBanner(world, car, settings);
    this._timers(dt);
  }
  _cityMap(m, car) {
    const W = this.map.width, H = this.map.height, M = this.city, img = this.cityImg, R = W / 2 - 4;
    m.save(); m.beginPath(); m.arc(W / 2, H / 2, R, 0, 7); m.clip();
    m.fillStyle = 'rgba(220,222,224,.92)'; m.fill();
    if (img.complete && img.naturalWidth) {
      const ipx = (car.pos.x - M.x0) / (M.x1 - M.x0) * M.w, ipy = (car.pos.z - M.z0) / (M.z1 - M.z0) * M.h;
      const th = Math.atan2(car.fwd.x, -car.fwd.z), S = R / (450 / ((M.x1 - M.x0) / M.w));   // 450 m radius
      m.translate(W / 2, H / 2); m.rotate(-th); m.scale(S, S); m.drawImage(img, -ipx, -ipy);
      m.setTransform(1, 0, 0, 1, 0, 0);
    }
    m.restore();
    m.strokeStyle = 'rgba(3,7,12,.7)'; m.lineWidth = 4; m.beginPath(); m.arc(W / 2, H / 2, R, 0, 7); m.stroke();
    m.fillStyle = '#ff4d2e'; m.strokeStyle = '#fff'; m.lineWidth = 3;
    m.beginPath(); m.moveTo(W / 2, H / 2 - 16); m.lineTo(W / 2 + 11, H / 2 + 12); m.lineTo(W / 2, H / 2 + 6); m.lineTo(W / 2 - 11, H / 2 + 12); m.closePath(); m.fill(); m.stroke();
  }
  _timers(dt) {
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.toastEl.classList.remove('show'); }
    if (this.cardT > 0) { this.cardT -= dt; if (this.cardT <= 0) this.card.classList.remove('show'); }
  }
}

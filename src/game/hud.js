// HUD: timing, live delta, sectors, rev-arc instrument (canvas), tyre/G telemetry (canvas), minimap, toasts, lap card.
// Everything is thin white type + hairline instruments over soft scrims; the overlay sways slightly with g-forces.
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
const FONT = '"Barlow Semi Condensed", "Arial Narrow", sans-serif';
const WHITE = '#f4f6f8';
const NLED = 13;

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
    this.dg = hiDPI(this.dash, 560, 150).g;
    this.tg = hiDPI(this.tele, 230, 128).g;
    this._dashKey = '';
  }

  // ---------- centre cluster (bottom centre, GT-style) ----------
  // A flat, gently curved rev bar of slanted segments across the top (white -> amber -> red, the whole bar flashes
  // blue at the shift point), the speed big in the middle with the gear in its own box beside it, brake / throttle
  // columns at the two ends, driver aids along the bottom edge.
  _geom(spec) {
    const W = 560, H = 150, x0 = 62, x1 = 498, NS = 44;
    const lim = spec.limiterRpm || spec.limiter || spec.redline + 200;
    const maxR = Math.ceil((lim + 300) / 1000) * 1000;
    const yAt = (x) => 30 + 0.00014 * (x - 280) * (x - 280);
    return { W, H, x0, x1, NS, maxR, yAt };
  }
  _dashStatic(spec) {
    const key = spec.redline + ':' + (spec.limiterRpm || spec.limiter);
    if (this._dashKey === key && this._dashBg) return this._dashBg;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const { W, H, x0, x1, NS, maxR, yAt } = this._geom(spec);
    const c = this._dashBg || document.createElement('canvas');
    c.width = W * dpr; c.height = H * dpr;
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    // rpm numerals over the bar, every 1000
    g.font = `500 13px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    for (let r = 1000; r <= maxR; r += 1000) {
      const x = x0 + (x1 - x0) * r / maxR;
      g.fillStyle = r >= spec.redline ? '#ff6b5e' : 'rgba(244,246,248,.62)';
      g.fillText(String(r / 1000), x, yAt(x) - 11);
    }
    // redline hairline under the bar
    const xr = x0 + (x1 - x0) * spec.redline / maxR;
    g.strokeStyle = '#ff4b3e'; g.lineWidth = 2; g.beginPath();
    for (let x = xr; x <= x1; x += 4) { const y = yAt(x) + 12; x === xr ? g.moveTo(x, y) : g.lineTo(x, y); }
    g.stroke();
    // gear box frame + pedal column tracks
    g.strokeStyle = 'rgba(244,246,248,.28)'; g.lineWidth = 1.5; g.beginPath(); g.roundRect(386, 62, 48, 54, 6); g.stroke();
    for (const x of [40, 518]) { g.fillStyle = 'rgba(244,246,248,.12)'; g.fillRect(x - 3, 56, 6, 70); }
    g.font = `600 10px ${FONT}`; g.fillStyle = 'rgba(244,246,248,.45)'; g.textAlign = 'center';
    g.fillText('BRK', 40, 140); g.fillText('THR', 518, 140);
    this._dashBg = c; this._dashKey = key;
    return c;
  }

  _drawDash(dt, car, settings, controls) {
    const g = this.dg, spec = car.spec;
    const { W, H, x0, x1, NS, maxR, yAt } = this._geom(spec);
    g.clearRect(0, 0, W, H);
    g.drawImage(this._dashStatic(spec), 0, 0, W, H);
    this._rpmS += (car.rpm - this._rpmS) * Math.min(1, dt * 30);
    const rpm = this._rpmS, red = spec.redline;
    const shiftStart = red - 2200, shiftPt = red - 150;
    const flash = car.rpm > shiftPt && car.gear > 0;
    const blink = flash && (performance.now() % 120 < 60);
    // rev bar: slanted segments
    const segW = (x1 - x0) / NS;
    for (let i = 0; i < NS; i++) {
      const r0 = maxR * i / NS, xa = x0 + segW * i + 1.2, xb = xa + segW - 2.4, ya = yAt(xa), yb = yAt(xb);
      const lit = rpm > r0 + maxR / NS * 0.3;
      let col = 'rgba(244,246,248,.13)';
      if (lit) col = flash ? (blink ? '#5cc4ff' : 'rgba(92,196,255,.35)') : r0 >= red ? '#ff4b3e' : r0 >= shiftStart ? '#ffb23f' : '#f4f6f8';
      g.fillStyle = col;
      const h = 9 + 6 * (i / NS);                     // the bar thickens toward the top end
      g.beginPath(); g.moveTo(xa + 3, ya - h / 2); g.lineTo(xb + 3, yb - h / 2); g.lineTo(xb - 3, yb + h / 2); g.lineTo(xa - 3, ya + h / 2); g.closePath(); g.fill();
    }
    // speed (hero) and gear
    const kmh = hudSpeedKmh(car);
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = `600 70px ${FONT}`; g.fillStyle = WHITE;
    g.fillText(String(kmh), 280, 112);
    g.font = `500 12px ${FONT}`; g.fillStyle = 'rgba(244,246,248,.55)'; g.fillText('km/h', 280, 127);
    const gear = car.gear === -1 ? 'R' : car.gear === 0 ? 'N' : String(car.gear);
    if (flash) { g.fillStyle = blink ? 'rgba(92,196,255,.9)' : 'rgba(92,196,255,.25)'; g.beginPath(); g.roundRect(386, 62, 48, 54, 6); g.fill(); }
    g.font = `600 46px ${FONT}`; g.fillStyle = flash && blink ? '#06121f' : WHITE; g.fillText(gear, 410, 106);
    g.font = `500 10px ${FONT}`; g.fillStyle = 'rgba(244,246,248,.5)'; g.fillText(car.auto ? 'AUTO' : 'MANUAL', 410, 128);
    // rpm readout (small, left of the speed)
    g.textAlign = 'right'; g.font = `500 18px ${FONT}`; g.fillStyle = 'rgba(244,246,248,.8)';
    g.fillText(String(Math.round(rpm / 10) * 10), 180, 84);
    g.font = `500 10px ${FONT}`; g.fillStyle = 'rgba(244,246,248,.45)'; g.fillText('RPM', 180, 97);
    // pedal columns (amber while ABS / TC work)
    const thr = car.input.throttle, brk = car.input.brake;
    let absOn = false; for (const w of car.wheels) if (w.absP < 0.98) absOn = true;
    const tc = tcIndicator(car), tcOn = tc.active;
    g.fillStyle = absOn ? '#ffb23f' : '#ff4b3e'; g.fillRect(37, 126 - 70 * brk, 6, 70 * brk);
    g.fillStyle = tcOn ? '#ffb23f' : '#2bd27e'; g.fillRect(515, 126 - 70 * thr, 6, 70 * thr);
    // boost (turbo only): a thin gauge under the rpm readout
    if (spec.turbo) {
      const b = Math.max(0, Math.min(1, car.boost || 0));
      g.fillStyle = 'rgba(244,246,248,.14)'; g.fillRect(100, 106, 80, 4); g.fillStyle = '#5cc4ff'; g.fillRect(100, 106, 80 * b, 4);
      g.textAlign = 'right'; g.font = `500 11px ${FONT}`; g.fillStyle = 'rgba(244,246,248,.6)'; g.fillText('BOOST ' + (b * 1.1).toFixed(1), 180, 122);
    }
    // aids along the bottom edge
    g.font = `600 12px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    const chip = (x, txt, on, hot) => {
      const w = g.measureText(txt).width + 12;
      g.fillStyle = hot ? '#ffb23f' : on ? 'rgba(244,246,248,.16)' : 'rgba(244,246,248,.05)'; g.beginPath(); g.roundRect(x, 132, w, 15, 3); g.fill();
      g.fillStyle = hot ? '#06121f' : on ? WHITE : 'rgba(244,246,248,.35)'; g.fillText(txt, x + 6, 143.5); return x + w + 6;
    };
    const lvlTxt = 'STEER ' + ({ strong: 'S', std: 'M', light: 'L', off: '–' })[settings.steerAssist === false ? 'off' : settings.assistLevel];
    const totalW = ['ABS', tc.label, 'DRIFT', lvlTxt].reduce((a, t) => a + g.measureText(t).width + 18, -6);
    let x = 280 - totalW / 2;
    x = chip(x, 'ABS', car.abs, absOn);
    x = chip(x, tc.label, car.tc, tcOn);
    const drift = driftIndicator(car, settings, controls);
    x = chip(x, 'DRIFT', drift.on, drift.active);
    const lvl = settings.steerAssist === false ? 'off' : settings.assistLevel;
    chip(x, 'STEER ' + ({ strong: 'S', std: 'M', light: 'L', off: '–' })[lvl], lvl !== 'off', false);
  }

  // ---------- tyres (top view) + G ----------
  _drawTele(dt, car) {
    const g = this.tg; g.clearRect(0, 0, 230, 128);
    // car outline
    const bx = 34, by = 18, bw = 46, bh = 94;
    g.strokeStyle = 'rgba(244,246,248,.35)'; g.lineWidth = 1.2;
    g.beginPath(); g.roundRect(bx, by, bw, bh, [16, 16, 8, 8]); g.stroke();
    const pos = { 0: [bx - 9, by + 8], 1: [bx + bw - 7, by + 8], 2: [bx - 9, by + bh - 36], 3: [bx + bw - 7, by + bh - 36] };
    g.font = `500 14px ${FONT}`;
    for (const w of car.wheels) {
      const th = w.therm; const [x, y] = pos[w.i] || pos[0];
      const order = w.left ? [2, 1, 0] : [0, 1, 2];
      // shown temps follow the tread with ~0.5 s smoothing (flash heat in one corner shouldn't strobe the display)
      const sm = w._hudT || (w._hudT = [...th.zone]);
      for (let k = 0; k < 3; k++) sm[k] += (th.zone[k] - sm[k]) * 0.06;
      for (let k = 0; k < 3; k++) { g.fillStyle = tempColor(sm[order[k]], th.optT); g.fillRect(x + k * 5.4, y, 4.6, 28); }
      const u = Math.min(1.6, w.util);
      if (w.contact && u > 0.85) { g.strokeStyle = u > 1.05 ? '#ff4b3e' : '#ffb23f'; g.lineWidth = 1.5; g.strokeRect(x - 2.5, y - 2.5, 20.5, 33); }
      const T = Math.round((sm[0] + sm[1] + sm[2]) / 3);
      g.textAlign = w.left ? 'right' : 'left'; g.fillStyle = WHITE;
      const tx = w.left ? x - 6 : x + 23;
      g.font = `500 15px ${FONT}`; g.fillText(T + '°', tx, y + 13);
      g.font = `400 11px ${FONT}`; g.fillStyle = 'rgba(244,246,248,.55)'; g.fillText((th.pressure / 100).toFixed(2), tx, y + 27);
    }
    // G (felt direction: left turn pushes the dot right, braking pushes it up)
    const cx = 176, cy = 62, Rg = 44, S = 2;
    g.strokeStyle = 'rgba(244,246,248,.22)'; g.lineWidth = 1;
    for (const r of [1, 2]) { g.beginPath(); g.arc(cx, cy, Rg * r / S, 0, 7); g.stroke(); }
    g.beginPath(); g.moveTo(cx - Rg, cy); g.lineTo(cx + Rg, cy); g.moveTo(cx, cy - Rg); g.lineTo(cx, cy + Rg); g.stroke();
    const a = car.acc;
    const lat = (a.x * car.left.x + a.y * car.left.y + a.z * car.left.z) / 9.81;
    const lon = (a.x * car.fwd.x + a.y * car.fwd.y + a.z * car.fwd.z) / 9.81;
    this._gs[0] += (lat - this._gs[0]) * Math.min(1, dt * 12); this._gs[1] += (lon - this._gs[1]) * Math.min(1, dt * 12);
    this.gTrail.push([this._gs[0], this._gs[1]]); if (this.gTrail.length > 40) this.gTrail.shift();
    g.fillStyle = 'rgba(244,246,248,.25)';
    for (const p of this.gTrail) g.fillRect(cx + p[0] / S * Rg - 1, cy + p[1] / S * Rg - 1, 2, 2);
    g.fillStyle = WHITE; g.beginPath(); g.arc(cx + this._gs[0] / S * Rg, cy + this._gs[1] / S * Rg, 4, 0, 7); g.fill();
    g.font = `500 14px ${FONT}`; g.textAlign = 'center'; g.fillStyle = WHITE;
    g.fillText(Math.hypot(this._gs[0], this._gs[1]).toFixed(2) + ' G', cx, 124);
  }

  _buildMap() {
    const tr = this.track; const W = this.map.width, H = this.map.height;
    if (tr.layout.id === 'city') {
      // city: heading-up crop of the GSI map around the car (drawn per frame)
      this.city = tr.index.map; this.cityImg = new Image(); this.cityImg.src = 'city/map.webp';
      this.mapT = () => [W / 2, H / 2]; this.mapBg = null;
      return;
    }
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for (let i = 0; i < tr.N; i++) { if (tr.hiddenI && tr.hiddenI[i]) continue; minx = Math.min(minx, tr.x[i]); maxx = Math.max(maxx, tr.x[i]); minz = Math.min(minz, tr.z[i]); maxz = Math.max(maxz, tr.z[i]); }
    const pad = 24, sc = Math.min((W - pad * 2) / (maxx - minx), (H - pad * 2) / (maxz - minz));
    const ox = (W - (maxx - minx) * sc) / 2, oz = (H - (maxz - minz) * sc) / 2;
    this.mapT = (x, z) => [ox + (x - minx) * sc, oz + (z - minz) * sc];
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.lineJoin = 'round'; g.lineCap = 'round';
    const path = (a, b) => { g.beginPath(); let pen = false; for (let i = a; i <= b; i += 2) { if (tr.hiddenI && tr.hiddenI[i % tr.N]) { pen = false; continue; } const p = this.mapT(tr.x[i % tr.N], tr.z[i % tr.N]); pen ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); pen = true; } if (!tr.sprint) g.closePath(); };
    g.strokeStyle = 'rgba(3,7,12,.55)'; g.lineWidth = 11; path(0, tr.N); g.stroke();
    g.strokeStyle = 'rgba(244,246,248,.9)'; g.lineWidth = 4; path(0, tr.N); g.stroke();
    // sector boundaries + start line
    const tick = (s, col, len) => {
      const p = tr.poseAt(s, 0); const q = this.mapT(p.x, p.z); const q2 = this.mapT(p.x + Math.cos(p.yaw) * 1, p.z - Math.sin(p.yaw) * 1);
      const dx = q2[0] - q[0], dy = q2[1] - q[1], l = Math.hypot(dx, dy) || 1;
      g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.moveTo(q[0] - dx / l * len, q[1] - dy / l * len); g.lineTo(q[0] + dx / l * len, q[1] + dy / l * len); g.stroke();
    };
    try { for (const s of tr.layout.sectors || []) tick(s, 'rgba(244,246,248,.7)', 7); tick(tr.layout.startS, '#ffd23f', 11); if (tr.sprint) tick(tr.sprint.finishS, '#ff4d6d', 11); } catch (e) { /* layout without poses */ }
    this.mapBg = c;
  }

  // ---- race: position, lap, gaps to the cars around, standings tower, start lights ----
  raceUpdate(dt, race, me, speedOf) {
    const ord = race.order(), n = ord.length, pos = ord.indexOf(me) + 1;
    const pe = $('rpPos'); const key = pos + '/' + n;
    if (this._cache.rposk !== key) { this._cache.rposk = key; pe.innerHTML = `P${pos}<small>/${n}</small>`; }
    const lapTxt = me.finish != null ? 'FINISH' : race.state === 'grid' ? `0/${race.laps}` : `${race.lapOf(me)}/${race.laps}`;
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
    this.toastEl.textContent = text; this.toastEl.className = 'show ' + cls; this.toastT = dur;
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
      this.deltaEl.className = 'n ' + (d <= 0 ? 'neg' : 'pos');
      const w = Math.min(1, Math.abs(d)) * 50;
      this.dBar.style.width = w + '%'; this.dBar.style.left = d <= 0 ? (50 - w) + '%' : '50%';
      this.dBar.style.background = d <= 0 ? '#2bd27e' : '#ff6b5e';
    }
    this._drawDash(dt, car, settings, controls);
    if (this.tele.offsetParent !== null) this._drawTele(dt, car);
    // minimap
    const m = this.mCtx;
    m.clearRect(0, 0, this.map.width, this.map.height);
    if (this.city) { this._cityMap(m, car); this._timers(dt); return; }
    m.drawImage(this.mapBg, 0, 0);
    if (ghostPos) { const q = this.mapT(ghostPos[0], ghostPos[2]); m.fillStyle = 'rgba(120,200,255,.95)'; m.beginPath(); m.arc(q[0], q[1], 6, 0, 7); m.fill(); }
    if (this.others) for (const o of this.others) { const q = this.mapT(o.x, o.z); m.fillStyle = o.color; m.strokeStyle = 'rgba(3,7,12,.8)'; m.lineWidth = 2; m.beginPath(); m.arc(q[0], q[1], 6, 0, 7); m.fill(); m.stroke(); }
    const p = this.mapT(car.pos.x, car.pos.z);
    m.fillStyle = '#ffffff'; m.strokeStyle = 'rgba(3,7,12,.8)'; m.lineWidth = 3; m.beginPath(); m.arc(p[0], p[1], 8, 0, 7); m.fill(); m.stroke();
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
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.toastEl.className = ''; }
    if (this.cardT > 0) { this.cardT -= dt; if (this.cardT <= 0) this.card.classList.remove('show'); }
  }
}

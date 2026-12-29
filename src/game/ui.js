import { ACTIONS, defaultBindings, keyLabel, padLabel } from './input.js';
import { rumbleLevel } from '../input/rumble.js';
// Front-end: title / garage / settings / pause screens, touch controls, menu navigation (mouse, keys, pad).
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createUI(ctx) {
  const { settings, store, fmtTime, ENGINE_POS, DRIVE, SETUP_FIELDS } = ctx;
  const { ENGINES, MOTOR_ORDER, peakPower } = ctx.engines;
  const { CARS, CAR_ORDER } = ctx.cars;
  // DOM listeners belong to this driving session, not the lifetime of the page.
  const scoped = (target, name, fn, options) =>
    target.addEventListener(name, fn, { ...options, signal: ctx.signal });
  ctx.signal?.addEventListener('abort', () => {
    for (const el of document.querySelectorAll('#menu *, #replayBar *')) {
      for (const attr of ['onclick', 'oninput', 'onchange']) if (el[attr]) el[attr] = null;
    }
  }, { once: true });
  const menu = $('menu');
  const screens = { title: $('scrTitle'), garage: $('scrGarage'), settings: $('scrSettings'), pause: $('scrPause'), race: $('scrRace'), course: $('scrCourse'), result: $('scrResult'), map: $('scrMap') };
  const stack = [];
  let cancelCapture = () => {};
  ctx.signal?.addEventListener('abort', () => cancelCapture(), { once: true });
  let current = 'title';

  let releaseTouch;
  function show(name, push = true) {
    releaseTouch?.();
    cancelCapture();
    if (push && current && current !== name) stack.push(current);
    current = name;
    for (const [k, el] of Object.entries(screens)) el.classList.toggle('show', k === name);
    // Do not treat the press which opened the menu as a new menu action.
    if (!isOpen()) syncMenuPad();
    menu.classList.add('show');
    document.body.classList.toggle('on-title', name === 'title');
    document.body.classList.remove('driving');
    if (name === 'garage') renderGarage();
    if (name === 'settings') renderSettings();
    if (name === 'pause') renderPause();
    if (name === 'title') renderTitle();
    if (name === 'race') renderRace();
    if (name === 'course') renderCourse();
    if (name === 'result') renderResult();
    if (name === 'map') renderMap();
    ctx.onMenu(true, name);
    focusFirst();
  }
  function back() {
    const prev = stack.pop();
    if (prev) show(prev, false);
    else if (ctx.isStarted()) close(); else show('title', false);
  }
  function close() {
    cancelCapture();
    menu.classList.remove('show'); stack.length = 0; current = null;
    document.body.classList.remove('on-title');
    document.body.classList.add('driving');
    ctx.onMenu(false, null);
  }
  const isOpen = () => menu.classList.contains('show');
  function focusFirst() {
    const scr = screens[current]; if (!scr) return;
    const f = scr.querySelector('.mi.primary, .cell.on, .tab.on, button');
    if (f && !ctx.isTouch) setTimeout(() => f.focus({ preventScroll: true }), 30);
  }

  // ---------- title ----------
  function renderTitle() {
    const sp = ctx.car.spec, b = store.bests[ctx.curCode()];
    const E = ENGINES[sp.motor] || ENGINES.I6_NA;
    $('tiCar').textContent = sp.carId && sp.carId !== 'KAZE_GT' ? sp.carName : `KAZE GT ${sp.drive === 'AWD' ? sp.engine + '-4WD' : sp.engine + (sp.drive === 'FWD' ? 'F' : 'R')}  ${E.short}`;
    $('tiPb').textContent = b ? fmtTime(b.time) : '—';
    const L = ctx.course();
    $('venue').textContent = L.jp; $('courseNow').textContent = L.id === 'city' ? L.jp : `${L.jp}（${(L.length / 1000).toFixed(2)} km）`;
    $('tagline').textContent = L.tag;
  }

  // ---------- race setup ----------
  const LV = [['easy', 'やさしい'], ['normal', 'ふつう'], ['hard', 'つよい'], ['ace', 'エース']];
  function renderRace() {
    const L = ctx.course(), sp = ctx.car.spec;
    $('raceSub').textContent = `${L.jp}／${sp.carId && sp.carId !== 'KAZE_GT' ? sp.carName : 'KAZE GT'}`;
    const rows = [
      ['相手の台数', 'CPUはKAZE GT・720S・S15・86に乗ります', seg('rOpps', [1, 2, 3, 4, 5, 6, 7].map((n) => [n, String(n)]))],
      ...(ctx.world.track.sprint ? [] : [['周回数', '', seg('rLaps', [[1, '1'], [2, '2'], [3, '3'], [5, '5'], [8, '8'], [10, '10']])]]),
      ['CPUの強さ', 'エースはタイヤを限界近くまで使います', seg('rLevel', LV)],
      ['スタート位置', '', seg('rGrid', [['back', '最後尾'], ['mid', '中団'], ['pole', 'ポール'], ['random', 'ランダム']])],
    ];
    $('raceBody').innerHTML = rows.map(([t, s2, c]) => `<div class="opt"><p>${t}${s2 ? `<small>${s2}</small>` : ''}</p>${c}</div>`).join('');
  }
  scoped($('raceBody'), 'click', (ev) => {
    const b = ev.target.closest('.segc button'); if (!b) return;
    const key = b.parentElement.dataset.key; let v = b.dataset.v; if (/^\d+$/.test(v)) v = +v;
    settings[key] = v; ctx.applySettings();
    for (const x of b.parentElement.children) {
      x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b));
    }
  });
  $('btnRaceGo').onclick = () => ctx.startRace();
  $('btnRaceAgain').onclick = () => ctx.startRace();

  // ---------- course ----------
  function renderCourse() {
    const list = ctx.courseList();
    $('courses').innerHTML = list.map((c) => `<button class="crs${c.id === settings.course ? ' on' : ''}" data-crs="${c.id}"><canvas width="520" height="300" data-pv="${c.id}"></canvas><b>${esc(c.name)}</b><span>${esc(c.jp)}／${c.id === 'city' ? '約13×14 km' : (c.length / 1000).toFixed(2) + ' km'}<br>${esc(c.desc)}</span></button>`).join('');
    for (const cv of $('courses').querySelectorAll('canvas')) {
      if (cv.dataset.pv === 'city') {
        const g = cv.getContext('2d'), im = mapImg();
        const draw = () => { const W = cv.width, H = cv.height, s2 = Math.max(W / im.naturalWidth, H / im.naturalHeight) * 1.9; g.drawImage(im, W / 2 - im.naturalWidth * 0.56 * s2, H / 2 - im.naturalHeight * 0.6 * s2, im.naturalWidth * s2, im.naturalHeight * s2); };
        if (im.complete && im.naturalWidth) draw(); else scoped(im, 'load', draw, { once: true });
        continue;
      }
      const pts = ctx.coursePreview(cv.dataset.pv), g = cv.getContext('2d'), W = cv.width, H = cv.height;
      let a = 1e9, b = -1e9, c2 = 1e9, d = -1e9; for (const [x, z] of pts) { a = Math.min(a, x); b = Math.max(b, x); c2 = Math.min(c2, z); d = Math.max(d, z); }
      const sc = Math.min((W - 40) / (b - a), (H - 40) / (d - c2)), ox = (W - (b - a) * sc) / 2, oz = (H - (d - c2) * sc) / 2;
      g.lineJoin = 'round'; g.lineCap = 'round';
      const path = () => { g.beginPath(); pts.forEach(([x, z], i) => { const X = ox + (x - a) * sc, Y = oz + (z - c2) * sc; i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); if (!pts.open) g.closePath(); };
      g.strokeStyle = 'rgba(3,7,12,.6)'; g.lineWidth = 12; path(); g.stroke();
      g.strokeStyle = cv.dataset.pv === settings.course ? '#ffd23f' : 'rgba(244,246,248,.9)'; g.lineWidth = 5; path(); g.stroke();
    }
  }
  scoped($('courses'), 'click', (ev) => { const b = ev.target.closest('[data-crs]'); if (!b) return; if (b.dataset.crs === 'city') return show('map'); if (b.dataset.crs === settings.course) return back(); ctx.selectCourse(b.dataset.crs); });

  // ---------- city map: drag to pan, wheel / pinch / buttons to zoom, tap to drop the pin ----------
  let _mapImg = null;
  function mapImg() { if (!_mapImg) { _mapImg = new Image(); _mapImg.src = 'city/map.webp'; } return _mapImg; }
  const MV = { s: 0.5, x: 0, y: 0, pin: null, init: false };
  function mapM() { return ctx.cityIndex.map; }
  const toLocal = (ix, iy) => { const M = mapM(); return [M.x0 + ix * (M.x1 - M.x0) / M.w, M.z0 + iy * (M.z1 - M.z0) / M.h]; };
  const toImg = (x, z) => { const M = mapM(); return [(x - M.x0) / (M.x1 - M.x0) * M.w, (z - M.z0) / (M.z1 - M.z0) * M.h]; };
  const hasData = (x, z) => ctx.cityIndex.chunks.some(([cx, cz]) => cx === Math.floor(x / ctx.cityIndex.ch) && cz === Math.floor(z / ctx.cityIndex.ch));
  function mapApply() {
    const v = $('mapView').getBoundingClientRect(), M = mapM();
    MV.s = Math.max(Math.min(v.width / M.w, v.height / M.h), Math.min(3, MV.s));
    MV.x = Math.min(0, Math.max(v.width - M.w * MV.s, MV.x)); MV.y = Math.min(0, Math.max(v.height - M.h * MV.s, MV.y));
    $('mapInner').style.transform = `translate(${MV.x}px,${MV.y}px) scale(${MV.s})`;
    for (const [id, p] of [['mapPin', MV.pin], ['mapCar', MV.car]]) {
      const el = $(id); if (!p) { el.style.display = 'none'; continue; }
      const [ix, iy] = toImg(p[0], p[1]); el.style.display = ''; el.style.transform = `translate(${MV.x + ix * MV.s}px,${MV.y + iy * MV.s}px)`;
    }
    const ok = MV.pin && hasData(MV.pin[0], MV.pin[1]);
    $('mapGo').disabled = !ok;
    $('mapHint').textContent = !MV.pin ? '走り出したい場所をタップ（ドラッグで移動・ホイールやピンチで拡大）' : ok ? 'このあたりの道路から走り出します' : 'この場所はデータの範囲外です（暗い部分）';
  }
  function zoomAt(f, cx, cy) { const s0 = MV.s; MV.s = MV.s * f; mapApply(); const k = MV.s / s0; MV.x = cx - (cx - MV.x) * k; MV.y = cy - (cy - MV.y) * k; mapApply(); }
  function renderMap() {
    const im = mapImg(); if (!$('mapInner').firstChild) {
      $('mapInner').appendChild(im);
      // dim what is outside the baked area (1 px = 1 chunk, scaled up)
      const M = mapM(), CH = ctx.cityIndex.ch, cv = document.createElement('canvas');
      cv.width = Math.round((M.x1 - M.x0) / CH); cv.height = Math.round((M.z1 - M.z0) / CH);
      const g = cv.getContext('2d'); g.fillStyle = 'rgba(8,14,24,.55)'; g.fillRect(0, 0, cv.width, cv.height);
      for (const [cx, cz] of ctx.cityIndex.chunks) g.clearRect(cx - M.x0 / CH, cz - M.z0 / CH, 1, 1);
      cv.className = 'cov'; cv.style.width = M.w + 'px'; cv.style.height = M.h + 'px';
      $('mapInner').appendChild(cv);
      $('mapInner').style.width = M.w + 'px'; $('mapInner').style.height = M.h + 'px';
    }
    const cp = ctx.cityPos(), pin = ctx.cityPin();
    MV.car = cp ? [cp.x, cp.z] : null;
    MV.pin = [pin.x, pin.z];
    const c = cp ? [cp.x, cp.z] : MV.pin, v = $('mapView').getBoundingClientRect(), [ix, iy] = toImg(c[0], c[1]);
    MV.s = 0.6; MV.x = v.width / 2 - ix * MV.s; MV.y = v.height / 2 - iy * MV.s;
    requestAnimationFrame(mapApply);
  }
  {
    const view = $('mapView'), pts = new Map(); let moved = 0, pinch = 0;
    scoped(view, 'pointerdown', (e) => { view.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
    scoped(view, 'pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = pts.get(e.pointerId), dx = e.clientX - p[0], dy = e.clientY - p[1];
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), r = view.getBoundingClientRect(); if (pinch) zoomAt(d / pinch, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); pinch = d; moved += 99; return; }
      moved += Math.abs(dx) + Math.abs(dy); MV.x += dx; MV.y += dy; mapApply();
    });
    const up = (e) => {
      if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId); if (pts.size < 2) pinch = 0;
      if (moved < 8 && pts.size === 0) { const r = view.getBoundingClientRect(); MV.pin = toLocal((e.clientX - r.left - MV.x) / MV.s, (e.clientY - r.top - MV.y) / MV.s); mapApply(); }
    };
    scoped(view, 'pointerup', up); scoped(view, 'pointercancel', (e) => { pts.delete(e.pointerId); pinch = 0; });
    scoped(view, 'wheel', (e) => { e.preventDefault(); const r = view.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    $('mapZin').onclick = () => { const r = view.getBoundingClientRect(); zoomAt(1.5, r.width / 2, r.height / 2); };
    $('mapZout').onclick = () => { const r = view.getBoundingClientRect(); zoomAt(1 / 1.5, r.width / 2, r.height / 2); };
    $('mapGo').onclick = () => { if (MV.pin && hasData(MV.pin[0], MV.pin[1])) ctx.pickCity(MV.pin[0], MV.pin[1]); };
    scoped(window, 'resize', () => { if (current === 'map') mapApply(); });
  }

  // ---------- race result ----------
  function renderResult() {
    const R = ctx.raceResult(); if (!R) return;
    $('resTitle').textContent = R.playerPos ? `${R.playerPos}位でフィニッシュ` : 'リザルト';
    $('resSub').textContent = `${R.course}／${R.laps}周／CPU ${R.level}`;
    $('resTable').innerHTML = '<tr><th></th><th>ドライバー</th><th>マシン</th><th>タイム</th><th>ベストラップ</th></tr>' + R.rows.map((r, i) =>
      `<tr class="${r.me ? 'me' : ''}"><td class="p">${i + 1}</td><td><span class="sw" style="background:${r.color}"></span>${esc(r.name)}</td><td>${esc(r.car)}</td><td>${esc(r.time)}</td><td>${r.best ? fmtTime(r.best) : '—'}</td></tr>`).join('');
  }

  // ---------- garage ----------
  const codeName = (e, d) => (d === 'AWD' ? `${e}-4WD` : e + (d === 'FWD' ? 'F' : 'R'));
  function carSVG(sp) {
    const ey = { F: 22, M: 64, R: 94 }[sp.engine];
    const wh = (x, y, on) => `<rect x="${x}" y="${y}" width="14" height="26" fill="${on ? '#ffd23f' : 'rgba(242,245,249,.25)'}"/>`;
    const fD = sp.drive !== 'RWD', rD = sp.drive !== 'FWD', wf = Math.round(sp.frontWeight * 100);
    return `<svg viewBox="0 0 140 150" role="img" aria-label="${esc(codeName(sp.engine, sp.drive))} レイアウト図">
      <path d="M40 14 Q70 2 100 14 L104 136 Q70 146 36 136 Z" fill="rgba(242,245,249,.06)" stroke="rgba(242,245,249,.55)" stroke-width="2"/>
      ${wh(22, 20, fD)}${wh(104, 20, fD)}${wh(22, 100, rD)}${wh(104, 100, rD)}
      ${sp.drive === 'AWD' ? '<line x1="70" y1="34" x2="70" y2="112" stroke="#ffd23f" stroke-width="2" stroke-dasharray="4 4"/>' : ''}
      <rect x="52" y="${ey}" width="36" height="28" fill="#f2f5f9"/><text x="70" y="${ey + 18}" text-anchor="middle" font-family="Barlow Semi Condensed" font-weight="700" font-size="12" fill="#0c1828">ENGINE</text>
      <text x="70" y="148" text-anchor="middle" font-family="Barlow Semi Condensed" font-size="12" fill="#93a5bb">前 ${wf} : ${100 - wf} 後</text>
    </svg>`;
  }
  let setupDraft = null, setupGroup = null;
  // torque (solid) and power (dashed) curves of the selected engine; turbo shows the full-boost curve
  function curveSVG(sp) {
    const C = sp.torqueCurveFull || sp.torqueCurve, W = 300, H = 110, rMax = Math.max(...C.map((p) => p[0])), tMax = 760, pMax = 800;
    const X = (r) => 6 + (r / rMax) * (W - 12), Yt = (t) => H - 14 - (t / tMax) * (H - 24), Yp = (p) => H - 14 - (p / pMax) * (H - 24);
    const tp = C.map(([r, t], i) => `${i ? 'L' : 'M'}${X(r).toFixed(1)} ${Yt(t).toFixed(1)}`).join(' ');
    const pp = C.map(([r, t], i) => `${i ? 'L' : 'M'}${X(r).toFixed(1)} ${Yp(t * r / 9549 * 1.36).toFixed(1)}`).join(' ');
    const na = sp.turbo ? sp.torqueCurve.map(([r, t], i) => `${i ? 'L' : 'M'}${X(r).toFixed(1)} ${Yt(t).toFixed(1)}`).join(' ') : '';
    const red = X(sp.redline);
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="トルクと出力の曲線">
      <rect x="${red.toFixed(1)}" y="4" width="${(W - 6 - red).toFixed(1)}" height="${H - 18}" fill="rgba(255,75,62,.12)"/>
      ${[2000, 4000, 6000, 8000, 10000].filter((r) => r <= rMax).map((r) => `<line x1="${X(r)}" x2="${X(r)}" y1="4" y2="${H - 14}" stroke="rgba(242,245,249,.08)"/><text x="${X(r)}" y="${H - 2}" text-anchor="middle" font-size="10" fill="#93a5bb" font-family="Barlow Semi Condensed">${r / 1000}k</text>`).join('')}
      ${na ? `<path d="${na}" fill="none" stroke="rgba(242,245,249,.3)" stroke-width="1.5" stroke-dasharray="2 3"/>` : ''}
      <path d="${pp}" fill="none" stroke="#ffd23f" stroke-width="1.8" stroke-dasharray="5 3"/>
      <path d="${tp}" fill="none" stroke="#f2f5f9" stroke-width="2.2"/>
      <text x="8" y="14" font-size="11" fill="#f2f5f9" font-family="Barlow Semi Condensed">トルク</text><text x="48" y="14" font-size="11" fill="#ffd23f" font-family="Barlow Semi Condensed">出力</text>${sp.turbo ? '<text x="80" y="14" font-size="11" fill="#93a5bb" font-family="Barlow Semi Condensed">点線=過給なし</text>' : ''}
    </svg>`;
  }
  function renderMotors() {
    $('motors').innerHTML = MOTOR_ORDER.map((k) => {
      const E = ENGINES[k], pp = peakPower(E), on = (settings.motor || 'I6_NA') === k;
      return `<button class="mot${on ? ' on' : ''}" data-m="${k}" aria-pressed="${on}"><b>${esc(E.short)}</b><span class="n">${Math.round(pp.ps)} PS</span></button>`;
    }).join('');
    const E = ENGINES[settings.motor || 'I6_NA'];
    $('motorDesc').innerHTML = `<b>${esc(E.name)}</b>${esc(E.desc)}`;
  }
  function renderCars() {
    $('cars').innerHTML = CAR_ORDER.map((k) => {
      const c = CARS[k], on = (settings.car || 'KAZE_GT') === k;
      const b = store.bests[ctx.codeOf(settings.engine, settings.drive, settings.motor, k)];
      return `<button class="carb${on ? ' on' : ''}" data-c="${k}" aria-pressed="${on}"><b>${esc(c.short)}</b><span class="n">${b ? fmtTime(b.time) : '記録なし'}</span></button>`;
    }).join('');
    const C = CARS[settings.car || 'KAZE_GT'];
    $('carDesc').textContent = C.desc;
    $('customBox').style.display = C.custom ? '' : 'none';
  }
  function renderGarage() {
    const sp = ctx.car.spec;
    renderCars();
    renderMotors();
    $('curve').innerHTML = curveSVG(sp);
    // layout matrix (engine rows x drive columns)
    let m = '<div class="ax"></div>' + Object.values(DRIVE).map((d) => `<div class="ax">${d}</div>`).join('');
    for (const [e, en] of Object.entries(ENGINE_POS)) {
      m += `<div class="ax">${en}</div>`;
      for (const d of Object.keys(DRIVE)) {
        const code = ctx.codeOf(e, d, settings.motor, 'KAZE_GT'), b = store.bests[code];
        const on = settings.engine === e && settings.drive === d;
        m += `<button class="cell${on ? ' on' : ''}" data-e="${e}" data-d="${d}" aria-pressed="${on}"><b>${codeName(e, d)}</b><span>${b ? fmtTime(b.time) : '記録なし'}</span></button>`;
      }
    }
    $('matrix').innerHTML = m;
    $('gMedals').innerHTML = ctx.medalSet().map(([n, t]) => `<span class="medal ${n.toLowerCase()}">${n} ${fmtTime(t)}</span>`).join('');
    $('carSvg').innerHTML = carSVG(sp);
    let pk = 0, pr = 0; for (const [r, t] of (sp.torqueCurveFull || sp.torqueCurve)) { const p = t * r / 9549 * 1.36; if (p > pk) { pk = p; pr = r; } }
    $('specs').innerHTML = [
      [Math.round(pk) + ' PS', `最高出力 ${pr}rpm`], [sp.mass + ' kg', '車両重量'], [Math.round(pk / sp.mass * 1000) + ' PS/t', 'パワーウェイトレシオ'],
      [`${Math.round(sp.frontWeight * 100)} : ${100 - Math.round(sp.frontWeight * 100)}`, '前後重量配分'], [DRIVE[sp.drive], `${ENGINE_POS[sp.engine]}エンジン`], [(sp.redline / 1000).toFixed(1) + 'k rpm', 'レッドゾーン'],
    ].map(([b, s]) => `<div><b class="n">${esc(b)}</b><span>${esc(s)}</span></div>`).join('');
    // setup
    setupDraft = { ...sp.setup };
    const groups = [...new Set(SETUP_FIELDS.map((f) => f.group))];
    if (!groups.includes(setupGroup)) setupGroup = groups[0];
    $('setupTabs').innerHTML = groups.map((g) => `<button class="tab${g === setupGroup ? ' on' : ''}" data-g="${esc(g)}">${esc(g)}${g === 'LSD' ? (sp.drive === 'FWD' ? '（前）' : '（後）') : ''}</button>`).join('');
    renderSetupRows();
  }
  function renderSetupRows() {
    const def = ctx.car.spec.setupDefaults;
    const rows = SETUP_FIELDS.filter((f) => f.group === setupGroup);
    $('setup').innerHTML = rows.map((f) => `<label class="sr"><span>${esc(f.label)}</span><input type="range" data-k="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}" value="${setupDraft[f.key]}"><output data-o="${f.key}" class="n"></output></label>`).join('');
    const show = () => {
      let changed = 0;
      for (const f of SETUP_FIELDS) {
        const v = +setupDraft[f.key];
        if (Math.abs(v - def[f.key]) > 1e-6) changed++;
        const o = $('setup').querySelector(`[data-o="${f.key}"]`); if (!o) continue;
        o.textContent = (f.step < 1 ? v.toFixed(f.step < 0.1 ? 2 : 1) : v) + (f.unit === '×' ? '×' : ' ' + f.unit);
        o.classList.toggle('chg', Math.abs(v - def[f.key]) > 1e-6);
      }
      $('setupNote').textContent = changed ? `標準から${changed}項目を変更中` : '標準セッティング';
    };
    $('setup').oninput = (e) => { const k = e.target.dataset.k; if (!k) return; setupDraft[k] = +e.target.value; show(); };
    show();
  }
  scoped($('matrix'), 'click', (ev) => {
    const b = ev.target.closest('.cell'); if (!b) return;
    settings.engine = b.dataset.e; settings.drive = b.dataset.d;
    ctx.applySettings(); ctx.applyLayout(); renderGarage();
    const f = $('matrix').querySelector('.cell.on'); if (f && !ctx.isTouch) f.focus({ preventScroll: true });
  });
  scoped($('cars'), 'click', (ev) => {
    const b = ev.target.closest('.carb'); if (!b) return;
    settings.car = b.dataset.c;
    ctx.applySettings(); ctx.applyLayout(); renderGarage();
    const f = $('cars').querySelector('.carb.on'); if (f && !ctx.isTouch) f.focus({ preventScroll: true });
  });
  scoped($('motors'), 'click', (ev) => {
    const b = ev.target.closest('.mot'); if (!b) return;
    settings.motor = b.dataset.m;
    ctx.applySettings(); ctx.applyLayout(); renderGarage();
    const f = $('motors').querySelector('.mot.on'); if (f && !ctx.isTouch) f.focus({ preventScroll: true });
  });
  scoped($('setupTabs'), 'click', (ev) => { const b = ev.target.closest('.tab'); if (!b) return; setupGroup = b.dataset.g; for (const t of $('setupTabs').children) t.classList.toggle('on', t === b); renderSetupRows(); });
  $('btnSetupApply').onclick = () => {
    store.setups[ctx.setupCode()] = setupDraft; ctx.saveStore();
    ctx.applyLayout();
    ctx.startDriving(true);
  };
  $('btnSetupDef').onclick = () => { delete store.setups[ctx.setupCode()]; ctx.saveStore(); ctx.applyLayout(); renderGarage(); };

  // ---------- settings ----------
  let setTab = 'ctl';
  function effectiveSetting(key) {
    if (key === 'quality') return ctx.effectiveQuality ?? settings.quality;
    if (key === 'rumble') return rumbleLevel(settings[key]);
    if (key === 'tele') return settings[key] !== false;
    if (key === 'line' || key === 'wheelMode' || key === 'tilt') return !!settings[key];
    return settings[key];
  }
  const seg = (key, opts) => `<div class="segc" data-key="${key}">${opts.map(([v, l]) => {
    const selected = String(effectiveSetting(key)) === String(v);
    return `<button data-v="${v}" class="${selected ? 'on' : ''}" aria-pressed="${selected}">${l}</button>`;
  }).join('')}</div>`;
  const rng = (key, min, max, step, def, unit) => {
    const v = settings[key] ?? def;
    return `<span class="rngw"><input type="range" data-rk="${key}" min="${min}" max="${max}" step="${step}" value="${v}"><output class="n" data-ro="${key}">${(+v).toFixed(step < 0.1 ? 2 : step < 1 ? 1 : 0)}${unit}</output></span>`;
  };
  function renderBind() {
    const B = settings.bindings || (settings.bindings = defaultBindings());
    const pads = ctx.controls.pads();
    const padCell = (act) => {
      if (act === 'steerL' || act === 'steerR') return padLabel(B.pad.steer);
      return padLabel(B.pad[act]);
    };
    $('setBody').innerHTML = `<p class="bindnote">${pads.length ? 'コントローラー接続中: ' + pads.map((p) => esc(p.id.replace(/\(.*\)/, '').trim() || 'Gamepad')).join(' / ') : 'コントローラー未接続（ボタンを押すと認識されます）'}</p>
      <div class="bindt"><span></span><b>キーボード</b><b>コントローラー</b>
      ${ACTIONS.map(([a, n]) => `<span>${n}</span><button class="bk" data-bk="${a}">${esc((B.key[a] || []).map(keyLabel).join(' / ') || '—')}</button><button class="bp" data-bp="${a}">${esc(padCell(a))}</button>`).join('')}
      </div><div class="gbtns"><button class="ghost" id="bindReset">標準に戻す</button><span class="sub" style="color:var(--mute);font-size:13px">ボタンを押してから、割り当てたいキー・ボタン・軸（ペダルやハンドル）を操作。Escで取り消し</span></div>`;
  }
  function startCapture(kind, act, btn) {
    cancelCapture();
    const B = settings.bindings;
    const oldLabel = btn.textContent;
    btn.textContent = '入力待ち…'; btn.classList.add('wait');
    const ctl = ctx.controls;
    const timer = setTimeout(() => finish(null), 8000);
    function cancel() {
      clearTimeout(timer);
      ctl.capture = null;
      cancelCapture = () => {};
      btn.textContent = oldLabel; btn.classList.remove('wait');
    }
    function finish(res) {
      if (ctl.capture?.done !== finish) return;
      if (kind === 'key' && res?.kind === 'key') {
        const opposite = act === 'steerL' ? 'steerR' : act === 'steerR' ? 'steerL' : null;
        // The keyboard subtracts right from left. One shared key would do nothing.
        if (opposite && B.key[opposite]?.includes(res.code)) {
          btn.textContent = `${keyLabel(res.code)} は反対方向に割り当て済み。別のキーを押してください`;
          return;
        }
      }
      cancel();
      if (res && kind === 'key' && res.kind === 'key') B.key[act] = [res.code];
      if (res && kind === 'pad' && res.kind === 'pad') {
        // The press used for binding is not a second press to navigate the menu.
        syncMenuPad();
        const b = res.b;
        if (act === 'steerL' || act === 'steerR') { if (b.t === 'a') B.pad.steer = { t: 'a', i: b.i, inv: act === 'steerL' ? b.inv : !b.inv }; }
        else if (['throttle', 'brake', 'clutch', 'handbrake'].includes(act)) B.pad[act] = b.t === 'a' ? { t: 'a', i: b.i, rest: b.rest, full: b.full } : b;
        else if (b.t === 'b') B.pad[act] = [b];
      }
      if (res) { ctx.applySettings(); renderBind(); }
    }
    const padType = act === 'steerL' || act === 'steerR' ? 'a'
      : ['throttle', 'brake', 'clutch', 'handbrake'].includes(act) ? null : 'b';
    ctl.capture = { kind, padType, done: finish };
    cancelCapture = cancel;
  }
  let gyroError = false;
  const gyro = ctx.controls.controllerGyro;
  function rerenderGyro() {
    if (!ctx.signal?.aborted && current === 'settings' && setTab === 'gyro') renderSettings();
  }
  gyro.onChange(rerenderGyro);
  function gyroReadyDescription(ownsPad) {
    if (ownsPad && gyro.stickOverride()) return 'スティック操作でジャイロ操舵を一時停止中。走行画面でスティックを離し、コントローラーを中央に戻すと再開します。';
    return ownsPad ? '準備完了。走行時にスティックかアクセルを一度操作してから使えます。' : 'センサー調整済みですが、操作用パッドを確認できません。別のパッドを外して対象パッドを操作してください。確認できるまでは通常操作です。';
  }
  function gyroRow(wheel) {
    const name = 'コントローラージャイロ（試験）';
    if (!gyro.supported) return [name, 'このブラウザーでは利用できません。', ''];
    const status = gyro.status();
    const desc = '純正 DualShock 4（CUH-ZCT2）の USB、または T4 Cyclone Pro の NS Bluetooth（057e:2009）。初期設定はオフ。接続すると NS モードのセンサー入力を開始します。操舵中は自動カウンターなし。';
    if (status === 'pending') return [name, desc, '<button type="button" disabled>接続確認中…</button>'];
    if (status === 'off') return [name, desc + (gyroError ? (' '+({chooser:'機器を選べませんでした。ブラウザーの許可を確認してください。',descriptor:'対応する接続モードを確認できません。',open:'機器を開けません。診断ページを閉じてから再試行してください。',stream:'機器は開けましたが、センサー値が届きませんでした。診断ページを閉じ、パッドを再接続してください。',calibration:'USB の校正データを読めませんでした。'}[gyro.lastFailure()]||'接続できませんでした。')) : '') + (gyroError && gyro.diagnostic() ? ' '+gyro.diagnostic() : ''), wheel ? '' : '<button type="button" data-gyro="connect">接続してオン</button>'];
    const close = ' <button type="button" data-gyro="close">オフ</button>';
    const restart = ' <button type="button" data-gyro="center">中央に合わせる</button>';
    if (status === 'neutralPrompt') return [name, 'ボタン面を自分に向け、トリガーを上にしてハンドルのように持ち、中央にしたい姿勢で静止してください。', '<button type="button" data-gyro="capture">中央に合わせる</button>'+close];
    if (status === 'returnCenter') return [name, 'ジャイロを再開するには、記録した中央に戻して少し静止。戻すまでは通常操作です。', restart+close];
    if (status === 'ready') return [name, gyroReadyDescription(gyro.ownsPad(ctx.controls.pads())), (gyro.isSwitch()?restart:'<button type="button" data-gyro="recenter">再調整</button>')+close, true];
    return [name, desc + ' 中央を合わせてから走行してください。', '<button type="button" data-gyro="recenter">中央合わせ</button> <button type="button" data-gyro="close">オフ</button>'];
  }
  const engineAudioModeLabel = () => ({mech:'Firing Order', lite:'軽量', classic:'従来版', fallback:'簡易音声'}[ctx.engineAudioMode?.()] ?? '未選択');
  function renderSettings() {
    if (setTab === 'bind') { renderBind(); return; }
    const rows = {
      ctl: (() => {
        const dev = ctx.controls.device, wheel = !!settings.wheelMode;
        const devJP = dev === 'touch' ? 'タッチ' : dev === 'gamepad' ? (wheel ? 'ハンドルコントローラー' : 'パッド') : 'キーボード';
        const sens = ['ステア感度', '入力に対する舵角（ドリフト中は修正舵）の倍率', rng('steerSens', 0.6, 1.5, 0.05, 1, '×')];
        const devRows = dev === 'touch' ? [sens, ['傾きでステア', '端末を傾けて操舵', seg('tilt', [[true, 'ON'], [false, 'OFF']])]]
          : dev === 'gamepad' ? (wheel ? [
            ['ハンドルコントローラー', 'ONで補正なしの直結舵角（ハンドルの回転角で前輪を直接操作）', seg('wheelMode', [[true, 'ON'], [false, 'OFF']])],
            ['ハンドル回転角', 'ロック・トゥ・ロック', rng('wheelRotation', 270, 1080, 10, 540, '°')],
          ] : [
            sens,
            ['スティックの非線形', '大きいほど中央付近が繊細（1.0=比例）', rng('padLinearity', 1, 2.5, 0.05, 1.15, '')],
            ['スティックのデッドゾーン', '中央の遊び', rng('padDeadzone', 0, 0.2, 0.01, 0.06, '')],
            ['振動の強さ', '対応ゲームパッドの縁石・スリップ・接触の振動', seg('rumble', [['off', 'オフ'], ['weak', '弱'], ['standard', '標準'], ['strong', '強']])],
            ['ハンドルコントローラー', 'ハンドル型コントローラーを使うときはON', seg('wheelMode', [[true, 'ON'], [false, 'OFF']])],
          ]) : [sens, ['キーボードのステア速度', 'キーを押してから切れるまでの速さ', rng('keySteerSpeed', 0.5, 2, 0.05, 1, '×')]];
        return [
          ['走行スタイル', 'グリップ：速度感応式の直接操舵 ／ ドリフト：自動カウンター＋修正舵（TC DRIFT） ／ シミュ：直接操舵（TC SPORT） ／ カスタム：個別設定', seg('style', [['grip', 'グリップ'], ['drift', 'ドリフト'], ['sim', 'シミュ'], ['custom', 'カスタム']])],
          ...(settings.style === 'custom' ? [
            ['　ステアリング補正', '強いほど高速時の舵角・ドリフト中の修正舵を抑える（OFFは直接入力）', seg('assistLevel', [['strong', '強'], ['std', '中'], ['light', '弱'], ['off', 'OFF']])],
            ['　ABS', 'ブレーキのロックを防ぐ', seg('abs', [[true, 'ON'], [false, 'OFF']])],
            ['　トラクションコントロール', 'SPORT：姿勢安定化あり／DRIFT：横滑り角による出力制限なし（空転制御・個別輪ブレーキは維持）', seg('tc', [[true, 'ON'], ['sport', 'SPORT'], ['drift', 'DRIFT'], [false, 'OFF']])],
            ['　ドリフトアシスト', '滑り出した後は自動カウンターを基準に修正舵を加算（ステアリング補正OFF時は無効）', seg('driftAssist', [[true, 'オン'], [false, 'オフ']])],
          ] : []),
          ['変速', 'キーボードは E/Q（操作すると MT）／パッドは RB でアップ・LB でダウン（AT のまま操作可）', seg('auto', [[true, 'AT'], [false, 'MT']])],
          [`<span style="opacity:.7">使用中の機器：${devJP}</span>`, '最後に操作した機器の設定だけを表示しています', ''],
          ...devRows,
        ];
      })(),
      gyro: [gyroRow(!!settings.wheelMode),
        ['操作プレビュー','コントローラー角 × 倍率 = 仮想ハンドル角。前輪の最大舵角は車両設定に従います。',
          '<div data-gyro-preview style="text-align:center;min-width:105px"><svg width="90" height="90" viewBox="0 0 90 90" aria-hidden="true" style="display:block;margin:auto"><g data-gyro-wheel style="transform-origin:45px 45px" fill="none" stroke="currentColor" stroke-linecap="round"><circle cx="45" cy="45" r="35" stroke-width="8"/><path d="M14 37 L45 47 L76 37 M45 47 L45 77" stroke-width="7"/><circle cx="45" cy="47" r="8" fill="currentColor"/><path d="M45 10 L45 16" stroke="#ffd23f" stroke-width="4"/></g></svg><output data-gyro-meter>入力待ち</output></div>'],
          ...(gyro.isSwitch() ? [['ハンドル倍率', '1.00× なら、コントローラーを回した角度と仮想ハンドルの角度が同じです。', rng('nsGyroWheelRatio', 0.25, 4, 0.05, 1, '×')]] : []),
      ],
      view: [
        ['カメラ', 'Cキーでも切り替え。ワイド＝広角で外側が流れる／固定＝車の向きと完全に連動', seg('camera', [[0, 'ワイド'], [1, '追従'], [2, '近接'], [3, '固定'], [4, 'ボンネット'], [5, 'バンパー']])],
        ['ゴースト', '自己ベストの走りを半透明で表示', seg('ghost', [[true, 'ON'], [false, 'OFF']])],
        ['走行ライン', '緑=加速 黄=維持 赤=ブレーキ', seg('line', [[true, 'ON'], [false, 'OFF']])],
        ['テレメトリー', 'タイヤ温度・内圧・Gメーター', seg('tele', [[true, 'ON'], [false, 'OFF']])],
        ['画質', '変更すると再読み込み。解像度は自動調整', seg('quality', [['high', '高'], ['mid', '中'], ['low', '低']])],
        ['ポストエフェクト', 'ブルームと色調補正（画質「高」のみ）', seg('post', [[true, 'ON'], [false, 'OFF']])],
      ],
      snd: [
        ['音量', '', `<input type="range" id="optVol" min="0" max="1" step="0.05" value="${settings.volume}">`],
        ['エンジン音の方式', '自動は Firing Order を優先し、利用できない場合は軽量版に切り替えます。現在：<span id="engineAudioCurrent">' + engineAudioModeLabel() + '</span>', seg('engineSynth', [['auto', '自動'], ['mech', 'Firing Order'], ['lite', '軽量'], ['classic', '従来版']])],
      ],
    };
    if (setTab === 'help') {
      $('setBody').innerHTML = `<div class="helpk">
        <kbd>↑ / W</kbd><span>アクセル</span><kbd>↓ / S</kbd><span>ブレーキ（停止中に長押しで後退）</span>
        <kbd>← → / A D</kbd><span>ステアリング</span><kbd>Space</kbd><span>サイドブレーキ</span>
        <kbd>E / Q</kbd><span>キーボードでシフトアップ / ダウン（AT 中は MT に切り替わる）</span><kbd>Z</kbd><span>クラッチ</span>
        <kbd>C</kbd><span>カメラ切替</span><kbd>V</kbd><span>後方確認</span>
        <kbd>Enter</kbd><span>クイックリトライ</span><kbd>R</kbd><span>コースに戻る（そのラップは無効）</span>
        <kbd>Esc</kbd><span>ポーズ</span><kbd>M</kbd><span>ミュート</span>
        <kbd>パッド</kbd><span>RT アクセル / LT ブレーキ / 左スティックで操舵 / RB シフトアップ・LB シフトダウン（AT 維持） / B サイドブレーキ / 右スティックを右へ倒すと右、手前へ倒すと後方（離すと戻る） / Y カメラ切替 / ↓ リトライ / START ポーズ</span>
        <kbd>変更</kbd><span>設定 → 割り当て で、キー・ボタン・軸（ハンドルコントローラーやペダル）を自由に割り当てられます</span>
      </div>
      <p style="margin-top:22px;font-size:12px;color:var(--mute);line-height:1.6">エンジン音は燃焼と排気の流れを物理計算して生成しています。標準音源は <a href="firing-order.LICENSE.txt" target="_blank" rel="noopener">firing-order（Meenic, MIT License）</a> を使用しています。予備音源の手法と排気のインパルス応答は engine-sim（AngeTheGreat, MIT License）に基づきます。</p>`;
      return;
    }
    $('setBody').innerHTML = rows[setTab].map(([t, s, c, gyroReady]) => `<div class="opt"><p>${t}${s ? `<small${gyroReady ? ' data-gyro-ready' : ''}>${s}</small>` : ''}</p>${c}</div>`).join('');
    const vol = $('optVol'); if (vol) vol.oninput = () => { settings.volume = +vol.value; ctx.applySettings(['volume']); };
    for (const el of $('setBody').querySelectorAll('[data-rk]')) el.oninput = () => {
      const k = el.dataset.rk; settings[k] = +el.value;
      const o = $('setBody').querySelector(`[data-ro="${k}"]`); const st = +el.step;
      if (o) o.textContent = (+el.value).toFixed(st < 0.1 ? 2 : st < 1 ? 1 : 0) + o.textContent.replace(/^[-\d.]+/, '');
      ctx.applySettings();
    };
  }
  scoped($('setTabs'), 'click', (ev) => { const b = ev.target.closest('.tab'); if (!b) return; cancelCapture(); setTab = b.dataset.tab; for (const t of $('setTabs').children) t.classList.toggle('on', t === b); renderSettings(); });
  scoped($('setBody'), 'click', async (ev) => {
    const gyroButton = ev.target.closest('[data-gyro]');
    if (gyroButton) {
      if (ctx.signal?.aborted || ctx.controls.capture || !gyro.supported) return;
      const action = gyroButton.dataset.gyro;
      if (action === 'connect' && ev.isTrusted && !settings.wheelMode && gyro.status() === 'off') {
        gyroError = !(await gyro.connect());
      } else if ((action === 'capture' || action === 'center') && !settings.wheelMode) { if (!gyro.capture()) { gyroButton.textContent = '寝かせず、静止して再試行'; return; } }
      else if (action === 'recenter' && !settings.wheelMode) gyro.recenter();
      else if (action === 'close') await gyro.close();
      else return;
      rerenderGyro();
      return;
    }
    const bk = ev.target.closest('[data-bk]'), bp = ev.target.closest('[data-bp]');
    if (bk) { startCapture('key', bk.dataset.bk, bk); return; }
    if (bp) { startCapture('pad', bp.dataset.bp, bp); return; }
    if (ev.target.closest('#bindReset')) { cancelCapture(); settings.bindings = defaultBindings(); ctx.applySettings(); renderBind(); return; }
    const b = ev.target.closest('.segc button'); if (!b) return;
    const key = b.parentElement.dataset.key;
    let v = b.dataset.v; if (v === 'true') v = true; else if (v === 'false') v = false; else if (/^\d+$/.test(v)) v = +v;
    if (key === 'tilt' && v) { const ok = await ctx.controls.requestTilt(); if (!ok) return; }
    settings[key] = v;
    if (key === 'assistLevel') settings.steerAssist = v !== 'off';
    ctx.applySettings([key]);
    if (key === 'line') ctx.buildLineMesh();
    if (key === 'post') ctx.setupPost();
    if (key === 'quality') {
      // An explicit choice replaces a one-launch URL override without dropping other flags.
      const url = new URL(location.href);
      if (url.searchParams.has('q')) { url.searchParams.delete('q'); location.replace(url.href); }
      else location.reload();
      return;
    }
    if (key === 'style' || key === 'wheelMode' || key === 'engineSynth') { renderSettings(); return; }
    for (const s of b.parentElement.children) {
      s.classList.toggle('on', s === b); s.setAttribute('aria-pressed', String(s === b));
    }
  });

  // ---------- pause ----------
  function renderPause() {
    const sp = ctx.car.spec;
    $('pauseSub').textContent = `${sp.carName} ${codeName(sp.engine, sp.drive)}`;
    const valid = ctx.history().filter((h) => !h.invalid && (h.code || 'FR') === ctx.curCode()).sort((a, b) => a.time - b.time).slice(0, 5);
    $('board').innerHTML = valid.length ? valid.map((h, i) => `<li><i>${i + 1}</i><span>${fmtTime(h.time)}</span><em>${new Date(h.date).toLocaleDateString()}</em></li>`).join('') : '<li class="empty">まだ計測ラップがありません。スタートラインを越えると計測が始まります。</li>';
  }
  let resetArm = 0;
  $('btnReset').onclick = (ev) => {
    const btn = ev.currentTarget;
    if (Date.now() - resetArm > 3000) { resetArm = Date.now(); btn.textContent = 'もう一度押すと消去'; setTimeout(() => { btn.textContent = '記録を消去'; }, 3000); return; }
    btn.textContent = '記録を消去'; ctx.deleteRecords(); renderPause();
  };

  // ---------- menu actions ----------
  scoped(menu, 'click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-back')) return back();
    const go = b.dataset.go, act = b.dataset.act;
    if (go === 'drive') { if (ctx.isRacing()) ctx.quitRace(); return ctx.startDriving(false); }
    if (go) return show(go);
    if (act === 'resume') return close();
    if (act === 'quick') { ctx.quick(); return close(); }
    if (act === 'restart') { ctx.restart(); return close(); }
    if (act === 'rpLast') return ctx.startReplay('last');
    if (act === 'rpBest') return ctx.startReplay('best');
    if (act === 'title') { stack.length = 0; return ctx.toTitle(); }
    if (act === 'raceRestart') return ctx.startRace();
    if (act === 'raceQuit') { ctx.quitRace(); return close(); }
  });
  $('rpExit').onclick = () => ctx.stopReplay();
  $('rpCam').onclick = () => ctx.cycleReplayCam();

  // ---------- menu navigation: arrows / pad d-pad move focus, A/Enter selects, B/Esc goes back ----------
  const focusables = () => [...(screens[current] ? screens[current].querySelectorAll('button, input') : [])].filter((e) => e.offsetParent !== null);
  function move(dir) {
    const list = focusables(); if (!list.length) return;
    const cur = document.activeElement;
    let i = list.indexOf(cur);
    if (cur && cur.type === 'range' && (dir === 'left' || dir === 'right')) { cur.stepUp ? (dir === 'right' ? cur.stepUp() : cur.stepDown()) : 0; cur.dispatchEvent(new Event('input', { bubbles: true })); return; }
    if (i < 0) { list[0].focus(); return; }
    // spatial move: nearest element in the requested direction
    const r0 = cur.getBoundingClientRect(), c0 = [r0.left + r0.width / 2, r0.top + r0.height / 2];
    let best = null, bd = 1e9;
    for (const el of list) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect(), c = [r.left + r.width / 2, r.top + r.height / 2];
      const dx = c[0] - c0[0], dy = c[1] - c0[1];
      const ok = dir === 'down' ? dy > 4 : dir === 'up' ? dy < -4 : dir === 'right' ? dx > 4 : dx < -4;
      if (!ok) continue;
      const d = (dir === 'down' || dir === 'up') ? Math.abs(dy) + Math.abs(dx) * 2.5 : Math.abs(dx) + Math.abs(dy) * 2.5;
      if (d < bd) { bd = d; best = el; }
    }
    if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); }
  }
  scoped(window, 'keydown', (e) => {
    if (!isOpen() || e.defaultPrevented) return;
    // A held action key must not undo the just-opened pause or activate a newly focused button.
    if (e.repeat && (e.code === 'Escape' || e.code === 'Backspace' || e.code === 'Enter')) {
      e.preventDefault();
      return;
    }
    if (e.code === 'Enter' && document.activeElement?.dataset.gyro === 'connect') return;
    if (e.code === 'Enter' && document.activeElement?.tagName === 'BUTTON') { e.preventDefault(); document.activeElement.click(); return; }
    const map = { ArrowDown: 'down', ArrowUp: 'up', ArrowLeft: 'left', ArrowRight: 'right' };
    if (map[e.code]) { e.preventDefault(); move(map[e.code]); }
    if (e.code === 'Escape' || e.code === 'Backspace') { e.preventDefault(); if (current === 'pause') close(); else if (current !== 'title') back(); }
  });
  let padPrev = [];
  const readMenuStick = p => ({
    up: (p.axes[1] || 0) < -0.6, down: (p.axes[1] || 0) > 0.6,
    left: (p.axes[0] || 0) < -0.6, right: (p.axes[0] || 0) > 0.6,
  });
  function syncMenuPad() {
    padPrev = [];
    for (const p of ctx.controls.pads()) {
      if (p?.connected) padPrev[p.index] = Object.assign(p.buttons.map(b => b.pressed), { st:readMenuStick(p) });
    }
  }
  function pollPad() {
    if (!isOpen()) return;
    const pads = ctx.controls.pads();
    if (current === 'settings' && setTab === 'snd') {
      // Worklet registration can finish while Settings is open. Do not rebuild
      // the controls (or move focus) just to update the actual-mode label.
      const actual = $('engineAudioCurrent'), label = engineAudioModeLabel();
      if (actual && actual.textContent !== label) actual.textContent = label;
    }
    if(current==='settings'&&setTab==='gyro'){
      const preview=$('setBody').querySelector('[data-gyro-preview]');
      if(preview){
        const connected=Array.from(pads).filter(p=>p?.connected);
        const ready=$('setBody').querySelector('[data-gyro-ready]');
        if(ready&&gyro.status()==='ready'){
          const description=gyroReadyDescription(gyro.ownsPad(connected));
          if(ready.textContent!==description)ready.textContent=description;
        }
        const v=settings.wheelMode||ctx.controls.capture||gyro.status()!=='ready'?null:gyro.preview(connected,settings.nsGyroWheelRatio,ctx.car.spec);
        const wheel=preview.querySelector('[data-gyro-wheel]'), meter=preview.querySelector('[data-gyro-meter]');
        const steer=typeof v==='object'&&v!==null?v.steer:v;
        const pct=steer===null?0:Math.round(Math.abs(steer)*100);
        const label=v===null?'入力待ち':typeof v==='object'
          ? (Math.abs(v.wheelDegrees)<.5?'中央':v.wheelDegrees<0?'右':'左')+'｜コントローラー '+Math.round(Math.abs(v.roll))+'° → ハンドル '+Math.round(Math.abs(v.wheelDegrees))+'°｜前輪 '+pct+'%'
          : pct===0?'中央 0%':(steer<0?'右 ':'左 ')+pct+'%';
        const wheelDegrees=v===null?0:typeof v==='object'?v.wheelDegrees:v*135;
        const rotation='rotate('+ (-wheelDegrees).toFixed(1) +'deg)';
        if(wheel.style.transform!==rotation)wheel.style.transform=rotation;
        if(meter.textContent!==label)meter.textContent=label;
        preview.dataset.live=v===null?'off':'on';
      }
    }
    if (ctx.controls.capture) { for (const p of pads) if (p) padPrev[p.index] = Object.assign(p.buttons.map((b) => b.pressed), { st: {} }); return; }
    for (const p of pads) {
      if (!p) continue;
      const btn = (i) => p.buttons[i] && p.buttons[i].pressed, prev = padPrev[p.index] || [];
      const edge = (i) => btn(i) && !prev[i];
      const st = readMenuStick(p);
      const pst = prev.st || {};
      if (edge(12) || (st.up && !pst.up)) move('up');
      if (edge(13) || (st.down && !pst.down)) move('down');
      if (edge(14) || (st.left && !pst.left)) move('left');
      if (edge(15) || (st.right && !pst.right)) move('right');
      if (edge(0) && document.activeElement && document.activeElement.click) document.activeElement.click();
      if (edge(1) || edge(9)) { if (current === 'pause') close(); else if (current !== 'title') back(); }
      padPrev[p.index] = Object.assign(p.buttons.map((b) => b.pressed), { st });
    }
  }

  // ---------- touch controls ----------
  function bindTouch() {
    if (!ctx.isTouch) return;
    // Capability is not ownership: hybrid devices can also use keys and pads.
    const T = ctx.controls.touch;
    ctx.controls.device = 'touch'; // make tilt settings available before the first gesture
    const zone = $('tSteer'), track = $('tTrack'), knob = $('tKnob');
    let sid = null, x0 = 0;
    const update = () => {
      T.active = sid !== null || T.throttle > 0 || T.brake > 0;
      if (T.active) ctx.controls.device = 'touch';
    };
    const setK = (dx) => {
      const h = Math.max(1, track.getBoundingClientRect().width / 2 - 34);
      const c = Math.max(-h, Math.min(h, dx));
      knob.style.transform = `translateX(${c}px)`; T.steer = -c / h;
    };
    const center = () => { sid = null; T.steer = 0; knob.style.transform = ''; knob.classList.remove('drag'); update(); };
    scoped(zone, 'touchstart', (e) => {
      e.preventDefault();
      // An extra finger must not take over or recenter the active steering drag.
      if (sid !== null || !e.changedTouches.length) return;
      const t = e.changedTouches[0];
      sid = t.identifier; x0 = t.clientX; knob.classList.add('drag'); setK(0); update();
    }, { passive: false });
    scoped(zone, 'touchmove', (e) => { for (const t of e.changedTouches) if (t.identifier === sid) setK(t.clientX - x0); e.preventDefault(); }, { passive: false });
    const end = (e) => { for (const t of e.changedTouches) if (t.identifier === sid) center(); };
    scoped(zone, 'touchend', end); scoped(zone, 'touchcancel', end);
    // Track each pedal's own fingers: their hit margins overlap, but a release
    // is only delivered to the element where that finger started.
    const pedal = (el, key) => {
      const fingers = new Map();
      const apply = () => {
        T[key] = Math.max(0, ...fingers.values());
        el.style.setProperty('--v', T[key]);
        update();
      };
      const set = (e) => {
        const r = el.getBoundingClientRect();
        for (const t of e.changedTouches) {
          if (e.type === 'touchend' || e.type === 'touchcancel') { fingers.delete(t.identifier); continue; }
          if (e.type !== 'touchstart' && !fingers.has(t.identifier)) continue;
          const inside = r.height > 0 && t.clientX >= r.left - 24 && t.clientX <= r.right + 24 && t.clientY >= r.top - 40 && t.clientY <= r.bottom + 24;
          fingers.set(t.identifier, inside ? Math.min(1, Math.max(0.3, 1.1 - (t.clientY - r.top) / r.height)) : 0);
        }
        apply();
        if (e.cancelable) e.preventDefault();
      };
      for (const ev of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) scoped(el, ev, set, { passive: false });
      return () => { fingers.clear(); apply(); };
    };
    const liftThrottle = pedal($('tThr'), 'throttle'), liftBrake = pedal($('tBrk'), 'brake');
    releaseTouch = () => { center(); liftThrottle(); liftBrake(); };
    scoped(window, 'blur', releaseTouch);
    scoped(document, 'visibilitychange', () => { if (document.hidden) releaseTouch(); });
    ctx.signal?.addEventListener('abort', releaseTouch, { once: true });
    const tap = (id, act) => scoped($(id), 'touchstart', (e) => { ctx.controls.device = 'touch'; ctx.controls.actions.push(act); e.preventDefault(); }, { passive: false });
    tap('tUp', 'shiftUp'); tap('tDown', 'shiftDown'); tap('hbCam', 'camera'); tap('hbRetry', 'quick');
    scoped($('hbPause'), 'touchstart', (e) => { e.preventDefault(); ctx.controls.device = 'touch'; show('pause'); }, { passive: false });
  }
  bindTouch();
  $('hbPause').onclick = () => show('pause');

  return { show, close, back, isOpen, pollPad, syncMenuPad, refresh: () => { if (current === 'garage') renderGarage(); if (current === 'title') renderTitle(); if (current === 'pause') renderPause(); }, current: () => current };
}

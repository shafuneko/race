// The map behind the launch screen: Japan down to a single course, drawn on one canvas, with the route to the place chosen.
const FONT = '"BIZ UDPGothic", Meiryo, sans-serif', ROUTE = '#e0006c', CAR = '#ffb400', INK = '#17222d';
const DAY = { sea: '#a7d0ea', coast: '#7fb4d6', land: ['#e6ecd4', '#dfe8cd', '#eaeed9', '#e2e9d6'], abroad: '#dcdfd8', border: '#fff', name: '#7b8671', halo: '#f4f7ea', text: INK, way: '#2f9a68', wayEdge: '#fff', road: '#fff', edge: '#c9cfb9', main: '#ffd98a', other: '#fff' };
const NIGHT = { sea: '#0c1a2b', coast: '#16304a', land: ['#22344a', '#263a52', '#1f3045', '#24374d'], abroad: '#1a2634', border: '#0f1e30', name: '#7f96ae', halo: '#16263a', text: '#eef4fa', way: '#2c8f66', wayEdge: '#0f1e30', road: '#3e5470', edge: '#16263a', main: '#b98a3c', other: '#6f86a0' };
// Web Mercator, the whole world being 1 x 1.
const mx = (lon) => (lon + 180) / 360, my = (lat) => { const s = Math.sin(lat * Math.PI / 180); return .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
const EARTH = 40075016.7, HOME = [mx(129.6), my(41.2), mx(142.2), my(31.2)];
const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches;

// places: { id, jp, real, sprint, town }.  frame(): the part of the window that panels leave free, as insets.
export function createMap(canvas, { places, frame, onPick, onMove }) {
  const g = canvas.getContext('2d'), cam = { x: 0, y: 0, z: 5 }, pictures = {}, spots = new Map();
  let W = 0, H = 0, S = 1, dpr = 1, dirty = true, fly = null, land = null, atlas = null, C = DAY, pins = [];
  let state = { selected: null, here: null, shown: () => true, driving: 0 };
  const X = (x) => (x - cam.x) * S + W / 2, Y = (y) => (y - cam.y) * S + H / 2;

  function prepare(japan, data) {
    const unpack = (l) => { const o = new Float64Array(l.length); let x = 0, y = 0; for (let i = 0; i < l.length; i += 2) { x += l[i]; y += l[i + 1]; o[i] = mx(x / 1000); o[i + 1] = my(y / 1000); } return bounded(o); };
    land = { near: japan.near.map(unpack), roads: japan.roads.map(unpack), lakes: japan.lakes.map(unpack), prefs: japan.prefs.map((p, i) => ({ name: p.n, tone: i % 4, x: mx(p.c[0]), y: my(p.c[1]), rings: p.p.map(unpack) })) };
    atlas = data;
    for (const p of places) {
      const c = p.town ? data.town : data.courses[p.id]; if (!c) continue;
      const x = mx(c.geo[1]), y = my(c.geo[0]), unit = EARTH * Math.cos(c.geo[0] * Math.PI / 180), at = (l) => { const o = new Float64Array(l.length); for (let i = 0; i < l.length; i += 2) { o[i] = x + l[i] / unit; o[i + 1] = y + l[i + 1] / unit; } return o; };
      const spot = { x, y, unit, start: c.start || 0 };
      if (p.town) { spot.roads = c.roads.map((r) => ({ ...r, p: at(r.p) })); spot.rail = c.rail.map(at); spot.box = [x - 560 / unit, y - 420 / unit, x + 560 / unit, y + 420 / unit]; }
      else { spot.line = at(c.line); spot.box = bounded(spot.line).box; }
      spots.set(p.id, spot);
    }
    for (const [id, [x, z, w, h]] of Object.entries(data.relief)) { const s = spots.get(id); if (s) pictures[id] = { x: s.x + x / s.unit, y: s.y + z / s.unit, w: w / s.unit, h: h / s.unit, image: null }; }
    dirty = true;
  }
  function bounded(line) { let a = 9, b = 9, c = -9, d = -9; for (let i = 0; i < line.length; i += 2) { a = Math.min(a, line[i]); c = Math.max(c, line[i]); b = Math.min(b, line[i + 1]); d = Math.max(d, line[i + 1]); } line.box = [a, b, c, d]; return line; }
  // Pictures of the ground are only fetched when the map comes near them.
  function picture(p, id) { if (!p.image) { p.image = new Image(); p.image.onload = () => { dirty = true; }; p.image.src = './launch/relief-' + id + '.webp'; } return p.image.complete && p.image.naturalWidth ? p.image : null; }

  // ---- camera ----
  function fit([x0, y0, x1, y1], most = 15.6) {
    const f = frame(), w = Math.max(80, W - f.left - f.right), h = Math.max(80, H - f.top - f.bottom), z = Math.min(most, Math.log2(Math.min(w / Math.max(1e-9, x1 - x0), h / Math.max(1e-9, y1 - y0)) / 256)), k = 256 * 2 ** z;
    return { x: (x0 + x1) / 2 - (f.left - f.right) / 2 / k, y: (y0 + y1) / 2 - (f.top - f.bottom) / 2 / k, z };
  }
  function go(to, ms) {
    if (still() || !ms || !W) { Object.assign(cam, to); fly = null; dirty = true; return; }
    const from = { ...cam }, far = Math.hypot(to.x - from.x, to.y - from.y) * 256 * 2 ** Math.min(from.z, to.z);
    fly = { from, to, t: performance.now(), ms, dip: Math.min(4.2, Math.max(0, Math.log2(far / 900 + 1))) };
  }
  const overview = (ms = 1300) => go(fit(HOME), ms);
  // near: right down to the course.  Otherwise the country around it.
  function visit(id, near, ms = near ? 1700 : 900) {
    const s = spots.get(id); if (!s) return overview(ms);
    if (near) return go(fit(s.box), ms);
    const f = frame(), z = 8.2, k = 256 * 2 ** z; go({ x: s.x - (f.left - f.right) / 2 / k, y: s.y - (f.top - f.bottom) / 2 / k, z }, ms);
  }
  function journey(a, b, ms = 700) {
    const p = spots.get(a), q = spots.get(b); if (!p || !q || a === b) return;
    const e = 1e-4; go(fit([Math.min(p.x, q.x) - e, Math.min(p.y, q.y) - e, Math.max(p.x, q.x) + e, Math.max(p.y, q.y) + e], 9), ms);
  }
  function zoom(d, x = W / 2, y = H / 2) {
    fly = null; const wx = cam.x + (x - W / 2) / S, wy = cam.y + (y - H / 2) / S; cam.z = Math.max(4.4, Math.min(17, cam.z + d)); const s = 256 * 2 ** cam.z;
    cam.x = wx - (x - W / 2) / s; cam.y = wy - (y - H / 2) / s; dirty = true;
  }
  function resize() { dpr = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; canvas.width = W * dpr; canvas.height = H * dpr; dirty = true; }

  // ---- drawing ----
  const trace = (p, close) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) i ? g.lineTo(X(p[i]), Y(p[i + 1])) : g.moveTo(X(p[i]), Y(p[i + 1])); if (close) g.closePath(); };
  const stroke = (color, width) => { g.strokeStyle = color; g.lineWidth = width; g.stroke(); };
  const seen = ([a, b, c, d], m = 20) => X(c) > -m && X(a) < W + m && Y(d) > -m && Y(b) < H + m;
  function text(t, x, y, size, align = 'left', color = C.text, weight = 700) { g.font = `${weight} ${size}px ${FONT}`; g.textAlign = align; g.lineWidth = 4; g.strokeStyle = C.halo; g.strokeText(t, x, y); g.fillStyle = color; g.fillText(t, x, y); }
  const fade = (from, to) => Math.min(1, Math.max(0, (cam.z - from) / (to - from)));

  function country() {
    const rings = []; for (const p of land.prefs) for (const r of p.rings) if (seen(r.box)) rings.push([r, p]);
    g.fillStyle = C.abroad; for (const r of land.near) if (seen(r.box)) { trace(r, true); g.fill(); }
    g.globalAlpha = .4; for (const [r] of rings) { trace(r, true); stroke(C.coast, 7); } g.globalAlpha = 1;
    for (const [r, p] of rings) { trace(r, true); g.fillStyle = C.land[p.tone]; g.fill(); stroke(C.border, 1.2); }
    g.fillStyle = C.sea; for (const r of land.lakes) if (seen(r.box)) { trace(r, true); g.fill(); }
  }
  function motorways() {
    const a = 1 - fade(9.4, 10.4), w = Math.min(5, 1.6 + (cam.z - 5) * .7); if (!a) return; const l = land.roads.filter((r) => seen(r.box)); g.globalAlpha = a;
    for (const r of l) { trace(r); stroke(C.wayEdge, w + 2); } for (const r of l) { trace(r); stroke(C.way, w); } g.globalAlpha = 1;
  }
  function town(s) {
    if (cam.z < 12 || !seen(s.box, 400)) return; const px = S / s.unit; g.globalAlpha = fade(12, 12.8);
    for (const r of s.roads) { trace(r.p); stroke(C.edge, r.w * px + 2.4); } for (const r of s.roads) { trace(r.p); stroke(r.main ? C.main : C.road, Math.max(1, r.w * px)); }
    for (const r of s.rail) { trace(r); stroke('#4a5560', 4); g.setLineDash([9, 9]); g.lineCap = 'butt'; stroke('#fff', 2); g.setLineDash([]); g.lineCap = 'round'; }
    text('谷保駅', X(s.x), Y(s.y) - 16, 16, 'center'); g.globalAlpha = 1;
  }
  function course(p, s) {
    const big = Math.min(1, (cam.z - 8.5) / 3), n = s.line.length / 2; if (big <= 0) return;
    trace(s.line, !p.sprint); stroke('#fff', 14 * big); stroke(ROUTE, 8 * big); if (cam.z < 12) return;
    g.strokeStyle = '#fff'; g.lineWidth = 1.8;
    for (let i = 0, e = Math.max(6, Math.round(n / 22)); i < n - (p.sprint ? 2 : 0); i += e) {
      const j = (i + 1) % n, a = Math.atan2(s.line[2 * j + 1] - s.line[2 * i + 1], s.line[2 * j] - s.line[2 * i]); g.save(); g.translate(X(s.line[2 * i]), Y(s.line[2 * i + 1])); g.rotate(a); g.beginPath(); g.moveTo(-2.5, -2.8); g.lineTo(1, 0); g.lineTo(-2.5, 2.8); g.stroke(); g.restore();
    }
    const end = (i, t) => { const x = X(s.line[2 * i]), y = Y(s.line[2 * i + 1]); g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = '#fff'; g.fill(); stroke(INK, 3); text(t, x + 8, y - 17, 15); };
    end(p.sprint ? 0 : s.start % n, 'スタート'); if (p.sprint) end(n - 1, 'ゴール');
  }
  // From where the car is now to the place chosen, as one easy bend.
  function route(a, b) { const l = [], x = (a.x + b.x) / 2 + (b.y - a.y) * .13, y = (a.y + b.y) / 2 - (b.x - a.x) * .13; for (let i = 0; i <= 25; i++) { const k = i / 25, q = 1 - k; l.push(q * q * a.x + 2 * k * q * x + k * k * b.x, q * q * a.y + 2 * k * q * y + k * k * b.y); } return l; }
  function layout() {
    pins = []; if (cam.z >= 11) return;
    for (const p of [...places].sort((a, b) => (b.id === state.selected) - (a.id === state.selected))) { const s = spots.get(p.id); if (!s) continue; const x = X(s.x), y = Y(s.y); if (!pins.some((q) => Math.hypot(q.x - x, q.y - y) < 9)) pins.push({ p, x, y }); }
    const boxes = [];
    for (const pin of pins) {
      const { p, x, y } = pin, on = p.id === state.selected, r = on ? 11 : 7, size = on ? 19 : 14.5, name = p.jp.replace('サーキット', ''), w = (g.font = `700 ${size}px ${FONT}`, g.measureText(name).width); Object.assign(pin, { on, r });
      for (const [dx, dy, align] of [[r + 7, 5, 'left'], [-r - 7, 5, 'right'], [0, -r - 8, 'center'], [0, r + 20, 'center'], [r + 5, -12, 'left'], [r + 5, 24, 'left'], [-r - 5, -12, 'right'], [-r - 5, 24, 'right']]) {
        const l = align === 'left' ? x + dx : align === 'right' ? x + dx - w : x - w / 2, b = [l - 3, y + dy - size, l + w + 3, y + dy + 5];
        if (!on && (x < W && b[2] > W - 4 || x > 0 && b[0] < 4 || boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) || pins.some((o) => o !== pin && o.x > b[0] - 7 && o.x < b[2] + 7 && o.y > b[1] - 6 && o.y < b[3] + 6))) continue;
        boxes.push(b); pin.box = b; pin.label = [name, x + dx, y + dy, size, align, on ? ROUTE : C.text]; break;
      }
    }
  }
  function flags() {
    for (const { p, x, y, on, r, label } of pins) {
      g.globalAlpha = on || state.shown(p) ? 1 : .3; g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = on ? ROUTE : p.real ? '#0c55b8' : '#7a4fb0'; g.fill(); stroke('#fff', on ? 4 : 2.5); if (label) text(...label); g.globalAlpha = 1;
    }
  }
  function draw() {
    S = 256 * 2 ** cam.z; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = C.sea; g.fillRect(0, 0, W, H); if (!land) return; g.lineJoin = g.lineCap = 'round'; country();
    const k = fade(9.6, 10.6); if (k) for (const [id, p] of Object.entries(pictures)) if (seen([p.x, p.y, p.x + p.w, p.y + p.h])) { const image = picture(p, id); if (image) { g.globalAlpha = k * (C === NIGHT ? .6 : 1); g.drawImage(image, X(p.x), Y(p.y), p.w * S, p.h * S); g.globalAlpha = 1; } }
    motorways(); layout(); const clear = (x, y, w) => !pins.some((q) => { const b = q.box || [q.x, q.y, q.x, q.y]; return Math.min(b[0], q.x - 9) < x + w && Math.max(b[2], q.x + 9) > x - w && Math.min(b[1], q.y - 9) < y + 6 && Math.max(b[3], q.y + 9) > y - 14; }); if (cam.z > 5.5 && cam.z < 10.5) for (const p of land.prefs) { const x = X(p.x), y = Y(p.y); if (x > -40 && x < W + 40 && y > 0 && y < H && clear(x, y, cam.z > 7.5 ? 26 : 20)) text(p.name, x, y, cam.z > 7.5 ? 15 : 11.5, 'center', C.name, 400); }
    const chosen = places.find((p) => p.id === state.selected), to = spots.get(state.selected), from = spots.get(state.here);
    for (const p of places) { const s = spots.get(p.id); if (!s) continue; if (p.town) town(s); else if (p !== chosen && cam.z > 9.5 && seen(s.box)) { trace(s.line, !p.sprint); stroke(C.edge, 6); stroke(C.other, 3.4); } }
    let line = null; if (to && from && to !== from && Math.hypot(to.x - from.x, to.y - from.y) > 1e-7 && cam.z < 10.5) { line = route(from, to); trace(line); stroke('#fff', 9); stroke(ROUTE, 5.5); }
    if (chosen && !chosen.town && to) course(chosen, to); flags();
    if (from && cam.z < 11) {
      let x = from.x, y = from.y, a = -Math.PI / 2; if (line && state.driving > 0) { const n = line.length / 2, i = Math.min(n - 1.001, state.driving * (n - 1)), j = Math.floor(i), f = i - j; x = line[2 * j] + (line[2 * j + 2] - line[2 * j]) * f; y = line[2 * j + 1] + (line[2 * j + 3] - line[2 * j + 1]) * f; a = Math.atan2(line[2 * j + 3] - line[2 * j + 1], line[2 * j + 2] - line[2 * j]); }
      g.save(); g.translate(X(x), Y(y)); g.rotate(a + Math.PI / 2); g.beginPath(); g.moveTo(0, -15); g.lineTo(11, 12); g.lineTo(0, 6); g.lineTo(-11, 12); g.closePath(); g.fillStyle = CAR; g.fill(); stroke(INK, 2.5); g.restore();
    }
    const per = EARTH * Math.cos(2 * Math.atan(Math.exp(Math.PI * (1 - 2 * cam.y))) - Math.PI / 2) / S, e = 10 ** Math.floor(Math.log10(90 * per)), m = [5, 2, 1].find((q) => q * e <= 90 * per) * e; onMove?.({ width: m / per, label: m >= 1000 ? m / 1000 + 'km' : m + 'm' });
  }
  // Nothing is drawn while a session has the screen.
  let running = false;
  function loop(now) {
    if (!running) return; requestAnimationFrame(loop);
    if (fly) {
      const k = Math.min(1, (now - fly.t) / fly.ms), e = k < .5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2, a = fly.from, b = fly.to, d = b.z - a.z, w = d > .4 ? 1 - (1 - e) * 2 ** (-d * e * .55) : e;
      cam.z = a.z + d * e - Math.sin(Math.PI * e) * fly.dip * .55; cam.x = a.x + (b.x - a.x) * w; cam.y = a.y + (b.y - a.y) * w; dirty = true; if (k === 1) fly = null;
    }
    if (dirty) { dirty = false; draw(); }
  }
  function run(on) { if (on === running) return; running = on; if (on) { resize(); requestAnimationFrame(loop); } else { canvas.width = canvas.height = 1; fly = null; } }

  // ---- hands ----
  const held = new Map(); let moved = 0, spread = 0;
  canvas.addEventListener('pointerdown', (e) => { held.set(e.pointerId, [e.clientX, e.clientY]); if (held.size === 1) moved = 0; spread = 0; fly = null; try { canvas.setPointerCapture(e.pointerId); } catch { /* a pointer that has already gone */ } });
  canvas.addEventListener('pointermove', (e) => {
    const p = held.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; held.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.hypot(dx, dy);
    if (held.size === 2) { const [a, b] = [...held.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (spread) zoom(Math.log2(d / spread), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); spread = d; moved += 9; }
    cam.x -= dx / S / held.size; cam.y -= dy / S / held.size; dirty = true;
  });
  const lift = (e) => { if (!held.delete(e.pointerId)) return; spread = 0; if (e.type !== 'pointerup' || held.size || moved > 6) return;
    let best = null, near = 22; for (const p of pins) { const b = p.box, d = b && e.clientX > b[0] && e.clientX < b[2] && e.clientY > b[1] && e.clientY < b[3] ? 0 : Math.hypot(p.x - e.clientX, p.y - e.clientY); if (d < near) { near = d; best = p; } } if (best) onPick(best.p.id); };
  canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(-e.deltaY * .0022, e.clientX, e.clientY); }, { passive: false });
  return {
    prepare, overview, visit, journey, zoom, run, resize, redraw() { dirty = true; }, get ready() { return !!land; }, get credit() { return atlas?.credit || ''; },
    set(next) { state = { ...state, ...next }; dirty = true; }, night(on) { C = on ? NIGHT : DAY; dirty = true; }, get camera() { return { ...cam }; },
  };
}

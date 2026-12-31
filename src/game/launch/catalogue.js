// The page where the car is chosen, laid out as a spread of a car catalogue: the picture on the left, figures and the engine's curve on the right.
export const VIEWS = [['front', '前'], ['side', '横'], ['rear', '後ろ'], ['nose', '寄り']];
// The colour of each car's thumb tab and power curve, its name in large type, and its line on the picture.
const PAGE = {
  KAZE_GT: { color: '#2c3f9e', title: 'KAZE GT', line: '組み方から、\n自由だ。' },
  MCL_720S: { color: '#a3172a', title: '720S', line: '720馬力を、\n後輪だけで。' },
  NIS_S15: { color: '#5f6e79', title: 'S15', line: '曲げたいだけ、\n曲がる。' },
  TOY_86: { color: '#cf2f26', title: '86 GT', line: '速さより、\n手ごたえ。' },
};
const page = (car) => PAGE[car.id] || { color: '#4a5560', title: car.short, line: '' };
const html = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n0 = (n) => Math.round(n).toLocaleString('ja-JP');
export const photo = (car, view) => './launch/car-' + car + '_' + view + '.webp';

// Power (left scale) and torque (right scale) against engine speed.
function curve(c) {
  const w = 520, h = 230, x0 = 34, x1 = w - 40, y0 = h - 20, y1 = 8, top = Math.ceil(c.redline / 1000) * 1000, pTop = Math.ceil(c.ps * 1.08 / 100) * 100, tTop = Math.ceil(c.nm * 1.5 / 100) * 100;
  const X = (r) => x0 + r / top * (x1 - x0), P = (p) => y0 - p / pTop * (y0 - y1), T = (t) => y0 - t / tTop * (y0 - y1), k = c.curve;
  const at = (r) => { const i = k.findIndex((p) => p[0] >= r); if (i <= 0) return k[i < 0 ? k.length - 1 : 0][1]; const a = k[i - 1], b = k[i]; return a[1] + (b[1] - a[1]) * (r - a[0]) / (b[0] - a[0]); };
  const s = []; for (let r = 1000; r <= c.redline; r += 100) { const t = at(r); s.push([r, t, t * r * Math.PI / 30 / 735.5]); }
  const draw = (i, f) => s.map((p, j) => (j ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + f(p[i]).toFixed(1)).join(''), peak = s.reduce((a, b) => b[2] > a[2] ? b : a), last = s[s.length - 1];
  let grid = ''; for (let r = 0; r <= top; r += 1000) grid += `<path class="gr" d="M${X(r)} ${y1}V${y0}"/>` + (r % 2000 ? '' : `<text x="${X(r)}" y="${h - 4}" text-anchor="middle">${r}</text>`);
  for (let i = 0; i < 5; i++) { const y = y0 - (y0 - y1) * i / 4; grid += `<path class="gr" d="M${x0} ${y}H${x1}"/><text x="${x0 - 6}" y="${y + (i ? 4 : 1)}" text-anchor="end">${i ? pTop * i / 4 : 'PS'}</text><text x="${x1 + 6}" y="${y + (i ? 4 : 1)}">${i ? tTop * i / 4 : 'N・m'}</text>`; }
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="出力とトルクの曲線">${grid}<path class="tq" d="${draw(1, T)}"/><path class="pw" d="${draw(2, P)}"/><text class="l p" x="${X(peak[0])}" y="${Math.max(18, P(peak[2]) - 10)}" text-anchor="end">出力 最高${c.ps}PS</text><text class="l" x="${x1}" y="${T(last[1]) + 26}" text-anchor="end">トルク 最大${c.nm}N・m</text></svg>`;
}

export function createCatalogue(root, { cars, figures }) {
  let shown = null, view = 'front';
  root.innerHTML = '<div class="book"></div><nav class="ears" aria-label="車種">' + cars.map((c) => `<button type="button" data-launch="car:${c.id}" style="--k:${page(c).color}">${html(page(c).title)}</button>`).join('') + '<button type="button" class="out" data-launch="step:2">戻る</button></nav>';
  const book = root.firstChild;
  function spread(car, dir) {
    const c = figures.find((f) => f.id === car.id), p = page(car), el = document.createElement('section'), place = { F: 'フロントエンジン', M: 'ミッドシップ', R: 'リアエンジン' }[c?.at], drive = { RWD: '後輪駆動', FWD: '前輪駆動', AWD: '4輪駆動' }[c?.drive];
    el.className = 'spread' + (dir ? dir < 0 ? ' in back' : ' in' : ''); el.style.setProperty('--c', p.color);
    const rows = !c ? [] : [['全長×全幅', `${n0(c.size[0] * 1000)}×${n0(c.size[1] * 1000)}mm`], ['ホイールベース', n0(c.wheelbase * 1000) + 'mm'], ['車両重量', `${n0(c.mass)}kg（前${Math.round(c.front * 100)}：後${Math.round(100 - c.front * 100)}）`], ['エンジン', c.engine], ['最高出力', `${c.ps}PS / ${n0(c.psAt)}rpm`], ['最大トルク', `${c.nm}N・m / ${n0(c.nmAt)}rpm`], ['駆動', car.custom ? drive + '（エンジンと駆動方式は変更できます）' : place + '・' + drive], ['変速比', c.gears.map((x) => x.toFixed(2)).join('　')]];
    el.innerHTML = `<div class="ph"><img alt="${html(car.name)}" src="${photo(car.id, view)}"><p class="line">${html(p.line)}</p><div class="views">${VIEWS.map(([v, t]) => `<button type="button" data-launch="view:${v}" aria-label="${t}から見る" aria-pressed="${v === view}" style="background-image:url(${photo(car.id, v)})"></button>`).join('')}</div></div>
      <div class="pg"><h2 tabindex="-1">${html(p.title)}${car.name === p.title ? '' : `<small>${html(car.name)}</small>`}</h2><p>${html(car.desc)}。</p>${c ? `<figure><figcaption>エンジン性能曲線</figcaption>${curve(c)}</figure>` : ''}<table>${rows.map(([a, b]) => `<tr><th scope="row">${a}</th><td>${html(b)}</td></tr>`).join('')}</table><div class="take"><button type="button" data-launch="take:${car.id}">この車にする</button><span>左右でほかの車</span></div></div>`;
    const old = [...book.children]; book.append(el); setTimeout(() => old.forEach((o) => o.remove()), dir ? 640 : 0);
  }
  return {
    // Turns to a car.  Without `turn` the page is simply there.
    open(id, turn = false) {
      const i = cars.findIndex((c) => c.id === id), was = cars.findIndex((c) => c.id === shown); if (i === was && turn) return; if (turn) view = 'front'; shown = id;
      spread(cars[i], turn && was >= 0 ? (i - was + cars.length) % cars.length === cars.length - 1 || i < was && !(was === cars.length - 1 && !i) ? -1 : 1 : 0);
      for (const b of root.querySelectorAll('.ears [data-launch^="car:"]')) b.setAttribute('aria-current', String(b.dataset.launch === 'car:' + id));
    },
    look(v) { view = v; const el = book.lastChild; if (!el) return; el.querySelector('img').src = photo(shown, v); for (const b of el.querySelectorAll('.views button')) b.setAttribute('aria-pressed', String(b.dataset.launch === 'view:' + v)); },
    get car() { return shown; }, get view() { return view; }, next(d) { return cars[(cars.findIndex((c) => c.id === shown) + d + cars.length) % cars.length].id; },
  };
}

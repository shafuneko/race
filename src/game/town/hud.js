// What is written on the glass: the limit sign, the next sign to look out for, notes, optional rewind, and the menu.
import { keyLabel, padLabel } from '../input.js';
import { ARROW, CSS, SIGN } from './style.js';
import { Touch } from './touch.js';

const el = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; parent?.appendChild(e); return e; };
const kbd = (list) => list.map((k) => `<kbd>${k}</kbd>`).join(''), MOODS = [['calm', '平穏'], ['normal', 'ふつう'], ['chaos', 'カオス']], QUALITY = [['high', '高'], ['mid', '中'], ['low', '低']], YES = [[true, 'あり'], [false, 'なし']];

const FINGERS = [['左下の帯', '左右にスライドして操舵'], ['アクセル・ブレーキ', '上のほうを押すほど強く踏む'], ['－・＋', 'シフトダウン・アップ（MT）'], ['左・右・後ろ', '押しているあいだ見る'], ['巻き戻し', '10秒前に戻る'], ['カメラ', '視点を変える']];

export class Hud {
  // `on(action, value)` is told what is chosen in the menu; `prefs` holds the settings shown there.
  constructor({ world, navi, hands, prefs, touch, level, volume, on, signal }) {
    this.w = world; this.hands = hands; this.prefs = prefs; this.on = on; this.open = false; this.notes = new Map(); this.told = {}; this.device = ''; this.left = 0; this.keyT = 0;
    const style = el('style', '', document.head, CSS), root = this.root = el('div', '', document.body); root.id = 'town'; root.classList.toggle('touch', !!touch); document.body.classList.add('town'); this.dispose = () => { style.remove(); root.remove(); document.body.classList.remove('town'); };
    this.map = el('div', 'tw-map', root); this.map.appendChild(navi.canvas);
    const side = this.side = el('div', 'tw-side', root), now = el('div', 'tw-now', side); this.next = el('div', 'tw-next', now, '<i></i><b></b>'); const dial = el('div', 'tw-dial', now); this.lampL = el('div', 'tw-lamp', dial, ARROW(-1)); this.speed = el('div', 'tw-speed', dial, '<b>0</b><span>km/h</span>'); this.lampR = el('div', 'tw-lamp', dial, ARROW(1)); this.gear = el('div', 'tw-gear', dial, '<i>R</i><i>N</i><i>D</i>'); this.limit = el('div', 'tw-limit', now);
    this.pursuit = el('div', 'tw-pursuit', side);
    this.offerBox = el('button', 'tw-offer', side); this.offerBox.type = 'button'; this.offerBox.tabIndex = -1; this.offerBox.onclick = () => this.on('rewind'); this.list = el('div', 'tw-notes', side); this.list.setAttribute('aria-live', 'polite');
    this.keys = el('div', 'tw-keys', root); this.red = el('div', 'tw-red', root); this.black = el('div', 'tw-dark', root); this.againBox = el('div', 'tw-again', root);
    this.touch = touch ? new Touch(root, hands, { menu: () => this.on('pause'), act: (a) => this.on(a), signal }) : null; this.menu = this.#menu(level, volume); addEventListener('keydown', (e) => this.#key(e), { signal, capture: true });
  }

  // ---- while driving ----
  step(dt, { mode, blocked }) {
    const { w } = this, c = w.car, D = w.driver, at = w.at, set = (k, v, f) => { if (this.told[k] !== v) { this.told[k] = v; f(v); } }, v = Math.round(Math.abs(c.vLocal.z) * 3.6), limit = at ? Math.round(at.way.limit * 3.6) : null; set('mode', mode, () => { for (const m of ['seat', 'chase', 'hood']) this.root.classList.toggle(m, m === mode); });
    set('limit', limit ?? this.told.limit ?? 30, (n) => { this.limit.innerHTML = SIGN.limit(n); }); set('v', v, () => { this.speed.firstChild.textContent = v; }); const over = limit && v > limit + 3 ? v > limit + 15 ? 2 : 1 : 0; set('over', over, () => { this.speed.classList.toggle('over', over === 1); this.speed.classList.toggle('far', over === 2); this.limit.classList.toggle('over', over > 0); });
    set('lever', c.gear > 0 ? (c.auto ? 'D' : 'M') + c.gear : c.lever, (l) => {
      this.gear.lastChild.textContent = l.length > 1 ? l : c.auto ? 'D' : 'M';
      for (const i of this.gear.children) i.classList.toggle('on', i.textContent === l);
    }); set('l', !!D.left, (x) => this.lampL.classList.toggle('on', x)); set('r', !!D.right, (x) => this.lampR.classList.toggle('on', x));
    const a = w.coach.ahead, near = a && a.d < (a.kind === 'zebra' ? 45 : 60) ? a : null; set('next', near?.kind || '', (k) => { this.next.classList.toggle('on', !!k); if (k) this.next.firstChild.innerHTML = SIGN[k]; }); if (near) set('dist', Math.max(0, Math.round(near.d)), (d) => { this.next.lastChild.innerHTML = `${d}<small>m</small>`; });
    const chase = w.dispatch.state;
    const status = !chase.level ? '' : chase.stopped ? '停車確認　' + Math.ceil(3 - chase.stopped) + '秒' :
      chase.lost > 3 ? '捜索中　' + Math.ceil(12 - chase.lost) + '秒' : '追跡中';
    set('pursuit', status ? '●'.repeat(chase.level) + '　' + status : '', text => {
      this.pursuit.textContent = text;
    });
    // Notes fade by themselves.
    for (const [k, n] of this.notes) { n.t -= dt; if (n.t < .35) n.e.classList.add('out'); if (n.t <= 0) { n.e.remove(); this.notes.delete(k); } }
    if (this.left > 0) { this.left -= dt; this.bar.style.transform = `scaleX(${Math.max(0, this.left / this.span)})`; if (this.left <= 0) this.offer(null); }
    if (this.redness > 0) { this.redness = Math.max(0, this.redness - dt * 1.3); this.red.style.opacity = this.redness * .7; }
    const device = this.hands.controls.device; if (device !== this.device) { this.device = device; this.#legend(); } if (!blocked) this.keyT += dt; const show = this.prefs.hints && !blocked && w.trip < 3 && this.keyT < 6; set('keys', show, (x) => this.keys.classList.toggle('on', x)); this.touch?.step(D);
  }
  // A short note at the side. Notes with the same key replace one another.
  toast(kind, title, sub = '', key = title) {
    const old = this.notes.get(key), e = old?.e || el('div', '', this.list); e.className = 'tw-note ' + kind; e.innerHTML = '<b></b>' + (sub ? '<span></span>' : ''); e.firstChild.textContent = title; if (sub) e.lastChild.textContent = sub; this.notes.set(key, { e, t: kind === 'info' ? 5 : 5.5 });
    while (this.notes.size > 3) { const [k, n] = this.notes.entries().next().value; n.e.remove(); this.notes.delete(k); }
  }
  // Something was hit, but the drive can go on: going back is offered, not forced.
  offer(title, sub = '', sec = 8) { if (!title) { this.left = 0; this.offerBox.classList.remove('on'); return; } this.offerBox.innerHTML = `<b></b><span></span><em>${this.#cue()}10秒前に戻る</em><u></u>`; this.offerBox.children[0].textContent = title; this.offerBox.children[1].textContent = sub; this.bar = this.offerBox.lastChild; this.span = this.left = sec; this.offerBox.classList.add('on'); }
  #cue() { const d = this.hands.controls.device; return d === 'touch' ? '' : d === 'gamepad' ? '<kbd>View</kbd> ' : `<kbd>${keyLabel(this.hands.controls.B.key.quick?.at(-1))}</kbd> `; }
  dark(k) { this.black.style.opacity = k; }
  again(sec, why) { const b = this.againBox; b.innerHTML = '<span></span>' + (why ? '<small></small>' : ''); b.firstChild.textContent = `${Math.max(1, Math.round(sec))}秒前`; if (why) b.lastChild.textContent = why; b.classList.remove('on'); void b.offsetWidth; b.classList.add('on'); }
  hurt(v) { this.redness = Math.max(this.redness || 0, Math.min(1, v / 9)); }

  // ---- what the keys do ----
  #controls() {
    const c = this.hands.controls, k = (a) => (c.B.key[a] || []).map(keyLabel), p = (a) => [padLabel(c.B.pad[a])];
    if (this.device === 'gamepad') return [[c.settings.wheelMode ? ['ハンドル'] : ['左スティック'], 'ハンドル'], [p('throttle'), 'アクセル'], [p('brake'), 'ブレーキ'], [['←', '→'], '左・右ウィンカー'], [['X'], 'ハザード'], [['LS'], 'ホーン（押し込み）'], [[...p('shiftDown'), ...p('shiftUp')], 'パドルシフト'], [['右スティック'], '見回す'], [p('camera'), '視点を変える'], [['View'], '10秒前に戻る'], [['Menu'], 'メニュー'], [p('handbrake'), 'サイドブレーキ']];
    return [[[...k('steerL'), ...k('steerR')], 'ハンドル'], [k('throttle'), 'アクセル'], [k('brake'), 'ブレーキ'], [['F', 'G'], '左・右ウィンカー'], [['B'], 'ハザード'], [['H'], 'ホーン'], [['J', 'L', ...k('look')], '左・右・後ろを見る'], [[...k('shiftDown').slice(0, 1), ...k('shiftUp').slice(0, 1)], 'シフトダウン・アップ（MT）'], [k('camera'), '視点を変える'], [k('quick').slice(-1), '10秒前に戻る'], [k('reset'), '近くの道に戻す'], [k('mute'), '消音'], [k('pause').slice(0, 1), 'メニュー'], [k('handbrake'), 'サイドブレーキ'], [k('clutch'), 'クラッチ']];
  }
  #legend() { if (this.device === 'touch') { this.help.innerHTML = FINGERS.map(([k, t]) => `<dt>${k}</dt><dd>${t}</dd>`).join(''); return; } const all = this.#controls(), some = this.device === 'gamepad' ? [0, 1, 2, 3, 6, 7, 8, 9, 10] : [0, 1, 2, 3, 6, 7, 8, 9, 12]; this.keys.innerHTML = some.map((i) => `<span>${kbd(all[i][0])} ${all[i][1]}</span>`).join(''); this.help.innerHTML = all.map(([k, t]) => `<dt>${kbd(k)}</dt><dd>${t}</dd>`).join(''); }

  // ---- menu ----
  #menu(level, volume) {
    const P = this.prefs, m = el('div', 'tw-menu', this.root); m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', '一時停止'); el('header', '', m, '<h2>谷保</h2><span></span>'); const left = el('div', '', m), help = el('div', 'tw-help', m, '<h3>操作</h3>'); this.help = el('dl', '', help);
    const go = el('div', 'tw-go', left); this.rows = []; for (const [a, t] of [['resume', '運転に戻る'], ['rewind', '10秒前に戻る'], ['road', '近くの道に戻す'], ['again', '駅前からやり直す'], ['home', 'ホームに戻る']]) { const b = el('button', '', go); b.type = 'button'; b.textContent = t; b.onclick = () => this.on(a); this.rows.push(b); }
    const set = (key, label, list, note = '', now = P[key]) => { let at = now; const r = el('div', 'tw-set', left, `<span>${label}${note && `<small>${note}</small>`}</span><div role="radiogroup" aria-label="${label}"></div>`); r.tabIndex = 0; const show = (v) => { at = v; [...r.lastChild.children].forEach((b, i) => { const on = list[i][0] === v; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }); }, put = (v) => { P[key] = v; show(v); this.on('set', key); }; for (const [v, t] of list) { const b = el('button', '', r.lastChild); b.type = 'button'; b.tabIndex = -1; b.setAttribute('role', 'radio'); b.textContent = t; b.onclick = () => { put(v); r.focus(); }; } r.sync = show; r.turn = (d) => { const i = list.findIndex(([v]) => v === at), j = Math.max(0, Math.min(list.length - 1, i + d)); if (j !== i) put(list[j][0]); }; show(now); this.rows.push(r); return r; };
    this.autoRow = set('auto', '変速', [[true, 'AT'], [false, 'MT']], '', this.w.car.auto);
    set('mood', '街の様子', MOODS); set('coach', '教官のひとこと', YES); if (level !== 'low') set('inset', '左ミラーの小窓', YES); { const r = el('div', 'tw-set', left, '<span>音量</span><input type="range" min="0" max="10" step="1" aria-label="音量">'), i = r.lastChild; i.value = Math.round(volume * 10); const put = () => { P.volume = i.value / 10; this.on('set', 'volume'); }; i.oninput = put; i.turn = (d) => { i.value = +i.value + d; put(); }; this.rows.push(i); }
    set('hints', '操作の案内', YES, '走り出しに表示'); set('quality', '画質', QUALITY, '次に始めたときから', level); el('p', 'tw-credit', m).textContent = [...(this.w.T.credit || []), '人物モデル：Microsoft Rocketbox（MIT License）', '店名と看板は架空のものです。'].join('　'); return m;
  }
  show(open) {
    if (this.open === open) return; this.open = open; this.menu.classList.toggle('on', open); this.root.classList.toggle('shut', open); this.side.style.opacity = open ? 0 : 1; this.hands.controls.menuOpen = open; if (!open) { document.activeElement?.blur?.(); return; } this.autoRow.sync(this.w.car.auto); this.hands.controls.keys.clear(); this.touch?.release(); this.#legend(); this.pad = null;
    const s = Math.round(this.w.time - (this.w.began ?? 30)); this.menu.firstChild.lastChild.textContent = `走った距離 ${(this.w.trip / 1000).toFixed(1)}km　時間 ${Math.floor(s / 60)}分${String(Math.max(0, s % 60)).padStart(2, '0')}秒`; this.menu.scrollTop = 0; this.rows[0].focus({ preventScroll: true });
  }
  #move(d) { const i = this.rows.indexOf(document.activeElement), n = this.rows.length; this.rows[i < 0 ? 0 : (i + d + n) % n].focus(); }
  #key(e) {
    if (!this.open || this.hands.controls.capture) return; const c = e.code, B = this.hands.controls.B.key; if (c === 'Escape' || (B.pause || []).includes(c) && c !== 'Enter') { if (!e.repeat) this.on('resume'); } else if (c === 'ArrowDown' || c === 'KeyS') this.#move(1); else if (c === 'ArrowUp' || c === 'KeyW') this.#move(-1); else if (c === 'ArrowLeft' || c === 'KeyA') document.activeElement?.turn?.(-1); else if (c === 'ArrowRight' || c === 'KeyD') document.activeElement?.turn?.(1); else if (c === 'Enter' || c === 'Space') { if (!e.repeat) document.activeElement?.tagName === 'BUTTON' && document.activeElement.click(); } else return; e.preventDefault(); e.stopImmediatePropagation();
  }
  // Pad in the menu: one step per press.
  pollPad() {
    if (!this.open) return; const now = {}; for (const p of this.hands.controls.pads()) { const b = (i) => p.buttons[i]?.pressed, x = p.axes[0] || 0, y = p.axes[1] || 0; for (const [k, on] of Object.entries({ up: b(12) || y < -.6, down: b(13) || y > .6, left: b(14) || x < -.6, right: b(15) || x > .6, ok: b(0), no: b(1) || b(9) })) now[k] ||= !!on; } const was = this.pad; this.pad = now; if (!was) return; const edge = (k) => now[k] && !was[k];
    if (edge('up')) this.#move(-1); if (edge('down')) this.#move(1); if (edge('left')) document.activeElement?.turn?.(-1); if (edge('right')) document.activeElement?.turn?.(1); if (edge('ok')) document.activeElement?.tagName === 'BUTTON' && document.activeElement.click(); else if (edge('no')) this.on('resume');
  }
}

// Impacts are live. Only a requested reset or crossing the map boundary interrupts driving.
const PEOPLE = { walker: '歩行者', cycle: '自転車', scooter: '原付', moto: 'バイク' };
const CARS = { tall: '軽ワゴン', kei: '軽自動車', compact: '乗用車', liftback: '乗用車', sedan: '乗用車', suv: 'SUV', van: 'ミニバン', cargo: 'ワンボックス', taxi: 'タクシー', truck: '軽トラック', lorry: 'トラック', bus: 'バス' };
const THINGS = { building: '建物', platform: '駅のホーム', stairs: '階段', block: 'ブロック塀', low: '低い塀', mesh: 'フェンス', hedge: '生け垣', side: '水路の柵', guard: 'ガードパイプ', rail: '線路の柵', parked: '駐車中の車', pole: '電柱', lamp: '街路灯', sign: '標識の柱', tree: '街路樹', signal: '信号機の柱', bus: 'バス停', crossing: '踏切の設備', mast: '架線の柱', gate: '門柱', mirror: 'カーブミラー', vend: '自動販売機' };
export const RULES = {
  red: () => ['赤信号で停止線を越えました', '黄色を見たら、止まれる速さなら止まります'],
  stop: () => ['一時停止ができていません', '停止線の手前で、完全に止まってから左右を確認'],
  rail: () => ['踏切の手前で止まっていません', '停止線で止まり、左右と渡った先の空きを確認'],
  shut: () => ['警報が鳴っている踏切に入りました', '鳴り始めたら停止線で待ちます'],
  speed: (e) => [`制限速度は${e.limit}km/hです`, `いま${kmh(e.v)}km/h出ています`],
  lamp: (e) => [`${e.side > 0 ? '左折' : '右折'}の合図が出ていません`, '曲がる30m手前からウィンカーを出します'],
  zebra: () => ['横断中の人の前を通りました', '横断歩道に人がいたら、手前で止まって待ちます'],
  right: () => ['道の右側を走っています', 'よけ終わったら左側に戻ります'],
  cycle: () => ['自転車との間隔が近すぎます', '1m以上あけるか、十分に速度を落として通ります'],
  oneway: () => ['一方通行を逆に走っています', '安全な場所で止まり、向きを変えます'],
};
const kmh = (v) => Math.round(Math.abs(v) * 3.6);
const name = (q) => !q ? '車' : q.stray ? '駐車中の車' : PEOPLE[q.kind] || CARS[q.kind] || '車';

export class Story {
  constructor(world, ui) { this.w = world; this.ui = ui; this.coach = true; this.onBack = null; this.reset(); }
  reset() { this.mode = 'drive'; this.t = 0; this.rate = 1; this.then = null; this.dull = {}; this.mine = -99; this.tip = 0; this.warned = false; this.news = null; }
  get hold() { return this.mode !== 'drive'; }

  step(dt) {
    const W = this.w, U = this.ui;
    for (const event of W.events) {
      U.heard?.(event);
      if (!this.hold) this.#tell(event);
    }
    W.events.length = 0;
    this.t += dt;
    if (!this.hold) {
      this.#edge();
      this.tip = W.car.up.y < .35 ? this.tip + dt : 0;
      if (this.tip >= 1.5 && this.tip - dt < 1.5) {
        U.toast('info', '車が横転しました', 'メニューの「近くの道に戻す」で復帰できます');
      }
    } else if (this.mode === 'out') {
      U.dark(Math.min(1, this.t / this.fade));
      if (this.t >= this.fade) {
        this.then?.();
        this.then = null;
        this.#go('in');
      }
    } else {
      U.dark(Math.max(0, 1 - this.t / .45));
      if (this.t > .6) this.#go('drive');
    }
  }
  #go(mode) { this.mode = mode; this.t = 0; this.rate = this.hold ? 0 : 1; }

  // To black, do something, and back again.
  cut(then, fade = .28) { if (this.mode === 'out') return; this.then = then; this.fade = fade; this.ui.offer(null); this.#go('out'); }
  back(why) { this.cut(() => { const s = this.w.rewind(10); this.ui.again(s, why); this.onBack?.(); }); }

  // ---- what to say ----
  #once(key, sec) { const t = performance.now() / 1000; if (t < (this.dull[key] || 0)) return false; this.dull[key] = t + sec; return true; }
  #tell(e) {
    if (e.type === 'dispatch') { this.ui.toast('info', e.title, e.detail, 'dispatch'); return; }
    const W = this.w, U = this.ui, car = W.car; if (e.type === 'rule') { if (this.coach && RULES[e.key]) { const [a, b] = RULES[e.key](e); U.toast('rule', a, b, e.key); } return; }
    if (e.type === 'person' || e.type === 'train') {
      this.mine = e.t;
      const title = e.type === 'train' ? '踏切で列車と衝突' : (PEOPLE[e.kind] || '歩行者') + 'と接触';
      this.#bump(e, title, '衝突速度 ' + kmh(e.v) + 'km/h', true);
      return;
    }
    if (e.type === 'hit') { this.mine = e.t; const [a, b] = this.#knock(e); this.#bump(e, a, b, e.kind === 'cycle' || e.kind === 'scooter' || e.kind === 'moto'); return; }
    if (e.type === 'post' || e.type === 'wall' && e.by === car) { const what = THINGS[e.tag] || '壁'; this.#bump(e, `${what}に${e.v > 3 ? '衝突' : '接触'}`, `時速${kmh(e.v)}km`); return; }
    this.#news(e);
  }
  #bump(e, title, sub, other) { const v = e.v; this.ui.hurt(v, e); if (v > 2.4 || other) { if (this.#once('offer', 1.2)) this.ui.offer(title, sub); } else if (v > .8 && this.#once('touch', 2.5)) this.ui.toast('bad', title, sub); }
  #knock(e) {
    const q = e.who, b = this.w.car.box({}), dx = q.px - b.x, dz = q.pz - b.z, u = dx * b.fx + dz * b.fz, same = q.fx * b.fx + q.fz * b.fz, n = name(q), v = `時速${kmh(e.v)}km`; if (e.kind === 'parked' || q.stray) return ['駐車中の車に' + (e.v > 3 ? '衝突' : '接触'), v]; if (e.own < .5 && e.v > .5) return [u < 0 ? `後ろから${n}に追突されました` : `${n}がぶつかってきました`, v];
    return [same > .7 && u > 0 ? `前の${n}に追突` : same < -.7 ? `対向の${n}と衝突` : Math.abs(same) < .7 ? `${n}と出会い頭に衝突` : `${n}と接触`, v];
  }
  // An accident among the others, if it is near enough to be noticed.
  #news(e) {
    const W = this.w, b = W.car.box({}), dx = e.x - b.x, dz = e.z - b.z, d = Math.hypot(dx, dz); if (d > 130 || e.type === 'wall' && e.v < 2) return; if (e.t - this.mine < 5 && d < 40) return;
    const last = this.news; if (last && e.t - last.t < 9 && Math.hypot(e.x - last.x, e.z - last.z) < 26) { if (last.ids.has(e.by?.id) && (!e.who || last.ids.has(e.who.id))) return; last.t = e.t; last.ids.add(e.by?.id).add(e.who?.id); last.n++; this.ui.toast('bad', '巻き込まれた車が増えています', this.#where(dx, dz, b, d), 'news'); return; }
    this.news = { t: e.t, x: e.x, z: e.z, ids: new Set([e.by?.id, e.who?.id]), n: 1 }; const what = e.type === 'fall' ? `${name(e.by)}と歩行者の事故` : e.type === 'wall' ? `${name(e.by)}の単独事故` : `${name(e.by)}と${name(e.who)}の事故`; this.ui.toast('bad', what, this.#where(dx, dz, b, d), 'news');
  }
  #where(dx, dz, b, d) { const u = dx * b.fx + dz * b.fz, l = dx * b.fz - dz * b.fx, a = Math.atan2(l, u) * 57.3, s = a > 0 ? '左' : '右', m = Math.abs(a); return `${m < 30 ? '前方' : m < 75 ? s + '前方' : m < 120 ? s + '側' : '後方'} 約${Math.max(10, Math.round(d / 10) * 10)}m`; }

  // Where the map ends the car comes back in from the other side.
  #edge() {
    const W = this.w, p = W.car.pos, v = W.car.vel, h = W.T.half, d = h - Math.max(Math.abs(p.x), Math.abs(p.z)), out = Math.abs(p.x) > Math.abs(p.z) ? v.x * Math.sign(p.x) : v.z * Math.sign(p.z); if (W.outside) { this.warned = false; this.cut(() => { W.turnBack(); this.ui.toast('info', '街の端で折り返しました', '近くの道から街に戻ります'); this.onBack?.(); }, .4); return; }
    if (d > 90) this.warned = false; else if (d < 48 && out > 2 && !this.warned) { this.warned = true; this.ui.toast('info', 'この先は地図の端です', `約${Math.max(10, Math.round(d / 10) * 10)}m先で折り返します`); }
  }
}

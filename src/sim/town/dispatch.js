// Street incidents share traffic's lane network, collision bodies and clock.
const distance = (c, p) => Math.hypot(c.px - p.x, c.pz - p.z);
const near = [];

// Reverse shortest paths to the player's current lane. Every entry is a
// legal turn; a car already committed to a junction finishes its turn.
function routes(target, lanes) {
  // An approaching unit may also intercept from across the road.
  const queue = lanes.filter(l => l.edge === target.edge && l.open);
  const next = new Map(), cost = new Map(queue.map(l => [l, l === target ? 0 : 32]));
  for (let i = 0; i < queue.length; i++) {
    const lane = queue[i];
    for (const t of lane.prev) {
      if (!t.car || !t.from.open) continue;
      const d = cost.get(lane) + lane.length + t.length;
      if (d > 600 || d >= (cost.get(t.from) ?? Infinity)) continue;
      cost.set(t.from, d);
      next.set(t.from, t);
      queue.push(t.from);
    }
  }
  return { next, cost };
}

export class Dispatch {
  constructor(world, seed, mood) {
    this.w = world;
    this.mode = mood;
    this.reset(seed);
  }
  reset(seed = this.state.seed) {
    this.state = { seed, level: 0, lost: 0, stopped: 0, cooldown: 0, next: 0, delay: 0, arrival: 0,
      incident: this.w.time + (this.mode === 'chaos' ? 12 : 34), speeding: 0 };
    this.target = this.paths = null;
    for (const c of this.w.traffic.list) {
      c.chasing = false;
      c.rushUntil = c.stallUntil = 0;
      if (c.state === 'drive') c.hazard = false;
    }
  }
  random() {
    const s = this.state;
    s.seed = (Math.imul(1664525, s.seed) + 1013904223) >>> 0;
    return s.seed / 4294967296;
  }
  message(title, detail) { this.w.note({ type: 'dispatch', title, detail }); }
  report(e) {
    const s = this.state, now = this.w.time;
    if (this.mode === 'calm' || now < s.cooldown || now < s.next) return;
    const serious = e.type === 'person' && e.own > 1.5;
    const hit = e.type === 'hit' && e.own > 1.5 && e.v > 3;
    const danger = e.type === 'rule' && (e.key === 'red' || e.key === 'shut') && e.v > 4;
    if (!hit && !serious && !danger && e.type !== 'speeding') return;
    if (!s.level) s.arrival = now + 9;
    s.next = now + 4;
    s.level = Math.min(3, s.level + (serious || hit && e.v > 10 ? 2 : 1));
    s.lost = s.stopped = 0;
    this.message('緊急配備　' + (serious || hit ? '接触事故' : danger ? '危険な進入' : '速度超過'),
      'パトカー接近時に3秒間停車すると追跡終了');
  }
  finish(stopped) {
    this.message(stopped ? '停車を確認' : '追跡を終了', '通常走行に戻りました');
    const s = this.state;
    for (const c of this.w.traffic.list) c.chasing = false;
    s.level = s.lost = s.stopped = s.speeding = 0;
    s.cooldown = this.w.time + 12;
    this.target = this.paths = null;
  }
  // Only dispatch onto an unoccupied stretch outside direct view.
  send() {
    const w = this.w, p = w.eye, traffic = w.traffic;
    const q = {};
    let best = Infinity, lane, at;
    for (const l of traffic.roads) {
      if (l.length < 22 || !this.paths.cost.has(l)) continue;
      for (let s = 9; s < l.length - 10; s += 24) {
        l.line.at(s, q);
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d < 37 || d > 190 || Math.max(Math.abs(q.x), Math.abs(q.z)) >= w.T.half) continue;
        if (l.edge === this.target.edge && (p.x-q.x)*q.tx + (p.z-q.z)*q.tz <= 0) continue;
        const score = this.paths.cost.get(l) + l.length - s + d * .65;
        if (score >= best || !traffic.hidden(q.x, q.z, 37) ||
            l.rail.some(r => s > r.s0 - 12 && s < r.s1 + 8) ||
            w.bodies.near(q.x, q.z, 15, near).some(b => Math.hypot(b.x - q.x, b.z - q.z) < 14)) continue;
        lane = l; at = s; best = score;
      }
    }
    if (!lane) return false;
    const c = traffic.add('sedan', lane, at, { patrol: true, v: 8 });
    c.react = .22; c.pull = 3.4; c.headway = .76; c.bold = c.roller = false;
    return true;
  }
  incident() {
    const w = this.w, wild = this.mode === 'chaos';
    const pool = w.traffic.list.filter(c => {
      if (c.two || c.patrol || c.state !== 'drive' || c.v < 2 || c.stallUntil || c.rushUntil) return false;
      const d = distance(c, w.eye), e = c.plan[c.pi];
      if (d < 32 || d > 145 || e.w.turn || e.d1 - c.x < 26 || e.w.edge.width < 5.6) return false;
      return !e.w.rail.length && !e.w.zebra.length && c.x - e.d0 + e.a > 10;
    });
    if (!pool.length) return w.time + 3;
    pool.sort((a,b) => distance(a,w.eye) - distance(b,w.eye));
    const c = pool[Math.floor(this.random() * Math.min(4, pool.length))];
    if (this.random() < .52) {
      c.stallUntil = w.time + 10 + this.random() * 9;
      c.hazard = true;
      this.message('車両トラブル', '近くでハザードを点けた車が減速中');
    } else {
      c.rushUntil = w.time + 21;
      this.message('急ぐ車が接近中', '近くで速度を上げている車があります');
    }
    return w.time + (wild ? 18 : 48) + this.random() * (wild ? 15 : 40);
  }
  step(dt) {
    if (this.mode === 'calm') return;
    const w = this.w, s = this.state, p = w.eye;
    const way = w.at?.way, speed = w.car.speed;
    const over = way && speed > way.limit + (this.mode === 'chaos' ? 4 : 6);
    s.speeding = over ? s.speeding + dt : 0;
    if (s.speeding >= 2.5) { this.report({ type: 'speeding' }); s.speeding = 0; }
    if (w.time >= s.incident) s.incident = this.incident();
    if (!s.level) return;
    let target = way?.turn ? way.to : way;
    if (!target?.open) {
      // At the station or in a narrow alley head for its nearest main road.
      let best = 120;
      const q = {};
      for (const lane of w.traffic.roads) {
        lane.line.locate(p.x,p.z,q);
        if (q.d < best) { target = lane; best = q.d; }
      }
    }
    if (target?.open && target !== this.target) {
      this.target = target;
      this.paths = routes(target, w.lanes.lanes);
      for (const c of w.traffic.list) if (c.chasing) w.traffic.redirect(c);
    }
    let count = 0, closest = Infinity;
    for (const c of w.traffic.list) {
      if (!c.chasing || c.dead) continue;
      if (c.state !== 'drive') { c.chasing = false; continue; }
      count++;
      const d = distance(c, p);
      if (d < 1 || d < 145 && w.S.ray(c.px, c.pz, (p.x-c.px)/d, (p.z-c.pz)/d, d) >= d - 1)
        closest = Math.min(closest, d);
    }
    if (count < s.level && w.time >= s.delay && this.paths) {
      s.delay = w.time + (this.send() ? 4 : 1);
    }
    s.stopped = closest < 23 && speed < .5 ? s.stopped + dt : 0;
    if (closest < Infinity) s.arrival = 0;
    s.lost = closest === Infinity && w.time > s.arrival ? s.lost + dt : 0;
    if (s.stopped >= 3 || s.lost >= 12) this.finish(s.stopped >= 3);
  }
}

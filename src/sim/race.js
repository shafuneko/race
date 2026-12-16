// Race: standing start from a staggered grid behind the start line, five red lights, lights out after a
// random hold, N laps. Positions from race progress (laps x length + distance past the line).
export const NAMES = ['T. KUROSAWA', 'M. ALBRECHT', 'R. DUVAL', 'S. HAYAMI', 'L. MORETTI', 'K. OKAFOR', 'J. LINDQVIST', 'A. SATO', 'E. VARGA', 'N. FUJIMORI'];

export class Race {
  // entrants: [{ car, name, player?: true, o?: opponent record }]
  constructor(world, { laps = 3, entrants, gridSlot = 'back', seed = 1 }) {
    this.laps = laps; this.t = 0; this.state = 'grid'; this.goT = 0; this.raceT = 0;
    let a = seed >>> 0 || 1; this.rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
    this.entrants = entrants.map((e) => ({ ...e, cross: 0, recordedCross: 0, prevRel: null, progress: 0, finish: null, lapStart: 0, lapTimes: [], best: null }));
    const L = world.track.length, startS = world.track.layout.startS;
    this.L = L; this.startS = startS;
    this.sprint = world.track.sprint; if (this.sprint) this.laps = 1;
    // grid order: opponents by pace (fastest at the front), player slot per setting
    const opp = this.entrants.filter((e) => !e.player).sort((x, y) => (y.o.ai.grip - x.o.ai.grip) + (this.rnd() - 0.5) * 0.02);
    const pl = this.entrants.find((e) => e.player);
    let order = opp.slice();
    const k = gridSlot === 'pole' ? 0 : gridSlot === 'mid' ? Math.floor(order.length / 2) : gridSlot === 'random' ? Math.floor(this.rnd() * (order.length + 1)) : order.length;
    order.splice(k, 0, pl);
    this.grid = order;
    const rl = world.track.racingLine();
    order.forEach((e, n) => {
      const s = startS - 9 - n * 8;
      const i = Math.floor(((s % L) + L) % L / world.track.ds) % world.track.N;
      const hw = world.track.hw[i];
      const d = (n % 2 === 0 ? 1 : -1) * Math.min(2.6, hw - 1.6) + rl[i] * 0;
      world.place(e.car, s, d, e.o ? e.o.hint : world.carHint);
      e.gridPos = n + 1;
    });
    for (const e of this.entrants) if (e.o) e.o.ai.hold = true;
    this.lights = 0; this.holdT = 5 + 0.3 + this.rnd() * 1.4;
  }
  rel(s) { let r = s - this.startS; r -= this.L * Math.floor(r / this.L); return r; }
  sOf(e, world) { return e.player ? world.s : e.o.s; }

  // before physics: hold the player on the grid (may rev against the clutch) until the lights go out
  pre() {
    if (this.state !== 'grid') return;
    for (const e of this.entrants) if (e.player) { e.car.input.brake = 1; e.car.input.clutch = 1; e.car.input.handbrake = 0; e.car.noReverse = true; if (e.car.gear < 1) e.car.gear = 1; }
  }
  update(world, dt) {
    this.t += dt;
    if (this.state === 'grid') {
      this.lights = Math.min(5, Math.floor(this.t));
      if (this.t >= this.holdT) {
        this.state = 'run'; this.lights = 0; this.goT = this.t;
        for (const e of this.entrants) { if (e.o) { e.o.ai.hold = false; e.o.ai.graceT = 4; e.o.ai.laneT = 6; } else e.car.noReverse = false; }
        world.events.push({ type: 'raceGo' });
      }
    }
    const raceT = this.state === 'grid' ? 0 : this.t - this.goT;
    const prevRaceT = this.raceT;
    this.raceT = raceT;
    let finishes;
    for (const e of this.entrants) {
      // Cars keep moving after the flag; don't reopen a classified lap.
      if (e.finish != null) continue;
      const r = this.rel(this.sOf(e, world));
      if (e.prevRel != null && this.sprint && e.cross >= 1) {
        const fr = this.rel(this.sprint.finishS);
        if (e.prevRel < 80 && r > this.L - 80) {
          // Back over the start line: the wrapped coordinate is behind the grid, not near the finish.
          e.cross = 0;
        } else if (e.prevRel < fr && r >= fr && r - e.prevRel < 80) {
          e.finish = crossingTime(prevRaceT, raceT, fr - e.prevRel, r - fr);
          e.lapTimes.push(e.finish); e.best = e.finish; e.cross = 2;
          // A completed point-to-point run stops at the finish, not one circuit beyond it.
          e.prevRel = r;
          e.progress = fr;
          (finishes ||= []).push(e);
          continue;
        }
      } else if (e.prevRel != null) {
        if (e.prevRel > this.L - 80 && r < 80) {           // crossed the line forwards
          e.cross++;
          // Re-crossing a line after reversing restores progress, not a completed lap.
          if (e.cross > e.recordedCross) {
            e.recordedCross = e.cross;
            const lineT = crossingTime(prevRaceT, raceT, this.L - e.prevRel, r);
            if (e.cross >= 2) { const lt = lineT - e.lapStart; e.lapTimes.push(lt); if (e.best == null || lt < e.best) e.best = lt; }
            e.lapStart = lineT;
            if (e.cross > this.laps && e.finish == null) {
              e.finish = lineT;
              (finishes ||= []).push(e);
            } else if (e.player && e.cross >= 2) world.events.push({ type: 'raceLap', lap: e.cross });
          }
        } else if (e.prevRel < 80 && r > this.L - 80) e.cross--; // backwards over the line
      }
      e.prevRel = r;
      e.progress = (e.cross - 1) * this.L + r;
      if (e.cross === 0) e.progress = r - this.L;
    }
    if (finishes) {
      // Several cars can cross within one physics tick. Entrant array order is not finish order.
      finishes.sort((a, b) => a.finish - b.finish);
      let pos = this.entrants.filter(e => e.finish != null).length - finishes.length;
      for (const e of finishes) world.events.push({ type: 'finish', who: e, player: !!e.player, pos: ++pos });
    }
  }
  // classification: finishers by time, then by progress
  order() {
    return this.entrants.slice().sort((a, b) => {
      if (a.finish != null || b.finish != null) {
        if (a.finish != null && b.finish != null) return a.finish - b.finish;
        return a.finish != null ? -1 : 1;
      }
      return b.progress - a.progress;
    });
  }
  lapOf(e) { return Math.max(1, Math.min(this.laps, e.cross)); }
}

// Interpolate the line crossing between the two sampled arc lengths.
function crossingTime(t0, t1, before, after) {
  const distance = before + after;
  return distance > 0 ? t0 + (t1 - t0) * (before / distance) : t1;
}

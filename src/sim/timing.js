// Lap timing: start line crossing, sectors, live delta vs best, track-limits.
export class Timing {
  constructor(track) {
    this.track = track;
    this.L = track.length;
    this.startS = track.layout.startS;
    this.sectorS = track.layout.sectors;
    this.reset();
    this.best = null; // {time, sectors, trace: Float32Array (time at each meter)}
    this.lastLap = null;
  }
  reset() {
    this.lapActive = false;
    this.lapTime = 0;
    this.lapStartT = 0;
    this.prevRel = null;
    this.sectorTimes = [];
    this.invalid = false;
    this.trace = new Float32Array(Math.ceil(this.L) + 2).fill(NaN);
    this.lapCount = 0;
    this.offTime = 0;
    this.finished = false;
  }
  rel(s) { let r = s - this.startS; r -= this.L * Math.floor(r / this.L); return r; }
  // called every sim step with car arc-length s and whether all wheels off track
  update(t, s, allOff, events) {
    const r = this.rel(s);
    if (this.prevRel !== null) {
      // crossing start line forwards: prev near end, now near start
      if (this.prevRel > this.L - 50 && r < 50) {
        if (this.lapActive) {
          const lapT = t - this.lapStartT;
          const lap = { time: lapT, sectors: [...this.sectorTimes, lapT], invalid: this.invalid, trace: this.trace, prevBest: this.best };
          this.lastLap = lap;
          events.push({ type: 'lap', lap });
          if (!lap.invalid && (!this.best || lapT < this.best.time)) { this.best = lap; events.push({ type: 'best', lap }); }
        }
        this.lapActive = true; this.lapStartT = t; this.sectorTimes = []; this.invalid = false;
        this.trace = new Float32Array(Math.ceil(this.L) + 2).fill(NaN);
        this.lapCount++;
        events.push({ type: 'start' });
      } else if (this.lapActive && this.track.sprint && this.prevRel < this.rel(this.track.sprint.finishS) && r >= this.rel(this.track.sprint.finishS) && r - this.prevRel < 50) {
        // sprint: crossing the finish ends the run (no next lap: the road ends)
        const lapT = t - this.lapStartT;
        const lap = { time: lapT, sectors: [...this.sectorTimes, lapT], invalid: this.invalid, trace: this.trace, prevBest: this.best };
        this.lastLap = lap; this.lapActive = false; this.finished = true;
        events.push({ type: 'lap', lap, sprint: true });
        if (!lap.invalid && (!this.best || lapT < this.best.time)) { this.best = lap; events.push({ type: 'best', lap }); }
      } else if (this.lapActive) {
        // sectors
        for (let k = 0; k < this.sectorS.length; k++) {
          const sr = this.rel(this.sectorS[k]);
          if (this.sectorTimes.length === k && this.prevRel < sr && r >= sr && r - this.prevRel < 50) {
            this.sectorTimes.push(t - this.lapStartT);
            events.push({ type: 'sector', k, time: t - this.lapStartT });
          }
        }
      }
    }
    if (this.lapActive) {
      this.lapTime = t - this.lapStartT;
      const m = Math.floor(r);
      if (isNaN(this.trace[m])) this.trace[m] = this.lapTime;
      if (allOff && this.strict !== false) { this.offTime += 1; if (this.offTime > 40 && !this.invalid) { this.invalid = true; events.push({ type: 'invalid' }); } }
      else this.offTime = 0;
    }
    this.prevRel = r;
    this.rel_ = r;
  }
  delta() {
    if (!this.lapActive || !this.best) return null;
    const m = Math.floor(this.rel_);
    const bt = this.best.trace[m];
    if (isNaN(bt)) return null;
    return this.lapTime - bt;
  }
}

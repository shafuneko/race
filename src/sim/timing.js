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
    this._clearAttempt();
    this.prevRel = null;
    this.trace = new Float32Array(Math.ceil(this.L) + 2).fill(NaN);
    this.lapCount = 0;
    this.finished = false;
  }
  _clearAttempt() {
    this.lapActive = false;
    this.lapTime = 0;
    this.lapStartT = 0;
    this.sectorTimes = [];
    this.invalid = false;
    this.offTime = 0;
  }
  _abort(events) {
    if (!this.lapActive) return;
    this._clearAttempt();
    events.push({ type: 'lapAbort' });
  }
  _start(t, events) {
    this._clearAttempt();
    this.lapActive = true;
    this.lapStartT = t;
    this.trace = new Float32Array(Math.ceil(this.L) + 2).fill(NaN);
    this.lapCount++;
    events.push({ type: 'start' });
  }
  _checkTrackLimits(allOff, events) {
    if (allOff && this.strict !== false) {
      this.offTime++;
      if (this.offTime > 40 && !this.invalid) {
        this.invalid = true;
        events.push({ type: 'invalid' });
      }
    } else this.offTime = 0;
  }
  _complete(t, allOff, events) {
    // A finish tick still counts toward the lap that is about to be saved.
    this._checkTrackLimits(allOff, events);
    const lapT = t - this.lapStartT;
    const lap = { time: lapT, sectors: [...this.sectorTimes, lapT], invalid: this.invalid, trace: this.trace, prevBest: this.best };
    const sprint = !!this.track.sprint;
    this.lastLap = lap;
    this.lapTime = lapT;
    this.lapActive = false;
    this.finished = sprint;
    events.push(sprint ? { type: 'lap', lap, sprint: true } : { type: 'lap', lap });
    if (!lap.invalid && (!this.best || lapT < this.best.time)) { this.best = lap; events.push({ type: 'best', lap }); }
  }
  recoverAt(s) {
    this.invalid = true;
    // The first real tick can still cross a gate; never compare it to the old position.
    this.prevRel = this.rel_ = this.rel(s);
  }
  rel(s) { let r = s - this.startS; r -= this.L * Math.floor(r / this.L); return r; }
  // called every sim step with car arc-length s and whether all wheels off track
  update(t, s, allOff, events) {
    const r = this.rel(s);
    const prev = this.prevRel;
    if (prev !== null && !this.finished) {
      const raw = r - prev;
      // Preserve travel direction at the start seam, where raw changes by one course length.
      const travel = raw - this.L * Math.round(raw / this.L);
      if (Math.abs(travel) >= 50 || (travel < 0 && raw > 0)) {
        // A projection jump or reversing over the start cannot complete an attempt.
        // Reversing elsewhere on the course does not discard a lap.
        this._abort(events);
      } else if (travel > 0) {
        const forwardStart = raw < 0;
        const end = forwardStart ? this.L : r;
        if (this.lapActive) {
          for (let k = this.sectorTimes.length; k < this.sectorS.length; k++) {
            const sr = this.rel(this.sectorS[k]);
            if (!(prev < sr && end >= sr)) break;
            this.sectorTimes.push(t - this.lapStartT);
            events.push({ type: 'sector', k, time: t - this.lapStartT });
          }
          // With backward seam crossings excluded, a circuit finish must wrap a full turn.
          // For point-to-point courses only the separate finish gate counts.
          const finish = this.track.sprint ? this.rel(this.track.sprint.finishS) : this.L;
          if (prev < finish && end >= finish) {
            if (this.sectorTimes.length === this.sectorS.length) this._complete(t, allOff, events);
            else this._abort(events);
          }
        }
        if (forwardStart && !this.finished) this._start(t, events);
      }
    }
    if (this.lapActive) {
      this.lapTime = t - this.lapStartT;
      const m = Math.floor(r);
      if (isNaN(this.trace[m])) this.trace[m] = this.lapTime;
      this._checkTrackLimits(allOff, events);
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

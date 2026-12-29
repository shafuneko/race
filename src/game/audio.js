import { firingOrderMain, firingPreset, driveFiringOrder } from './enginesound/firing-order.js';
import { connectFinalOutput } from './enginesound/final-output.js';
import { engineWorkletMain } from './enginesound/worklet.js';
import { ENGINE_SOUNDS, DEFAULT_ENGINE_SOUND } from './enginesound/presets.js';
import { EXHAUST_IRS } from './enginesound/irs.js';
import { mechWorkletMain } from './enginesound/mech.js';
import { MECH } from './enginesound/mechpresets.js';
import { connectTvPropagation, makeTvReplayClockGuard, tvPathCapGain } from './enginesound/tv-propagation.js';
import { makeRivalObservations } from './enginesound/rivals.js';
import { assignRivalVoices, rivalVoiceControl } from './enginesound/rival-voice.js';
import { engineAudioCut, makeReplayCutOutput } from './enginesound/replay-cut.js';
import { makeLiveCutOutput } from './enginesound/live-cut.js';
import { audioPeakTorque, engineAudioLoad } from './enginesound/replay-source.js';
import { cabinTransfer, connectCabinTransfer, mechanismCabinListener } from './enginesound/cabin.js';
const smooth01 = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

// The space around the car as firing-order (MIT, (c) 2026 Meenic) mixes its outside microphone: the bounce off the ground, 3.6 / 4 ms
// behind the direct sound, and a small diffuse field of four crossed delays that lose their upper notes first.
const WIND = 3.5;   // firing-order's wind against this mix
function spaceResponse(ctx) {
  const sr = ctx.sampleRate, n = Math.floor(sr * 1.2), ir = ctx.createBuffer(2, n, sr), L = ir.getChannelData(0), R = ir.getChannelData(1);
  const d = [0.0297, 0.0371, 0.0411, 0.0437].map((s) => Math.round(s * sr)), line = d.map((k) => new Float32Array(k)), lp = [0, 0, 0, 0], f = [0, 0, 0, 0], k = 1 - Math.exp(-2 * Math.PI * 2600 / sr);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let j = 0; j < 4; j++) { lp[j] += (line[j][i % d[j]] - lp[j]) * k; f[j] = lp[j] * 0.8; sum += f[j]; }
    for (let j = 0; j < 4; j++) line[j][i % d[j]] = (i === 0 ? 0.5 : 0) + f[j] - 0.5 * sum;
    L[i] = 0.16 * 1.4 * (f[0] + f[2] - f[3]); R[i] = 0.16 * 1.4 * (f[1] + f[3] - f[2]);
  }
  return ir;
}
const PAUSE_FADE = 0.05, TITLE_ENGINE_TAIL = 10 * PAUSE_FADE;

// A rendered mechanical source can be stale if the game keeps moving
// while its audio clock is frozen. Use the existing engine gain/fade, not
// a source reset. The RPM threshold is the conservative witnessed mismatch.
const THAW_RPM_DELTA = 1000;
class LiveEngineThaw {
  constructor(sr) {
    this.reset();
    this.settle = Math.max(PAUSE_FADE, PAUSE_FADE * 44100 / sr);
  }
  reset() {
    this.first = this.at = this.lastRpm = null;
    this.warm = false;
  }
  hold(t, state, currentRpm, nativeRpm, gain, beforeRpm = this.lastRpm) {
    if (state === 'running') {
      if (this.first === null) this.first = t;
      else if (t > this.first) this.warm = true;
      this.lastRpm = currentRpm;
    }
    const frozen = state === 'suspended' || state === 'interrupted';
    const delta = Math.abs(currentRpm - nativeRpm);
    if (this.warm && frozen && delta >= THAW_RPM_DELTA &&
      Math.abs(currentRpm - beforeRpm) >= THAW_RPM_DELTA && this.at !== t) {
      // This is silent media time; prevent stale gain from spilling into
      // the first resumed quantum, including an externally resumed clock.
      gain.cancelScheduledValues(t);
      gain.value = 0; // silence the intrinsic value as well as its queued events
      gain.setValueAtTime(0, t);
      this.at = t;
    }
    if (this.at === null) return false;
    const rendered = t - this.at;
    if (frozen || rendered < this.settle ||
      (rendered < 2 * this.settle && delta > THAW_RPM_DELTA / 4)) return true;
    // By now either the actual native RPM has caught up, or this bounded
    // wait already excludes pre-thaw history. Live controls retain their
    // ordinary smoothing; the unchanged short engine fade starts now.
    this.at = null;
    return false;
  }
}

// Procedural car audio (WebAudio): engine (firing-order harmonics + load-dependent distortion),
// intake, tire squeal, road/curb rumble, surface crunch, wind, impacts, gear shifts.
export class CarAudio {
  constructor(context) { this.pendingContext = context; this.ctx = null; this.volume = 0.8; this.muted = false; this.sim = null; this.simKey = ''; this.ext = 1; this.onPop = null; this.synth = 'mech'; this._driveAudio = false; this._ignite = false; }

  // physical engine sound (AudioWorklet). Falls back to the additive synth if worklets are unavailable.
  _startSim(ctx) {
    if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') return;
    // Processor registrations belong to the shared context, not one drive.
    if (!this._simModules) {
      const add = (fn) => {
        const url = URL.createObjectURL(new Blob(['(' + fn.toString() + ')();'], { type: 'application/javascript' }));
        return ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
      };
      const original = add(engineWorkletMain).then(() => {
        return add(mechWorkletMain).then(() => { this._mechOK = true; }, (e) => console.warn('mech engine worklet unavailable', e));
      }).then(() => true, (e) => { console.warn('engine worklet unavailable, using synth', e); return false; });
      this._simModules = original;
      if (typeof document !== 'undefined' && typeof WebAssembly !== 'undefined') {
        const wasm = fetch(new URL('firing-order.wasm', document.baseURI))
          .then(response => {
            if (!response.ok) throw Error('firing-order HTTP ' + response.status);
            return response.arrayBuffer();
          }).then(bytes => WebAssembly.compile(bytes));
        const source = Promise.all([wasm, add(firingOrderMain)]).then(([module]) => {
          if (ctx === this.ctx) this._foModule = module;
          return true;
        }).catch(e => { console.warn('firing-order unavailable, using backup', e); return false; });
        this._simModules = Promise.all([original, source]).then(([backup, fo]) => backup || fo);
      }
    }
    if (!this.sim) this._simWait = true;   // the engine model is loading: the simple synth must not buzz in front of the starter
    this._simModules.then(ready => {
      this._simWait = false;
      if (ready && this.ctx === ctx && this._driveAudio && !this.sim) this._buildSim(ctx);
    }).catch(e => { this._simWait = false; console.warn('engine worklet unavailable, using synth', e); });
  }
  _retireSim(ctx) {
    const node = this.sim;
    if (!node) return;
    this.receiver?.applyS15Tail(null, ctx.currentTime, true);
    this.replayCutOutput?.stop(ctx.currentTime);
    this.liveCutOutput?.stop(ctx.currentTime);
    if (this.tvPath) { this.tvPath.disconnect(); this.tvPath = null; this.tvClock = null; }
    // Disconnecting alone does not retire a zero-input Worklet.
    node.port.postMessage({ type: 'stop' });
    node.port.onmessage = null;
    node.onprocessorerror = null;
    node.disconnect();
    if (this.airNode) {
      this.airNode.port.postMessage({ type: 'stop' });
      this.airNode.disconnect();
      this.airNode = null;
      this.wGain.gain.setValueAtTime(0, ctx.currentTime);
      this.wLP.connect(this.wGain);
    }
    this.camLP.disconnect();
    this.simGain.disconnect();
    this._simRebuilds = this._wd?.rebuilds ?? this._simRebuilds ?? 0;
    this.sim = this.simGain = this.camLP = this.conv = this._wd = this.P = null;
    this.receiver = this.receiverSpec = this.engineRadiation = this.exLP = this.exG = this.dryG = this.cabin = null;
    this.simKey = ''; this._liveThaw = this._foSpec = null; this.fo = false;
  }
  _cancelTitleTail() {
    if (!this._titleTail) return;
    clearTimeout(this._titleTail.timer);
    this._titleTail = null;
  }
  // Pause and Garage are warm. Only leaving the drive for Title releases its Worklet.
  endDrive() {
    this._driveAudio = false;
    this._liveThaw?.reset();
    this._cancelTitleTail();
    const ctx = this.ctx, sim = this.sim;
    if (!ctx) return;
    const at = ctx.currentTime;
    this._muteDrive(at);
    if (!sim) return;
    const tail = this._titleTail = { until: at + TITLE_ENGINE_TAIL, timer: null };
    const finish = () => {
      if (this._titleTail !== tail || this._driveAudio || this.ctx !== ctx || this.sim !== sim) return;
      const remaining = tail.until - ctx.currentTime;
      if (ctx.state === 'running' && remaining > 0) {
        // The wall timer is only a wake; give the full fade its audio time.
        tail.timer = setTimeout(finish, Math.max(16, Math.ceil(remaining * 1000)));
        return;
      }
      this._titleTail = null;
      this._retireSim(ctx);
    };
    tail.timer = setTimeout(finish, Math.ceil(TITLE_ENGINE_TAIL * 1000));
  }
  // Engine node + its exhaust chain. Rebuilt by the watchdog after a failed source.
  _buildSim(ctx) {
    {
      this._retireSim(ctx);
      let source;
      if (this._foModule && this.synth === 'mech') {
        try {
          source = new AudioWorkletNode(ctx, 'firing-order', {
            numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
            processorOptions: { module: this._foModule },
          });
        } catch (e) { console.warn('firing-order initialization failed', e); this._foModule = null; }
      }
      const fo = this.fo = !!source;
      const mech = this.mech = fo || (this.synth !== 'classic' && !!this._mechOK);
      if (this.compressor) this.compressor.ratio.value = fo ? 1 : 4;
      const node = fo ? source : mech ? new AudioWorkletNode(ctx, 'engine-mech', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [5], processorOptions: { div: 2 } })
        : new AudioWorkletNode(ctx, 'engine-sim', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      node.onprocessorerror = () => { if (this.sim === node) this._wd.err = true; };
      node.port.onmessage = (e) => { if (this.sim === node && e.data && e.data.type === 'popped' && this.onPop) this.onPop(e.data.s); };
      this.simGain = ctx.createGain(); this.simGain.gain.value = 0;
      if (fo) {
        // Studio has already applied exhaust, microphone, space and level control.
        this.engineRadiation = ctx.createGain();
        this.camLP = ctx.createGain(); // Unity routing point for TV propagation.
        node.connect(this.engineRadiation).connect(this.camLP);
      } else {
        this._legacyReceiver(ctx, node, mech);
      }
      this.camLP.connect(this.simGain).connect(this.master);
      if (!fo) { const irKeep = this.irId || 'D'; this.irId = null; this.setIR(irKeep); }
      if (fo) {
        for (const layer of [this.spaceG, this.groundG, this.wGain, this.whGain, this.rdGain, this.sqGain, this.scrGain]) {
          layer.gain.setValueAtTime(0, ctx.currentTime);
        }
      }
      this.sim = node; this._simSynth = this.synth; this.simKey = '';
      this._stockCoastRelease = false; this._coastRelease = 0;
      this.P = (n) => node.parameters.get(n);
      if (!fo && mech && this.wGain && !this.airNode) {   // gusty stereo wind instead of the steady noise loop
        this.airNode = new AudioWorkletNode(ctx, 'air-flow', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
        this.wLP.disconnect(); this.airNode.connect(this.wGain);
      }
      this._liveThaw = mech ? new LiveEngineThaw(ctx.sampleRate) : null;
      // watchdog taps: raw engine output and the end of the exhaust chain
      const tap = (n) => { const a = ctx.createAnalyser(); a.fftSize = 1024; n.connect(a); return a; };
      this._wd = { raw: tap(node), post: tap(this.camLP), buf: new Float32Array(1024), next: 0, quiet: 0, err: false, rebuilds: this._simRebuilds ?? 0 };
    }
  }
  _legacyReceiver(ctx, node, mech) {
      // exhaust / muffler / surroundings colour: convolution with an impulse response (engine-sim style)
      this.conv = ctx.createConvolver(); this.conv.normalize = false;
      // classic: ch0 = exhaust (through the exhaust IR), ch1 = intake / turbo / valvetrain (dry)
      // mech:    ch0/ch1 exhaust, ch2 dry sources, ch3 snorkel radiation, ch4 M840T plenum pressure
      const split = ctx.createChannelSplitter(mech ? 5 : 2);
      node.connect(split);
      this.camLP = ctx.createBiquadFilter(); this.camLP.type = 'lowpass'; this.camLP.frequency.value = 18000; this.camLP.Q.value = 0.5;
      this.receiverSpec = null; this.receiverExterior = false;
      if (mech) {
        const stereo = ctx.createChannelMerger(2);
        split.connect(stereo, 0, 0); split.connect(stereo, 1, 1); stereo.connect(this.conv);
        const dry = ctx.createGain(); split.connect(dry, 2);
        const inlet = ctx.createGain(); split.connect(inlet, 3);
        const isg = ctx.createGain(); split.connect(isg, 4);
        const r = this.receiver = connectCabinTransfer(ctx, this.conv, dry, this.camLP, inlet, isg);
        this.engineRadiation = r.mode;
        this.exLP = r.exLP; this.exG = r.exG; this.dryG = r.dryG; this.cabin = r.mode;
      } else {
        // Keep the classic synth's receiver path as an unchanged reference.
        this.receiver = null;
        this.exLP = ctx.createBiquadFilter(); this.exLP.type = 'lowpass'; this.exLP.frequency.value = 16000; this.exLP.Q.value = 0.5;
        this.exG = ctx.createGain(); this.dryG = ctx.createGain();
        split.connect(this.conv, 0).connect(this.exLP).connect(this.exG); split.connect(this.dryG, 1);
        this.cabin = ctx.createBiquadFilter(); this.cabin.type = 'lowshelf'; this.cabin.frequency.value = 140; this.cabin.gain.value = 0;
        this.exG.connect(this.cabin); this.dryG.connect(this.cabin); this.cabin.connect(this.camLP);
      }
  }
  _level(an) {
    const b = this._wd.buf; an.getFloatTimeDomainData(b); let s = 0;
    for (let i = 0; i < b.length; i++) { const v = b[i]; if (!(Math.abs(v) < 1e3)) return -1; s += v * v; }
    return Math.sqrt(s / b.length);
  }
  // every 0.5 s while driving: engine output must be finite and audible, else rebuild the engine chain
  _watchdog(t) {
    const W = this._wd; if (!W || t < W.next) return; W.next = t + 0.5;
    const raw = this._level(W.raw), post = this._level(W.post);
    const bad = W.err || raw < 0 || post < 0;
    const expectedPropagationSilence = this.tvPath?.isExpectedQuiet() === true;
    W.quiet = raw < 1e-5 || (!expectedPropagationSilence && post < 1e-6) ? W.quiet + 1 : 0;
    if (bad || W.quiet >= 3) {
      if (this.fo) this._foModule = null;
      W.rebuilds++; console.warn('engine audio watchdog: rebuilding', { raw, post, err: W.err, n: W.rebuilds });
      this._buildSim(this.ctx);
    }
  }
  // Decode an authored 44.1 kHz exhaust response at the context sample rate.
  setIR(id) {
    if (this.conv && this.conv.buffer && id === this.irId) return;
    this.irId = id;
    if (!this.conv) return;
    // D holds exhaust, muffler and surroundings in one long response. The mechanism synth already solves the pipes and
    // the muffler, so D on top reverberates twice (98 % of D arrives after 20 ms): it takes only D's colour.
    const dry = this.mech && id === 'D';
    const ir = dry ? EXHAUST_IRS.D_DRY : EXHAUST_IRS[id] || EXHAUST_IRS.D;
    const ctx = this.ctx;
    // Native automatic normalization is off. Remove gain from the higher
    // tap density above the authored rate; do not boost lower-rate mixes.
    const rateGain = Math.min(1, ir.sr / ctx.sampleRate);
    // B and C can drive the existing output dynamics past full scale on
    // coherent exhaust pulses. Stage only these wet responses downstream of
    // the source and upstream of all sends; retain their decay and spectrum.
    // The dry response no longer smears the pulses either (V8_FLAT at the limiter is the loudest case).
    const wetScale = ir.scale * (dry ? 0.85 : id === 'B' ? 0.75 : id === 'C' ? 0.35 : 1);
    const bin = atob(ir.b64), n = bin.length >> 1, src = new Float32Array(n);
    for (let i = 0; i < n; i++) { let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v > 32767) v -= 65536; src[i] = v / 32767 * wetScale * 0.8 * rateGain; }
    const conv = this.conv;
    const outN = Math.ceil(n * ctx.sampleRate / ir.sr);
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const off = new OAC(1, outN, ctx.sampleRate);
    const b = off.createBuffer(1, n, ir.sr); b.copyToChannel(src, 0);
    const bs = off.createBufferSource(); bs.buffer = b; bs.connect(off.destination); bs.start();
    off.startRendering().then((buf) => { if (this.conv === conv && this.irId === id) conv.buffer = buf; }).catch((e) => console.warn('IR', e));
  }
  // The stored 'mech' key selects firing-order. Lite and Classic are explicit backups.
  setSynth(mode) {
    mode = mode === 'classic' || mode === 'lite' ? mode : 'mech';
    if (mode === this.synth) return;
    this.synth = mode;
    if (this._driveAudio && this.sim) this._buildSim(this.ctx);
  }
  setEngine(spec) {
    if (!this.sim || !spec) return;
    // buildSpec uses idleRpm. The mechanism overrun gate is 1.6 × idle;
    // don't silently use the same threshold on every engine.
    const idle = spec.idleRpm || spec.idle || 900;
    const key = (spec.sound || DEFAULT_ENGINE_SOUND) + ':' + spec.redline + ':' + (this.mech ? 'm' + idle : 'c');
    if (key === this.simKey && (!this.fo || this._foSpec === spec)) return;
    this.simKey = key;
    this._feel = null; this._thrLast = this._boxTorque = 0;
    this._liveThaw?.reset();
    this.peakT = audioPeakTorque(spec);
    if (this.fo) {
      this._foSpec = spec;
      this.sim.port.postMessage(firingPreset(spec));
      return;
    }
    if (this.mech) {   // the engine as built: gas cycle + real exhaust/intake layout (mechpresets.js)
      const mk = MECH[spec.sound] || MECH[DEFAULT_ENGINE_SOUND];
      const p = { ...mk(), redline: spec.redline, idle, levelMax: 24, peakT: this.peakT, ...(spec.engineInertia > 0 ? { J: spec.engineInertia } : {}) };
      this.inletBuild = p.comp?.inletBuild;
      this._stockCoastRelease = !!p.stockCoastFuelCut;
      this.sim.port.postMessage({ type: 'preset', p });
      return;
    }
    const p = ENGINE_SOUNDS[spec.sound] || ENGINE_SOUNDS[DEFAULT_ENGINE_SOUND];
    // overrun burble / crackle / bangs are simulated per engine (presets `ov`); the sim reports bangs for the flames
    this.sim.port.postMessage({ type: 'preset', p: { ...p, redline: spec.redline } });
  }

  dispose() {
    this._driveAudio = false;
    this._cancelTitleTail();
    const ctx = this.ctx || this.pendingContext;
    if (this.ctx) {
      this.oppsOff();
      this._retireSim(this.ctx);
    }
    this.ctx = this.pendingContext = null;
    this._simModules = this._foModule = null;
    if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
  }

  start() {
    this._driveAudio = true;
    this._cancelTitleTail();
    if (!this.sim) this._ignite = true;   // a drive begins with the starter
    if (this.ctx) {
      this.ctx.resume().catch(() => {}); // the native context can close during resume
      if (!this.sim) this._startSim(this.ctx);
      else if (this._simSynth !== this.synth) this._buildSim(this.ctx);
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = this.pendingContext || new AC();
    this.pendingContext = null;
    const master = this.master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    const comp = this.compressor = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    master.connect(comp);
    // The room and barrier returns can outlive the input mute. Gate all
    // returns after output safety without changing the ordinary gain staging.
    const outputMute = this.outputMute = ctx.createGain();
    this._outputSilent = master.gain.value === 0;
    outputMute.gain.value = this._outputSilent ? 0 : 1;
    this.outputSafety = connectFinalOutput(ctx, comp, outputMute);
    outputMute.connect(ctx.destination);
    this._startSim(ctx);
    // the ground and a small diffuse space around the car
    {
      const conv = ctx.createConvolver(); conv.normalize = false; conv.buffer = spaceResponse(ctx);
      const send = this.spaceG = ctx.createGain(); send.gain.value = 1;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 160;
      master.connect(send).connect(hp).connect(conv).connect(comp);
      // Only the exterior microphone receives the early ground reflection.
      const sr = ctx.sampleRate, ground = ctx.createBuffer(2, Math.ceil(0.005 * sr), sr);
      ground.getChannelData(0)[Math.round(0.0036 * sr)] = 0.3;
      ground.getChannelData(1)[Math.round(0.00398 * sr)] = 0.3;
      const bounce = ctx.createConvolver(); bounce.normalize = false; bounce.buffer = ground;
      this.groundG = ctx.createGain();
      master.connect(this.groundG).connect(bounce).connect(comp);
    }
    // early reflection off a barrier right beside the car (delay = there and back at the speed of sound)
    this.refDelay = ctx.createDelay(0.2); this.refDelay.delayTime.value = 0.01;
    this.refGain = ctx.createGain(); this.refGain.gain.value = 0;
    this.refPan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    const refHP = ctx.createBiquadFilter(); refHP.type = 'highpass'; refHP.frequency.value = 220;
    master.connect(this.refDelay).connect(refHP).connect(this.refGain).connect(this.refPan).connect(comp);
    // tunnel: a long, dense reverb that swells in when the roof closes over
    {
      const len = Math.floor(ctx.sampleRate * 2.2), ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) { const t = i / ctx.sampleRate; d[i] = (Math.random() * 2 - 1) * Math.exp(-t * 2.6) * (t < 0.008 ? 0 : 1); } }
      const conv = ctx.createConvolver(); conv.buffer = ir;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 120;
      this.tunGain = ctx.createGain(); this.tunGain.gain.value = 0;
      master.connect(hp).connect(conv).connect(this.tunGain).connect(comp);
    }

    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.start(); return s; };

    // --- engine ---
    // straight-six: base = half engine order (rpm/120); firing order 3 -> harmonic 6.
    // half orders (cylinder-to-cylinder variation) give the raspy straight-six character
    const real = new Float32Array(40), imag = new Float32Array(40);
    const amps = { 1: 0.06, 2: 0.14, 3: 0.32, 4: 0.12, 5: 0.08, 6: 1.0, 7: 0.1, 8: 0.12, 9: 0.38, 10: 0.08, 12: 0.5, 15: 0.16, 18: 0.26, 21: 0.08, 24: 0.1, 30: 0.05, 36: 0.04 };
    for (const k in amps) imag[k] = amps[k];
    const wave = ctx.createPeriodicWave(real, imag);
    this.eOsc = ctx.createOscillator(); this.eOsc.setPeriodicWave(wave);
    this.eOsc2 = ctx.createOscillator(); this.eOsc2.setPeriodicWave(wave); this.eOsc2.detune.value = 9;
    this.eSub = ctx.createOscillator(); this.eSub.type = 'triangle';
    const eMix = ctx.createGain(); eMix.gain.value = 0.5;
    this.eSubG = ctx.createGain(); this.eSubG.gain.value = 0.35;
    this.eOsc.connect(eMix); this.eOsc2.connect(eMix); this.eSub.connect(this.eSubG).connect(eMix);
    this.shaper = ctx.createWaveShaper(); this._setDrive(2);
    this.eLP = ctx.createBiquadFilter(); this.eLP.type = 'lowpass'; this.eLP.Q.value = 1.2;
    this.eGain = ctx.createGain(); this.eGain.gain.value = 0;
    // body: low-shelf weight + an exhaust-resonance peak that tracks rpm (set in update)
    this.eLow = ctx.createBiquadFilter(); this.eLow.type = 'lowshelf'; this.eLow.frequency.value = 150; this.eLow.gain.value = 6;
    this.eRes = ctx.createBiquadFilter(); this.eRes.type = 'peaking'; this.eRes.Q.value = 1.6; this.eRes.gain.value = 5; this.eRes.frequency.value = 400;
    eMix.connect(this.shaper).connect(this.eLP).connect(this.eLow).connect(this.eRes).connect(this.eGain).connect(master);
    // intake/exhaust noise layer
    this.iBP = ctx.createBiquadFilter(); this.iBP.type = 'bandpass'; this.iBP.Q.value = 2.5;
    this.iGain = ctx.createGain(); this.iGain.gain.value = 0;
    const iAMg = ctx.createGain(); iAMg.gain.value = 0.5;
    noise().connect(this.iBP).connect(iAMg).connect(this.iGain).connect(master);
    // AM of intake by firing frequency for pulse texture
    this.iAM = ctx.createOscillator(); this.iAM.type = 'sawtooth';
    const amG = ctx.createGain(); amG.gain.value = 0.5;
    this.iAM.connect(amG).connect(iAMg.gain);
    for (const o of [this.eOsc, this.eOsc2, this.eSub, this.iAM]) o.start();

    // straight-cut sequential gearbox whine (pitch follows the input shaft)
    this.whOsc = ctx.createOscillator(); this.whOsc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(3), new Float32Array([0, 1, 0.4])));   // tooth mesh and its second order
    this.whBP = ctx.createBiquadFilter(); this.whBP.type = 'bandpass'; this.whBP.Q.value = 2;
    this.whGain = ctx.createGain(); this.whGain.gain.value = 0;
    this.whOsc.connect(this.whBP).connect(this.whGain).connect(master); this.whOsc.start();
    // --- tires ---
    this.sqBP = ctx.createBiquadFilter(); this.sqBP.type = 'bandpass'; this.sqBP.Q.value = 9; this.sqBP.frequency.value = 900;
    this.sqBP2 = ctx.createBiquadFilter(); this.sqBP2.type = 'bandpass'; this.sqBP2.Q.value = 12; this.sqBP2.frequency.value = 1500;
    this.sqGain = ctx.createGain(); this.sqGain.gain.value = 0;
    const sqn = noise(); sqn.connect(this.sqBP).connect(this.sqGain); sqn.connect(this.sqBP2).connect(this.sqGain);
    const sqLP = ctx.createBiquadFilter(); sqLP.type = 'lowpass'; sqLP.frequency.value = 2600; const sqScrub = ctx.createGain(); sqScrub.gain.value = 0.08; sqn.connect(sqLP).connect(sqScrub).connect(this.sqGain);   // rubber scrubbing under the squeal
    this.sqGain.connect(master);
    // road rumble
    this.rdLP = ctx.createBiquadFilter(); this.rdLP.type = 'lowpass'; this.rdLP.frequency.value = 180;
    this.rdGain = ctx.createGain(); this.rdGain.gain.value = 0;
    noise().connect(this.rdLP).connect(this.rdGain).connect(master);
    // curb
    this.cbOsc = ctx.createOscillator(); this.cbOsc.type = 'square';
    this.cbLP = ctx.createBiquadFilter(); this.cbLP.type = 'lowpass'; this.cbLP.frequency.value = 300;
    this.cbGain = ctx.createGain(); this.cbGain.gain.value = 0;
    this.cbOsc.connect(this.cbLP).connect(this.cbGain).connect(master); this.cbOsc.start();
    // gravel / grass
    this.grBP = ctx.createBiquadFilter(); this.grBP.type = 'bandpass'; this.grBP.frequency.value = 2200; this.grBP.Q.value = 0.7;
    this.grGain = ctx.createGain(); this.grGain.gain.value = 0;
    noise().connect(this.grBP).connect(this.grGain).connect(master);
    // wind
    this.wLP = ctx.createBiquadFilter(); this.wLP.type = 'lowpass'; this.wLP.frequency.value = 700;
    this.wGain = ctx.createGain(); this.wGain.gain.value = 0;
    noise().connect(this.wLP).connect(this.wGain).connect(master);
    // air pushed against a close wall: the 'whoosh' of barriers and posts flashing past
    this.whoBP = ctx.createBiquadFilter(); this.whoBP.type = 'bandpass'; this.whoBP.frequency.value = 1200; this.whoBP.Q.value = 0.7;
    this.whoGain = ctx.createGain(); this.whoGain.gain.value = 0;
    this.whoPan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    noise().connect(this.whoBP).connect(this.whoGain).connect(this.whoPan).connect(master);
    // body scraping a barrier: bright metallic grind with a rough tremolo
    this.scBP = ctx.createBiquadFilter(); this.scBP.type = 'bandpass'; this.scBP.frequency.value = 3200; this.scBP.Q.value = 1.6;
    this.scPk = ctx.createBiquadFilter(); this.scPk.type = 'peaking'; this.scPk.frequency.value = 5400; this.scPk.Q.value = 3; this.scPk.gain.value = 9;
    this.scGain = ctx.createGain(); this.scGain.gain.value = 0;
    const scAM = ctx.createGain(); scAM.gain.value = 0.6; const scLfo = ctx.createOscillator(); scLfo.type = 'square'; scLfo.frequency.value = 23; const scLfoG = ctx.createGain(); scLfoG.gain.value = 0.4; scLfo.connect(scLfoG).connect(scAM.gain); scLfo.start();
    noise().connect(this.scBP).connect(this.scPk).connect(scAM).connect(this.scGain).connect(master);
    // tyre scrub: a low, tonal hum that builds as a tyre nears its limit (before the squeal)
    this.scrBP = ctx.createBiquadFilter(); this.scrBP.type = 'bandpass'; this.scrBP.frequency.value = 420; this.scrBP.Q.value = 4;
    this.scrGain = ctx.createGain(); this.scrGain.gain.value = 0;
    noise().connect(this.scrBP).connect(this.scrGain).connect(master);
    this._noise = noise;
  }

  _setDrive(k) {
    const n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * k) / Math.tanh(k); }
    this.shaper.curve = c; this._drive = k;
  }

  setVolume(v) {
    this.volume = v;
    const level = this.muted ? 0 : v;
    if (this.master) this.master.gain.value = level;
    const silent = level === 0;
    if (!this.ctx || !this.outputMute || silent === this._outputSilent) return;
    this._outputSilent = silent;
    const gain = this.outputMute.gain, t = this.ctx.currentTime, from = gain.value;
    gain.cancelScheduledValues(t);
    gain.setValueAtTime(from, t);
    // A short de-click; no active reverb can bleed through afterwards.
    gain.linearRampToValueAtTime(silent ? 0 : 1, t + 0.008);
  }
  toggleMute() { this.muted = !this.muted; this.setVolume(this.volume); }

  // opponents: a few light voices (two detuned saw/square oscillators at the firing frequency through a
  // throttle-opened low-pass), assigned to the nearest cars, with distance, stereo position and Doppler
  opps(list, cam, right, wallTime, cameraKey, listenerEpoch, transport) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx, t = ctx.currentTime, NV = 3;
    this.rivalObservations ||= makeRivalObservations();
    if (!this.oppV) {
      this.oppV = [];
      for (let k = 0; k < NV; k++) {
        const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
        const o2 = ctx.createOscillator(); o2.type = 'square';
        const g2 = ctx.createGain(); g2.gain.value = 0.35;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2.2;
        const g = ctx.createGain(); g.gain.value = 0;
        const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        o1.connect(lp); o2.connect(g2).connect(lp); lp.connect(g);
        if (pan) g.connect(pan).connect(this.master); else g.connect(this.master);
        o1.start(); o2.start();
        const slot={o1,o2,lp,g,pan,id:null};
        slot.control=rivalVoiceControl(slot);
        this.oppV.push(slot);
      }
    }
    const near=this.rivalObservations.sample(list,cam,wallTime,cameraKey,listenerEpoch,transport);
    assignRivalVoices(this.oppV,near,t);
    for (const {car:c,d:range,doppler} of near) {
      const V=this.oppV.find(v=>v.id===c.id);
      const dx = c.pos.x - cam.x, dz = c.pos.z - cam.z, d = Math.max(1, range);
      const rpm = Math.max(800, Math.min(11000, c.rpm || 1000)), cyl = c.cyl || 6;
      const emitted = rpm / 60 * cyl / 2, heard=emitted*doppler;
      const thr = Math.max(0, Math.min(1, c.thr || 0));
      V.control.update(c.id,{
        primary:heard,secondary:heard * 0.5 * 1.004,
        cutoff:Math.min(9000,300 + emitted * (1.2 + 2.2 * thr)) / (1 + d / 120),
        level:(0.05 + 0.1 * thr) / (1 + d / 9) * (this.muted ? 0 : 1),
        pan:Math.max(-0.9,Math.min(0.9,(dx * right.x + dz * right.z) / d)),
      },t);
    }
    for (const V of this.oppV) if (V.id===null) V.control.release(t);
  }
  oppsOff(leaveRace = false) {
    this.rivalObservations?.reset();
    if (this.oppV) for (const V of this.oppV) {
      V.control.release(this.ctx.currentTime,leaveRace,.05);
      if (leaveRace) V.id=null;
    }
  }

  impact(strength) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const g = ctx.createGain(); g.gain.setValueAtTime(Math.min(1.5, strength), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
    const s = this._noise(); s.connect(lp).connect(g).connect(this.master); s.stop(t + 0.6);
  }
  // exhaust afterfire pop / crackle
  pop(strength = 1) {
    if (!this.ctx) return;
    if (this.sim) { this.sim.port.postMessage({ type: 'pop', s: strength }); return; }
    const ctx = this.ctx, t = ctx.currentTime + Math.random() * 0.01;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.55 * strength, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09 + Math.random() * 0.05);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700 + Math.random() * 1200; bp.Q.value = 0.8;
    const s = this._noise(); s.connect(bp).connect(g).connect(this.master); s.stop(t + 0.2);
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(140 + Math.random() * 60, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.08);
    const og = ctx.createGain(); og.gain.setValueAtTime(0.5 * strength, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(og).connect(this.master); o.start(t); o.stop(t + 0.12);
  }
  // gear engagement: the dogs hit harder the more torque the box carries, and the engine's structure rings with it
  shiftClick() {
    if (!this.ctx) return;
    if (this.fo) return; // Engine::swapGear owns the clunk
    if (this.sim && this.mech) { this.sim.port.postMessage({ type: 'clunk', s: 6 + 9 * Math.min(1, (this._boxTorque || 0) / (this.peakT || 400)) }); return; }
    const ctx = this.ctx, t = ctx.currentTime;
    const src = this._noise();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 0.9;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.09);
    src.connect(lp).connect(g).connect(this.master); src.stop(t + 0.12);
  }

  _tvMode(observation, t) {
    if (observation && !this.tvPath) {
      this.engineRadiation.disconnect(this.camLP);
      this.tvPath = connectTvPropagation(this.ctx,this.engineRadiation,this.camLP,
        {output:this.master,watch:this._wd.post});
    }
    if (!this.tvPath) return;
    if (observation) {
      this.tvClock ||= makeTvReplayClockGuard();
      if (this.tvClock(observation.replayTime,t)) observation = {...observation, reset:true};
    } else this.tvClock=null;
    this.tvPath.apply(observation,t);
    if (this.tvPath.canDisconnect(t)) {
      this.tvPath.disconnect(); this.tvPath=null;
      this.engineRadiation.connect(this.camLP);
    }
  }

  stopReplayCut() {
    if (this.ctx) this.replayCutOutput?.stop(this.ctx.currentTime);
  }

  livePitRestart(beforeRpm, rpm) {
    // A pit reset can complete between frames while native audio is
    // frozen. Fence the old receiver here, not on the next render tick.
    // This never requests a native resume, including when muted.
    const ctx = this.ctx, thaw = this._liveThaw, state = ctx?.state;
    if (!thaw || !this.sim || !this.simKey || !this._driveAudio ||
      (state !== 'suspended' && state !== 'interrupted') ||
      !Number.isFinite(beforeRpm) || !Number.isFinite(rpm)) return;
    const t = ctx.currentTime, p = this.P('rpm'), next = Math.max(0, Math.min(19000, rpm));
    if (thaw.hold(t, state, next, p.value, this.simGain.gain, beforeRpm))
      p.setTargetAtTime(next, t, 0.012);
  }

  resetCoastSource() {
    this._liveThaw?.reset();
    // A new source clock is independent of listening position and TV delay.
    this._coastEpoch = ((this._coastEpoch ?? 0) + 1) & 0xffff;
  }

  _setCoastRelease(command, t) {
    if (this.fo || !this.sim || !this.mech) return;
    const epoch = this._coastEpoch ?? 0;
    // One k-rate value carries both epoch and command, including holds.
    // Epoch zero uses the original 0/1 pedal values and -1 for hold.
    const release = this._stockCoastRelease ? (command < 0 ? -1 - epoch : 2 * epoch + command) : 0;
    if (release === (this._coastRelease ?? 0)) return;
    this.P('coastRelease').setValueAtTime(release, t);
    this._coastRelease = release;
  }

  _muteDrive(t) {
    this._replayWhineDirect = false;
    this._setCoastRelease(this._driveAudio ? -1 : 0, t);
    this.liveCutOutput?.stop(t);
    this.replayCutOutput?.stop(t);
    if (!this._driveAudio) this.receiver?.applyS15Tail(null, t);
    this._tvMode(null, t);
    for (const n of [this.simGain, this.whGain, this.eGain, this.iGain, this.sqGain, this.rdGain,
      this.wGain, this.cbGain, this.grGain, this.whoGain, this.scGain, this.scrGain, this.refGain, this.tunGain]) {
      if (n) n.gain.setTargetAtTime(0, t, PAUSE_FADE);
    }
  }

  // Foot and clutch during a gear change, after firing-order. The physics only has to bring the engine to the right speed and
  // bangs its throttle open and shut for that; the sound needs the movement: a quick-shifter keeps the foot down and cuts the
  // spark; with a clutch the foot lifts and comes back as the clutch bites; going down, the blip fades as the revs arrive.
  _shiftFeel(car, t) {
    const S = car.spec?.shiftTime || 0.1, w = car.rpm * Math.PI / 30, on = car.shiftTimer > 0;
    if (!this._feel || this._feel.car !== car || this._feel.epoch !== car.controlEpoch) {
      this._feel = { car, epoch: car.controlEpoch, t, w, acc: 0, gear: car.gear, at: -9, dir: 0, end: -9 };
      this._boxTorque = 0;
    }
    const f = this._feel, dt = t - f.t;
    if (dt > 0) {
      f.acc = dt < 0.2 ? f.acc + ((w - f.w) / dt - f.acc) * Math.min(1, dt * 70) : 0;
      f.w = w; f.t = t;
    }
    if (car.gear !== f.gear) { if (car.gear > 0 && f.gear > 0) { f.at = t; f.dir = Math.sign(car.gear - f.gear); } f.gear = car.gear; }
    if (on) f.end = t;
    else this._boxTorque = Math.abs(car.clutchT || 0);
    const pedal = car.input?.throttle ?? car.throttleEff, to = car.shiftTarget;
    const dir = on ? Math.sign(to - car.gear) || car.shiftDir || f.dir : f.dir;
    let thr = car.throttleEff, foot = 1;
    if (dir > 0 && to > 1) {
      if (S < 0.1) { if (on && !car.limiterCut) thr = pedal; }
      else if (on && car.gear < to) thr = foot = 0;
      else if (t - f.at < S) { foot = smooth01(((t - f.at) / (0.8 * S) - 0.25) / 0.6); thr = pedal * foot; }
    } else if (dir < 0 && to > 0 && (on || t - f.end < 0.1)) {
      const red = (car.spec.redline || 8000) * Math.PI / 30, need = Math.max(Math.abs(car.inputShaft?.() ?? 0) * Math.abs(car.gearRatio?.(to) ?? 0), (car.spec.idleRpm || 900) * Math.PI / 30);
      const blip = Math.min(0.95, Math.max(0, 9 * (need * 1.01 - w - f.acc * 0.05) / red + 0.05)), bite = on ? 0 : (t - f.end) / 0.1;
      thr = on ? blip : Math.max(pedal * smooth01((bite - 0.2) / 0.6), blip * (1 - bite) * 0.4);
      return { thr, load: on ? thr * 0.8 : null, foot: 1, lift: false };
    }
    return { thr, load: null, foot, lift: S >= 0.1 };
  }
  update(car, paused, coastRunning = true, livePhysicsStep = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, tc = 0.03;
    if (!this._driveAudio) { this._muteDrive(t); return; }
    const state = this.ctx.state;
    const thaw = this._liveThaw;
    const liveThaw = this.sim && this.simKey && thaw && livePhysicsStep > 0 && coastRunning && Number.isFinite(car?.rpm)
      ? thaw : null;
    const keepSilent = liveThaw?.hold(t, state, car.rpm, this.P('rpm').value, this.simGain.gain);
    if (!this.muted && state !== 'running' && state !== 'closed' && !this._resuming) {
      this._resuming = true;
      // Returning to Title can close the context before the native resume settles.
      const resumeSettled = () => { this._resuming = false; };
      this.ctx.resume().then(resumeSettled, resumeSettled);
    }
    if (paused) { this._muteDrive(t); return; }
    const fin = (x, lo, hi, d = lo) => (x === x && isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);
    const rpm = fin(car.rpm, 0, 19000, 900);
    if (this.sim) {
      const engineBefore = this.simKey;
      this.setEngine(car.spec);
      if (this._ignite || engineBefore && engineBefore !== this.simKey) {   // the car stands with its engine off: start it
        if (this.mech && livePhysicsStep > 0 && car.speed < 2 && rpm < 1.6 * (car.spec?.idleRpm || 900)) this.sim.port.postMessage({ type: 'start' });
        this._ignite = false;
      }
      this._watchdog(t);
      const P = this.P;
      let lift = false;
      if (this.fo) {
        driveFiringOrder(this, car, t, livePhysicsStep > 0);
        lift = car.spec.shiftTime >= 0.1;
      } else {
        const feel = this.mech && livePhysicsStep > 0 ? this._shiftFeel(car, t) : null;
        const load = (feel?.load ?? car.replayLoad ?? engineAudioLoad(car.engineT,this.peakT)) * (feel ? feel.foot : 1);
        P('load').setTargetAtTime(load, t, 0.012);
        // the throttle plate opens faster than it shuts
        const thrNow = fin(feel ? feel.thr : car.throttleEff, 0, 1, 0);
        P('throttle').setTargetAtTime(thrNow, t, !feel ? 0.02 : thrNow > (this._thrLast ?? 0) ? 0.0064 : feel.lift ? 0.0145 : 0.0088);
        this._thrLast = thrNow;
        if (this.mech) {
          P('gear')?.setValueAtTime(feel && !car.launchHold && !(car.shiftTimer > 0) && car.gear > 0 && !(car.input?.clutch > 0.3) ? car.gear : 0, t);
          P('tc')?.setValueAtTime(feel ? fin(car._tcCut, 0, 1, 0) : 0, t);
        }
        // Use the game/replay's exact effective-throttle edge, not the
        // exponential AudioParam's backend-dependent approach to zero.
        this._setCoastRelease(coastRunning ? +(car.throttleEff === 0) : -1, t);
        lift = !!feel?.lift;
      }
      const cutParam=P('cut');
      if (livePhysicsStep > 0) {
        this.replayCutOutput?.stop(t);
        this.liveCutOutput ||= makeLiveCutOutput();
        // a foot that lifts needs no spark cut; the rev limiter still cuts
        this.liveCutOutput.apply(cutParam,car,t,coastRunning && this.ctx.state === 'running',livePhysicsStep,!lift);
      } else {
        this.liveCutOutput?.stop(t);
        if (car.cutPlayback) this.replayCutOutput ||= makeReplayCutOutput();
        if (!this.replayCutOutput?.apply(cutParam,car.cutPlayback,t)) cutParam.setValueAtTime(engineAudioCut(car),t);
      }
      if (!this.fo) P('ext').setTargetAtTime(this.ext, t, 0.2);
      if (!this.fo) P('boost').setTargetAtTime(fin(car.boost, 0, 2, 0), t, 0.02);
      // The physical source never follows listener motion, including when
      // the TV delay path crossfades back to a direct Chase/Onboard receiver.
      const L = this.listen || {}, onb = this.ext < 0.5;
      const dist = fin(L.dist, 0, 5000, 0), tv = this.mech ? L.tv : null;
      const liveS15Tail = livePhysicsStep > 0 && coastRunning && !tv && !onb && this.irId === 'D' &&
        car.spec?.carId === 'NIS_S15' && car.spec.sound === 'I4_TURBO';
      this.receiver?.applyS15Tail(liveS15Tail ? L.s15Tail : null, t);
      this._tvMode(tv, t);
      // Keep the pitch-based approximation in Classic only.
      P('rpm').setTargetAtTime(this.mech ? rpm : rpm * fin(L.doppler, 0.5, 2, 1), t, 0.012);
      if (this.receiver) {
        const nearBumper = L.nearBumper === true, cabin = mechanismCabinListener(car.spec, onb, nearBumper);
        const exterior = cabin ? null : L.exterior;
        if (exterior || this.receiverExterior) {
          this.receiver.applyExteriorPosition(exterior, t);
          this.receiverExterior = !!exterior;
        }
        this.receiver.applyInletPosition(
          L.inletM, L.tailM, t, cabin && this.inletBuild === 'tuned-blocked-return', nearBumper, exterior);
        if (this.receiverSpec !== car.spec || this.receiverOnboard !== cabin) {
          this.receiver.apply(cabinTransfer(car.spec, cabin), t);
          this.receiverSpec = car.spec; this.receiverOnboard = cabin;
        }
      } else if (!this.fo) {
        this.exLP.frequency.setTargetAtTime(onb ? 1700 : 16000, t, 0.15);
        this.exG.gain.setTargetAtTime(onb ? 0.75 : 1, t, 0.15);
        this.dryG.gain.setTargetAtTime(onb ? 3.2 : 1, t, 0.15);
        this.cabin.gain.setTargetAtTime(onb ? 5 : 0, t, 0.15);
      }
      if (!this.fo) this.camLP.frequency.setTargetAtTime(Math.max(1800, 18000 / (1 + dist / 45)), t, 0.1);
      if (!keepSilent || liveThaw !== this._liveThaw || liveThaw.at === null)
        this.simGain.gain.setTargetAtTime((tv ? tvPathCapGain(tv.delay) : 1) / (1 + dist / 14), t, 0.08);
    }
    const fo = this.fo === true;
    const f = rpm / 120; // half-order Hz
    const load = fin(car.engineT / 200, 0, 1, 0);
    const thr = fin(car.throttleEff, 0, 1, 0);
    this.eOsc.frequency.setTargetAtTime(f, t, tc);
    this.eOsc2.frequency.setTargetAtTime(f, t, tc);
    this.eSub.frequency.setTargetAtTime(f * 3, t, tc);
    this.iAM.frequency.setTargetAtTime(f * 6, t, tc);
    this.eLP.frequency.setTargetAtTime(600 + rpm * 0.55 + thr * 3200, t, tc);
    if (this.eRes) { this.eRes.frequency.setTargetAtTime(rpm / 20, t, tc); this.eRes.gain.setTargetAtTime(3 + thr * 4, t, tc); }
    const drive = 1.5 + thr * 4 + load * 2;
    if (Math.abs(drive - this._drive) > 0.4) this._setDrive(drive);
    const red = (car.spec && car.spec.redline) || 8000;
    const limiter = car.limiterCut ? 0.55 : 1;
    this.eGain.gain.setTargetAtTime(this.sim || this._simWait === true ? 0 : (0.15 + 0.24 * thr + 0.12 * (rpm / red)) * limiter, t, tc);
    // Gearbox mesh order: the transmission side of the clutch follows the
    // driven axles through final drive and selected gear, not road speed or
    // crank speed. A direct replay may carry these already ratio-applied
    // measurements; without them keep the legacy silent proxy.
    const replayShaft = car.replayShaft;
    const ratio = car.gearRatio ? Math.abs(car.gearRatio()) : 10;
    const wheelOmega = car.inputShaft?.(); // aggregate before those ratios, rad/s
    const wheelRate = Number.isFinite(wheelOmega) && car.gearRatio ? Math.abs(wheelOmega)
      : fin(car.speed, 0, 150, 0) / ((car.spec && car.spec.wheelRadius) || 0.34);
    const shaft = (replayShaft ? replayShaft.shaft : wheelRate * ratio) / Math.PI / 2;
    const forwardWhine = (replayShaft?.gear ?? car.gear) > 0 && car.speed > 3;
    const oscHz = fin(shaft * 19, 30, 20000, 30), bandHz = fin(shaft * 19, 200, 20000, 200);
    const firstDirect = replayShaft && !this._replayWhineDirect;
    this._replayWhineDirect = !!replayShaft;
    if (firstDirect && forwardWhine && this.whGain.gain.value === 0) {
      // A muted TV receiver used the legacy pitch proxy. Prime the
      // measured carrier only at a genuinely silent direct entry; do
      // not change the TV tail or snap a fast camera flip while audible.
      this.whOsc.frequency.cancelScheduledValues(t);
      this.whBP.frequency.cancelScheduledValues(t);
      this.whOsc.frequency.setValueAtTime(oscHz, t);
      this.whBP.frequency.setValueAtTime(bandHz, t);
    } else {
      this.whOsc.frequency.setTargetAtTime(oscHz, t, 0.03);
      this.whBP.frequency.setTargetAtTime(bandHz, t, 0.03);
    }
    // The S15's live BUMPER mic is outside. Remove the gearbox-only cabin
    // boost; keep its intentionally preserved engine/intake receiver and
    // non-BUMPER camera, Classic and replay routes as they were.
    const bumperWhine = this.sim && this.mech && livePhysicsStep > 0 && this.listen?.nearBumper === true &&
      car.spec?.carId === 'NIS_S15' && car.spec.sound === 'I4_TURBO';
    this.whGain.gain.setTargetAtTime(!fo && forwardWhine ? 0.0175 * Math.min(1, car.speed / 25) * (0.3 + fin(Math.abs(car.engineT) / this.peakT, 0, 1, 0.5)) * (this.ext < 0.5 && !bumperWhine ? 1.6 : 1) : 0, t, 0.08);
    this.iBP.frequency.setTargetAtTime(f * 12 + 300, t, tc);
    this.iGain.gain.setTargetAtTime(this.sim || this._simWait === true ? 0 : 0.05 + thr * 0.28 * (rpm / red), t, tc);

    // tires & surfaces
    let squeal = 0, curb = 0, gravel = 0, onRoad = 0, slipMax = 0, scrub = 0;
    for (const w of car.wheels) {
      if (!w.contact) continue;
      const s = w.slipVel;
      if (w.surf === 0 || w.surf === 1 || w.surf === 4 || w.surf === 5) {
        const sq = Math.max(0, Math.min(1, (s - 0.9) / 5)) * Math.min(1, w.Fz / 3000);
        scrub = Math.max(scrub, Math.max(0, Math.min(1, ((w.util || 0) - 0.78) / 0.22)) * Math.min(1, w.Fz / 3000));
        squeal = Math.max(squeal, sq);
        slipMax = Math.max(slipMax, s);
        onRoad++;
      }
      if (w.surf === 1) curb += 0.25;
      if (w.surf === 2 || w.surf === 3) gravel += 0.25 * (w.surf === 3 ? 1.4 : 0.7);
    }
    const v = fin(car.speed, 0, 150, 0);
    squeal = fin(squeal, 0, 1, 0); slipMax = fin(slipMax, 0, 50, 0); curb = fin(curb, 0, 1, 0); gravel = fin(gravel, 0, 2, 0);
    this.sqGain.gain.setTargetAtTime(fo ? 0 : squeal * 0.42, t, 0.04);
    this.scrGain.gain.setTargetAtTime(fo ? 0 : fin(scrub, 0, 1, 0) * Math.min(1, v / 20) * 0.16, t, 0.06);
    this.scrBP.frequency.setTargetAtTime(300 + v * 3, t, 0.1);
    this.sqBP.frequency.setTargetAtTime(750 + Math.min(slipMax, 15) * 25, t, 0.05);
    this.sqBP2.frequency.setTargetAtTime(1300 + Math.min(slipMax, 15) * 30, t, 0.05);
    this.rdGain.gain.setTargetAtTime(fo ? 0 : Math.min(0.35, v / 60 * 0.3), t, 0.05);
    this.rdLP.frequency.setTargetAtTime(120 + v * 3, t, 0.05);
    this.cbOsc.frequency.setTargetAtTime(Math.max(5, v * 2.6), t, 0.02);
    this.cbGain.gain.setTargetAtTime(curb * Math.min(1, v / 15) * 0.5, t, 0.02);
    this.grGain.gain.setTargetAtTime(Math.min(1, gravel) * Math.min(1, v / 12) * 0.35, t, 0.04);
    const wind = this.airNode?.parameters?.get('speed');
    if (wind) {
      wind.setTargetAtTime(v, t, 0.05); this.airNode.parameters.get('cabin')?.setValueAtTime(this.ext < 0.5 ? 1 : 0, t);
      this.wGain.gain.setTargetAtTime(WIND, t, 0.1);
    } else this.wGain.gain.setTargetAtTime(fo ? 0 : Math.min(0.48, v * v / 3800) * (this.ext < 0.5 ? 0.6 : 1), t, 0.1);
    const inside = this.ext < 0.5 && !this.listen?.nearBumper;
    this.spaceG?.gain.setTargetAtTime(fo ? 0 : inside ? 0.05 / 0.16 : 1, t, 0.15);
    this.groundG?.gain.setTargetAtTime(fo || inside ? 0 : 1, t, 0.05);
    // surroundings: barrier reflection + whoosh, tunnel reverb, barrier scrape
    const E = this.env || {}, wd = fin(E.wall, 0.3, 60, 60), near = Math.max(0, Math.min(1, 1 - (wd - 0.6) / 5.5));
    this.refDelay.delayTime.setTargetAtTime(Math.min(0.19, 2 * wd / 343 + 0.002), t, 0.05);
    this.refGain.gain.setTargetAtTime(near * Math.min(1, v / 15) * 0.5, t, 0.05);
    // Driving provides a listener-axis projection. Replays and older
    // callers without a camera witness retain the existing fixed side.
    const barrierPan = fin(this.listen?.barrierPan, -1, 1, E.side > 0 ? -1 : 1);
    if (this.refPan.pan) this.refPan.pan.setTargetAtTime(0.65 * barrierPan, t, 0.1);
    this.whoGain.gain.setTargetAtTime(near * Math.min(1, (v / 55) ** 2) * 0.3, t, 0.05);
    this.whoBP.frequency.setTargetAtTime(700 + v * 22, t, 0.1);
    if (this.whoPan.pan) this.whoPan.pan.setTargetAtTime(0.5 * barrierPan, t, 0.1);
    this.tunGain.gain.setTargetAtTime(E.tunnel ? 0.75 : 0, t, 0.25);
    const wc = car.wallContact, scr = wc && wc.t > 0 ? Math.min(0.7, wc.vt / 18) : 0;
    this.scGain.gain.setTargetAtTime(scr, t, scr > 0 ? 0.01 : 0.06);
    this.wLP.frequency.setTargetAtTime(400 + v * 12, t, 0.1);
  }
}

export const sounds = ['I6_NA','I4_NA','I6_TURBO','V6_60','V8_CROSS','V8_FLAT','V10','V12','F6_NA','R2_ROTARY','V8_FLAT_TT','I4_TURBO','F4_NA'];

// The worklet runs from a Blob. Keep all processor dependencies inside this function.
export function firingOrderMain() {
  const rate = 48000, step = rate / sampleRate;
  class FiringOrder extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return Object.entries({
        rpm: 20000, throttle: 1, cut: 1, mic: 2,
        target: 12,
        brake: 1, clutch: 1, replay: 1,
      }).map(([name, maxValue]) => ({ name, defaultValue: 0, minValue: 0, maxValue, automationRate: 'k-rate' }));
    }

    constructor({ processorOptions }) {
      super();
      // libc++ links the standard streams. No filesystem or console in the audio thread.
      const badFd = () => 8;
      this.x = new WebAssembly.Instance(processorOptions.module, {
        wasi_snapshot_preview1: { fd_close: badFd, fd_seek: badFd, fd_write: badFd },
      }).exports;
      this.x._initialize();
      this.samples = new Float32Array(516);
      this.fade = 0;
      this.popGate = 0;
      this.port.onmessage = ({ data }) => {
        if (data.type === 'stop') this.stopped = true;
        if (data.type === 'preset') this.next = data;
        if (data.type === 'start') {
          if (this.next) this.next.ignite = true;
          else if (this.active) this.x.start();
        }
      };
    }

    activate() {
      const { id, ignite } = this.next;
      const x = this.x;
      x.setup(id);
      if (ignite) x.start();
      this.active = true;
      this.next = this.block = null;
      this.phase = this.left = 0;
      this.popGate = 0;
    }

    process(_, outputs, p) {
      if (this.stopped) return false;
      if (this.next && !this.fade) this.activate();
      if (!this.active) return true;
      const [l, r] = outputs[0], x = this.x;
      // Studio emits 48 kHz stereo. Keep the fractional position and unread
      // samples across quanta when the device uses a different clock.
      let offset = 0;
      while (offset < l.length) {
        const count = Math.min(l.length - offset, Math.floor(250 / Math.max(1, step)));
        const need = step === 1 ? count : Math.floor(this.phase + step * (count - 1)) + 2;
        const n = need - this.left;
        const ptr = x.render(n, p.rpm[0], p.throttle[0], p.cut[0], p.mic[0],
          p.target[0], p.brake[0], p.clutch[0], p.replay[0]);
        if (!this.block) this.block = new Float32Array(x.memory.buffer, ptr, 512);
        const b = this.block, a = this.samples;
        if (step !== 1) for (let i = 0; i < n * 2; i++) a[2 * this.left + i] = b[i];
        for (let i = 0; i < count; i++) {
          const at = this.phase + i * step, k = Math.floor(at), j = 2 * k, f = at - k;
          this.fade = Math.max(0, Math.min(1, this.fade + (this.next ? -1 : 1) / (0.03 * sampleRate)));
          l[offset + i] = this.fade * (step === 1 ? b[j] : a[j] + f * (a[j+2] - a[j]));
          r[offset + i] = this.fade * (step === 1 ? b[j+1] : a[j+1] + f * (a[j+3] - a[j+1]));
        }
        if (step !== 1) {
          this.phase += count * step;
          const used = Math.min(need, Math.floor(this.phase));
          this.phase -= used;
          this.left = need - used;
          a.copyWithin(0, used * 2, need * 2);
        }
        offset += count;
      }
      this.popGate = Math.max(0, this.popGate - l.length);
      const s = x.pop();
      // Match the old mech/worklet visual path: weak burbles stay audible
      // but do not flash the exhaust, and bangs are at least 60 ms apart.
      if (s > 0.2 && this.popGate <= 0) {
        this.port.postMessage({ type: 'popped', s });
        this.popGate = Math.ceil(0.06 * sampleRate);
      }
      return true;
    }
  }
  registerProcessor('firing-order', FiringOrder);
}

// Keep the original catalog available for direct parity tests.
export const stockCount = 34;

export function firingPreset(spec) {
  const index = sounds.indexOf(spec.sound);
  if (index < 0) throw Error('Unknown firing-order engine: ' + spec.sound);
  return { type: 'preset', id: stockCount + index };
}

export function driveFiringOrder(audio, car, t, live) {
  const set = (name, value) => audio.P(name).setValueAtTime(Number.isFinite(value) ? value : 0, t);
  const input = live ? car.input : null;
  const gear = Math.max(0, live ? car.gear : car.replayShaft?.gear ?? 0);
  set('mic', audio.ext >= 0.5 ? 0 : audio.listen?.nearBumper ? 1 : 2);
  set('throttle', gear && input ? input.throttle : car.throttleEff);
  set('target', live && car.shiftTimer > 0 ? Math.max(0, car.shiftTarget) : gear);
  set('brake', input?.brake);
  set('clutch', car.launchHold ? 1 : input?.clutch);
  set('replay', +!live);
}

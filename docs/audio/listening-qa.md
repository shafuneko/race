# Engine listening QA

From the repository root (Node.js 22+, Python with NumPy/SciPy, FFmpeg):

```sh
OUTPUT=/tmp/rr-audio-raw node tools/engine-audio-qa/render.mjs
OUTPUT=/tmp/rr-audio-raw MIX_OUTPUT=/tmp/rr-audio-listen python tools/engine-audio-qa/mix.py
```

The first tool runs the actual stringified Classic, Firing Order (mech), and Lite worklet
implementations through the AudioWorkletProcessor interface at 48 kHz in 128-frame
blocks. Each model and listening view gets the same 8 s control history for
that engine: idle, 3,600 rpm hold, full-load rise, limiter cut, lift and
reapplication. Use `MODELS=classic,mech` or `ENGINES=S15,720S` to narrow the run. Each clip starts with a fresh worklet noise seed.
The tests fail on non-finite samples, silence or runaway amplitude. Reported
Node process CPU and block wall times describe this host and are not device or
browser real-time guarantees.

Firing Order uses the stereo Studio output directly, without an exhaust IR.
For the other modes the second tool approximates the game graph offline using IR D for Classic and
its dry colour D_DRY for Lite with the source
gain, settled exterior/cockpit transfer parameters, then the near-listener
low-pass. It omits game master gain, Doppler/TV, tyres, ambience and FX. These
are game-engine synth samples, not real vehicle recordings or captures of the
live browser bus. Diagnostics include gated BS.1770 integrated LUFS, true peak,
frequency peaks and relative strength around the expected firing order in the
3,600 rpm hold. For the comparison, use one fixed gain per segment to achieve
a common target with at least 2 dB pre-encode peak margin; no compression or
limiting changes the transient envelope. For a comparison against the original mechanical implementation, check out
the baseline separately and run the same renderer script there (copy it under
`tools/engine-audio-qa/` before use; its imports resolve against that checkout).
Set `BASELINE_OUTPUT=/tmp/rr-audio-original` while mixing. Segment order then is
Classic, original Mechanism, revised Mechanism for each car. Without
`BASELINE_OUTPUT`, the order is Classic, revised Mechanism. Gaps within each car
are 0.4 s; gaps between cars are 0.8 s.

- 01: S15, 86, 720S, exterior.
- 02: S15, cockpit.
- 03: configurable fictional KAZE GT with a cross-plane V8, then with a 2-rotor.

Raw float buffers and generated audio are local outputs, not game assets.

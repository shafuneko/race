# Optional gearbox shaft for direct replay cameras

The whine oscillator is a separate, existing gearbox layer shared by the
Classic, Full and Lite synth options. The current medium has no vehicle gear
or wheel-rotation data in its four legacy telemetry columns. Its old
road-speed pitch proxy is inaudible in replay because forward gear is unknown.
A bundled, stock KAZE GT V10 same-drive tap measured 0.00543 FS RMS live and
exactly zero replay whine in each mode; the oscillator before its gain remains
active. Crank RPM is not a valid substitute (median error 878–955 Hz while
that driver's clutch was open). No new oscillator or tooth count is introduced.

The optional `xs1` payload shares the recording key and pose/control sample
count. Keep the measured transmission-side `abs(inputShaft() * gearRatio())`
in rad/s at the existing 30 Hz cadence, plus initial state and sparse actual
engagement/epoch edges at integer milliseconds of simulation clock. A
13-byte edge includes the first sample index in the new segment. Never blend
a sample from the new ratio or respawn into a previous segment; clipped end
of tape is half-open so trailing unsupported samples are never interpolated.
This preserves source change times, not sample-accurate audio scheduling:
existing picture cadence plus 30 ms pitch and 80 ms gain smoothing still
apply. Backward seek/loop lookup is stateless and schedules no past/future
automation. An unresolvable same-tick capture falls back to the legacy
track, rather than assigning a sample to the wrong source.

The old pitch/level, speed cutoff, neutral/reverse audibility and listener
rules remain. Valid data can unmute the existing stage in Chase or Onboard.
TV requests no whine and retains only the existing smooth control transition
when leaving an audible direct view: the existing stage is upstream of the
master, not part of the TV retarded-distance receiver. Old/missing/malformed
sidecars never acquire a guessed gear, and do not change the pose, boost,
load, cut, or combustion data. Classic synthesis itself is unchanged.

The 30 Hz shaft payload is about 7.2 kB raw / 9.6 kB base64 per minute, plus
the 9-byte header and 13 bytes per actual state edge before encoding. On
storage quota, remove shaft tracks in a staged copy before dropping any
established optional engine source tracks. No in-memory changes until a
write succeeds. Readers unaware of this field still read the original core.

## Adoption gate

`node test/replay-shaft.mjs` covers integer edges, same-gear epoch resets,
half-open wrap and seek, cold codec rejection, original engine/TV/legacy
control equality, stock forward/neutral/reverse gain and quota rollback.
Source tests do not measure an actual receiver or audible equality.

Before shipping, independently record a bundled Chase run with open clutch,
normal shift, known neutral/reverse and source reset, then exercise Last,
cold loaded Best and old/malformed tapes at 44.1/48 kHz. Compare shot-for-shot
shaft targets to an independent ratio/axle oracle and measure the whine stem
before and after gain on Chase/Onboard, TV, loop/exit and context pause.
Matched untreated branches must stay bit-exact; legacy and steady TV must
remain zero. Include cutoff/reset timing and measure bounded transition fade.

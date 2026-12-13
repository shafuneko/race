# Trackside TV engine propagation

In the legacy TV replay path, observer Doppler multiplied the synthesized
engine's RPM. In a mechanism worklet this changes valve and bypass control
states, crank/valve timing, pressure and combustion behavior, not only the
pitch reaching the camera. For example, the 720S can see a false 4,000 RPM
while playing back a true 3,200 RPM segment.

The test implementation keeps the recorded RPM as the source input. The
TV engine wave travels through an interpolated native delay whose value is
the retarded travel time, solving `c*d = |camera - source(t-d)|` from the
30 Hz replay positions using bounded fixed-point iteration. A steady radial
approach/recession yields the same analytic Doppler ratios without changing
the source. See [Ali and Christian's moving-source auralization](https://ntrs.nasa.gov/api/citations/20230016974/downloads/ActaAcous_MovingSrcAural.pdf)
and the [Web Audio DelayNode specification](https://www.w3.org/TR/webaudio/#DelayNode).
The residual timing uncertainty includes the 30 Hz trajectory itself,
wall-clock replay scheduling, smoothing, the single equivalent source
at the vehicle center, and a nominal 343 m/s air speed near 20 °C.
The center supplies one shared delay time, not a mono summation:
both native taps keep the existing stereo engine stem (including the
exhaust's pan and convolution). The analytic oscillator fixture is mono.

The two native delay taps exist only while active in TV Mode: a short
linear crossfade selects a newly located camera instead of pitch-sweeping
between disconnected viewpoints. A new replay or loop boundary fades out
over 35 ms and waits for the new timeline's delayed audio to reach the
listener. Leaving TV fades back to the direct node, then disconnects the
delay graph. The modeled path fades beyond roughly 309 m and is silent
at 343 m travel distance rather than truncating audible Doppler at an
arbitrary maximum delay. For scale, the existing distance gain at a
current camera distance of 309 m is already about −27 dB, before the
extra fade and original absorption filter. The inherited gain and
low-pass still use the current vehicle-center distance, not the retarded
distance; this patch corrects travel timing only. The existing ambience/reverb
tails are not a part of this new direct delay. The browser audio-context
suspension freezes the audio clock in the same scene; Escape in-game
instead stops replay, detaches the TV graph and goes to the pause menu.
There is no scrub control. Automatic replay wrap or opening a fresh
record uses a fresh-history gate; reopening after returning to driving
creates a new TV graph. If the render loop stops but the audio clock
keeps advancing, there is another fresh-history gate on returning to a
visible frame. It detects clock divergence rather than normal 30/15 FPS
cadence. A shared freeze of the audio and replay clocks does not reset
valid buffered sound; if the picture alone advanced during suspension,
the next resumed audio update re-primes.

Mechanism and Lite TV engine only. No change to the player engine
worklet, bumper/hood or chase paths, opponents, or the Classic receiver.
No inference of individual outlet delays, trajectory beyond the recording,
pass-by directivity, actual measured sound, or performance on a specific
device. This also does not change the previous replay approximations for
boost, load, tyres or gearshifts.

Geometry test: `node test/engine-tv-propagation.mjs`.

In native Chromium at 44.1 and 48 kHz, a 1 kHz source at ±60 m/s
was received at 1212.0/851.1 Hz; two consecutive camera edits did not
introduce a sample step larger than 0.029 for a ±0.2 sine. Direct-path
samples during a tested seek's history refill were exactly zero after the
fade. In the mechanical 720S solver, the former observer-scaled 4,000 RPM
opened the exhaust bypass 0.843; fixed recorded 3,200 RPM stayed closed.
A game TV run used recorded 3,200 RPM when the former Doppler multiplier
would have been 1.206, and mode/pausing released the native TV path without
a worklet restart.

An alternating 10-pair, 18-second stereo render isolated the graph cost:
median paired +27.5 ms wall (about 4.1 μs per 128 samples on this host),
plus median +1.4 ms to schedule 1,080 updates. This uses an oscillator
rather than a full engine render and is not a device callback benchmark.

The clock guard was exercised with an 825 ms blocked browser main thread
(the real audio clock advanced 459 ms) and re-primed without a user seek.
At both sample rates an offline stall with continuing source audio produced
zero old-tone energy after the reset fade and before fresh history filled.
A separately suspended offline audio clock resumed the unchanged sentinel
tone without a new scene or a need to purge its valid history.

When media freezes partway through a camera crossfade, both taps can still
be audible on resume. Re-prime fades both to zero **before** moving either
read head. Native tests at both rates reproduced the earlier discontinuity
(peak one-sample step 0.154 with a ±0.2 test tone); the guarded schedule
reduced the worst step to 0.024 with new history still playing at the same
level after refill.

# Recorded turbo audio input

The live powertrain's dimensionless `car.boost` proxy responds to effective
throttle and RPM with a spool lag, then enters the normal engine Worklet's
`boost` AudioParam. This is **not** the HUD's scaled/clamped display,
measured pressure in bar, or the Worklet's private compressor speed, flow
or pressure state. The Worklet still evolves its own state and receives
the same input smoothing as in live play.

Replay formerly replaced this input with throttle, so the input dropped
immediately to zero on lift even when the simulated engine still had
stored boost. For a tuned S15 example with a proxy of .85 before a lift, the
existing 0.30 s gameplay decay is about .76 at 33 ms and .61 at 100 ms.
Losing those inputs also changes drive to the charge and wheel-speed
estimates in the acoustic model.

New turbo laps record the original gameplay proxy at the same 30 Hz
samples as RPM and throttle. The optional `xb1` sidecar stores the Float32
series with its car/engine/layout/course key. A match to the recording's
pose and four-column telemetry lengths is required; malformed, unmatched,
or absent boost samples keep the previous turbo throttle proxy. New NA
laps do not allocate a boost sidecar. Older saved files can be read as
before, and older builds still see the unchanged `ghost` and `xr` bytes.
If a write hits storage quota, the next attempt omits the uncommitted
optional track (or the oldest optional track on a later ordinary write).
If that is still too large, the writer retries once without any remaining
optional boost tracks. This is at most three writes, including on a later
settings or NA lap save. Ghost data, original telemetry, records, and
settings are never dropped. If even the legacy-sized payload doesn't fit,
neither the prior saved data nor the in-memory sidecars are changed.
Storage cost is ~9.6 KB base64 per minute for a turbo lap.

Playback only substitutes the input to the audio receiver; vehicle
physics, camera propagation, legacy saved record timing, torque/load
approximations, engine internal state, and ignition-cut timing are unchanged.
30 Hz samples do not recreate sub-frame transients or seed a Worklet
with the exact thermodynamic state at the start of the recorded lap.

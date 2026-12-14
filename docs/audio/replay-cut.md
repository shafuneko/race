# Recorded ignition-cut commands

Live audio uses a binary cut when the simulated limiter asserts, or when a
shift is still pending and targets a **higher** gear. The car's existing
limiter hysteresis and the upshift gear-change timing still belong to the
physics model. Downshift blips are not a cut, and throttle is not used to
infer the flag in playback. Previously replay always sent no cut, even if
a recorded upshift or rev limiter stopped combustion in the live Worklet.

The capture now observes the same logical command immediately before
the live audio update, even if output is muted or unavailable. We record
only changed commands (seconds on the existing lap clock, initially off),
not unsent substeps or private combustion state. An optional versioned
`xc1` sidecar associates the transitions with the car/engine/layout/course
key and the existing pose/telemetry. It preserves the old pose and four
telemetry columns as well as the unrelated `xb1` boost input. Old or invalid
cut data explicitly replay with no cut.

Replay starts at sample zero for a cut-bearing lap and maps the observed
edges to the native audio clock with 100 ms of lookahead. A 14 ms event
inside the first frame or between two 30 Hz callbacks doesn't vanish.
Native `k-rate` still applies a change at a render-quantum boundary; this
does not claim sample-exact ignition timing.
[Web Audio 1.0: AudioParam](https://www.w3.org/TR/webaudio-1.0/#AudioParam)
defines the automation time coordinate and k-rate sampling. A discontinuous
clock cancels pending edges, then holds the state observed at picture
updates until two consecutive steps agree in media and picture time.
An edge rendered ahead of an unexpected first stall cannot be undone; the
scheduler does not repeat it while the stalled picture catches up. If an
early cut is still high and lies ahead of the resumed picture, it is
cleared rather than extended until that picture catches up. Events
already missed are not synthesised late. Loop and graph rebuild start a
new clock segment; pause and departure clear pending edges and send a
neutral cut immediately, even if the live update remains paused.
This is pre-propagation source control for TV, Chase and Onboard replay.

The existing bounded quota policy applies to the optional source sidecars:
omit the newest record's optional data first (or oldest optional record
on a normal save), then only mandatory data if necessary. A write that
still does not fit never deletes the previous saved records or preferences.

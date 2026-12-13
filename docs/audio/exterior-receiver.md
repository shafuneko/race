# Stock 86 and 720S exterior receiver

The driving BUMPER camera is in front of the car, but it previously received
the same exhaust level as nominal WIDE behind the car. The 86's exterior
intake also had no positional transfer, and the 720S's returned charge-air
path used the tail distance as an implicit reference at every camera pose,
while the regular induction layer was unpositioned.

This receiver uses the visual rear outlet centroids of the existing game
meshes, the 86's front induction region and the 720S's existing paired
rear-quarter inlet approximation. The visual outlet positions are not measured
OEM dimensions. The worklet already sums and pans the outlet signals: twin
visible tips do not feed two copies into the receiver. Toyota documents its
[front induction and cabin membrane](https://newsroom.toyota.eu/2019-gt86-press-kit-naturally-aspirated-sports-engine-developing-100-din-hp-per-litre/)
and [rear dual tips](https://media.toyota.co.uk/toyota-gt86-designed-and-priced-to-delight/).
The [McLaren workshop procedure](https://720smanual.com/_OLINK_TOC%2BCL%2B137345%2BRI_INSTRUCTIONS.html)
distinguishes the left/right airboxes. See [the architecture notes](mech-architecture.md)
for source and symposer modeling limits.

Each source uses pressure loss relative to its distance at nominal WIDE.
The far-distance curve tends to 1/r
([stationary compact-source reference, Eq. 11](https://stacks.cdc.gov/view/cdc/227333/cdc_227333_DS1.pdf#page=3)).
This is an **attenuation-only** exterior model: no closer-than-reference
boost, binaural modeling, directivity, acoustic delay, or body/ground
scattering is claimed. The first test of near-field gain for the 86 depended
strongly on an assumed source size and exceeded unity before the existing
master chain on a high-rpm limiter case; that trial was rejected. The 720S
ordinary induction and return stems now receive the same geometry without
multiplying the return level by a second distance correction. The return's
relative level is still anchored to the previous WIDE calibration. The
cabin symposer signal stays out of the exterior graph.

Scope: stock 86/720S in active driving, Mechanism and Lite. No change to the
worklet, tail muffler topology, tuned S15, other cars, Classic, HOOD or replay
steady receiver. Existing AudioParam smoothing applies during view or vehicle
changes. Replay currently has a separate center-based propagation path; it
was intentionally not changed in this patch.

Run `node test/engine-exterior.mjs` and `node test/engine-cabin.mjs`
for the geometry and receiver-scope gates. Native OfflineAudioContext
validation (same 44.1/48 kHz engine outputs) gave front tail pressure ratios
0.579 (86) and 0.618 (720S) vs. the previous front mix, exact nominal WIDE
null, no exterior signal from a cabin-only stem, and no step exceeding
(10^{-6}) for a settled-source front/rear switch. A separate limiter,
load and abrupt-lift stress render peaked at 0.604 pre-master in the
tested front positions. These are reproducible game-model checks, not
measured SPL or a device-performance benchmark.

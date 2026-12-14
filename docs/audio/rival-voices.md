# Live rival Doppler

CPU racers use up to three nearby pairs of borrowed engine-order
oscillators, not separate combustion Worklets. The live race formerly
built a new audio wrapper for each rival every frame, but the receiver
checked each wrapper's identity against its predecessor. That prevented any
radial velocity from accumulating. The receiver now tracks the stable
entrant car and preserves its oscillator slot when the nearest-three
ranking changes.

Observations follow the live camera update in real frame time. The
camera supplies the range, ray direction and stereo position, while the
listener's translation follows the player car's center. This avoids a
pitch chirp from an artificial look-back camera orbit around a parked car
without hiding the moving listener's approach to a rival. With the ray
pointing from source to camera, the pitch multiplier is
`(343 - vListener)/(343 - vSource)` using the two projected velocities. See [University
Physics 1, Doppler equations](https://openstax.org/books/university-physics-volume-1/pages/17-key-equations).
Missing history, camera/look-back switches, a pause, a large frame gap,
unrealistic observed jumps, or near-coincident positions default to unity.
The existing per-car reset epochs also invalidate the first comparison
after a player or rival reset, even if its distance moved only a metre;
the next valid interval can then use the new position normally.
The measured fast jumps are rejected above 160 m/s; accepted radial
components are bounded at ±120 m/s. The existing native 30 ms oscillator
slew prevents abrupt pitch changes. Those bounds and time constants are
implementation guards, not exhaust measurements.

Only the live opponent oscillators' heard frequencies change; their
emitted engine-order inputs, base filter, distance gain, stereo pan,
worklet fallback, player synthesis, and replay logic are not given new
mechanical behavior. This is a kinematic tonal approximation at the
present displayed location, not delayed simulation of multiple rival sound
fields. Existing replay is a solo lap and records no rival histories.

## Slot reassignment

Each of the same three lightweight slots fades its outgoing owner for 10 ms
before setting the new owner's two oscillator pitches, filter and pan at
zero output. It stays silent another 12 ms to let the reused filter settle,
then resumes the existing gain smoothing at the new source's target. The
oscillators stay alive; neither their audio phase nor the filter's stored
samples are force-cleared. Nothing is interpolated across different audible
owners, and the other two slots do not duck.

The nearest-three selection still defines eligible owners. Active eligible
owners keep their slots before future reservations. A returning old owner
can cancel a pending handoff without a hard volume step. Replacements
within an unfinished fade use the same deadline. Pause or exit cancels
unheard pending pitch and gain changes. This does not introduce a physical
intake/exhaust split, occlusion, or a separate vehicle sound model.

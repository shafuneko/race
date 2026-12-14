# Route modeled afterfires to the originating exhaust circuit

A cylinder event is tied to its exhaust primary. A short crack still
starts at that primary. For a muffler bang or soft tail pulse, resolve the
simulated silencer entrance or outlet through connected pipes and turbine
ends in the **exhaust** graph, never through the shared intake.

The 720S-style flat-plane twin-turbo, KAZE flat-plane V8 and KAZE V12
presets have disconnected exhaust circuits. Previously, their first
silencer owned both global afterfire anchors; the right-bank pressure
source was injected into the left exhaust. Each silencer now declares both
positions. Binding happens only at preset setup and uses actual pipe and
junction connections, not cylinder counts, node order or left/right
names. For a common exhaust, including a modeled cross-balance pipe,
keep exactly the previous shared anchor. A manual game-requested pop
does not identify a cylinder and keeps its existing route.

The trigger, fuel/heat and random laws are unchanged. The pressure
injected into a different pipe may affect later simulated events through
existing feedback. The event envelope, camera and receiver settings
are not changed. This distinguishes two paths in the existing model; it
is not a measurement of a production engine's fuel ignition location,
complete exhaust geometry or sound level.

`node test/mech-afterfire-banks.mjs` checks reachable topology, reorder
and common-exhaust equivalence, and no-cut/near-threshold cases at both
mechanism sample rates. Independent receiver evidence compares matched
single events at the real graph's stereo rear convolver under fixed
input and gain, without equalizing the before/after pair.

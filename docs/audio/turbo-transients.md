# Turbo lift-off audio

The worklet receives RPM, effective throttle after assists, torque-based load, cut, and the simulation's dimensionless boost proxy. The compressor/plenum model generates reverse flow, valve flow, and speed-dependent whine. Only the dry reverse-flow and relief sounds also require stored charge, because the numerical low-speed floor can otherwise produce a fake lift-off event at zero boost.

KAZE GT has a sequential twin-turbo-inspired I6 option, the 720S entry uses twin-turbo V8, the tuned S15 entry uses a single-turbo SR20DET-style preset, and the 86 GT FA20 is naturally aspirated. Existing atmosphere/recirculation/flutter settings describe game profiles, not verified factory valve fitments. There is no supercharger preset. See [Garrett Turbo Tech 101](https://www.garrettmotion.com/wp-content/uploads/2019/10/GAM_Turbo-Tech-101_BASIC.pdf#page=3) for the distinction between pressure relief and compressor surge; [McLaren 720S specifications](https://cars.mclaren.com/en/super-series/720s) for its engine layout.

The compressor reverse-flow sound uses a broad midrange air band and a sample-rate-independent attack/release envelope. The calculated pressure cycles control it; this doesn't use a timed burst or a canned chirp. Forward compressor rush and the relief valve remain separate.

## Inlet-path experiment
The signed compressor flow and charge-plenum pressure still come from a coupled reduced-order compressor/plenum model. During acoustic reverse-flow events a broad turbulence source is injected at the compressor inlet junction (the low-pressure side of the wheel); scattered waves travel through the inlet duct, airbox and snorkel before being measured by the intake radiation model. No reverse-flow noise is injected straight into the final dry mix. The filtered inlet source strength is an estimate, not a measured pressure calibration. The distinct blow-off/recirculating outlet remains separate; its actuation changes the simulated flow rather than playing a replacement chirp.

Run the inlet-path regression to compare the same lift with valve available/blocked then ablate the acoustic source and change duct length and airbox area without modifying the compressor dynamics. In real compressor experiments, inlet recirculation and rotating disturbances can contribute to whoosh even without whole-duct flow reversal; this 1-D model is about macroscopic lift-off cycles and cannot recover the full 3-D flow or vehicle-specific sound. See [instrumented inlet measurements](https://doi.org/10.4271/2011-01-0370) and [compressor noise measurements and simulations](https://doi.org/10.1016/j.ijheatfluidflow.2016.04.003).

To calibrate this to one specific S15, record a synchronized throttle/boost trace and same-gain microphones near the compressor inlet and snorkel through repeatable lifts. Log the actual compressor, plumbing and relief-valve configuration and measure duct lengths/areas and airbox volume. That would separate source amplitude from duct attenuation rather than tuning an unmeasured loudness to match the old overlay.

## S15 cadence experiment
The generic I4 turbo profile now derives its compressor flow inertance (sum of length/area across equivalent wheel, intercooler and charge-pipe sections) and downstream compliance (intercooler and charge-pipe equivalent volumes) from the intake network. This uses about 1.0 m at the reference section area and 10.8 L, not the old independent guessed 0.5 m and 6 L. The 25 ms additional effective plate response is an engineering comparison assumption, not a measured S15 throttle actuator. This filter acts on the compressor load and relief opening only; it does not delay gameplay throttle or combustion input.

[Leufven and Eriksson, IFAC 2008](https://skoge.folk.ntnu.no/prost/proceedings/ifac2008/data/papers/3665.pdf#page=3), Figure 4, shows roughly 74–78 ms pressure cycles on two measured rapid lifts; Figure 2 shows about 104–105 ms on a separate test stand. These are visual estimates of pressure-cycle spacing, not audio and not the S15. The same-seed S15 game scenario changes from about 49 ms to 75–89 ms early in a high-load lift, and from about 40 ms to 59–73 ms at 69% boost. The geometry now affects simulated cadence, but rear-microphone mix ablations show the inlet signal is still masked by the rest of the synthesis; this does not supply a measured S15 acoustic fit.

## S15 factory return vs modified blocked return
Nissan EC-15/16 shows air cleaner/MAF → turbocharger → charge-air cooler → throttle → intake manifold; the vacuum-referenced relief path returns charge air to the compressor inlet after the MAF. Nissan's racing parts catalog lists a T28 ball-bearing assembly (14411-91F00) for applicable S15 years, but no inducer, charge-path, aperture or mic dimensions are inferred from that name. See the [Nissan factory diagram](https://jdmfsm.info/Auto/Japan/Nissan/Silvia/S15%20Silvia%20%282000%29/2000%20Silvia%20S15%20Service%20Manual/ec.pdf#page=15) and [Nissan Motorsports catalog](https://zman.knocklein.com/_EPC/PARTS/99996-CAT08/99996-CAT08.pdf#page=53). The game car is explicitly SR20_TUNED, so its existing blocked-return style is retained. Factory recirculation is a separate reference preset; it does not play the tuned flutter. The 28 mm effective return throat is an engineering estimate for a sensitivity case, not a Nissan specification.

The transient source uses an estimate of volume velocity from the normalized reversal or returned flow, inducer area and reference tip speed. The AC component drives the finite duct acoustic admittance; the bounded reverse-jet shear term is broadband. The perturbation is limited to the available positive charge head and a 5%-of-ambient small-signal guard. The independent fixed-temperature upstream observer uses the modeled duct, airbox and snorkel, with a matched boundary at the compressor source; it deliberately does not feed back into combustion or create independent exhaust pops. The return outlet is lumped at that inlet junction, not a separately measured hose waveguide. Internal calculated peak wave pressure in kPa is not external SPL and the source spectrum is not an OEM calibration.

A distinct worklet output carries only this intake-path stem. The cabin/rear camera retains the usual exhaust and cabin filters; the surge receiver separately applies the ratio of estimated camera-to-tail and camera-to-inlet distances (point-source far-field approximation, 0.5 m distance floor). The radiator points are nominal positions, not exact mounts. Camera or blend never determines pressure pulses. In the source-ablation comparison, the other three channels are bit-identical, so afterfire or exhaust changes cannot explain the new audible difference.

### Tuned S15 cockpit audition

The game S15 is a tuned blocked-return build, not a factory recording. A modeled
three-segment inlet feeds its own receiver input. Only for this tuned build in
onboard views, the relative inlet-to-tail level has a fixed 6× pressure gain
(+15.6 dB) before the existing cabin leakage filter. The factory recirculation
reference and the exterior do not receive this calibration. This is an artistic
mix calibration, not a measured vehicle transfer: it cannot create a sound
without the compressor/charge path producing one, and changes neither the
pressure-driven cadence nor throttle and turbo dynamics.

Validated against the prior published mechanism on one fixed medium/full
charged-then-lift timeline in Chromium using the game's CarAudio, the actual
worklet, cabin receiver, road/wind, and master chain. With the inlet muted as a
routing check, its 250–2600 Hz contribution was about −16 dB and −10 dB relative
to the respective whole-cockpit lift windows; it was negligible under steady
load or at near-zero boost. Samples compare the same two passes with one shared
gain. These are game-simulator audio renders, not real-car recordings.

The live tuned S15 BUMPER receiver is a separate near-field case. Its effective inlet distance cannot fall below 64% of the tail distance. That prevents a nominal point source inside the nose radiator from receiving the unbounded cabin leakage gain. The HOOD, replay, external reference calculations and pressure signals keep their original transfer; this does not hard-clip any samples.

## Tuned S15 fixed-coordinate surge dynamics

The blocked-return S15 used a Greitzer-like model that mixed reference units:
its map's zero-flow head shrank with the square of normalized wheel speed
and the width with wheel speed, but wheel speed also rescaled the flow and
plenum integrator coefficients. In the fixed-reference formulation here,
`phi = q / (A U_ref)` and `psi = (p_charge − p_inlet_ref) / (rho_inlet U_ref²/2)`,
with inlet density at 300 K and a fixed 330 K charge sound speed. The
coefficients are `U_ref/(2 L)` and `2 a_charge² A/(V U_ref)` respectively,
where `L = A Σ(L_i/A_i)` for the existing equivalent compressor/charge path,
and `V` is its effective intercooler and charge-pipe volume. Instantaneous
wheel speed still changes the map's pressure rise; it no longer changes
the fixed geometry's inertia or pneumatic compliance. Physical inlet flow
uses the reference velocity once, not another instantaneous wheel-speed
factor. The acoustic observer uses the same pressure scale for its existing
small-signal guard. The numerical update still advances flow before the
plenum; its semi-implicit update is unchanged.

Keeping the old map coefficients in the new coordinates changed the
steady-operating Jacobian and created reverse cycles with held partial
throttle. Instead, the existing constant-proxy map is transformed from
`phi_old, psi_old` into fixed coordinates by
`phi = u * phi_old, psi = u² * psi_old`, where `u` is the inherited
filtered wheel proxy. A constant `u` therefore preserves the prior
operating point, stability and orbit, and the transformed map has
effective shaft fraction `u²`. This is a modeling interpretation of
the existing proxy, not a fitted shaft-speed or compressor map. When
`u` changes, the integrator now advances the fixed coordinates rather
than changing their units during the transient. The audio model's existing
combustion boost and wastegate heuristics still take the legacy units;
the pressure cap uses the new physical reference. Carrier and receiver
are unchanged. An inherited marginal-surge zone under sustained load
can still exist and is not claimed to be OEM-correct.

See [Leufvén and Eriksson 2013, equations (3)–(4) and §5.1](https://liu.diva-portal.org/smash/get/diva2%3A620108/FULLTEXT01.pdf#page=6)
for the signed compressor acceleration and discharge/recharge ordering, and
[Dehner et al. 2013, Figures 8–9](https://mae.osu.edu/media/document/2021-12-03/j89.pdf#page=5)
for the dependence on effective volume and measured mild versus deep surge
periods. The low-frequency pressure/flow cycle times the audible flutter
envelope; it is not the broadband inlet noise's carrier frequency. In-duct
and external acoustic levels are not directly interchangeable. [Broatch
et al. 2016](https://doi.org/10.1016/j.ijheatfluidflow.2016.04.003) characterize
near-surge rotating-stall noise, not a verified carrier for each deep-surge
event on this S15.

`node test/s15-reference-flow.mjs` checks signed inertance, plenum
continuity, discrete fluid energy accounting, geometry sensitivity,
and no inlet surge source without stored charge. No new measured
shaft-torque model is claimed: wheel speed is still driven by a filtered
game-boost proxy, pressure gain is a reduced-order map, and the dimensions
are those of the game's equivalent duct rather than any factory or
aftermarket specification. Factory return and the other turbo presets
retain their previously tested flow coordinates and sound paths.

In the corresponding simulator check, both runs compared physical volume
flow (old `A U_ref u phi_old`, new `A U_ref phi`). For the modeled 88% charged
fast lift at 5600 rpm, three 48 kHz reverse-flow peak intervals were
61/83/83 ms before and 61/85/83 ms after; the 61% slower lift at 4800 rpm
was 45/64/67 ms in both. The weak 24% case still had reverse flow but its
peak was under the 24 L/s analysis threshold. Those percentages refer to
the game's dimensionless boost proxy, not actual boost or throttle opening.
The outlet audio retained the existing carrier and receiver, and there
is no gain adjustment masquerading as a flow change. Separately, held
4800 rpm/20% pedal and 3600 rpm/50% pedal produced no inlet surging after
spool; the inherited marginal case at 4800 rpm/35% pedal persists. These
are controlled model checks, not measured S15 pressure or sound.

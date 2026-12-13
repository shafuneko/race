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

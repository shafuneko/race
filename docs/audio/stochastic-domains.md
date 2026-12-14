# Independent stochastic domains in the mechanical synthesis

The mechanical worklet contains three conditional sources of variance:
combustion/charge (per-cylinder scalar, dilution/misfire and burn variation),
flow radiation (port jets, throttle, compressor and outlets), and afterfire
(event decision, location, amplitude and duration). Formerly all three
advanced one shared random state. A flow-velocity difference across the
0.5 m/s turbulence shortcut could move all later combustion and afterfire
random draws even when it could not appreciably change the physical pressure
or charge. A fire-and-forget sound request could likewise move later
combustion draws. That is not a source–path mechanism.

Each mechanical DSP now has separate deterministic draw state for each domain;
existing Park–Miller update, pulse distributions, combustion thresholds,
and pressure-dependent physics are otherwise unchanged. For a given seed these
state sequences start one-third of the generator period apart. This solves
draw-order coupling; it is not a claim of statistical independence across
infinite streams. Each engine resets the streams when a new preset is
installed, including worklet recovery, but view and replay selection do not
reset the current engine. The mechanical state and render clock retain their
existing reset semantics; this change does not change the audio receiver or
Classic synth.

Pressure, injected waves, charge transport, residual gas, and temperature
can still genuinely affect each other. The random state change is audible
in particular realizations. Neither one example pop count nor a near-null
pressure solve establishes physical fidelity. [Experimental SI measurements](https://doi.org/10.4271/941880)
link combustion variance to initial mixture/residual variations, and
[manifold experiments](https://doi.org/10.4271/2002-01-0744) link exhaust
post-oxidation to the distribution of flow, heat, and composition. No
calibration to production cars, new afterfire chemistry, new prescribed
pop cadence, or numerical-solver change is implied.

Run `node test/mech-rng.mjs` for per-engine reset, stream isolation,
and garage/replay controls at 22.05, 24, 44.1 and 48 kHz.

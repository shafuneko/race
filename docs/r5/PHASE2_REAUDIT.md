# Re-audit of the coupled research model

Reviewed cb83c63585774db518c2a1d4bfea824e248b339f, tree 641af69e4b937ef5440e17bb42ceb0ef4ba72664. External archive SHA-256 8343a3f7bbd1702d9af63dc86718f864d2a763e9dacd5bfc4b193aa4c87fe3ab. Research only. These checks use Node v24.24.0. The independent reference used v22.23.5. The existing energy-momentum job already ran smooth, mechanics, drive, landing and stress successfully at the reviewed SHA (Actions run 49030588227). Long was absent.

## N1 — supply the load path

A single midpoint sample per step cannot distinguish a continuous load ramp from repeated jumps. The row interface now takes N at the start and an optional final load in N. Omitting the latter continues to specify a constant load on that step. Interpolate the prescribed linear load at each material crossing. Form the chord of the product of load, spatial pressure and state-dependent strength between those endpoints. This chord approximates a generally nonlinear product.

Let H be the compliance and f the force density. On a sliding chord after elastic loading, Δp = s Δt − H Δf. Work at the chord mean uses exactly the same mean as the stored energy increment, ΔU = f_mean · H Δf. At zero imposed slip the plastic work is −ΔU, also for oblique unloading with unequal stiffnesses. This identity fixes the energy partition, not the accuracy of the discrete force direction. The alternative of adding all remap-related returns to plastic work would confuse truncation with a physical process. A true discontinuity at the start of a step remains a separate jump energy. No heat partition is implied.

Run `node test/r6-material-load.mjs`. The independent particle comparison uses 2000 labels, h=0.2 μs, parabolic pressure, two-state memory. The external row caller was adapted only to pass the two prescribed loads. Its reference was unchanged. Each window lasts 2 ms. At nx=32, two Gauss phases, h=0.125 ms:

| test | reference plastic J | old error J | new error J | new release J |
|---|---:|---:|---:|---:|
| ramp | .5739163014 | −.019991700 | −.000239725 | 0 |
| rampStill | .0484394712 | −.007102585 | −.000050369 | 0 |

Both meet 1%. Across nx=8,32,128 and 4,16,64 intervals per window (4536 row steps), peak balance error 2.83e−15 J, no measured cap excess or release. The stationary shrinking-circle identity agreed within 8.89e−16 J. This result concerns prescribed continuous loads on persistent labels. Existing fixed-grid reconstruction and the time representation of wheel loads are separate questions.

## N4 — a vanishing bound on the same label

The two-stage experiment used to assign fresh material at exactly zero normal force. On a retained label the continuous extension at fixed positive h is f=0 and v_p=|s|, obtained by letting both prescribed force bounds tend to zero in the return map. Continue the same two memory equations there. This is a modeling choice for a retained state under vanishing pressure. It does not describe a tire's recovery in air over a revolution. Actual entry across a spatial boundary still supplies fresh material.

At B=7837.1 N, s=0.25/√3 m/s after 200 updates of 0.1 ms, compare B=0 and 1e−6 N for 10 ns through 1 ms followed by one 0.1 ms reload. Maximum capacity difference 6.11e−10 N, force difference 9.42e−7 N. Shrinking the pressure further reduces the difference. A finite load drop can still remove all stored shear even for arbitrarily short duration. Continuity in pressure at fixed duration does not imply continuity with respect to the time integral of an unloading pulse.

The two-stage instability and high-frequency sensitivity remain properties of the candidate material. Neither is a reason to force velocities or to select coefficients by how a car handles. For fictional cars the acceptance question is whether a specified constitutive model is mechanically admissible and resolved. Matching a particular real tire is outside this criterion.

# Event and resolution checks after audit 3

Research only. Start with [material frame and work](PHASE2_MATERIAL_FRAME.md). The benchmark uses fictional, fully specified parameters. It tests the model's internal consistency. A successful balance check by itself gives no accuracy, stability or empirical validation guarantee.

## Two audit corrections

The supplied vehicle recorder on e48ea4b used y.slice(28,32). In this state y[28] is the engine, y[29..32] are the wheels and y[33..34] are the two steering rates. Replaying the supplied code with only the output indexing corrected, at +25 m/s, 1 ms and 0.8 s, gave the following rates in rad/s for the original cascade.

| Labels | Engine | Wheel 1 | Wheel 2 | Wheel 3 | Wheel 4 |
|---|---|---|---|---|---|
| 8 × 3 | 196.78 | -24.61 | 42.33 | 68.02 | 29.50 |
| 32 × 12 | 175.61 | -1.15 | 0.00 | 68.17 | 30.16 |

Wheel 2 reaches zero. The qualitative grid sensitivity is real. The earlier 4 versus .5 ms discrepancy in plastic work at 25 m/s also reproduced (67293.82 versus 67864.62 J). The old 8 m/s, 1 ms run changed from 13452.83 to 13340.61 J on reducing the inner step from .5 to .125 ms.

The coupled solver uses a discrete gradient with endpoint shaft complementarity. External actuator work uses the interval mean joint velocity. The balance test independently evaluates torque dotted with the measured angle increment. See gradient-balance.mjs for the extracted, shared world-frame audit. Its contact forces come from the solver. The analytical and inflow tests provide separate tire checks.

## A pressure defect missed by a capacity upper bound

At a common knot, the pressure sum is fixed. If an individual label crosses an edge, its affine capacity falls to zero there and starts over. When all other labels keep their original chords, their sum no longer represents the prescribed load between those knots. With initial and final unweakened capacities l,r and one exit at fraction x of an interval T, the label contributes T[x l+(1-x)r]/2 instead of T(l+r)/2. The lost integral is nonnegative. Local friction and energy inequalities can both pass in the presence of this defect.

With alignExits enabled, form the union of exact exit times, evaluate all material positions at each of them and normalize pressure at the common times. The edge limit of pressure is zero. Between consecutive events, summation commutes with affine interpolation. Thus the area-average unweakened capacity integrated over the interval equals μ Nmean T. The diagnostic capacityImpulse has units N s. This tests the *available* capacity. Actual tractions can remain inside the bound, and a weakening law can reduce it further. No traction, velocity or momentum is rescaled. The number of visits can be quadratic in the label count. Local chords remain available for comparison.

For an exact scalar reference prescribe forward or reverse rolling speed V, zero camber, zero yaw and constant signed lateral slip s. With u the fraction of length traversed since entry, z=2|Y|/W, A=ky |s| L/|V|, B=9 μN and b=B(1-z²), the magnitude on a material characteristic is

    f(u,z) = min(Au, b u(1-u)).

Inflow is unstressed. Once yielding starts, the imposed elastic slope exceeds the decreasing slope of the cap. Subtract the missing stress b u (c-u) on 0≤u<c, c=max(0,1-A/b), from full sliding. The resulting integrals are

    Fy = sign(s) [μN - ∫ b c³ dz / 6]
    Mz = -sign(Vs) L A ∫ c³ dz / 12
    plastic power = s Fy.

Integrate z from 0 to 1. The active interval ends at sqrt(max(0,1-A/B)). The test evaluates the elementary antiderivatives using atanh. Steady storage is constant and the outgoing elastic energy vanishes. Per direction and resolution, roll for one residence time, then average over two, with 60 outer steps in total. At |V|=7.5 m/s, 3000 N and |s|=.3 m/s the forward solution is 1982.29799 N, -23.79517 N m and 594.68940 W. The reverse experiment reverses both V and s.

| Grid | Relative force and power error | Absolute moment error (N m) |
|---|---|---|
| 8 × 3 | 7.570% | .06176 |
| 16 × 6 | 2.676% | 1.00226 |
| 32 × 12 | .3594% | .01690 |
| 64 × 24 | .1206% | .03410 |
| 128 × 48 | .0276% | .00498 |

The moment errors are nonmonotone. For s=2 m/s the analytical force is 3300 N. At 32 × 12, local exit splitting gave 3299.80716 N. Common knots recovered full sliding to relative force error below 2.45e-15 on all five grids. These scalar tests cannot establish convergence under changing loads or free steering.

## Continuous input and independent clocks

The timeline contains right-continuous commands with actuator torques and link capacities. It is outside the mechanical residual. A switch at 401.48 ms inside [400,404] ms splits the interval into 1.48 and 2.52 ms. The result matched explicit sequential integration bit for bit. Delaying the switch changed an endpoint wheel rate by .632 rad/s in this test. Changing extra controller metadata while holding the physical outputs fixed produced identical results. This checks the boundary only. No ABS, TCS or ESC controller is connected here.

The benchmark uses integer nanoseconds. When computing adjacent frame durations by subtracting floating-point timestamps, 766 of 800 nominal 1 ms windows would request five subdivisions instead of four at a .25 ms limit. An optional floatClock reproduces this sensitivity. A control event, mechanical trial, pressure knot and material crossing are distinct time scales. The reported visits sum the actual material intervals over the four wheels of accepted steps.

The optional accuracy test compares a full coupled interval against two half intervals under the same input. Integrate each wheel's contact force, free moment and plastic power over the same time. Compare the differences divided by duration to explicit tolerances in N, N m and W. Commit the two half paths only on success. Otherwise recurse, recomputing the second half from the accepted midpoint. Exceeding the depth budget raises an exception. The test replays accepted steps from the original state and checks equality including material histories. Trial work never enters the ledger. This indicator cannot guarantee global error, detect a common spatial bias or bound all shaft events. Log both the input interval and actual accepted steps.

## Independent steering fixture

Unconstrained steering under constant opposite torques can rotate past a right angle in this synthetic test. For a separate mechanical experiment initialize the joints at rest and impose an ideal constraint at the initial angles. The admissible velocity injection is E = [I₁₅, 0]ᵀ. Solve on EᵀME and project the shaft covectors into those coordinates. The last two unreduced momentum residuals give the internal constraint impulses. Their work vanishes. A nonzero initial steering rate is rejected. No velocity is reset after evolution. The free case keeps its original starting rates. The constrained fixture is restricted to the discrete-gradient solver.

For a 1 ms step, adding joint torques of +19 and -7 N m changed the reactions by the opposite torque impulses and left the state and histories bit identical. Feeding the original reactions back as applied torques in the free solver recovered the constrained state within 1.51e-13 in the largest absolute state component. This fixture isolates feedback. It supplies neither steering stops nor a model of a steering rack.

## Reproduction

```sh
node test/r6-steady-analytic.mjs
node test/r6-actuator-timeline.mjs
node test/r6-resolution-drive.mjs '{"speed":25,"alignExits":true,"seconds":0.00025}' > coarse.json
node test/r6-resolution-drive.mjs '{"speed":25,"alignExits":true,"seconds":0.000125}' > fine.json
node test/r6-resolution-pair.mjs coarse.json fine.json
```

The pair command checks plastic work, velocity vector, lateral component and qualitative wheel rotation separately. Its 1e-9 rad/s zero threshold is used only for diagnostic classification. It treats differing rotation signs as a disagreement as well. Passing one pair is a sensitivity observation, with no extrapolation to finer scales. A failed check returns nonzero.

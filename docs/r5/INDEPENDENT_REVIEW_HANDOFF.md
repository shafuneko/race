# R6 physics foundation — independent review handoff

## Review contract

Review the equations, code and evidence critically. Do not assume the research model or Claude's earlier proposal is correct. Physical validity takes precedence over ease of driving; controller tuning is separate (docs/PHYSICS_POLICY.md). Do not merge or alter production during review. Report reproducible counterexamples and proposed remedies, distinguishing a mathematical/model defect, discretization defect, inadequate test, calibration assumption and missing feature.

This snapshot's tested code: 124f30a864a7297107b2423bb1241d187b759b08
Original R5 preview baseline: bf0993a4e3dcbbc654113000ce7c14144788911e
Earlier Claude method proposal: 7d4cf323a5a296d512584720c6deacf4423d4794
Independent audit: f8a267797bbfe4e0c05b49a02cc6255d4843fca9 (CI 48708143807)
Latest successful full research CI: https://github.com/shafuneko/race/actions/runs/48712667531 (job 149739561555, exact tested commit above). The handoff adds documentation only. This is NOT a playable R6 implementation: the only modification under src/ relative to baseline is an opt-in unclamped-wheel diagnostic in powertrain.js. The coupled solvers live under test/research. No public version, ABS/TCS, or Claude review branch was changed.

## Motivation and earlier findings

1. Baseline tire torque was clipped by snapping wheel omega to ground speed, while body retained original contact force. At 86, 10 to 1.5 m/s, brake .3, mu 1.2, original path at .25/1/2 ms was 13.441/10.621/6.907 m. Diagnostic removal gives 13.461/13.458/13.456 m. Claude's alternative also improved this test, but its post-hoc force correction had no friction capacity constraint: a controlled near-rolling wheel at Fz=10 N, brake 1680 Nm produced |Fx|=5266.79 N against D=12.34 N. This is a constructed boundary-condition counterexample, not a measured road incident. Removing the snap alone is not a proof of explicit integration stability at all loads/timesteps.
2. Relocating lateral force to roll-center height without matching geometry loses moment. Earlier proposal restored nominal aligned wrench but left errors for rolled body. Anti-dive/squat and exact contact kinematics need attention.
3. Legacy MF normalized-slip force direction deviates in locked sliding. Replacing direction weights improved selected large-slip tests but changed the small-slip combined stiffness: on 86 rear with equal tiny kappa/tanA, Fx slope -16.8%, Fy +34.2% relative to pure slopes. R5 brush uses a different law. Do not adopt MF change as a general solution without independent constitutive verification.

## What to inspect

Read the source and tests together; documentation is not evidence by itself.

| Area | Reference code (under test/research/) | Test (under test/) |
|---|---|---|
| Tire constitutive update | brush-transient.mjs, brush-return-fast.mjs, brush-weakening-fast.mjs, brush-carcass-fast.mjs, brush-carcass.mjs | existing R5 brush tests in prior CI |
| Wheel / brake | wheel-coupling.mjs, wheel-coupling-fast.mjs | r5-wheel-coupling.mjs, r5-wheel-coupling-fast.mjs, r5-wheel-impulse.mjs |
| Translational mass | contact-mass-coupling.mjs | r5-contact-mass.mjs |
| Planar 4-contact body | planar-wheel-coupling.mjs | r5-planar-wheel-coupling.mjs |
| Geometry/inertia | suspension-jacobian.mjs | r5-suspension-jacobian.mjs |
| Moving suspension | halfcar-dynamics.mjs, suspension-dynamics-3d.mjs | r5-halfcar-dynamics.mjs, r5-suspension-dynamics-3d.mjs |
| Rotational network | drivetrain-rotors.mjs | r5-drivetrain-rotors.mjs |
| Integrated planar model | drivetrain-planar-coupling.mjs | r5-drivetrain-planar.mjs |

## Observed results at exact tested commit

| Test | Cases/steps | Evidence |
|---|---|---|
| Vehicle diagnostics | 108 runs (36 per baseline/proposal/candidate) | candidate max angular impulse residual 1.63425e-14 N m s, no capacity or speed-bound hits in tested conditions |
| Implicit wheel | 24 / 22,400 | max positive energy residual 0 J, max angular residual 1.49819e-10 N m s, max force/capacity .9997821 |
| Fast wheel parity | 24 / 22,400 paired steps | max force diff 1.78469e-6 N, omega diff 4.23712e-9 rad/s; mean outer evaluations 11.5587 -> 2.62268; max 38 -> 8; CI timing 4.308x for this isolated solver |
| Planar mass | 48 / 44,800 | max positive energy residual 0 J, max linear residual 9.99702e-10 N s |
| Four contact planar | 30 / 28,000 | max positive energy residual 0 J, max linear/yaw residual 9.97476e-10 N s / 9.98854e-10 N m s |
| Frozen suspension Jacobian | 162 configurations | max virtual-work error 8.18545e-12 W; finite difference velocity error 1.70907e-8 m/s |
| Moving roll plane | 32 / 72,000 | max continuous power error 5.45697e-12 W, max discrete energy defect .287029 J |
| Moving 3D suspension | 15 / 11,200 | max free linear/angular momentum error 2.86925e-7 N s / 1.92173e-6 N m s; free energy error 1.62389e-5 J; max continuous power error 1.72804e-11 W; drop energy defect .0154162 J |
| Rotational network | 37 / 21,000 | max angular residual 6.31988e-14 N m s; max negative friction work 2.46276e-12 J; max 49 coordinate iterations |
| Integrated planar | 54 / 31,500 | max positive energy residual 0 J; max linear/yaw/rotor residual 9.99654e-10 N s / 9.87270e-10 N m s / 9.99995e-10 N m s; friction projected residual 9.82192e-11 N m s; max force/capacity .99201488; max 20 outer iterations; mean tire evaluations 67.0987 per step |

Counts are from logged execution, not earlier estimates. 0 J denotes the maximum POSITIVE energy inequality defect (initialized at zero), not exact energy conservation or zero dissipation. Backward Euler introduces numerical damping; the brush/transport dissipation is not fully separated in these aggregate inequalities. RK4 landing errors are nonzero and nonmonotonic in some refinement sequences. Solver residuals are numerical consistency checks, not real-tire validation. Paired solver tests reuse the same prescribed conditions, not independent real-world experiments.

## Adversarial review priorities

- Energy and signs: derive tire tread/contact power, normal contact storage, rotor link virtual work, chassis and wheel reactions independently. Check whether dissipative numerical integration or a one-sided inequality can conceal an incorrect force law or excess energy loss. Quantify physical vs numerical dissipation. Verify units and scaling of residuals and tolerances.
- Constitutive law: assess pressure profile, tread advection at zero/reverse speed, slip weakening, anisotropic return mapping, relaxation, contact loss/recontact and carcass energy; check transport of vector/tensor history as the wheel and road frames rotate. An energy test in rotating local frames without objective transport is insufficient. No real-tire calibration yet.
- Wheel and rotor nonlinear solve: existence/uniqueness and root selection in nonmonotone friction; continuity through zero speed; transactional state restoration on failed trials; finite/invalid inputs, cap/lock combinations, redundant constraint rows, convergence under extreme inertia, high normal load, different timesteps. Check whether returning a trial velocity with reaction impulses solved at a nearby velocity meets complementarity tightly enough. Coordinate descent and fixed relaxation are not guaranteed convergent in all regimes.
- Suspension: independently derive mass matrix and inertial bias; verify actual contact-point Jacobian vs wheel-center Jacobian, normal compression geometry, generalized rotational coordinates, sprung/unsprung inertia (avoid double-counting), gravity and contact work. Test nontrivial moving geometry and contact onset. Need actual link geometry, ARB/stops in full 3D, banked road and normal/tangential coupling. Frozen contact-wrench identity alone does not prove correct load transfer.
- Drivetrain: virtual-work-consistent gear ratios and ideal torque split; unequal wheel inertia, reverse, neutral, locked/sliding clutch and LSD, torque-dependent capacities, axle/shaft inertia, synchronizers and losses. Distinguish external torque input from internal engine reaction torque. Current reference omits engine/chassis and wheel-bearing reaction moments and gyroscopic coupling with body. Do not claim whole vehicle angular momentum conservation based on rotor-coordinate impulse residuals.
- Integration: planar and 3D suspension references remain separate. Normal loads, radii, steering and friction capacities are prescribed in planar model. A unified 6-body + 4-travel + 5-spin (15 generalized velocities) model is not yet implemented. Need common geometry/velocity state, normal/tangential interaction, frame transport, work of steering/actuators, real parameter validation and timestep/mesh convergence before production. Existing game low-speed damping, engine speed clipping, wheel speed bound, thermal and road drag still need audit.
- Test quality: run alternative initial conditions, randomized and analytic limiting cases, sign reversals, symmetry where inertias are symmetric, convergence of trajectory/energy error vs timestep and mesh; measure missed events. Check independent derivation rather than duplicating implementation in assertions. Profile total browser simulation, not isolated Node speed.

## Reproduce

See .github/workflows/r5-wheel-coupling.yml for the exact Node 22 sequence. On Windows Git Bash:
```sh
git fetch origin
git switch --detach 124f30a864a7297107b2423bb1241d187b759b08
node test/r5-wheel-coupling.mjs
node test/r5-wheel-coupling-fast.mjs
node test/r5-contact-mass.mjs
node test/r5-planar-wheel-coupling.mjs
node test/r5-suspension-jacobian.mjs
node test/r5-halfcar-dynamics.mjs
node test/r5-suspension-dynamics-3d.mjs
node test/r5-drivetrain-rotors.mjs
node test/r5-drivetrain-planar.mjs
```
For the three-way vehicle comparison, CI checks out the pinned baseline and Claude proposal and copies the identical r5-wheel-impulse.mjs test into them. Read CI logs and earlier independent audit as well.

## Requested review output

For each finding: severity, exact file/line and equation, assumptions, a minimal counterexample or independent derivation, proposed correction, and test that would falsify it. Separate confirmed defects, plausible concerns, and omitted physics. Report which claims were independently reproduced, unverified, or contradicted. Do not infer correctness from all-green CI. Review first; changes, if any, should be isolated in a separate branch based on this tested snapshot. Preserve concurrent branches and the physics-first policy.

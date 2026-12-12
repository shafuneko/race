# R6 independent review, phase 2 — affine 15-velocity dynamics

Review this exact tested code: 5d22a9e83b8eed445f5e9e23bbde52e0e8b2cfcb. Previous review snapshot bff7aeb6859e2b9003cf5254d1344a7be96a8cf6 is preserved. The present branch adds review documentation only. Read the phase-1 handoff (INDEPENDENT_REVIEW_HANDOFF.md) for the original baseline, Claude proposal audit and initial equations/evidence; its status statements apply to the older snapshot. This document supersedes them for the current scope. No production, preview, controller or previous review branch changes. This remains a research reference under test/research, NOT a playable R6 release.

## Review contract
Physics-first: independent derivation and falsification, not handling preference. No tuning for ease of driving, direct yaw manipulation, grip boost or changes to production. Review before implementing fixes. Classify actual defects, discretization limits, missing physics, untested hypotheses and empirical calibration separately. Report exact code/line, equation, reproducible counterexample, severity, proposed remedy and regression test. Do not merely confirm green CI.

## Latest verified evidence
All four workflows completed successfully for the tested SHA:
- R5 original research: https://github.com/shafuneko/race/actions/runs/48738455347
- Adversarial/trajectory comparison: https://github.com/shafuneko/race/actions/runs/48738455336
- Frame geometry: https://github.com/shafuneko/race/actions/runs/48738455352
- Frozen and affine 15 velocities: https://github.com/shafuneko/race/actions/runs/48738455261 (job 149824539342)

| Scope | Observed result |
|---|---|
| Stress 72 conditions | fixed 43/72, Newton 72/72, hybrid 72/72; 2484 accepted steps each for Newton/hybrid, no invalid accepted state or rollback failure |
| Fault injection | original standalone wheel rollback failed; patched reference and fast wheel solvers restore state in injected nested failure |
| Normal trajectory parity | 54 cases / 31500 steps per solver; hybrid max scaled body speed difference 1.72004e-9 m/s, rotor 1.49732e-7 rad/s, force 2.79202e-5 N, mixed history metric 3.10229e-8 |
| Solver cost | relative CI time fixed 1, Newton 1.21855, hybrid 1.07772; hybrid entered Newton on 31490/31500 steps, not evidence of efficient early exit or browser FPS |
| Frame covariance | 315 configurations + 1200 brush states; max storage error 2.66454e-14 J, actual brush/carcass 2.13163e-14 J, displacement-only rotation with fixed anisotropic stiffness changes storage up to 4.5 J |
| Frozen 15 velocities | 27 cases / 1260 steps; max positive energy defect 0 J, impulse norm 9.99301e-10, power error 1.54614e-11 W, kinetic error 1.45519e-11 J, wrench error 0, max iterations 25 |
| Affine 15 velocities | 19 cases including static / 2520 dynamic steps; max positive energy defect 0 J, generalized impulse norm 9.99836e-10, projected friction residual 6.99577e-12, static velocity norm 1.01085e-12, peak load 6418.41 N, 417 zero-load wheel-steps, 30 recontacts, max iterations 32 |

Zero positive energy defect is a one-sided inequality metric initialized at zero, not energy conservation, and does not separate brush plasticity, transport and numerical damping. Generalized norms mix quantities with different dimensions; do not assign a single physical unit. Stress diagnostic success is not fixed-point convergence in all cases. These are synthetic test parameters, not measured real vehicle validation.

## New code/tests, ordered for review
- test/research/wheel-coupling{,-fast}.mjs: exception rollback; test/r6-adversarial-stress.mjs.
- test/research/drivetrain-planar-coupling.mjs: fixed, damped finite-difference Newton and hybrid; test/r6-drivetrain-parity.mjs, docs/r5/NEWTON_HYBRID.md.
- test/research/tire-frame-transport.mjs: passive tensor covariance versus material co-rotation versus shortest normal transport; test/r6-tire-frame-transport.mjs, docs/r5/TIRE_FRAME_TRANSPORT.md.
- test/research/frozen-3d-coupling.mjs: full SPD mass, body 6 + travel 4 + relative spin 5, axial rotor energy and relative-coordinate friction constraints, contact Jacobian; test/r6-frozen-3d-coupling.mjs.
- test/research/affine-3d-coupling.mjs: implicit signed compression, spring travel and unilateral normal load, D=mu*N, same accepted velocity for tangential/normal/rotor forces; test/r6-affine-3d-coupling.mjs and docs/r5/AFFINE_3D_COUPLING.md.

## Phase-2 high priority independent questions
1. Derive the full 15-velocity kinetic energy, virtual work and rotor reaction equations; verify the axial-only inertia assumption, relative vs absolute spin and contact slip/tread advection. Check whether road-tangent axle assumption and contact lever center-R*n are defensible in the frozen model. Explain which derivatives must be added for moving configuration and body/world angular momentum. Verify internal engine torque and brake reaction accounting, not just work inequalities.
2. Verify affine signed depth, spring force, opening/closing normal damping and energy accounting at gap crossings. At d>0, N=max(0,k*d-c*vn), at d<=0 N=0. In particular assess timestep-dependent contact onset, force discontinuity, dissipation caused by clipping and whether end-step normal load misses events. Derive independent static and dynamic counterexamples, compare timestep refinement of trajectories, not only residuals. Do not confuse prescribed affine geometry with actual load transfer over arbitrary body motion.
3. Derive tire history evolution for rotating footprint with anisotropy, material vs road-carried state, steering/twist work, cell remap/advection and frame velocity. Frame covariance test is a coordinate identity, not a physical evolution law. No objective transport law is selected or implemented in moving tire dynamics. Compare alternatives with explicit work accounting.
4. Audit fixed/Newton/hybrid convergence, root selection and differentiability at active-set changes, finite precision scaling, state rollback including nested exceptions and nonfinite inputs. Stress the full 15-velocity affine solver separately (only planar solver has 72-case stress evidence). Check if same solution holds for independently chosen initial guesses and step refinement. Assess numerical vs physical dissipation and error over long runs.
5. Propose a mathematically justified path from affine model to genuinely moving 15-velocity dynamics: position, quaternion, travel and mass matrix update, inertial/gyro bias, physically consistent road contact normal and wheel axis geometry, steering work and reaction moments, normal/tangential contact and history transport, suspension limits/ARB and actual calibration. Specify equations and independent acceptance tests before modifications. The existing moving suspension RK4 model has no spin or tangential coupling; it is not already integrated with affine model.
6. Read original phase-1 audit, independently check its three counterexamples and any unresolved claims. Distinguish a validated local reference from production readiness.

## Reproduction
Use Node 22. Exact workflows under .github/workflows/r5-wheel-coupling.yml, r6-adversarial.yml, r6-frame-geometry.yml, r6-frozen-3d.yml. The latter three run:
```sh
node test/r6-adversarial-stress.mjs fixed
node test/r6-adversarial-stress.mjs newton
node test/r6-adversarial-stress.mjs hybrid
node test/r6-drivetrain-parity.mjs
node test/r6-tire-frame-transport.mjs
node test/r6-frozen-3d-coupling.mjs
node test/r6-affine-3d-coupling.mjs
```

## Deliverable
Review report in Japanese, prioritized by physical severity. Include independent equations, actual reproductions and failed/unverified checks; identify whether the next moving-geometry integration should proceed or whether prerequisite fixes are needed. Keep any suggested changes separate from the reviewed revision; no merging or overwriting parallel work. Original review snapshot remains available.

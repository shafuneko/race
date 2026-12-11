# R5 wheel coupling research

Separate from Claude's proposal, stable preview, and ABS/TCS tuning. The independent audit reproduced timestep-dependent braking and a counterexample to the proposal's post-hoc force correction. In its low-speed moderate braking runs the proposal produced no force correction; removing the original wheel-speed snap may explain the improvement.

Candidate: opt-in R5 only, remove the ground-speed snap, keep original Coulomb brake and safety speed bound. Compare pinned baseline and proposal, same 36 scenarios each (2 cars, 3 timesteps, 2 grip levels, 3 maneuvers). Candidate asserts final wheel momentum equation and friction bound; diagnostic paths and timestep sensitivity. Not a claim that explicit wheel integration is stable for all inputs.

Separately test a fully implicit wheel/brush interface with prescribed contact-plane velocity, fixed load/radius for each step, external torque given. Solve scalar wheel momentum with brake prox, repeatedly restore brush/carcass state; bracket by Coulomb limit. Local energy inequality includes wheel rotational kinetic energy, tire storage and carcass/brake dissipation. No production integration or whole-body/engine/clutch passivity claim. The solver is a reference, not yet optimized. No changes to public branches, RC, MF or controls.

## First comparison

108 diagnostic vehicle runs completed, including 36 opt-in unclamped R5 cases. No cap hits or friction violations for the candidate; max angular impulse residual 1.63425e-14 N m s. For 86 at mu 1.2, braking from 10 to 1.5 m/s: original path 13.441 / 10.621 / 6.907 m at dt .25 / 1 / 2 ms; candidate 13.461 / 13.458 / 13.456 m. The implicit unit test failed its brake dissipation assertion. Inspection found that the approximate root residual was incorrectly included in reconstructed brake torque, notably possible nonzero torque when B=0. Correct torque directly from the Coulomb proximal law, retain independent momentum residual and exact zero-speed check. This is a solver fix, not a relaxed assertion; original energy and brake constraints retained. Retest required. No production changes.

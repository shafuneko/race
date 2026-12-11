# R5 wheel coupling research

Separate from Claude's proposal, stable preview, and ABS/TCS tuning. The independent audit reproduced timestep-dependent braking and a counterexample to the proposal's post-hoc force correction. In its low-speed moderate braking runs the proposal produced no force correction; removing the original wheel-speed snap may explain the improvement.

Candidate: opt-in R5 only, remove the ground-speed snap, keep original Coulomb brake and safety speed bound. Compare pinned baseline and proposal, same 36 scenarios each (2 cars, 3 timesteps, 2 grip levels, 3 maneuvers). Candidate asserts final wheel momentum equation and friction bound; diagnostic paths and timestep sensitivity. Not a claim that explicit wheel integration is stable for all inputs.

Separately test a fully implicit wheel/brush interface with prescribed contact-plane velocity, fixed load/radius for each step, external torque given. Solve scalar wheel momentum with brake prox, repeatedly restore brush/carcass state; bracket by Coulomb limit. Local energy inequality includes wheel rotational kinetic energy, tire storage and carcass/brake dissipation. No production integration or whole-body/engine/clutch passivity claim. The solver is a reference, not yet optimized. No changes to public branches, RC, MF or controls.

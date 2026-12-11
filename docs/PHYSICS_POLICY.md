# Physics-first development policy

User direction: prioritize physically justified equations and numerical correctness. Ease of driving must not be used to select or calibrate the physical model. No direct yaw assist, slip-state manipulation, grip boost, or other physical-state alteration for gameplay convenience. Any assistance operates through requested actuator inputs/torques and is independently evaluated.

Acceptance order:
1. Explicit physical assumptions, dimensions, signs, force/momentum balance and admissible constitutive states.
2. Energy accounting, friction and unilateral constraints, numerical convergence, time-step and spatial resolution sensitivity.
3. Agreement with measured real-world behavior where data are available. Distinguish assumptions and calibration from validated data.
4. Computational feasibility with equation-preserving optimization; compare fast solvers to a reference at fixed tolerances.
5. Separate controller/UI usability assessment only after the physical model is settled.

Historical handling comparisons diagnose unintended changes, not acceptance criteria. A more difficult but more physically correct model is not rejected because of difficulty. Do not tune physical coefficients to compensate for an assist. Distinguish local energy tests from whole-vehicle conservation. Record bounds, failures, and untested regimes. Keep production release separate; use compare-and-swap branch updates to avoid overwriting parallel work.

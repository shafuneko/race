# R5c — crossflow relaxation candidate study

Research only; no production contact or tire model changes.

Baseline uses |Vx| in both implicit relaxation denominators. At exactly sideways translation with zero wheel rotation, a prior longitudinal deflection cannot decay. Two minimal diagnostic candidates replace |Vx| with max(|Vx|, |Vy|) in (A) longitudinal relaxation only, (B) both axes. This is a heuristic crossflow renewal term, not a validated brush-tire model or a formula taken from a paper. It retains exact original equations when |Vy| <= |Vx|. It changes the steady slip normalization when |Vy| > |Vx|, so improved memory decay alone is insufficient for adoption.

The script imports the actual contact function and substitutes only the denominators in test-only modules. It fixes pose, wheel speed and thermal state, exercises 4 cars, 3 speeds, 9 angles, 3 rotation ratios, and checks initial-state memory separately. The script reports force orientation relative to the slip vector, not measured tire error. No full-vehicle or driver validation yet.

References for model structure, not direct validation of either candidate:
- https://doi.org/10.1080/00423114.2022.2057335 (two-regime transient combined slip)
- https://doi.org/10.1080/00423114.2023.2228942 (flexible carcass transient tyre models)
- https://doi.org/10.1007/s11012-021-01422-3 (transient brush models, sliding and adhesion)
- https://api.projectchrono.org/development/wheeled_tire.html

Next: assess whether either candidate improves force direction under full sliding; if not, separate sliding friction direction from carcass/adhesion forces, using a physically motivated transition and preserving ordinary slip behavior. Measured parameters are still missing.

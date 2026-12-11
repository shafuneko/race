# R5e: transient distributed brush research prototype

R5d CI passed 12,288 steady-state checks. The simple steady law has no post-peak friction reduction: for the S15 rear at Fz=2500 N, locked braking produces 3227 N versus 2441 N in the current model. These are model outputs, not measurements. R5d is not a drop-in replacement.

R5e introduces a one-dimensional discretized contact patch, implicit upwind tread transport and an associated elastic-perfectly-plastic Coulomb return in a compliance metric. Unlike independent scalar slip clamps, the local force limit is a single vector norm. The state is elastic shear and the input is the relative tread velocity. This supports stored static shear, rolling renewal and sliding-induced reorientation without pedal-based switching.

The energy test checks the discrete inequality E_new-E_old <= dt F·s (fixed stiffness). Recoverable elastic energy may temporarily produce force not aligned with instantaneous slip. This is different from persistent spurious longitudinal force during steady lateral sliding.

Research background (not a reproduction of the complete published models):
- https://research.chalmers.se/en/publication/519652
- https://doi.org/10.1080/00423114.2022.2057335
- https://doi.org/10.1080/00423114.2021.1893766

Limitations: patch length 0.15 m and grid 32 are provisional; stiffness derived from present Magic Formula; pressure profile idealized; friction coefficient identical in adhesion/sliding; no carcass flexibility, camber, spin, thermal coupling or static equilibrium solver. First-order upwind introduces numerical diffusion; grid comparisons only for isotropic steady law. No vehicle-level validation, measured calibration or runtime changes. The next decision requires post-peak friction calibration, comparison with existing relaxation lengths and integrated wheel/body tests.

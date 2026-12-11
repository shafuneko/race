# Wheel solver acceleration

Reference passed 22,400 prescribed-contact steps, max positive energy residual 0 J, max angular impulse residual 1.4982e-10 N m s, mean 11.5587 outer force evaluations, max 38. Full car comparison completed 108 cases. Reference is not a fully coupled engine/body solver.

Candidate uses previous carcass spring force as an initial angular-speed predictor, safeguarded secant inside the force-derived bracket, and bracketed fallback. All trials restore original internal state. The constitutive law, Coulomb brake and convergence tolerance remain unchanged. Compare full trajectories at each step on the same 24 prescribed-contact cases, including low load, unloading, braking and reverse. Require angular/force parity and independent energy, friction, and momentum constraints. Runtime and evaluation counts are diagnostics, not physics acceptance criteria. No production changes.

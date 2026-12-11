# R5k — accelerate local plastic return, same constitutive equations

R5j passed 24 vehicle runs. Newton coupling was 4.87–7.11x faster than original coupling, with no fallback on tested paths and sampled position difference below 1.69e-12 m. CI physics-only real-time factor was 1.87–5.16, not browser FPS.

R5k replaces the 48 bisection iterations in the research weakening brush's local yield projection with a normalized, safeguarded Newton iteration. For positive stiffnesses and nonzero friction limit, the scalar norm residual is decreasing and convex. Analytic lower and upper bounds bracket the same compliance-weighted return. Difficult cases retain bracket refinement. Reference implementation remains unchanged. New mode fastReturn combines the R5j solver with the faster local return.

Tests: 9,072 projection combinations over stiffness, anisotropy, friction capacity, trial stress and direction; 9,000 transient steps with changing slip and load; six full-car comparisons against R5j with existing trajectory/energy tolerances. Tests compare numerical implementations, not measured physical fidelity. Timings are CI diagnostics. No production changes. Browser performance, parameter calibration, assist compatibility, contact-frame transport, thermal/camber coupling and whole-vehicle energy validation are still open.

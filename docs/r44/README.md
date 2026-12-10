# R4.4a — Contact model audit candidate

Base: R4.3. Keep main on the previously deployed version until review.

- Near-rest damping now uses the magnitude of local in-plane contact velocity (Vx,Vy). High-speed sideways translation no longer triggers the stationary correction.
- This does not change the Magic Formula, relaxation lengths, saturation limits, steering assist, TCS, ABS, or drivetrain.
- New contact-level tests verify forward/lateral symmetry of the gate, low-speed damping, and no damping at high lateral speed.
- Numeric diagnostics report time-step sensitivity and check steady-state zero-camber tire signs and finite states. They do not establish real tire calibration or full numerical convergence.
- Remaining questions: high-angle transient state limits, measured tire combined-slip data, bank-relative camber and camera transition. Anti-dive/squat reaction heights already exist in contact.js; earlier audit description of absence was too broad.
- No human driving test or measured vehicle validation yet.

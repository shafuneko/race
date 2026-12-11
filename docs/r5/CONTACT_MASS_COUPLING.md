# Planar contact mass coupling

The fast wheel-only solver passed 22,400 steps, mean 2.62268 wheel evaluations versus 11.5587, max force difference 1.78469e-6 N, max angular velocity difference 4.23712e-9 rad/s, no positive energy residual. Node benchmark 4.29x, not browser FPS.

The next local reference adds two translational degrees of freedom to the rotating wheel and tire. For constant mass m, fixed planar contact frame, radius R, wheel inertia I, and prescribed capacity D, solve m(v_new-v_old)=dt(F_external+F_tire) and I(omega_new-omega_old)=dt(T-R Fx-T_brake) with the same end-step velocities used by the tire. Every trial starts from the same brush/carcass history; accept only a small momentum residual. Fixed-point iteration for the planar velocities; fail and restore on nonconvergence, no force or velocity clamp.

Total storage is .5*m*(vx^2+vy^2)+.5*I*omega^2+E_tire. External work is dt*(F_external dot v_new+T*omega_new). Internal tire force work cancels with the body/wheel contributions. Require storage change plus carcass and brake dissipation <= external work (within numerical tolerance), per-step and cumulative. Brush plastic/advection and backward-Euler numerical dissipation remain nonnegative uncounted losses, so this is an inequality, not exact energy conservation. No claims about whole rigid body, suspension, drivetrain, rotating contact frames, or real tire calibration.

48 cases, 44,800 steps planned: forward/reverse, lateral velocity, two masses/inertias, .5/1/2 ms, external force, drive, brake, near unloading and zero normal capacity. Only local reference tests, no assist or public changes.

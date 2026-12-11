# Four-contact planar rigid-body reference

Previous local mass coupling passed 48 cases / 44,800 steps; positive energy residual 0 J, max linear residual 9.997e-10 N s, wheel angular residual 1.5e-10 N m s, max force/capacity .998685. No full-car claim.

This reference solves world planar linear momentum and yaw angular momentum concurrently with four separate R5 tire/wheel states. Contact velocity is v + yawRate cross r. Force rotates from each contact frame; yaw torque is r cross F. At the common end-step twist the sum of contact power equals body translation plus yaw power, cancelling internal tire work in the energy inequality. Each trial restores all beginning-of-step tire states. No speed snap, force correction, yaw assist, or friction scaling.

30 cases / 28,000 steps: .5/1/2 ms, forward/reverse, straight, steer/brake, split friction, lateral slide, one unloaded wheel. Test total planar/rotational/tire storage against drive work and brake/carcass dissipation, independent momentum residuals, force bounds, straight left/right symmetry, zero-load force. Report untested regimes and nonconvergence rather than silently correcting forces.

Geometry and wheel frames frozen within each step, heading advanced afterward. Prescribed contact normal capacities, wheel radii, steering and drive torques; no sprung/unsprung vertical dynamics, driveline, load transfer, aligning moment or objective transport of rotating brush histories. This is an idealized planar reference, not a complete physical vehicle or playable build. Local tire history transport remains a separate research question. No assist or production changes.

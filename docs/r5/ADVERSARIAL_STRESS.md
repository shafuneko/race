# Adversarial diagnostic, phase 1

Pin independent-review snapshot bff7aeb6859e2b9003cf5254d1344a7be96a8cf6 unchanged. Stress the existing planar coupled model rather than introduce new physics. 72 cases: dt .5/2/4/8 ms, rotor inertias .1/.35/1 times reference, friction capacities 3500/14000 N, standstill/forward/reverse, high lateral slip and yaw, abrupt loss and recovery of capacity, alternating drive/braking, AWD. These intentionally include regimes outside ordinary passenger-car calibration; they are solver stressors, not claimed vehicle values. Check each accepted step for force bounds, dissipation and energy inequality, actual residuals and finite values. Report nonconvergence, accepted-invalid results and exact rollback separately. Do not count failures as physics passes. No tuning, automatic step subdivision or force clipping in this diagnostic.

Also inject a failure immediately after a nested tire state mutation in fastCoupledWheelStep. This is a deterministic software transaction test, not a claim that ordinary tire evaluation throws in the real game. The current standalone wheel solver has explicit restoration on some terminal errors but lacks a surrounding try/catch for nested errors. The diagnostic should expose this; preserve the tested review revision and fix on research branch only after measuring. A successful diagnostic workflow means execution completed, not that all conditions passed.

Run: node test/r6-adversarial-stress.mjs
Results pending. Production and assist unchanged.

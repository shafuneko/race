# Longitudinal pressure along the material path

Opt in with `pressure:'faces', weakening:'cascade'` and either path transport. The original laws and defaults remain available. This experiment addresses the F2 pressure discretization and F8 accounting in the independent review of 48a52ba. It retains the fixed rectangular footprint, lateral sweep, co-rotating coordinates and prescribed parabolic distribution. It gives no evidence for the actual pressure field of a tire.

## Discrete assumptions and energy

For nx ≥ 2 use nodal values 6 i (nx−i)/(nx²−1), i from 0 to nx. Interpolate linearly and multiply by the lateral midpoint profile 6u(1−u)/(1+1/(2ny²)). The trapezoidal integral in x and averaged sum in y give unit mean, so the friction bound remains μN. The longitudinal end faces vanish for either direction of flow. At a visit's start and end use the actual material coordinates and their respective strengths. Approximate the capacity by the chord joining those values. With no weakening the interpolated pressure is already affine on each visit.

Return an inadmissible incoming stress at zero duration. Charge the exact stored energy decrease to release. In a split two-dimensional calculation this can include changes of row and pressure as well as external unloading. Integrate the elastic line to its last intersection with the cone. On the sliding part use the chord from intersection e to the compliance return f. The entire chord satisfies the affine bound by convexity. With H = inverse stiffness and plastic increment d = H (trial − f), the dissipation estimate is (e+f)·d/2. This uses the same average as the impulse and satisfies the quadratic work identity. If e·d is negative, bisect the visit and recompute both halves, failing explicitly at the depth limit. This is exact along a fixed sliding direction for collinear scalar loading with affine capacity. The chord is an approximation when direction changes. A zero temporal ledger term does not imply zero time integration error.

Reconstruct mean and slope by L² projection. In the endpoint basis the mass matrix has diagonal 2/6 and off-diagonal 1/6, multiplied by H. Enforce both face bounds with alternating block projections. The two factors of 1/2 give a contraction of at most 1/4 on the second block in the H norm. If exactly one face is free, restore the original mean along the deficit direction as far as the free disk and ⟨y,x−y⟩ ≥ 0 permit, with x the raw and y the final linear field. The feasible interval is convex and includes the projected point. This guarantees U(x)−U(y) ≥ U(x−y). The mean can still change. Compute the difference directly from the fields, separately from the raw projection variance. Both are numerical losses. This avoids assigning a balance remainder to plastic work.

## Scalar benchmark

Node v24.24.0. Run `node test/r6-brush-faces.mjs`. The 16 ms tA input has eight 2 ms windows, travel speeds 10, −5, 0, 80, 10 m/s, a load drop from 3000 to 1000 N and recovery, no weakening. Two independent comparisons follow.

* Replayed the supplied tA script with just the candidate selectors in the patch constructor. Its 4000-particle, 1e−7 s reference gave .783436146 J of plastic work. At nx=32, ny=1, dt=.125 ms, 128 steps, the new value was .778844267 J, error −.004591879 J (−.586%). Previously .642300397 J. Outflow dropped from .023408 J to zero, absolute difference 1.97e−8 J from the particle calculation. Maximum window force error fell from 1.826 to .67418 N. Absolute work error .00074140 J. The particle calculation includes some unloading in plastic work.
* The committed reference uses a continuous parabola and integrates each material trajectory across windows. Concavity of pressure permits at most one outward crossing after entry projection. Locate it by bisection, integrate the elastic line and the sliding quadratic exactly in time. Split the quadrature over labels at all changes of residence. Going from 4096 to 8192 midpoint samples per label interval changed the force by at most 8.28e−6 N and plastic work by 3.97e−8 J. The finer result is .783541683 J of continuous sliding work, .000101123 J of jump release, .917000298 J of work and .133357492 J of final storage. At 32 cells the jump release was unresolved (zero) and plastic work was .00469742 J low.

| nx | max window force error N | absolute plastic error J | numerical J | joint numerical J |
|---|---:|---:|---:|---:|
| 8 | 17.795 | .161419 | .129322 | .019195 |
| 16 | 4.364 | .022452 | .017543 | .004652 |
| 32 | .659 | .004697 | .004189 | .001371 |
| 64 | .373 | .000797 | .000818 | .000379 |
| 128 | .143 | .000130 | .0000715 | .0000715 |

Fixed .125 ms except the last column where dt=16 ms/nx. With joint refinement the numerical term falls faster than first order here. **Time refinement alone fails the review criterion.** At fixed nx=32 the numerical term increases from .000355 J to .008600 J over 2 to .03125 ms. The finest plastic error is .009928 J, above 1%. Reprojection on every step smears a moving yield front. A separate experiment should preserve material breakpoints between evaluations. The tA particle reference with weakening enabled uses a different state law and cannot validate this candidate.

The 2904 patch steps include 1000 seeded two-axis cases with variable load, substeps and separation. Maximum energy imbalance 5.12e−13 J, capacity excess 1.82e−12 N and minimum recorded loss −1.31e−21 J within rounding. 10000 independent reconstruction inputs gave a maximum storage difference error 5.69e−14 J.

## Coupled trajectories

Run `node test/r6-moving-17-refinement.mjs MODE faces` with MODE in time, space, joint, stress. The reported dissipation includes shaft friction, plastic work and normal, suspension and carcass damping. Release, exported storage, numerical losses and signed geometry are separate. The old cumulative loss state still includes all positive accounting terms.

73 cases, 1330 steps total. Speeds ±8 m/s over 32 ms with a control change at 16 ms, 8×3 at 8 to .25 ms and 4×2 to 32×16 at 1 ms or joint refinement. Stress cases cover ±45, ±.01 and 0 m/s over 16 ms, three torque splits and three stepsizes on banked ground. Maximum P and L impulse errors 5.37e−10 N s and 7.71e−10 N m s. Maximum capacity excess 1.82e−12 N, interface residual 9.992e−9 N, energy closure including signed geometry 2.86e−9 J per step and 4.87e−9 J cumulative. Maximum 20 nonlinear iterations. No assertion failed.

At dt=4 and .5 ms the estimated physical dissipation was 1204.999 and 1248.307 J forward, 1217.271 and 1264.006 J reverse. Relative changes 3.47% and 3.70% using the finer values as denominators. Both exceed the .5% target. Forward signed geometry at 1 ms was −.2939 J. This experiment retains the first-order vehicle integrator. Additional work is needed on the time scheme, lateral transport, state resolution and pressure jumps before using any heat or wear prediction.

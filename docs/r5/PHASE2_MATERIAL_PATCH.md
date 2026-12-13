# Persistent two-dimensional quadrature in the 17-speed reference

See [re-audit](PHASE2_REAUDIT.md) for the base and N1/N4. All 42 JSON records from the external brush programs and all eight records from the four long vehicle cases on cb83c63 reproduced locally, ignoring elapsed time. The long comparison used the two exported/instrumented functions in an isolated copy. The fixed grid loses information in repeated projection. Its loss grows over the reported refinement range. A universal inverse-step scaling does not follow from these observations.

## Scope and choice of constitutive law

Keep the conservative discrete gradient, unilateral normal law, carcass interface and shaft graph. Introduce an opt-in research quadrature (`transport:'material', pressure:'parabolic'`). A row moving only longitudinally is inadequate for a cambered wheel. The rigid support flow already defines a two-dimensional material path. No new vehicle degrees of freedom or handling inputs are needed.

Use an elastic, rate-independent Coulomb material (`weakening:'none', ratio:1`) as the simplest comparison. It specifies a different ideal material, with strength independent of the previous memory parameters. It is not a claim that a tire's velocity weakening vanishes. For a common prescribed slip and common bound B ≥ 0 the updated traction is the projection of f + K s h onto the disk in the H = K⁻¹ metric. Strict convexity gives uniqueness including B=0. Subtract the two projection inequalities for any two inputs to get

    ||Δf_new||_H² ≤ Δf_new · H Δf_old ≤ ||Δf_new||_H ||Δf_old||_H.

This rules out growth of the local stress difference under the same prescribed inputs at any load. It gives no global vehicle stability guarantee. At constant positive load and persistent sliding, plastic velocity equals slip at equilibrium, so the unique sliding traction is B s/|s|. With zero slip an entire disk of static equilibria is admissible. The two-stage material remains a separate experiment (`weakening:'cascade', ratio:.75`). The nominal lateral instability and sensitivity to oscillatory slip remain open in that experiment. Numerical damping is unsuitable as a remedy. Neither comparison establishes which material represents a specific tire.

## Transport and work

Each label carries the same reference area fraction 1/n, its support coordinates X,Y in m, stress and state. In normalized time on one frozen segment,

    X' = −d − k Y,    Y' = k X,
    d = T R roll,     k = T twist.

The vector field has zero divergence. Opposite edges have equal through-flux at each transverse coordinate. Pair those quadrature slots, discarding all internal state at exit and admitting an unstressed label with fresh memory. This is a quadrature of open inflow and outflow. A label exiting the patch is never used to supply stress to the opposite edge. The map does not model a complete revolution outside contact.

For r = 2 tan(kt/2)/k and c = k²/4 the exact arc is

    X(t) = X − ((d+kY)+2cXr) r/(1+cr²)
    Y(t) = Y + k (X−(d+kY)r/2) r/(1+cr²).

At k=0 use r=t. Solve all four quadratic boundary equations for the earliest outward crossing, including a possible excursion through a lateral edge between two interior endpoints. The tilt need not be divided out. A step ending on the edge persists until outward travel resumes.

Sample the positive tensor parabola vanishing on all four edges. Normalize the nodal weights to integrate the prescribed normal resultant exactly. The positive part of the depth chord with frozen normal speed has the normal impulse of the discrete gradient. Include its zero crossing in the time knots. Interpolate the strength on each piece, with zero at an exit or entry. Thus the integrated local bound is at most the trapezoid of its unweakened endpoints. Summing bounds gives |tangential impulse| ≤ μ N_mean h. Finite quadrature may underresolve pressure near an edge. A very short visit with zero pressure at both ends has zero traction in this approximation.

Use the chord midpoint arm (X,Y) for both relative velocity and angular impulse. With Ω the normal component of rotor angular velocity, the slip increment per unit time relative to the center is (Ω Y, −Ω X). The dual moment is X f_y − Y f_x. Use the center and rotor Jacobian transposes on these same resultants. Reuse only the path plan during a carcass solve. Every outer velocity trial regenerates it from the unmodified accepted state.

Pressure can jump at the change of frozen normal speed between consecutive accepted steps. On the same persistent points at fixed total shear displacement, the energy drop on return to the new bound is mechanical plastic work in the massless idealization. Report `pressureReturn` as a subset of `plastic`, never sum it twice. Its finite-step path and memory approximation still need refinement. There is no remap, limiter, or elastic energy at the outgoing edge. Zero values for these terms do not establish zero time error. Co-rotating stress components, fixed footprint, thin-disk support and free steering remain assumptions. This work does not resolve the finite-rotation objectivity question.

## Reproduction on Node v24.24.0

Run `node test/r6-brush-material.mjs`. For 12000 random arcs including 87 lateral wraps the largest position discrepancy against reversal or the independent circle formula was 2.32e−14 m. A centered difference of the area Jacobian on 1200 cases gave max |det−1| = 2.39e−9. The integrated positive-depth chord differed from its specified 2200 N mean by at most 2.83e−10 N. The 12000 compliance comparisons gave max growth 7.11e−15 √J.

Independent rolling solution at constant 10 m/s, 3000 N and .32 m/s slip with no weakening. After one pass the stress at normalized coordinates u,v is min(Au, Bu(1−u)), A=Kx s L/V and B=36 μ N v(1−v). Integrate analytically in u and by 65536 midpoint samples in v. The reference is 1929.646856 N. At 128 steps per pass the force errors for 8×4 through 64×32 are 106.339, 25.754, 4.667, 1.206 N. At 16×8 the time differences for 8 to 128 steps versus 512 steps per pass are 14.769, 4.892, .248, .0614, .0146 N. Across these and the oblique/contact tests (3044 steps) max work and balance errors were 1.98e−15 and 3.80e−14 J.

On tA, nx=32 and two equally loaded lateral ordinates, compare mechanical plastic work with the independent .7835606183 J plus .0001012189 J jump. With two independent Gauss phases the errors at .5, .125, .03125, .0078125 ms are −.01133, −.001103, −.000326, −.000275 J. A single midpoint phase gives −.01003, +.000198, +.000964, +.001015 J. The midpoint sequence has cancellation followed by a spatial floor. Monotonic convergence against the continuum under time refinement alone is not universal.

Run `node test/r6-moving-17-gradient.mjs MODE [m]`. Modes material and constant test 0.8 s at 8 m/s with brake switch at 0.4 s, 8×3 points per wheel, split .4. Requested steps 200,400,800,1600. Each trial uses m times the requested step divided by .5 ms as its number of brush subdivisions, also on shaft retries. m=2 and 4 resolve at most .25 and .125 ms. The brush rates and loads are derived from the same coupled vehicle interval. Both simulations use identical physical inputs at both resolutions.

| law | brush max ms | plastic at 4 / 2 / 1 / .5 ms (J) | 4 vs .5 | accepted |
|---|---:|---|---:|---:|
| cascade | .25 | 13391.708 / 13388.946 / 13378.824 / 13379.098 | .0943% | 3008 |
| cascade | .125 | 13353.161 / 13350.609 / 13340.605 / 13340.852 | .0923% | 3008 |
| constant | .25 | 8816.569 / 8814.866 / 8804.977 / 8805.402 | .1268% | 3007 |
| constant | .125 | 8812.881 / 8811.064 / 8801.292 / 8801.607 | .1281% | 3008 |

One brush update per vehicle interval still yields about 5.6% change for the cascade. With the separate refinement the .5% test passes, but successive differences are irregular and the cascade still changes by .29% when only the internal step is halved. A short spatial study (mode material-space, ±8 m/s, 32 ms, 8×3 to 32×12) at 1 ms gives plastic work 69.91 / 71.08 / 71.53 J forward and 45.90 / 46.90 / 47.63 J reverse. The 8×3 time study cannot certify spatial convergence. Mode long retains the old fixed grid as a diagnostic control.

Mode landing now separates state peaks after the first update from interval-mean secant loads. In the preloaded run the raw first-sample peaks at 1 and .5 ms differ by 5.68% because they sample different times. Compare the common window starting at t=1 ms (17011.27 vs 17014.81 N), excluding the known initial peak. The initially airborne tilted landing has state peaks 8930.77 and 8931.38 N. Both are tested directly. No production or controller behavior is changed.

Across both m values and both laws, per-step errors in the independent world reconstruction stayed below 1.35e−11 N s (P), 6.27e−11 N m s (L) and 7.34e−11 J. Maximum cumulative energy imbalance was 2.47e−9 J, interface mismatch below 1e−8 N and no measured capacity excess. Reusing the external tB long audit with only the fixture switched to the material option at m=2, and no instrumentation or extra probes, reproduced both endpoint plastic totals at 4 and .5 ms. Its maximum errors were 1.22e−11 N s, 4.58e−11 N m s and 5.61e−11 J. Both audits still share the computed tire force and stored tire energy.

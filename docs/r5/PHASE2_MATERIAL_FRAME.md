# Material frame, work and independent inflow

Research only. Base e48ea4b8722d6019f44637a2de32af7e617144f6, tree 0982f0d7fba48f02d2e8529be0148d8ca4c50a66. The third external audit used Node 22.23.5. On Node 24.24.0 its t1d-dt (30 lines), t1a-kinematics, t2-unload, t3-laws and t3c-peak2 outputs reproduced on the base. All measurements below concern idealized materials. Matching an individual car is outside this acceptance test.

## What the old calculation tests

A fixed inner step in the old vehicle refinement isolates the vehicle discretization. It cannot bound material time error or quadrature error. The original constant-strength chord also returns the terminal stress in the final normal direction throughout the sliding increment. This is a first-order approximation when the normal turns. In audit case F at 64 by 24 and 2 ms, replacing that increment with the two-normal update below, holding the old frame, gave Fy 367.86 N against the audit's 371.39 N (0.95% error, previously 10.3%). Fx and Mz still need separate checks.

## Kinematic assumption for the rotating experiment

Let J(x,y)=(-y,x), r be the position of a bristle root relative to the support, and d the displacement from the root to its tip. Use the fixed road plane. A material basis enters aligned with the support axes. It turns relative to them at twist = roll sin(camber) while a label stays in contact. Its spin relative to the road is Ω = yaw + twist. Incoming material has zero strain. The rectangular patch, fresh inlet, constant dimensions, parabolic pressure and uniform carcass translation remain assumptions.

The optional tread scheme ties the anisotropic stiffness to this material basis. This is a new hypothesis. Rotating the displacement at Ω but keeping the stiffness in the support axes would describe a different material in camber. Let s denote minus root velocity, including local spin and the relative carcass translation, expressed in the material basis. For f = K d, plastic slip rate p' and stored energy U,

    d' = s - Ω J d - p'
    U = d · K d / 2
    U' + f · p' = f · s - Ω (d × f)
    -Ω (d × f) = Ω (kx - ky) dx dy.

The wheel receives both r × f and the couple d × f. The latter is required even though the tip is massless. The couple is conjugate to the same Ω in the contact Jacobian. The sign can be checked by holding the tip still and rotating the root frame. Adding a signed residual to dissipation would hide a missing moment. The reported spinWork is part of the existing wrench work.

## Discretization and checks

Use a midpoint orientation for s and the reaction. Treat the spin by a Cayley update. Split the elastic prefix at the crossing of the affine pressure envelope. On a sliding arc of length T, the displacement increment has the form

    d1 - d0 = T s - T Ω J dmean - (a f0 + λ f1)
    a = positivePart[T f0 · K(s - Ω J d0) - |f0| (D1 - D0)] / (2 f0 · K f0).

Set a=0 at zero initial stress. The half-step normal comes from differentiating the active constraint |f|=D. Solve for the nonnegative terminal multiplier λ so that the terminal stress is admissible and λ (|f1|-D1)=0. For b=Ω T/2 the matrix on f1 is (I+bJ)K⁻¹+λI. Its symmetric part is positive definite when b²(kx-ky)² < 4 kx ky. In that range differentiating |f1|² gives a strictly negative derivative for nonzero right hand side. The coercive bound |rhs|/D1 brackets the root. Split a segment if the positivity test fails or the mean traction would do negative plastic work. At D1=0 take zero terminal traction and recover slip from kinematics. At a genuine load jump retain the existing closest-point return and account for the full spring drop once.

Using fmean = K dmean gives the exact quadratic storage difference when dotted with the displacement increment. The same fmean goes into impulse, plastic work and dmean × fmean. This identity provides no error bound on a sliding trajectory. In particular, the elastic crossing search assumes a single outward crossing in the resolved tail. It cannot guarantee detection of every interior excursion under arbitrary rotation. The nonexpansiveness proof for a single closest-point projection does not automatically carry over to this two-normal map.

The new resolution object is opt-in. The chord scheme retains the old stress rule. The normal scheme changes the normal integration alone. The tread scheme also transports material axes and returns their couple. Both new schemes require a rate-independent material (weakening none, ratio 1). No weakening coefficient changed. Local growth in the separate two-stage law at the nominal pressure peak remains an open property of that material. Its sign cannot be inferred from a coarse time step.

The maximum duration, two dimensionless displacement bounds and the angular bound determine a minimum subdivision count. With a=L/2 and b=W/2, bound |X'| by |tread|+b|twist| and |Y'| by a|twist|. The specified travel limits the displacement as a fraction of the full dimension. The angle limits both |twist|T and |Ω|T in radians. These are resolution controls, with no prescribed force or vehicle response. The optional lattice is an equal-weight quadrature comparison with reflection symmetry. It is not a convergence guarantee.

## Load sampling and state memory

For a continuous history the outer solver can provide its actual two endpoint loads. Reconstruct a nonnegative piecewise linear path over the positive part of the depth chord. For mean m over that part and endpoint loads l,r, use two ramps of relative width w=min(1/2,m/(l+r)), with w=1/2 when l+r=0. Their common interior height is (m-w(l+r)/2)/(1-w). The endpoint triangles consume at most half the integral. This interpolant preserves the exact normal impulse, is exact for a linear load, and introduces no negative pressure. It is a numerical reconstruction, not a unique normal history. A strictly zero mean forces zero load almost everywhere, so incompatible positive endpoints cannot be preserved in that limit.

A real instantaneous drop and samples of a continuous unloading are distinct inputs. Both relaxation rates are bounded by 2/τ. A drop of duration ε changes either state by at most 2ε/τ, however large the slip speed. A staircase has a singular slip measure at its jumps. Its memory need not tend to that of an absolutely continuous ramp. Counting this slip as a finite rate over an arbitrary solver step would change the constitutive law. Supply continuous endpoint samples for smooth loading. A memory that responds to a plastic slip atom would require a different state equation.

In the 2 ms, 3000 to 1500 N, fixed-displacement diagonal case, a same-method 4096-window comparison gave (z,w)=(0.829708,0.509274). With 256 windows it was (0.829947,0.509278), maximum relative difference 0.029%. True staircase inputs kept (1,1). No resolution-independent equivalence between the two inputs is claimed.

## Independent steady reference

The comparison integrates flux times residence time from all physical inflow faces. For forward speed V and q=sin(camber)/R ≥ 0, the invariant is (1+qY)²+(qX)². Split the front edge at the trajectory grazing the top. The bottom and top inlets have normal flux V q |X|. Integrate to the first exit without recycling. Use exact free spin, independent small-step backward projection by scalar bisection and the analytic pressure integral. This shares the chosen continuum equations but no production path, return map or pressure normalization code. It covers steady forward rolling only.

The direct runs used 128 by 48 midpoint labels, 3000 N, 1 ms outer intervals, inner limit 0.25 ms at 8 m/s and 1 ms in H and I. The fine inflow used 192 two-point strips and 6400 samples per nominal traversal. Reference change compares 96 strips and 1600 samples. The component error denominator is max(1, absolute reference) in N or N m. All 15 denominators in this table exceeded 1.

| Case | V, camber, slip x/y, yaw | Steps, averaged | Reference Fx, Fy, Mz | Max component error | Reference change |
|---|---|---|---|---|---|
| B | 8, .05, 0/.3, 0 | 350, 200 | 1.158, 1657.38, -47.480 | .217% | .159% |
| D | 8, .05, 2/0, 0 | 350, 200 | 3299.21, -31.718, -2.073 | .090% | .181% |
| F | 8, .30, 0/.3, 0 | 350, 200 | -40.030, 371.253, -111.866 | .091% | .055% |
| H | .5, 0, 0/.05, 2 | 900, 450 | -104.910, -180.314, -153.524 | .326% | .413% |
| I | .2, 0, 0/0, 3 | 2250, 1125 | -189.763, -644.918, -156.156 | .118% | .178% |

Across those 4200 steps the largest patch balance was 1.56e-13 J and the largest wrench-work difference 1.39e-13 J. The recorded positive capacity excess was zero. The reference change is a sensitivity estimate, not a rigorous continuum error bound. Separate normal-frame B,D,F comparisons had maximum error .238%.

Free elastic spin in both directions at 3 rad/s for .25 s reduced the terminal force errors by a factor above 3.99 per halving from 16 to 128 steps. Maximum isotropic norm change was 1.32e-11 N and signed rotational power error 1.14e-12 W. In 20000 seeded material and load cases the maxima were 4.27e-14 J for balance, 9.10e-13 N for capacity, 2.73e-12 N for integrated mean-load error and zero negative work.

```sh
node test/r6-material-objectivity.mjs
node test/r6-material-inflow.mjs tread grid BDF 128 48
node test/r6-material-inflow.mjs tread grid HI 128 48
node test/r6-material-inflow.mjs normal grid BDF 128 48
```

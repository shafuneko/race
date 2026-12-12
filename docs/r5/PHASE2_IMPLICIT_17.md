# First-order simultaneous moving reference

Base fa0975a7c4ca5ea45457cee52cf49302f0be13d2. All six parent workflows succeeded. New research entry point `implicitStep17` in `test/research/moving-17-implicit.mjs`. Existing split integration remains separately runnable. Tests use the optional movingPaths law and translational carcass. No changes to release or controls.

## Discrete equations

Unknown v contains the **end** world translation and angular velocity, four guide rates, five relative rotor rates and two steering rates. Translate and advance relative coordinates by h times the corresponding components. Left-multiply the old attitude by the unit quaternion for the rotation h ω₁. All masses, inertia tensors, Jacobians, support positions, normal forces and patch axes are rebuilt from this same trial endpoint. Hunt–Crossley uses the new geometric depth and closing speed. Exactly that normal force sets the friction capacity. Use the path-integrated average tangent wrench with this velocity held fixed. The nested massless carcass solve uses q₁=q₀+h u and F̄=K q₁+C u. Brush data and carcass history are regenerated from the unmodified input at every residual or Jacobian query. The local weakening law is still lagged.

For a point mass with momentum p, world position x and Jacobian J, assemble J₁ᵀ(Δp−h m g). For an angular constituent use G₁ᵀΔL, L=I Ω, including body, engine, carriers and rotors. Add guide spring and damping impulses, subtract actuator and normal/tangential generalized impulses. The first three rows impose the total linear impulse law. In the body angular rows add the orbital contribution Σ Δx×p₀ for all translating masses, including the sprung mass. This follows exactly from

    Δ(x×p) = x₁×Δp + Δx×p₀.

The endpoint lever in J₁ is relative to the body origin. Taking the moment of the translational rows about the world origin restores the remaining body-origin term. The orbital term is essential at finite h. No velocity rescaling or post-step momentum correction is used.

Call the resulting pre-shaft residual R(v). At each trial solve the shaft projection with M₁ and input v−M₁⁻¹R(v). The target v̂ satisfies M₁(v−v̂)=R(v)+Aᵀλ. Solve for v−v̂=0. The shaft box bound is |λᵢ|≤h capacityᵢ, with the endpoint relative speed Aᵢv in the projected stationarity test. This elimination is simultaneous at a root. It is local to one time step and does not prove global uniqueness.

The default outer solve uses good Broyden updates starting with identity on the velocity defect scaled by sqrt(diag M₀). Backtrack on the scaled norm, rebuilding by forward finite differences on stagnation. A separate Newton mode rebuilds every iteration. Both use the previous planar partial-pivot solve, now shared. Accept only if the **original** generalized impulse norm is below 1e-9 (mixed SI) and the shaft projected residual below 1e-10 N m s. The nested carcass tolerance is 1e-8 N. On exhaustion or invalid data throw without mutating the old state. No automatic change of h, constitutive parameters or tolerances. The shaft and carcass solves may themselves fail. These are research tolerances at the tested scales.

## Independent work terms

Dot the discrete equations with v₁. Let E include all kinetic, gravity, suspension, unilateral tire, brush and carcass storage. With actuator work W and the returned signed geometry terms G, the check is

    ΔE + physical dissipation + numerical losses + exported energy − W + ΣG = 0.

* Point masses contribute m|Δv|²/2 to numerical loss. Each angular constituent contributes ΔΩᵀ I₀ ΔΩ/2 and the signed term Ω₁ᵀ(I₁−I₀)Ω₁/2.
* Additional signed terms are ω₁·Σ(Δx×p₀), Σ m g·(Δx−h v₁) for translating masses and Σ k [d₁]₊(−h vn₁−Δd) for normal contact.
* For each normal spring, numerical loss is k([d₁]₊−[d₀]₊)²/2 + k [d₁]₊[−d₀]₊. HC damping is h(N−k[d₁]₊)(−vn₁). Use k Δs²/2 and h c ṡ₁² for guide spring and damper. Shaft dissipation uses Σλᵢ Aᵢv. Brush, carcass and outflow terms follow PHASE2_BRUSH_PATHS and PHASE2_MOVING_CARCASS.
* The state loss counter includes positive numerical terms and exported storage. Signed geometry is returned separately. No term is set equal to a measured balance residual. A small ledger residual does not imply small geometric error, small artificial damping or an energy-stable method in untested conditions.

## Direct Node v24.24.0 experiments

`node test/r6-moving-17-implicit.mjs` ran 395 accepted implicit steps. Four independent free vertical sliders with zero suspension force give 60 scalar impact comparisons (depth −2/0/10 mm, approach −4/−.5/0/1/5 m/s, h .25/1/4/8 ms). Maximum force difference 7.529e-9 N, speed 4.588e-12 m/s. A separate static preload solution remained exactly at rest. Free flight with drive and steer torque, no gravity or damping, used 310 steps over five 40 ms trajectories. Against the independent continuous acceleration formulation integrated by RK4 at 62.5 μs (640 steps), body velocity errors for h=4/2/1/.5/.25 ms were .013411/.006749/.003381/.001692/.000846 m/s. Angular-rate error fell from .002938 to .000188 rad/s. Absolute energy change after subtracting actuator work fell from 30.93 to 2.049 J. Free P and world L drift at most 9.635e-9 N s and 4.621e-8 N m s. Twelve pairs of one-step Newton/Broyden solutions (24 steps) differed by at most 7.216e-8 N per tire and 1.124e-10 in mixed generalized velocity norm. One forced exhaustion and 12 bad inputs rejected with unchanged inputs.

Run `node test/r6-moving-17-refinement.mjs MODE`. All drive/brake switch times align with step boundaries. Each accepted step reconstructs world P and L from physical constituents and external wrench using the endpoint support point, average force and distributed moment. It also checks actuator work, energy, shaft complementarity, pressure-limited force, weakening range and local virtual work.

| Mode | Runs | Steps | Max iterations | Max cumulative ledger residual, J | Max cumulative absolute geometry term, J |
| --- | ---: | ---: | ---: | ---: | ---: |
| time | 12 | 504 | 17 | 2.634e-9 | 2.1760 |
| space | 8 | 256 | 8 | 9.461e-10 | .2965 |
| joint | 8 | 240 | 14 | 1.973e-9 | 1.1514 |
| stress | 45 | 330 | 20 | 6.424e-9 | 12.9542 |

Over these 1330 steps and the 395 above, largest per-step linear and angular impulse discrepancies 8.559e-10 N s and 9.466e-10 N m s, absolute energy residual 6.845e-9 J including signed geometry, independent patch work error 7.390e-13 J, projected shaft residual 3.626e-12 N m s. Reported capacity excess zero for the **lagged** capacity used by the step. Input and iteration failure tests are additional to the 1725 accepted steps.

* Time. AWD ±8 m/s, 32 ms, brake after 16 ms, 8×3 cells, h=8/4/2/1/.5/.25 ms. Final body velocity differences between successive levels, forward .007293/.003635/.001871/.000917/.000466 m/s, reverse .005720/.003843/.001833/.000959/.000551. Peak absolute cumulative geometry term forward 2.1760 to .07411 J, reverse .34399 to .01894 J. Combined numerical terms forward 124.53 to 18.34 J, including brush unloading. Fixed spatial resolution retains dissipation.
* Space. Same inputs, h=1 ms, 4×2, 8×4, 16×8 and 32×16. Forward plastic work 40.755/47.903/56.303/61.947 J, reverse 22.992/30.057/36.400/40.239 J. The two finest grids differ by .001077 and .000544 m/s in terminal body translation. Refinement is not monotone for every observable.
* Joint. Same grids, h=4/2/1/.5 ms. The two finest differ in body velocity by .001060 and .000845 m/s and in plastic work by 6.610 and 4.576 J (forward/reverse). Spatial convergence of dissipation remains unresolved.
* Stress. 16 ms, ±45, ±.01 or 0 m/s, split 0/.4/1, banks −.06 or .08 rad, h=1/4/8 ms. The largest geometry discrepancy occurred at +45 m/s, 8 ms, AWD. Only two steps at this extreme. No long-duration stability or uniqueness claim.

The moving support still uses straight guides with camber gain, ideal front steering coordinates and a nominal disk lever. There is no measured linkage, shaft compliance, finite-width footprint or tire calibration. Numerical agreement for these synthetic equations does not establish their physical validity.

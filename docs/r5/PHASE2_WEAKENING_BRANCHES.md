# Independent review requested — local weakening can have three sliding rates

Parent debc7115afa9afc4abe98c2f158842935c7887b6. The new tests reproduce a constitutive ambiguity common to the old and new discretizations. They intentionally do not choose a branch or alter coefficients. The finite lagged return is deterministic for a given state. The issue concerns the continuous rate law implied by taking the lag to zero.

## Derivation

Consider a stationary tread at positive scalar yield under constant base capacity B=μ N p, where p has mean one. For many cells B is a force density in the normalized patch coordinate and actual cell force is divided by cell count. Let f=B[r+(1−r)z], imposed slip s, plastic rate v≥0, brush stiffness K, weakening time τ and g(v)=1/(1+(v/v₀)²). The assumed continuous equations are

    ḟ = K(s−v) = B(1−r) ż
    τ ż = g(v)−z
    v + A g(v) = s + A z,    A = B(1−r)/(Kτ).

With u=v/v₀ the derivative of the left side is 1−(A/v₀) 2u/(1+u²)². The maximum of the last fraction is 9/(8√3) at u=1/√3. Therefore the positive-rate map is strictly increasing below Bcrit=(8√3/9) v₀ Kτ/(1−r). Above this bound some right sides give three roots. In vector sliding at direction m=f/|f|, take the normal component of ḟ=K(s−vm). The effective stiffness is mᵀKm. A prescribed pressure derivative affects the right side. Using the smaller principal stiffness gives a conservative monotonicity screen. Exceeding this threshold alone does not show multiplicity in a vehicle trajectory.

Use inherited longitudinal K=1.2e6 N/m, τ=.005 s, v₀=.25 m/s, r=.75. Set A/v₀=125/63, z=1, s/v₀=13/126. This constructs B=11904.7619048 N, Bcrit=9237.6043070 N. At t=0 the dimensionless equation factors exactly as

    (u−1/7)(u−1/2)(u−13/9) = 0.

The rates .0357142857, .125 and .3611111111 m/s all satisfy normality and positive plastic power f v. Since each root is simple, each extends locally to a solution of the rate equation for z. Each obeys f s = d(f²/(2K))/dt + f v. Energy, cap and root residual tests cannot distinguish them.

## Independent limiting experiment

Run `node test/r6-weakening-branches.mjs`. Use one stationary cell with unit friction, constant B and s for 0.25 ms. Integrate z independently by RK4 with 256 and 512 steps, solving the rate equation on each outer root interval by bisection at every stage. Terminal forces matched between refinements within 1e-8 N. The reference limits are 11901.941625 and 11811.001682 N, **90.939943 N apart**.

Compare two families of discrete histories. One starts at f₀=B. The other starts at the admissible previous load and stress B+δ, δ=K h (13v₀/9−s), and unloads to B. The previous load and initial stress differences both tend to zero with h. This is a sensitivity test of converging input sequences, not two results from identical finite-step inputs. The analytic factorization above establishes the multiple instantaneous solutions separately.

| Steps per family | Initial difference, N | Terminal difference, N | Max distance to respective reference, N |
| ---: | ---: | ---: | ---: |
| 8 | 12.574405 | 81.991668 | 9.608734 |
| 32 | 3.143601 | 88.964931 | 2.136778 |
| 128 | .785900 | 90.470025 | .510090 |
| 512 | .196475 | 90.824213 | .125756 |
| 2048 | .049119 | 90.911125 | .031323 |

Local Node v24.24.0. Upwind, linearRemap, paths and movingPaths give these results to displayed precision. Across 21,824 discrete steps the maximum energy error was 2.973e-14 J, excess over the used lagged bound zero, maximum excess against the newly updated z bound 12.497 N. This stationary example excludes errors associated with advection, trajectory coupling or steering.

## Is this regime relevant to the synthetic vehicle?

Run `node test/r6-weakening-screen.mjs`. The same 32 ms forward and reverse AWD inputs as [the implicit reference](PHASE2_IMPLICIT_17.md), 8×3 cells per tire and h=1 ms, give the following counts over positive-load cell samples. These 64 repeated steps are additional diagnostic executions, not new driving scenarios.

| Speed | Samples | B above sufficient monotonicity threshold | Stored endpoint above updated z capacity | Largest relative excess |
| ---: | ---: | ---: | ---: | ---: |
| −8 m/s | 1560 | 502 | 276 | 3.466% |
| +8 m/s | 1560 | 536 | 350 | 3.359% |

The screen uses min(Kx,Ky) and tests both endpoints of each stress polynomial. No excess was observed against the lagged capacity used during integration or the unweakened limit. Stored stress can exceed the capacity implied by the new z until the next projection. Maximum excess in normalized force density was 154.416 N. This is a local state discrepancy, not a measured excess in whole-tire force. Neither count identifies which root a real tire follows.

## Review scope and decision

1. Re-derive the continuous compatibility relation and inspect whether the lagged scalar has a defensible material interpretation under pressure changes. A particular nonlinear solver or smaller time step does not supply missing material physics. Selecting a rate branch, adding a new state or changing the weakening function needs physical justification and transient traction, unloading and recovery data.
2. Review [path integration](PHASE2_BRUSH_PATHS.md) and [support motion](PHASE2_PATCH_FLOW.md), especially co-rotation of anisotropic stress, footprint edges, pressure-step work and the nominal contact lever. The two-dimensional kinematics do not select a constitutive transport law for a deforming tread.
3. Check the orbital and inertia terms in [the simultaneous solver](PHASE2_IMPLICIT_17.md). The signed geometric energy defect and grid sensitivity of plastic work remain material. Longer trajectories, measured suspension linkages, compliant contact geometry and convergence across stick and separation events remain open.

Local legacy regression included 54 planar cases with 31,500 steps and paired fixed/Newton/hybrid trajectories of 31,500 steps per method. In the separate adversarial planar suite fixed iteration still completed 43/72 and failed to converge in 29. Newton and hybrid completed 72/72 each. No invalid accepted steps or rollback failures. The moving upright, shaft, history and carcass suites repeated 2100/2520/2340/2340 steps respectively. These results support the numerical audit only. No real tire or complete vehicle validation has been performed.

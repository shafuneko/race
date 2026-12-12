# Discrete gradients for the moving 17-velocity reference

Research response to F3 and F4. Select `gradientInterval17` explicitly. The endpoint solver is still available with unchanged defaults. This work changes the **time discretization**. It retains the straight guides, prescribed camber gain, disk support, co-rotating brush and shaft graph. No speed correction, state rescaling for energy, artificial damping or extra external wrench is applied. The new integration of the conservative subsystem is symmetric. No second-order claim is made for stick transitions, changing topology, brush history transport or the full dissipative system.

## Coordinates and exact differences

Let X be the total center of mass in world space, R the body rotation, s the eleven internal coordinates, v=(V,ω,u) the world COM velocity, body angular velocity and internal rates. Remove sprung translation by the Schur complement of the total mass block. The kinetic energy becomes vᵀ M(s) v / 2, with no dependence on X or R. Momentum m=M v consists of world P, body angular momentum Π about the COM, and the generalized internal momenta. Transform physical velocities back using the actual endpoint mass center. Bars below denote arithmetic means. Use

    ΔX = h V̄,   Δs = h ū,   R₁ = R₀ cay(h [ω̄]×)
    ΔT = v̄·Δm − v₁ᵀ (M₁−M₀) v₀ / 2
    ΔΠ + h ω̄ × Π̄ = h τ
    Δm_internal = h (Q_internal + G/2)
    G·Δs = v₁ᵀ (M₁−M₀) v₀.

The last identity follows by symmetric product differences of each translational and rotational bilinear form, holding both velocities fixed. For a wheel with carrier rate C and spin rate f, the angular form is

    (Iu+Ip) C₁·C₀ − Ip (a·C₁)(a·C₀) + Ia (a·C₁+f₁)(a·C₀+f₀).

Here both carriers and the axle a are evaluated at the same configuration for each bilinear evaluation. The identity a·C = a·ω + sin(camber) steerRate eliminates camber-axis spin. Use exact sine/cosine differences with sinc at zero. Motion of the common COM offset cancels in the translational derivative by zero relative momentum. No division by a vanishing joint displacement is required. Gyroscopic work is zero. Spring forces use mean extensions, including the carcass. For uniform gravity the only generalized force is the total weight at the COM.

## Discrete contact point and wrench

Write A=(R₀+R₁)/2, B=A⁻ᵀ, C=cof(A). Cayley gives ΔR=h A [ω̄]×, so Δ(RΠ)=h A τ. Also (B ω)×(C r)=A(ω×r). The discrete center velocity is V̄+A(ω̄×r̄+Δr/h), where r is wheel position relative to the COM in body coordinates. Its effective world lever is C r̄. This is a secant lever for impulse and work, distinct from the physical endpoint lever.

For axle a in body coordinates let γ=n·R a, β=|n×R a|, with unit road normal n. Then Δβ=−(γ₀+γ₁) Δγ/(β₀+β₁). For radius b the offset used in the point Jacobian is

    b [(γ₀+γ₁) C ā − 2 n] / (β₀+β₁).

The angular map is B applied to body angular velocity plus relative joint rates. Composition of yaw and camber rotations gives the relative Cayley vector per unit time. With d and c the **half increments** of steer and camber it has terms e_y tan(d)/d times steer rate, and the mid-steer Z axis times tan(c)/(c cos(d)) times camber rate. Spin adds ā times the wheel rate. Reject singular charts. These maps give Δdepth=−h n·Jv̄ exactly and transform all distributed traction couples into the world torque about the effective point. The effective contact geometry converges to the ordinary disk geometry for smooth motion.

Use the divided difference of k max(depth,0)²/2 for normal elasticity, including entry and exit. Multiply by max(0,1−α vn) for Hunt–Crossley and record the nonnegative damping work. The brush still sees a frozen step load. The normal secant does not resolve an entire contact and release inside one step.

## Shaft work and step rejection

All 17 endpoint velocities, positions, normal forces, brush, carcass and shaft impulses are coupled through one nonlinear root. Broyden with Newton rebuilds uses the end mass metric to eliminate the shaft box problem. Accept only when the original momentum norm is below 2e−11 and the friction projection residual below 1e−11. The graph uses endpoint slip s₁. Thus the endpoint estimate λs₁ is nonnegative to tolerance. The actual discrete shaft work removed is λ(s₀+s₁)/2. Keep the difference λ(s₀−s₁)/2 explicitly as signed shaftQuadrature. Neither quantity is an exact integral of heating through a lock event.

A reversal can give negative removed work despite an admissible endpoint. One banked trial gave −.33570 J in a single link. The interval driver rejects any trial with link work below −1e−10 J, recursively integrates both halves from accepted states and exposes every accepted substep, rejection count and worst trial. It throws at depth 24. No rollback state is reused after a rejected evaluation. This resolves the tested negative-work events to tolerance. It gives no exact time of stick onset and does not guarantee global uniqueness.

## Verification with Node v24.24.0

Run `node test/r6-moving-17-gradient.mjs MODE` with each of the five modes below. The original world-coordinate kinematics reconstruct P, world-origin L and E at every accepted endpoint. Compare with actual external forces and effective world levers. Energy closure includes the full discrete shaft work and separate patch losses, with **no fitted geometry remainder**. The mixed-coordinate velocity norm below is a convergence diagnostic in consistent SI units, with no single physical dimension.

| Mode | Requested | Accepted substeps | Rejected trials | Main conditions |
|---|---:|---:|---:|---|
| smooth | 2370 | 2370 | 0 | smooth loaded flight, vertical equilibrium, oscillator, restitution and reversal |
| mechanics | 5600 | 5600 | 0 | 4 s each about x and y, 10, 5 and 2.5 ms |
| drive | 496 | 535 | 39 | ±8 m/s, 32 ms, 4 to .25 ms |
| landing | 1350 | 1360 | 10 | three initial conditions, 120 ms, 4 to .5 ms |
| stress | 330 | 380 | 50 | five speeds up to ±45 m/s, three torque splits and stepsizes, banked |

Additional smooth checks include 400 randomized mass identities, a Newton comparison, forced failure and malformed face pressure. These checks are outside the trajectory counts. The coupled tests use the optional two-stage memory with longitudinal face pressure. Maximum per-step P and L errors were 2.78e−11 N s and 2.39e−11 N m s. Maximum absolute energy imbalance 1.33e−9 J per step, 2.41e−9 J cumulative. Peak cap excess 1.82e−12 N, interface residual below 1e−8 N, minimum accepted link work −1.45e−12 J. At most 17 root iterations on accepted steps and five bisection levels. These are observed bounds.

* At 40 ms compare torque-driven flight with independent continuous world equations integrated by RK4, 640 and 1280 steps differing by 9.20e−13. Errors at 4, 2, 1, .5 and .25 ms were .00549522, .00137612, .000344174, .000086053 and .000021514. Orders 1.9976 to 2.0000. Time reversal error 3.77e−12, largest mass identity residual 1.88e−10 J. Newton and Broyden differed by 5.73e−13.
* The equilibrium with vertical guides and analytically computed preload stayed fixed. The symmetric undamped vertical mode has ω²=k(1/m+4/Msprung) and midpoint phase increment 2 atan(hω/2). Maximum phase-law travel error 3.51e−16 m over 1 s. Maximum continuous displacement error .002607, .000657 and .000165 m at 5, 2.5 and 1.25 ms. Free sliders striking at 3 m/s gave restitution .46442518 at .25 ms against analytic .46441486. Error fell from .002610 at 4 ms to .00001033.
* At 5 ms the near-intermediate-axis case (1.5,.02,.02) rad/s had maximum energy deviation 1.45e−10 J over 800 steps and L drift 1.01e−9 N m s. The reviewed endpoint scheme lost 3.67334 J. Also redirected the supplied tD free-rotation test to the new equations. Its centered velocity difference with 1e−6 s spacing reported final energy change −1.01e−7 J and L drift 8.58e−7 N m s. The latter **exceeds** 1e−7. Repeating the independent reconstruction with Richardson extrapolation of 1e−4 and 5e−5 s spacings gave −1.66e−9 J and 1.95e−8 N m s. Across both axes and all three stepsizes the extrapolated maximum energy error was 4.08e−8 J and L drift 2.73e−8 N m s. This sensitivity is why both analytic world kinematics and the differenced cross-check matter.

### Impact sampling

The review's rolled 0.62 m, −1 m/s, .12 rad initial state already has two loaded wheels at depths .038301 and .058323 m. The initial peak is 19129.96 N. The original sampling loop omits t=0. Preserving that convention gives 17011.27 and 18034.80 N at 1 and .5 ms, a **5.68% discrepancy**, still over 2%. Counting t=0 gives a common maximum but tests only the initial preload. Raising the same tilted body to .745 m starts all four wheels clear, with minimum clearance .066677 m. This separate landing produced 8931.23 and 8931.61 N, a .0043% difference. The original four-wheel drop at .66 m, −1.5 m/s gave 12017.11 and 12020.98 N. None is an empirical impact validation.

### Dissipation sensitivity

| Speed | dt | Accepted / requested | Endpoint estimate J | Mean-slip work J |
|---|---:|---:|---:|---:|
| +8 | 4 ms | 13 / 8 | 1246.737 | 1259.388 |
| +8 | .5 ms | 64 / 64 | 1255.423 | 1257.165 |
| −8 | 4 ms | 13 / 8 | 1263.240 | 1274.326 |
| −8 | .5 ms | 68 / 64 | 1271.922 | 1273.431 |

Both estimates include plastic work and suspension, normal and carcass damping. Both exclude release, numerical remap and outflow. Only shaft quadrature differs. The endpoint definition from the audit changes by .692% and .683%, above .5%. The discrete work based on mean slip changes by .177% and .0703%. Passing the latter comparison does not certify the physical split. The macro steps are not uniformly the accepted steps. The constitutive instability, repeated remap losses, changing footprint, objective transport and real-world measurements remain open. Independent review of the contact secant, shaft sign transitions and work partition is needed before any adoption.

## Longer observation window

Run `node test/r6-moving-17-gradient.mjs long` locally. This optional diagnostic extends the free x case to 12 s at 5 ms on 8×3. In 2400 steps the maximum instantaneous energy deviation was 3.31e−10 J, P drift 3.20e−12 N s and L drift 1.01e−9 N m s. The driven case uses the original flat 8×3 synthetic vehicle, +8 m/s, torque split .4 and the same commands as drive. The switch occurs at .4 s in an .8 s trajectory. The actual accepted counts differ from the nominal counts because of the shaft work test.

| dt ms | Accepted / requested | End estimate J | Mean work J | Plastic J | Remap and limiter J |
|---:|---:|---:|---:|---:|---:|
| 4 | 205 / 200 | 30723.86 | 30818.52 | 13837.92 | 6.85 |
| 2 | 401 / 400 | 30614.44 | 30661.35 | 13598.31 | 8.94 |
| 1 | 802 / 800 | 30412.36 | 30435.48 | 13230.85 | 22.68 |
| .5 | 1600 / 1600 | 30303.74 | 30315.19 | 13054.07 | 36.45 |

The cumulative energy residual is at most 2.42e−9 J. Nevertheless the 4 versus .5 ms differences are **1.386%** on end-slip estimates, **1.660%** using mean-slip work, and **6.005%** on the plastic component. Neither estimate passes .5% over this longer interval. The absolute mean-work differences on successive refinements are 157.16, 225.88 and 120.29 J. There is no established convergence order. These trajectories use the original split lateral transport and fixed-grid reconstruction with face pressure. The persistent one-row comparison is not coupled here. The growing remap term accounts for only a fraction of the change in plastic work. Separating feedback through speed, steering, normal load and activation from constitutive and integration errors requires further tests at prescribed and coupled slips.

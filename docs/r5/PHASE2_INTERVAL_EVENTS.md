# Resolution and events after cb83c63

These checks concern the research solver only. Use Node v24.24.0. No wheel, body or shaft velocity is overwritten. A rejected trial discards its histories and both halves solve the coupled system again.

## N7 and N8 — convergence at high momentum

The previous fixed absolute 2e−11 norm failed for six of eight external tD-tol cases. Scaling by the final momentum alone is inadequate. In one additional 250 rad/s trial, one component of Mv was about 33125 while the sum of magnitudes of the terms was 2353537. Bisection alone reached a duration below 1 ns without resolving the cancellation.

Use a componentwise dot product roundoff estimate. For k nonzero matrix coefficients, u=2⁻⁵³, γ=k u/(1−k u), take bᵢ=γ Σⱼ |Mᵢⱼ vⱼ| at each endpoint. Require the Euclidean norm of the impulse residual divided componentwise by max(2e−11,bᵢ⁰+bᵢ¹) to be below 1, plus the existing absolute 1e−11 shaft projection criterion. This estimates floating-point cancellation in two dot products. It is not a bound on matrix construction, root location or truncation error. Check physical impulse and work separately.

An out-of-chart joint increment or exhausted default root solve triggers bisection. Invalid geometry, invalid data, explicit iteration limits and other exceptions propagate. A depth limit of 24 prevents unbounded refinement. Callers can inspect each rejection category.

`node test/r6-gradient-events.mjs` includes free rotation at (1,.3,.1) times 40,60,80,100 rad/s with wheel rates 200 rad/s, no gravity or damping, h=10,2 ms, 0.1 s each. All 240 requests completed in 301 accepted steps, 61 chart retries. Maximum cumulative drift from the initial invariants was 6.49e−11 N s, 1.26e−9 N m s and 3.36e−8 J. Peak raw residual was 2.92e−10, scaled norm .994. Replayed the external tD-tol cases. Also ran its 0.5 s large rotation cases at 10 ms. At 250 rad/s it took 533 accepted steps for 50 requests. The external reconstruction found cumulative drifts 7.67e−10 N s, 4.08e−8 N m s and 5.07e−7 J. This is an extreme numerical stress test. Free steering, unbounded guide travel and the absence of stops preclude interpreting it as a realizable vehicle.

## N9 — bounding a missed contact

On the interpolant from the discrete-gradient endpoint function, COM translation and joint coordinates are affine in t ∈ [0,1]. Write α=h|ω_mean|, φ=|Δsteer|+|Δcamber|. The Cayley angle 2 atan(t α/2) has derivative bounded by α and second derivative bounded by α². Thus ||R′|| ≤ α and ||R″|| ≤ 2α². For the body-frame wheel offset r from the COM, and wheel radius Rw, set

    M = 2α² max(|r₀|,|r₁|) + 2α |r₁−r₀| + Rw (2α² + 2αφ + φ²).

The first two terms bound the projected center curvature. The last bounds the curvature of the projected axle vector multiplied by radius. By the linear interpolation remainder for vector functions and convexity of the norm, depth is bounded above by (1−t)d₀+t d₁ + M t(1−t)/2. This avoids differentiating the projected axle norm near its pole. For two nonpositive endpoints, subdivide when this quadratic can be positive above position roundoff. This can produce false positives. It concerns the chosen interpolant, not a rigorous enclosure of the continuous dynamics.

The external manufactured chord with 0.2 mm clearance at both ends and 3.247 mm interior penetration now raises a risk flag. Three additional free-flight solves set the vertical speed so a coarse flight clears the plane at both ends. With the road active all three bisected, recovering positive normal loads at 10,20,40 rad/s. These cases check detection, not the convergence of impact peaks.

## N5 — interval-internal shaft slip

`gradientInterval17(..., torque, {shaftProbes:4})` compares the signs at the end and the number of reversals to a separate sequence of four trial solves, including intervals starting and ending in stick. Use 1e−9 rad/s only for sign classification. The probe never supplies the accepted solution. A disagreement, negative probe work or possible hidden contact requests a fresh bisection. This check is opt-in. The original mean-work check always runs. Finite sampling can miss events between probes, and agreement of signs does not ensure endpoint accuracy.

At +8 m/s, 2 ms requests, front LSD at t=6–8 ms, the coarse solve stuck in both fixtures. Four probes on the fixed grid gave −.113711 rad/s. With rejection, the accepted sequence has one reversal and ends at −.117478 rad/s (8 steps), versus −.117278 from 32 subdivisions. On persistent points the corresponding results are −.109594 (12 steps) and −.109440. Both agree on reversal count. Failure injection with an explicit single iteration leaves all inputs unchanged.

## N3 and N6 — material sensitivity

`node test/r6-material-spectrum.mjs --fine` supplies an independent scalar RK4 reference to the sliding state, eliminating the traction analytically. With the same nominal peak pressure, lateral velocity .25/√3 m/s, fresh memory at full yield, minimum plastic speed stays above .0316 m/s throughout 1 s. On the last .4 s, 500000 versus 1000000 steps differ in amplitude by 7.41e−6 N. The finer amplitude is 130.385609 N and the mean 7395.877187 N. At 2 ms, .25 ms, .125 ms, 31.25 μs and 3.90625 μs, relative amplitude errors are −94.59%, +3.22%, +2.04%, +.587%, +.076%. Passing an integrated vehicle work threshold at .25 ms therefore does not demonstrate resolved local oscillations.

The external dither script samples the terminal force. Reproduced −71.270 N at 64 kHz and 40 samples per cycle. Independently integrate the returned impulse for the mean over the last 20 ms of 40 ms. At 40,160,640,2560 and 10240 samples per cycle the mean differences are −71.403, −54.803, −53.284, −52.796, −52.703 N. The finest case (26214400 steps per arm) still differs by .679%. The input velocity oscillation has fixed amplitude 2 m/s even as its displacement decreases. No inference of loss of continuous dependence in a velocity norm follows. This is a prescribed local experiment. A measured contribution from the high-frequency part of an actual simulated vehicle trajectory remains open. No signal filter or friction change has been applied.

## Probe-enabled long trajectory

Use `node test/r6-moving-17-gradient.mjs material-events`. In the external tB long harness only the fixture and probe option were adapted. At 8 m/s, 8×3 points, split .4, 0.8 s with braking from .4 s, and internal step at most .25 ms, the 4 and .5 ms requests used 214 and 1616 accepted steps (14 and 16 rejected). Mechanical plastic work was 13390.942 and 13376.752 J, a .1061% difference. Independent maximum errors per accepted interval were 1.15e−11 N s, 5.30e−11 N m s and 5.94e−11 J. The external audit shares the brush forces and tire storage. Its optional additional hidden-event counter was disabled for these two runs. The probe comparison itself is part of the solver.

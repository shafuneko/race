# Independent audit response — F1 and F8

Reviewed base 48a52baf3045ef70879c82f47cbb8f8c7fbb4f5e, tree a967a192a0788fb7118a7563a38fabe7e85283fc. Node v24.24.0. The supplied review archive had SHA-256 ad0b8020fcbb630e907b33db389e4a567b605d67e5f9a249a340c46b094a5a72. Replayed the external tA (both), tB, tC, tD (traj, free x/y, guess) and tE tests on a clean export of the reviewed research modules. All 66 JSON records agreed with the supplied logs excluding elapsed time. The guess experiment applied the supplied one-line change to a private copy and redirected the absolute import to that copy. No audit files are required to run this commit's tests.

The original F1 counterexample is confirmed. At B=15000 N, K=1.2e6 N/m, z=1 and imposed s=.0125 m/s the instantaneous sliding equation has three simple positive roots. This is a transient compatibility condition. In a true steady sliding state the stress and state derivatives vanish, so v=s and z=g(s). The threshold permits multiple roots for some inputs, not all. The review's tD trajectory actually uses 32 ms for ±8 m/s and split=1 for the 45 m/s banked case. The tA work discrepancy at nx8 is .009247 J, not below .0001 J for all grids. The review correctly distinguishes numerical balance from a physical partition of work.

## Constitutive hypothesis, opt-in only

Select `weakening:'cascade'` with paths or movingPaths. The original lagged law, coefficients and all defaults remain. No driver assistance, preview or release code changed. A positive direct velocity effect is one possible remedy. Adding a positive logarithmic term to the current capacity at z=1 would immediately exceed B for v>0. Selecting an extra strength scale or changing the steady curve would require measurements. Instead test a two-stage causal memory preserving both the original equilibrium weakening curve and mean response delay. This is a **new material assumption**. It is a falsifiable research comparison, with no calibrated claim about rubber, thermal history or direct velocity strengthening.

Let g(v)=1/(1+(v/v₀)²), t*=τ/2. Transport both scalars along material paths, initialized at w=z=1. The proposal is

    t* dw/dt = g(v) − w
    t* dz/dt = w − z
    D = B [r+(1−r) z],     B=μ N p.

Two identical relaxation stages have impulse kernel t exp(−t/t*)/t*² of integral one and first moment 2t*=τ. Equal stages introduce no fitted time ratio. This preserves the first moment, not the original step response. Both states remain in [0,1]. At yield f=D m with |m|=1 and D>0, normality and d|f|/dt=m·df/dt give

    Ddot = Bdot [r+(1−r)z] + B(1−r)(w−z)/t*
    v = max(0, (m·K s − Ddot)/(m·K m)).

Inside the disk v=0. At constant B or for prescribed differentiable B, Ddot does not contain the instantaneous unknown v. The denominator is strictly positive for every direction. Hence the local sliding rate is single-valued at every positive load, with a locally Lipschitz vector field on a smooth active interval. At B=0 traction is zero and the code resets memory. A prescribed discontinuous unloading uses a unique compliance-metric projection. None of this proves global uniqueness across switches, recontact, coupled vehicle solutions or frictional instability.

Each visit advances z exponentially holding w fixed. The cap is interpolated from the entry value to this new value. Integrate elasticity up to its last intersection with this affine cone, then use associated endpoint return on the sliding tail. Update w exponentially with the regular plastic displacement rate over the visit. This is a first-order splitting. Both the endpoint projection and stored z use the same capacity, which is affine in z at fixed pressure. The accumulated w and z are remapped as cell averages and advected laterally too. Zero-duration load jumps exclude a finite-time weakening update. Their independently calculated storage release is reported separately as release, including on separation. It has no established allocation to heat. The legacy state[36] remains a cumulative accounting quantity that includes exports and numerical terms. A thermal model must not use it as dissipated heat.

## Local and coupled validation

Run `node test/r6-brush-memory.mjs`. At B=15000 N over .4 ms with s=.0125 m/s and a single first-step pulse to 1 m/s, the absolute terminal differences for m=10/40/160/640/2560 were 7.40010/1.96156/.496687/.124555/.0311625 N. Last observed order .99945. The old law gave 227.03164 N at m=2560. At B=4800 N the new gap was .009713 N. The two inputs are different for finite m. 27,280 patch updates across both laws. Maximum energy residual 3.787e-14 J. Against independent RK4 on the continuous sliding equations, worst force error .38708 N or .002581% of B across all refinements. 76,896 stationary checks at all cells on 8×3, 16×3, 16×8, 32×16, six load factors from zero to 3 and three directions gave a maximum force error 5.64e-10 N.

Four coupled runs, 128 steps, ±8 m/s, 8×3, 1 ms, flat with one substep and .08 rad bank with two. Zero updated-cap violations above 1e-8 N on 3120 loaded flat cell samples and on the banked runs. Maximum endpoint excess 9.10e-13 N. Maximum step P and L imbalance 2.17e-10 N s and 7.78e-10 N m s. Maximum ledger residual 4.06e-10 J including signed geometry. Repeated original path, moving-flow, implicit, branch counterexample, weakening screen and split history regressions.

## Stability is still a separate issue

Linearization about positive scalar sliding with A=B(1−r)/(Kτ) gives trace −2(1+A g'(s)) and determinant one in units t*. For s=.125 m/s a small activation disturbance decays at B=4800 N but grows at B=15000 N. Predicted real parts −195.2 and +240 per second. With 128/256/512/1024 steps over 5 ms a 1e-6 perturbation approached the independently calculated response. At high load the maximum normalized error fell from .1650 to .02143. This is a continuous instability of this candidate, even though the instantaneous equations have unique rates. Review transient tests with controlled normal loads, shear rate steps, reversals and recovery before choosing a constitutive law. Do not ship this candidate on the strength of the pulse test.

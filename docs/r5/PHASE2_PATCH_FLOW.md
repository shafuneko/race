# Moving support kinematics and two-dimensional transport

Parent fca3edd8298abe81742de5b1fce48451db889d15. Optional `transport:'movingPaths'` retains the thin disk, fixed road plane, rectangular tangent patch and co-rotating local stress components. It changes the material flow hypothesis for this candidate only. The public model, original absolute-axial comparator, default upwind, assist and review snapshot are unchanged.

## Derivation

Let f be forward, l lateral, n=f×l, axle a=βl+γn with β>0, and γ the sine of inclination. Resolve the **absolute** rotor angular velocity Ω into ψ̇ n + ι̇ f + ρ a. Then ρ=(Ω·l)/β, ψ̇=Ω·n−γρ. The geometric rim support is at the hub plus r=−R(βn−γl). Its velocity is hub velocity plus (ψ̇ n + ι̇ f)×r. The tangent basis itself turns at ψ̇ about n. At the offset x f + y l, subtract this moving patch point's velocity from the rigid material velocity and project tangentially. This gives

    dx/dt = −ρ (R + γ y)
    dy/dt =  γ ρ x

The flow has zero divergence. The hub translation cancels. Pure steer Ω=ψ̇ n gives zero renewal even for nonzero inclination. R Ω·a would include R γ ψ̇. At zero inclination the former longitudinal rule is recovered. The slip source still uses the **road-relative** material point velocity from Jv plus the uniform carcass correction. The difference matters for work. Steering can create shear even without renewal. A background comparison for two-dimensional cambered brush characteristics is [Romano, Bruzelius and Jacobson](https://research.chalmers.se/publication/521053/file/521053_Fulltext.pdf). The equations here use this repository's axis conventions and nominal disk geometry.

For fixed trial rates first translate lateral piecewise constant rows at each column center. Fresh material has zero stress and z=1. Preserve longitudinal polynomial coefficients by overlap. Two contributors A,B with weights 1−w,w lose w(1−w)U(A−B) on projection. Compute exit storage from the lost lengths of the original rows. Then integrate longitudinal paths including source, capacity changes, weakening and wrench at each visited cell per PHASE2_BRUSH_PATHS. The longitudinal cell index runs opposite f. Lateral loss and outflow are subsets of remap and outflow. This directional splitting is first order. In particular, the lateral arrival time within a substep is unresolved. Velocities and geometry are frozen for each trial and no physical in-plane rotation of stress relative to the patch is selected here.

## Node v24.24.0

* `node test/r6-patch-material-flow.mjs` differentiated geometric patch points independently in 2916 configurations, including bank ±.3 rad, inclination ±.8 rad, yaw, changing inclination, translation and spin ±40 rad/s. Maximum tangent speed discrepancy 3.451e-10 m/s. Old pure-yaw renewal reached .6456205 m/s at R=.3 m, |ψ̇|=3 rad/s. Zero in the constructed new pure-yaw case. 45 lateral sweeps, energy defect at most 1.874e-16 J.
* With slip suppressed in a manufactured tracer, exact motion is rotation about (0,−R/γ). For γ=.6, ρ=±20 rad/s, 5 ms, nx=ny=12/24/48/96 and 6/12/24/48 steps respectively, relative sampled L2 error 5.1803/1.3751/.5626/.2719 percent. 180 steps plus one stationary renewal check. This tests advection with interior compact support. The exact tracer does not reach the boundary.
* `node test/r6-brush-paths.mjs` repeated 21,144 patch steps. `TRANSPORT=movingPaths AWD_ONLY=1 DT=.001 node test/r6-moving-17-carcass.mjs` repeated 1500 parity steps plus 80 dynamic steps. Maximum local defect 2.810e-12 J, independent work error 1.599e-14 J, impulse defect 9.486e-10 J and split trajectory defect .013905 J.

The thin disk defines an instantaneous support, not a finite-width tread surface. Extending its rigid velocity to the tangent rectangle, co-rotating anisotropic components and neglecting feedback of elastic deformation on material coordinates are assumptions needing independent review. A real tread may deform, change footprint shape and rotate its stiffness relative to road-held bristles. No empirical validation.

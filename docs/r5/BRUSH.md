# R5d — unified contact law, steady-state research prototype

No runtime changes. The research model takes contact translation and tread speeds, not brake/throttle inputs or driving presets. It uses a parabolic pressure distribution and elastic adhesion with a Coulomb sliding region. For normalized contact length t, pressure is 6 Fz t(1-t); trial elastic shear is 2 C sigma t, where sigma = (R omega - Vx, -Vy)/abs(R omega). The resulting adhesion length fraction a = max(0,1 - norm(C sigma)/(3D)). The sliding region carries normal-load fraction 1-3a²+2a³. Integrate elastic shear over the adhesion region and orient sliding force along the force-producing slip vector. For isotropic stiffness this reduces to the classic cubic brush law. At nonzero translation and zero tread speed the model tends continuously to full sliding, with no brake-specific branch.

Sources:
- https://doi.org/10.1080/00423114.2022.2057335 (Eq. 30, isotropic steady brush law; transient model is more detailed)
- https://saemobilus.sae.org/papers/a-brush-model-based-semi-empirical-tire-model-combined-slips-2004-01-1064 (adhesion/sliding decomposition)
- https://doi.org/10.1080/00423114.2021.1893766 (distinct adhesion/sliding friction)
- https://api.projectchrono.org/development/wheeled_tire.html

Prototype simplifications: anisotropic adhesion slopes derived from current Magic Formula derivatives, isotropic sliding limit D=mu Fz, same friction for adhesion/sliding, no camber, spin, thermal dynamics, static equilibrium solver or transient carcass memory. This is a derived research approximation, not a reproduction of a published full transient model. Pure-braking curves are logged against the existing model, not required to agree. The candidate cannot replace production physics until transient behavior, rolling/standing contact, measured calibration, controls and whole-car trajectories have been evaluated. Do not use a pedal- or lock-mode-specific grip multiplier.

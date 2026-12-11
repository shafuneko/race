# R5f — adhesion versus sliding friction, steady surrogate fit

R5e passed 42 scenarios and 30,912 steps, with no positive discrete energy residual in the tested constant-stiffness conditions. R5f is a separate steady research law; the transient solver remains unchanged.

The local adhesion limit is Ds=mu_stick Fz and the sliding limit is Dk=mu_slide Fz, with 0<=Dk<=Ds. The adhesion length follows the static shear threshold; the sliding normal-load fraction uses Dk. The force contributions are summed without any pedal or lock-mode decision. The formulation assumes constant coefficients and an idealized pressure distribution; real rubber friction varies with speed, temperature, pressure, surface, etc.

The fit uses the existing Magic Formula as a surrogate, NOT measured data. Cx and Cy are retained from the initial MF slopes. Grid search adjusts two dimensionless coefficients relative to the present nominal D; pure braking, traction, lateral training data are separate from mixed holdout checks. Full slide is isotropic, so it cannot exactly reproduce an anisotropic legacy model. Report holdout error, not a claim of improved real-world fidelity. No runtime changes or measured calibration.

References:
- https://doi.org/10.1080/00423114.2021.1893766 (different adhesion and sliding coefficients, variable friction)
- https://doi.org/10.1080/00423114.2020.1774625 (local stick/slip conditions)
- https://doi.org/10.1080/00423114.2025.2501989 (fit rubber friction characteristics to flat-track measurements)

Next: a transient local friction law with a consistent stick/slip return and energy checks, including re-adhesion and chatter/time-step sensitivity. Carcass flexibility remains separate and requires calibration of effective relaxation length. 

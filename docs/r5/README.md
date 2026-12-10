# R5a — high-angle tire audit (diagnostics)

This is a fixed-contact experiment, not a human drive or measured tire validation.
R4.4a remains the baseline. The tire force law, slip saturation and relaxation length are unchanged.
The probe holds contact pose and wheel speed fixed at 20 m/s for 1 second and logs rear-wheel force, internal slip and direction error relative to the contact slip vector. The direction error is diagnostic, not an assertion that anisotropic rubber must behave isotropically. Exact sideways motion is also tested with two initial longitudinal deformation states.

Model references:
- Project Chrono handling tire models: https://api.projectchrono.org/development/wheeled_tire.html
- Development and analysis of the two-regime transient tyre model for combined slip: https://doi.org/10.1080/00423114.2022.2057335
- The Unsteady-State Response of Tires to Slip Angle and Vertical Load Variations: https://doi.org/10.3390/machines10070527

Do not retune force curves or relaxation lengths solely to improve feel. Further work: calibrate combined-slip and full sliding direction with reference data; study transport speed and bristle memory; test whole-vehicle drift trajectories. 

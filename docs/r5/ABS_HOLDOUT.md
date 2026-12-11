# R5 ABS selected candidate and holdout

Gain sweep passed: all ten settings met the exploratory constraints. Selected scale 2.2, tracking time .006 s, target cap .15. Mean remaining speed after 1.8 s across eight straight cases 6.72184 m/s vs 7.12671 legacy, 8.44976 off, 9.44824 initial. Zero lock fraction in the measured region (>4 m/s) and max straight yaw .05272 deg/s. The maximum individual straight path ratio to legacy was .99491, but this is a finite-time path metric, not stopping distance. This selection is in-sample; no claims of general superiority.

Set defaults only for opt-in R5 ABS. Add holdout cases: 10/30 m/s, mu .35/.8/1.2, full stop threshold .5 m/s, plus split friction, abrupt grip transition, brake release/reapply and coast parity. Split/transition results are diagnostic, not automatically accepted merely because finite. Existing handbrake tests retained. No public deployment, no TCS change, no tire changes. 

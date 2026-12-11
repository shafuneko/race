# R5 ABS gain sweep

Initial prototype passed 32 runs with zero straight lock fraction and exact handbrake parity. However it left more residual speed than the old controller in all eight straight tests. S15 dry forward at 1.8 s: off 3.126 m/s, old .510, new 4.290. The initial target may be too conservative given transient load transfer and force response. No adoption.

Sweep scale 1.1/1.6/2.2/2.8/3.5 and tracking time 6/12 ms; cap .15 for sweep, defaults remain unchanged. Compare identical 8 straight and 4 trail conditions against old and off. Screen for lock fractions <5%, straight peak yaw <5 deg/s and trail peak absolute beta <10 deg. Rank eligible settings by mean residual straight speed; log path ratio and trail metrics. This is exploratory tuning on the same scenarios, not out-of-sample validation or a guarantee of shorter stopping distance. No change to default control behavior, accepted tire physics, or published preview. 

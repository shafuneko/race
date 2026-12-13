# Mechanism sound: architecture and evidence

"Mechanism" means chamber volumes and firing schedule drive the valve/port flows and in turn the modeled intake/exhaust networks; not that output has been calibrated to production recordings. The reciprocating engines share a 720° four-stroke solver with a slider-crank volume model. Intake areas, heat-release and valve-lift curves are approximations. Physical crank webs, torsional modes, combustion calibration and housing-borne mechanical noise are not currently resolved.

| Preset(s) | Encoded structure | Verification and unknowns |
|---|---|---|
| KAZE I4_NA | even 180°, paired 4-2-1 | fictional high-rev layout; cam and intake dimensions are estimates |
| KAZE I6_NA | even 120°, two 3-1 groups | fictional class model, not an identified 4.0 L production engine |
| KAZE I6_TURBO | even 120°, sequential twin layout | 2JZ-type inspiration, not a measured OEM 2JZ timing/port or turbo map |
| KAZE V6_60 | 60° even-fire class, separate bank collectors, then Y | VQ-type inspiration; geometry/cam not a specific stock VQ variant |
| KAZE V8_CROSS (+ X/reactive/straight variants) | LS3-type 90° overall cadence with uneven pulses at each bank | Chevrolet confirms 103.25×92 mm and 10.7:1, plus order 1-8-7-2-6-5-4-3; runner, cam shape and muffler gates approximate |
| KAZE V8_FLAT | 90° overall, alternating banks, 4-2-1 | 458-type inspiration; no OEM firing-order, runner or flap calibration claimed |
| KAZE V10 | 72° overall, separate 5-1 collectors, 10 throttle bodies | LFA-inspired, not a literal 1LR-GUE: game 5.0 L vs Toyota's 4,805 cc |
| KAZE V12 | 60° overall, two branches, bank-periodic exhaust | fictional 6.5 L class model |
| KAZE F6_NA | 120° overall, 3-1 per bank | GT3-inspired, not a specific model year or measured runner timing |
| KAZE R2_ROTARY / R2_BRIDGE | six moving chambers per 1080° of eccentric shaft, 180° overall fire spacing, shared ports per rotor | Mazda confirms 654 cc × 2 for 13B family. Sinusoidal chamber volume and trapezoidal exposure are reduced-order; don't conflate peripheral exhaust 13B with side-exhaust RENESIS. Bridge is a model variant. |
| 720S V8_FLAT_TT | two twin-scroll acoustic exhaust groups, shared outlets per bank; rear/mid receiver distance model | McLaren confirms twin electrically actuated twin-scroll turbos, 4.0 L. Scroll pairing uses modeled firing phases rather than a documented OEM manifold drawing. VVT, timing, pipe length/diameter, turbine maps, and intake details remain estimated. |
| S15 I4_TURBO | SR20DET-type four-stroke, short single-turbo collector | Nissan identifies S15/SR20DET. The game's tuned variant is not a stock measurement; exhaust, turbo and cam dimensions remain approximate. |
| 86 F4_NA | FA20 boxer, even 180° globally, paired equal-length 4-2-1 | Toyota confirms FA20 1,998 cc boxer with 12.5:1 compression for 86. Exact geometry/cam/exhaust model calibration is not verified. |
| F4_EJ option | uneven pulse arrivals through unequal collector paths, not uneven crank firing | class alternative with estimated pipes, not exact EJ stock setup |
| B16A VTEC / locked-low comparison | separate intake/exhaust cam profiles, selected hydraulically at common base circle | Honda confirms 81×77.4, hydraulic pins, cam mechanism and switch about 4800–5200 rpm; game lift/port area curves are estimated |

Primary references:
- [Chevrolet Performance LS3 specs](https://www.chevrolet.com/performance-parts/crate-engines/ls-lsx-engines/ls3-engine) and [factory install guide with firing order](https://www.chevrolet.com/content/dam/chevrolet/na/us/english/index/performance/powertrain/performance-parts/installation-guides/01-images/gen-5-camaro-ls3-power-upgrade-kit-19301990.pdf#page=11)
- [McLaren 720S specs](https://cars.mclaren.com/en/super-series/720s) and [720S GT3 M840T family specifications](https://website-images.mclaren.com/716/McLaren-720S-GT3---Product-1.pdf#page=3)
- [Honda B16A mechanism and switching](https://global.honda/en/tech/engine/car/B16A_integra_vtec/)
- [Toyota 86 FA20](https://global.toyota/en/newsroom/toyota/22693127.html) and [86 compression](https://global.toyota/en/detail/173965)
- [Toyota LFA specs](https://global.toyota/en/detail/308263)
- [Nissan S15 fact file](https://www.nissan-global.com/PDF/ff_fy01e.pdf#page=12)
- [Mazda 13B history and specifications](https://www.mazda.com/en/experience/mspr/motorsports/lemans/r26b/) and [Mazda RENESIS port comparison](https://www.mazda.com/content/dam/mazda/corporate/mazda-com/ja/pdf/innovation/monozukuri/technology/tech-review/2003/2003_no001.pdf#page=5)

### 720S stock diverter and receiver

[McLaren's 720S technical overview](https://cars.mclaren.com/en/super-series/720s) specifies electrically actuated twin-scroll turbos. McLaren distinguishes rear-fender intake trim from the concealed radiator cooling paths in the doors. The [BlackBoost M840T adapter manufacturer](https://www.blackboostusa.com/products/mclaren-m838t-m840t-fta-adapter) describes its fitting as replacing the factory return-to-intake route with a vent to atmosphere. The stock preset therefore routes charge relief to the existing intake duct observer instead of also adding a direct free-air hiss. The 20 mm input is an effective acoustic branch area estimate, not a production bore or valve calibration; boost and exhaust equations are unchanged. The two turbo groups, twin-scroll exhaust and flat-plane cadence are unchanged, and a single equivalent intake source is sufficient for this receiver (not a per-bank manifold reconstruction).

Camera leakage uses the equal-power distance to two nominal rear-quarter inlet points and distance to the rear exhaust outlet. The original S15 source positions and tuned calibration are unchanged. These are geometry-relative approximations, not measurements of the stock airboxes, doors or mounts. Do not transfer the 750S exhaust-valve map or outlet sound to the 720S; no OEM 720S valve map/rest-of-exhaust dimensions are asserted here.

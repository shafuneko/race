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
| 720S V8_FLAT_TT | two twin-scroll acoustic exhaust groups, shared outlets per bank; rear/mid receiver distance model | McLaren confirms twin electrically actuated twin-scroll turbos, 4.0 L. Four acoustic scroll flow cells feed two outlets, with one common equivalent compressor/charge state (no individual shaft dynamics). Scroll pairing is inferred from the modeled firing sequence. VVT maps, timing, intake/exhaust dimensions, turbine response and coupling remain estimated. |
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

[McLaren's 720S technical overview](https://cars.mclaren.com/en/super-series/720s) specifies two electrically actuated twin-scroll turbochargers; the [GT3X product guide](https://view.pagetiger.com/csmnvfz/McLaren720SGT3XProductGuide.pdf#page=35) confirms the base flat-plane crank and carried-over twin-scroll hardware, but distinguishes the race intake. The [McLaren workshop dump-valve procedure](https://720smanual.com/_OLINK_TOC%2BCL%2B143964.html) disconnects an electrical connector and lists the compressor-side clean-air duct in preparation, separate from the exhaust wastegate. [BlackBoost's M840T adapter documentation](https://www.blackboostusa.com/products/mclaren-m838t-m840t-fta-adapter) distinguishes return-to-intake factory operation from conversion to free-air venting. The acoustic observer sends returned flow to the equivalent inlet tract, not to a direct free-air hiss. The 20 mm return diameter is an equivalent acoustic restriction, not an OEM opening. The 720S uses a separate modeled electrical lift/charge command. It does not use the generic manifold-vacuum diaphragm surrogate, and is not the car's ECU calibration. The exact high-side takeoff position relative to the cooler was not established.

[McLaren's workshop procedures](https://720smanual.com/_OLINK_TOC%2BCL%2B137345%2BRI_INSTRUCTIONS.html) distinguish left and right charge coolers, airboxes and clean-air ducts. The game approximates the two intake paths with one shared compressor/charge tract, and represents the paired rear-quarter sources only at the listener. The [factory intake sound generator symposer](https://720smanual.com/_OLINK_TOC%2BCL%2B159007%2BRI_INSTRUCTIONS.html) has a dedicated cabin-only path from the equivalent plenum pressure, consistent with the [inlet manifold parts diagram](https://supercars.parts/diagrams/mclaren/720s/spider-roadster-2018-2023/50923/) and a [separate ISG throttle](https://720smanual.com/_OLINK_TOC%2BCL%2B165145%2BRI_INSTRUCTIONS.html). The 0.54 m effective hose, membrane response and cabin coupling are estimates; no factory ISG throttle strategy is claimed. The assumed acoustic source positions are not measured mounts.

The [720S workshop manual](https://720smanual.com/_OLINK_TOC%2BCL%2B189949%2BRI_INSTRUCTIONS.html) confirms an electrical exhaust valve actuator, but not the game's opening RPM, internal muffler topology or chamber dimensions. No successor 750S exhaust or valve map is assumed. S15 source positions and its tuned calibration are not affected by this 720S model.

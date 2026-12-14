# KAZE GT V8 / V10 / V12 mechanism presets

This is fictional configurable-car synthesis. Published engines motivate
cadence or layout, not a promise of OEM dimensions, pressure, power, or a
tone-match. Changes are in the mechanical audio presets only: no change to
crank torque, inertia, clutch/drivetrain, the Classic sound, or shared solver.

| Choice | Previous limitation | New acoustic mechanism | Exhaust + intake sections |
| --- | --- | --- | ---: |
| Cross-plane V8 | The balance tube's area was 61% of a bank's, so the two irregular banks were strongly coupled. | Use a 29 mm H between 64 mm mains, about 21% of each main's area. Each bank keeps its 90/180/180/270° spacing, unlike the X merge. Other listening variants are unchanged. | 35+13 → 35+13 |
| Flat-plane V8 | Independent equal-time exhaust already existed, but had generic downstream lengths and one common throttle/plenum. | Preserve each bank's even 180° and each pair's 360°. Use tuned, identical per-bank 4–2–1 timing with short headers and longer secondaries; shorter valved tail route. Twin throttles and equal acoustic plenums share an upstream airbox. | 34+13 → 34+14 |
| 72° V10 | Early exhaust merge and identical outlet paths. Ten throttles fed one lumped surge volume. | Keep 5–1 banks separate to the rear case, then one resonance chamber and three short exit necks. Below/above 3000 rpm retain the chamber/valve paths. Split the ITB surge volume acoustically into coupled bank branches. | 25+32 → 25+33 |
| 60° V12 | Bank pulses were even but each bank collected all six directly; both banks fed one lumped inlet. | Interleave two 240° trios per bank at each final collector. Twin throttles, fixed staggered runner lengths, compact valved rear routing; the new branch collects replace redundant adapter sections. Not a variable-geometry model. | 34+17 → 34+18 |

Primary references (for architecture, not the game dimensions):

- [Chevrolet Performance LS3 EFI guide](https://www.chevrolet.com/content/dam/chevrolet/na/us/english/index/performance/resources/installation-guides/crate-engines/01-images/ls3-efi-crate-engine-19419862.pdf): example cross-plane firing order and production engine layout. The virtual H diameter is a design estimate.
- [Ford GT350 flat-plane V8 specifications](https://media.ford.com/content/dam/fordmedia/North%20America/US/2015/08/24/gt350-gt350r-tech-specs.pdf): production example of a flat-plane crank. This fictional preset's own bank numbering and runner routing are not a Ford manifold model.
- [Lexus LFA acoustics](https://media.lexus.co.uk/sounds-spectacular/) and [Lexus technical dossier](https://prensa.lexusauto.es/wp-content/uploads/2009/10/Dossier%20Lexus_LFA%20ingles.pdf): equal-length dual exhaust to a rear silencer, bypass above 3000 rpm, three outlets, split surge tank and individual throttles.
- [Ferrari 812 Superfast release](https://www.ferrari.com/content/dam/ferrari-fcom/old/pdf/cs_ferrari_812_superfast_gbr.pdf): example of long/short intake-path tuning on a high-revving 60°-class V12. The staged exhaust and discrete fixed runner groups here are fictional choices.

Verification: `node test/mech-v-bank-routing.mjs` checks each bank/cylinder
relationship against the worklet's actual event phases, valve/intake topology,
and geometry. `node test/mech-architecture.mjs` checks the shared architecture.
Listening evidence uses the unmodified worklet at 48 kHz in 128-frame blocks
(full and Lite), identical scripted throttle/load/RPM, state reset and RNG,
and fixed equal before/after gain. Audio is synthetic; bench host timings do
not establish a phone or browser real-time quota.

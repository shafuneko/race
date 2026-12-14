# Mechanical worklet: independent intake and exhaust phasing

Only the 86 FA20 and 720S M840T mechanical presets use this two-actuator model.
Full and Lite run the same mechanism at the model sample rate. The Classic
synth and the simulation's torque tables are unchanged.

## Evidence and assumptions

The [Toyota FA20 specification](https://jdmfsm.info/Auto/Japan/Toyota/86/ZN6%2086%20GT86%20Scion%20FR-S%20%282012-2021%29/2012-2019%2086%20ZN6%20Service%20Manual%20General%20%28N00274%29/N00274/manual/ncf/contents/NM1000000011BGW.html)
gives intake opening 44° BTDC to 24° ATDC, closing 31–99° ABDC;
exhaust opening 82–27° BBDC, closing 10° BTDC to 45° ATDC.
In crank degrees from firing TDC, with overlap TDC at 360°, these translate to:

| FA20 | Open | Close | Duration |
| --- | ---: | ---: | ---: |
| Intake | 316–384 | 571–639 | 255 |
| Exhaust | 98–153 | 350–405 | 252 |

[Toyota's control description, section b.vi](https://jdmfsm.info/Auto/Japan/Toyota/86/ZN6%2086%20GT86%20Scion%20FR-S%20%282012-2021%29/2012-2019%2086%20ZN6%20Service%20Manual%20General%20%28N00274%29/N00274/manual/ncf/contents/NM1000000011BGS.html)
sets the latest intake and earliest exhaust at idle, increases overlap at
medium load, advances intake closing at low/mid-speed heavy load, and reverses
the phasing direction at high-speed heavy load. The model follows those
directions, not an ECU map. It uses 40° intake advance and 28° exhaust retard
from idle at medium load; high-speed heavy load takes 14° and 10° back.
These are interior **estimates**, not measured operating points. We use the
specified event spans as the full sine-squared windows, not measured lift curves.

McLaren's service procedures confirm [intake](https://720smanual.com/_OLINK_TOC%2BCL%2B139895.html)
and [exhaust](https://720smanual.com/_OLINK_TOC%2BCL%2B139505.html) cam phaser solenoids.
No 720S travel limits, lobe card or target map were verified. Its original
estimated 250° windows and mid-load 112° centres remain. The modeled sweep
is intentionally limited to 30° intake and 6° exhaust, taking 6° and 4° back
at high rpm and load. This is an acoustic approximation, not McLaren data.

Both use two first-order actuator states, one per cam type shared across
banks. Independent 300/200 ms intake/exhaust lags, the low-speed taper and
load/rpm thresholds are estimates. Oil pressure, intermediate locking, cold
start and individual bank error are not simulated. Moving intake close drives
trapped charge; the same moving exhaust open drives blowdown and eligibility
for the existing stochastic afterfire model. No extra sound events are added.

The tuned S15 intentionally retains its fixed-cam approximation. Its optional
factory-recirculating **inlet** does not make it a factory engine.
[Nissan S15 EC-173](https://jdmfsm.info/Auto/Japan/Nissan/Silvia/S15%20Silvia%20%282000%29/2000%20Silvia%20S15%20Service%20Manual/ec.pdf#page=173) documents switched intake advance:
that belongs in a separate stock NVCS profile, not the tuned sound snapshot.
The comparison EJ20 preset keeps its pre-existing intake-only timing.

Run `node test/mech-cam.mjs` for the cam/event checks.

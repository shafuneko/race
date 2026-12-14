# Recorded engine load

The Worklets use normalized **delivered engine torque**, not pedal/throttle
position, for several source controls. Live audio divides the simulation's
current engine torque by the peak in the car's base torque curve, clamping to
0…1. Boost, engine friction and traction torque intervention are already
reflected in delivered torque. The recorder shares this calculation and samples
it with pose/RPM/throttle at the game's existing 30 Hz replay cadence, without
reading audio hardware or inferring any vehicle-specific maps.

For example, in the game's KAZE GT 2-rotor with the ordinary flying start and
65% throttle, the existing powertrain produces about 48–49% normalized load.
The old replay sent 65% instead. Identical real game inputs into the current
mechanism model other than that value keep its secondary intake runner closed
in the first case and open it over 90% in the second. This is a correction to the
replayed model input, not a real vehicle calibration or a new port model.

The optional `xl1` track contains one Float32 normalized value per pose, in the
same car/engine/layout/course namespace, using the same time interpolation and
telemetry alignment. It adds 7.2 kB raw / 9.6 kB base64 per minute; this preserves
branch thresholds to normal AudioParam precision. It does not reconstruct
state between the original telemetry samples. Older/malformed entries and
the non-Worklet fallback keep the original replay input rule. Live load, boost,
ignition-cut scheduling, and receivers are unchanged.

Storage on quota can discard optional audio data using the existing bounded
fallback, never the saved pose, original telemetry, lap times or preferences.

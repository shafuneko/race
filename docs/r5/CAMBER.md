# R5b — road-relative camber correction

The old small-angle body-roll correction used the world vertical component of the chassis left vector. A bank angle therefore appeared as camber even with the body aligned to the road. The correction now uses the dot product of the chassis left vector and each wheel's local road normal. On horizontal road, it reduces to the old expression. This is not a full steering-axis/camber kinematic model; static camber, caster, compression gains and tire parameters are retained.

Tests prescribe body roll and plane bank independently and verify the actual contact function's camber outputs. No full banked-track drive or human test has yet been performed.

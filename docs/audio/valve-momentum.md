# Compact valve jet source

The solved port volume velocity `U` already vanishes as the effective valve
opening closes. Previously, the stochastic jet added a local dynamic pressure
proportional to `½ ρ v²` directly to the receiving pipe. Local throat speed
`v` can be high even though an almost closed valve transfers almost no mass.
Start/end samples could therefore inject a pressure impulse into a full runner.

For **intake and exhaust valve jets**, keep the existing filter, noise
distribution and Mach weighting, but change the pressure scale to:

```text
momentum-force scale = ρ × |U| × v            [N]
pressure scale       = ½ × ρ × |U| × v / S    [Pa]
```

Here `ρ` is the existing nominal pipe-state density, not a measured or
instantaneous vena-contracta density, and `S` is the model runner or header
cross-section. For uncapped jet speed `v = |U| / (C_d × A)`, the new/old
envelope ratio is the effective valve area `C_d × A` divided by the receiving
area `S`. At bounded speed, the amplitude tends continuously to zero with
`|U|`, without a minimum aperture or gain. The unchanged signed solver still
controls flow direction; forward and reverse use magnitudes for the zero-mean
noise. The existing finite-band filter and small-speed draw gate are unchanged.

[Kårekull, Efraimsson and Åbom (2015)](https://doi.org/10.1016/j.jsv.2015.06.019)
evaluate a momentum-flux force scale for duct constrictions. The force and
plane-wave radiation terms appear in
[Kårekull's thesis, §§2.3–2.4, Eqs. 5 and 12](https://www.diva-portal.org/smash/get/diva2%3A809693/FULLTEXT01.pdf).
The measured law concerns low-Mach duct flows, not an OEM high-Mach,
moving-poppet source. Here this is a reduced-order compact, one-sided source
into the single-wave runner network; the game's existing coefficient and band
shape are estimates. Shared ports use net flow rather than resolving opposing
jets at separate seats. The chamber/duct coupling route and the throttle,
tailpipe, turbo and afterfire source laws are unchanged.

A 720S Wangan **numerical diagnostic in the separate trial solver** exposed a
first nonzero intake aperture at 22.05 kHz internal rate (44.1 kHz Lite).
Values were approximately `A = 3.69 × 10⁻¹⁷ m²`, `v = 271 m/s`,
`|U| = 6.19 × 10⁻¹⁵ m³/s`, and a 104 Pa additive pipe-source term. The
model receiver was a 42 mm runner; the same draw and conditions imply an
envelope ratio of `1.65 × 10⁻¹⁴`. At the same geometry the old isolated
wave scale `p²/Z` was about 0.056 W, versus a local kinetic-flow scale
`½ ρ |U| v² ≈ 1.7 × 10⁻¹⁰ W`. The comparison is diagnostic, not a net
acoustic energy balance in an excited reflecting pipe or a listener SPL.
The conventional solver independently exhibits similar near-closure source
steps; this change does not alter or approve either solver.

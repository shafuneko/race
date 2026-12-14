# Engine sound: from source to the listener

The mechanism worklet is a reduced-order source, not a recording or a measured vehicle digital twin. This change only addresses the player listening path in **Mechanism** and **Light**. Classic and the existing chase/trackside timbre are kept as references.

| Stage | Implemented | Approximate or absent |
| --- | --- | --- |
| Exhaust primary → outlet | Engine-specific primary length/diameter, forward/reverse acoustic delays at c±u, area-weighted collectors, bank crossovers, muffler chambers and side branches, valved paths, radiation from tip volume-velocity change plus jet term | 1-D plane waves, fitted losses and preset geometry; no measured per-car transfer functions or 3-D outlet directivity. Extra engine-sim IR is normalized and selectable, not vehicle-matched validation. |
| Induction → engine bay | Runners, plenum, throttle, airbox and open outlet; optional turbo/charge path. Preset filters and level account roughly for receiving behind the body. | The worklet still combines induction and compressor/relief in one stem, so the cabin receiver cannot treat them independently. Block/panel radiation and structural engine-mount paths are not rendered separately. |
| Chase / replay TV | Fixed outlet panning, environment sends; replay TV camera distance attenuation, low-pass and radial Doppler. Opponents use a lightweight oscillator approximation. | No geometry-dependent speaker directivity, occlusion, calibrated air loss or end-to-end propagation delay. Distance/pitch model is intentionally inexpensive; ambience is synthetic. |
| Onboard | Dedicated filtered tail and engine-bay paths, with engine-location-sensitive leakage; modest broad longitudinal resonance at c/(2 L) using an estimated effective cabin length from wheelbase. | Wheelbase is a proxy, not a measured cabin dimension. The cutoff/gain values are audition starting points, not OEM trim or firewall measurements. Cabin modal loss cannot be inferred from these data alone. |

The model follows the source–path–receiver separation investigated experimentally by [Ju and Yoo for tailpipe-to-cabin transfer](https://doi.org/10.4271/2009-01-2044), [Goossens, Osawa and Iwama for intake contributions](https://doi.org/10.4271/1999-01-1659), and [Channamaneni, Kannan and Rajamohan for engine bay-to-passenger measurements](https://doi.org/10.4271/2017-01-1862). These sources guide which paths to separate, not the numerical preset values.

### Front BUMPER camera

On the stock game 86 and 720S, the exposed front BUMPER camera uses the
mechanism model's existing exterior engine receiver. It does not hear the
cabin membrane/hose output or the cabin's tail and body filters. Toyota
[documents the FA20 Sound Creator's cabin hose](https://newsroom.toyota.eu/2019-gt86-press-kit-naturally-aspirated-sports-engine-developing-100-din-hp-per-litre/);
McLaren's [ISG procedure](https://720smanual.com/_OLINK_TOC%2BCL%2B159007%2BRI_INSTRUCTIONS.html)
identifies the symposer accessed from behind the cabin trim. This does not
remove ordinary induction sound, add a new sound source, add any inlet or
body dimensions, or model a measured grille/underbody response. The 720S
keeps its existing intake source distance. The tuned S15 front-microphone mix
and all HOOD, chase, replay, Classic, wind and road paths are unchanged.

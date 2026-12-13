# Turbo lift-off audio

The worklet receives RPM, effective throttle after assists, torque-based load, cut, and the simulation's dimensionless boost proxy. The compressor/plenum model generates reverse flow, valve flow, and speed-dependent whine. Only the dry reverse-flow and relief sounds also require stored charge, because the numerical low-speed floor can otherwise produce a fake lift-off event at zero boost.

KAZE GT has a sequential twin-turbo-inspired I6 option, the 720S entry uses twin-turbo V8, the tuned S15 entry uses a single-turbo SR20DET-style preset, and the 86 GT FA20 is naturally aspirated. Existing atmosphere/recirculation/flutter settings describe game profiles, not verified factory valve fitments. There is no supercharger preset. See [Garrett Turbo Tech 101](https://www.garrettmotion.com/wp-content/uploads/2019/10/GAM_Turbo-Tech-101_BASIC.pdf#page=3) for the distinction between pressure relief and compressor surge; [McLaren 720S specifications](https://cars.mclaren.com/en/super-series/720s) for its engine layout.

The compressor reverse-flow sound uses a broad midrange air band and a sample-rate-independent attack/release envelope. The calculated pressure cycles control it; this doesn't use a timed burst or a canned chirp. Forward compressor rush and the relief valve remain separate.

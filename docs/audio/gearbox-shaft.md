# Gearbox whine clock

The existing triangle/bandpass layer is a selected gearbox mesh order, not
the final-drive, tire or combustion layer. Mesh repetition is input gear
speed times tooth count ([NASA case guide](https://www.nasa.gov/wp-content/uploads/2023/06/rcbandeguidejul04.pdf#page=238)).
The authored coefficient 19 is a game sound approximation, not an actual
gear-tooth specification.

In the simulation, `Car.inputShaft()` returns angular velocity (rad/s) from
driven differential/axle averages, not the crank. Multiply it by the
selected gearbox × final drive ratio, exactly as on the transmission side of
the clutch in `updatePowertrain`. This follows wheel spin and clutch slip
without borrowing the combustion RPM. It keeps the prior oscillator and
filter limits, 30 ms pitch smoothing, gain, neutral/reverse gate, and all
other audio. Replays carry no gearbox-speed trace; their proxy is unchanged.

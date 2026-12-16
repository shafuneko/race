// Twin rear lamp lens bounds in each shipped atlas mesh's normalized body
// coordinates (model front is +Z). Combine with a color or measured optical mask,
// so tyres, panel gaps and other non-lens pixels inside the bounds stay opaque.
export const STOP_LENS = Object.freeze({
  './car.json':     [.065, .156, .199, -.365],
  './gt86.json':    [.090, .176, .207, -.419],
  './s15.json':     [.096, .148, .183, -.416],
  './mclaren.json': [.127, .144, .176, -.381],
});

export function stopLampOn(pedal) {
  return Number.isFinite(pedal) && pedal > 0.05;
}

// WIDE  : low, close, wide-angle (racing-master style) - the edges stream with radial motion blur
// LOCKED: rigidly behind the car, view direction tied 1:1 to the car's heading (wangan style)
export const camModes = ['WIDE', 'CHASE', 'CHASE NEAR', 'LOCKED', 'HOOD', 'BUMPER'];
export const CAM_JP = ['ワイド', '追従', '近接', '固定', 'ボンネット', 'バンパー'];
export const CAMP = {
  WIDE: { dist: 4.25, h: 1.12, vel: 0.5, rate: 9, look: 7, lookH: 0.6, fov0: 70, fovS: 26, kick: 7, roll: 0.06, lag: 0.5, shake: 1.7, blur: 1.25 },
  CHASE: { dist: 5.9, h: 1.72, vel: 0.35, rate: 7, look: 6, lookH: 0.82, fov0: 55, fovS: 15, kick: 4, roll: 0.035, lag: 0.38, shake: 1, blur: 0.7 },
  'CHASE NEAR': { dist: 4.7, h: 1.3, vel: 0.35, rate: 7, look: 6, lookH: 0.7, fov0: 58, fovS: 15, kick: 4, roll: 0.035, lag: 0.38, shake: 1, blur: 0.7 },
  LOCKED: { dist: 5.4, h: 1.45, vel: 0, rate: 0, look: 7, lookH: 0.78, fov0: 62, fovS: 18, kick: 3, roll: 0, lag: 0.2, shake: 0.8, blur: 0.8 },
};

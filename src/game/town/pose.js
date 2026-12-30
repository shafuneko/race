// How the people of the town hold themselves: recorded steps, hands on handlebars, feet on pedals, falling over.
// A pose is a turn of every joint away from the figure as it was drawn (arms spread), in the figure's own frame:
// x to its left, y up, z ahead, the origin on the ground. Nothing is drawn in here.
export const BONES = 22, PARENT = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 16, 0, 18, 19, 20];
export const J = { hip: 0, spine: 1, chest: 3, neck: 4, head: 5, armL: 7, foreL: 8, handL: 9, armR: 11, foreR: 12, handR: 13, legL: 14, shinL: 15, footL: 16, toeL: 17, legR: 18, shinR: 19, footR: 20, toeR: 21 };
const BELOW = PARENT.map((_, i) => { const l = []; for (let k = i; k < BONES; k++) { let j = k; while (j > i) j = PARENT[j]; if (j === i) l.push(k); } return l; });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

export class Pose {
  constructor() { this.q = new Float32Array(BONES * 4); this.x = this.y = this.z = 0; this.at = new Float32Array(BONES * 3); }
  copy(o) { this.q.set(o.q); this.x = o.x; this.y = o.y; this.z = o.z; return this; }
}

// ---- small quaternion kit: flat arrays, no garbage ----
function mul(a, i, b, j, out, k) { const x = a[i], y = a[i + 1], z = a[i + 2], w = a[i + 3], X = b[j], Y = b[j + 1], Z = b[j + 2], W = b[j + 3]; out[k] = w * X + x * W + y * Z - z * Y; out[k + 1] = w * Y - x * Z + y * W + z * X; out[k + 2] = w * Z + x * Y - y * X + z * W; out[k + 3] = w * W - x * X - y * Y - z * Z; }
export function turned(q, i, x, y, z, out, o = 0) { const a = q[i], b = q[i + 1], c = q[i + 2], w = q[i + 3], u = 2 * (b * z - c * y), v = 2 * (c * x - a * z), s = 2 * (a * y - b * x); out[o] = x + w * u + b * s - c * v; out[o + 1] = y + w * v + c * u - a * s; out[o + 2] = z + w * s + a * v - b * u; return out; }
const axis = (x, y, z, a, out) => { const s = Math.sin(a / 2); out[0] = x * s; out[1] = y * s; out[2] = z * s; out[3] = Math.cos(a / 2); return out; };
const T = new Float32Array(4), V = new Float32Array(3), U = new Float32Array(3);

// ---- figures ----
// `bind`: drawn joint turns, `at`: drawn joint places, `grip`: roots of middle finger and thumb of both hands.
export class Figure {
  constructor(at, bind, grip, height) {
    this.at = Float32Array.from(at); this.height = height; this.hip = this.at[1]; this.back = new Float32Array(BONES * 4); for (let i = 0; i < BONES; i++) for (let k = 0; k < 4; k++) this.back[i * 4 + k] = (k < 3 ? -1 : 1) * bind[i * 4 + k];
    const p = (i) => [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], g = (i) => [grip[i * 3], grip[i * 3 + 1], grip[i * 3 + 2]];
    // The frame each limb is measured in: along the bone, and the way its joint bends out.
    this.frames = {}; const limb = (a, b, c, pole) => { const u = sub(p(b), p(a)), v = sub(p(c), p(b)), w = pole || (() => { const s = sub(p(c), p(a)), m = s[0] ** 2 + s[1] ** 2 + s[2] ** 2, k = (u[0] * s[0] + u[1] * s[1] + u[2] * s[2]) / m; return [u[0] - s[0] * k, u[1] - s[1] * k, u[2] - s[2] * k]; })(); this.frames[a] = basis(u, w); this.frames[b] = basis(v, w); };
    for (const [a, b, c] of [[J.legL, J.shinL, J.footL], [J.legR, J.shinR, J.footR]]) { const t = sub(p(c + 1), p(c)); limb(a, b, c, [t[0], 0, t[2]]); } limb(J.armL, J.foreL, J.handL); limb(J.armR, J.foreR, J.handR);
    this.frames[J.handL] = basis(sub(g(0), p(J.handL)), sub(g(1), p(J.handL))); this.frames[J.handR] = basis(sub(g(2), p(J.handR)), sub(g(3), p(J.handR)));
    const len = (a, b) => Math.hypot(...sub(p(a), p(b))); this.len = { arm: [len(7, 8), len(8, 9)], leg: [len(14, 15), len(15, 16)] };
  }
}
function basis(u, w) { let l = Math.hypot(u[0], u[1], u[2]) || 1; const x = [u[0] / l, u[1] / l, u[2] / l], k = w[0] * x[0] + w[1] * x[1] + w[2] * x[2]; let y = [w[0] - x[0] * k, w[1] - x[1] * k, w[2] - x[2] * k]; l = Math.hypot(...y); if (l < 1e-5) { y = Math.abs(x[1]) < .9 ? [-x[0] * x[1], 1 - x[1] * x[1], -x[2] * x[1]] : [1 - x[0] * x[0], -x[1] * x[0], -x[2] * x[0]]; l = Math.hypot(...y); } y = [y[0] / l, y[1] / l, y[2] / l]; return [...x, ...y, x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]; }
// The turn that takes frame `a` to frame `b`, as a quaternion.
function between(a, b, out, o) {
  const m = (i, j) => b[i] * a[j] + b[3 + i] * a[3 + j] + b[6 + i] * a[6 + j], t = m(0, 0) + m(1, 1) + m(2, 2); let x, y, z, w;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; w = s / 4; x = (m(2, 1) - m(1, 2)) / s; y = (m(0, 2) - m(2, 0)) / s; z = (m(1, 0) - m(0, 1)) / s; } else if (m(0, 0) > m(1, 1) && m(0, 0) > m(2, 2)) { const s = Math.sqrt(1 + m(0, 0) - m(1, 1) - m(2, 2)) * 2; w = (m(2, 1) - m(1, 2)) / s; x = s / 4; y = (m(0, 1) + m(1, 0)) / s; z = (m(0, 2) + m(2, 0)) / s; }
  else if (m(1, 1) > m(2, 2)) { const s = Math.sqrt(1 + m(1, 1) - m(0, 0) - m(2, 2)) * 2; w = (m(0, 2) - m(2, 0)) / s; x = (m(0, 1) + m(1, 0)) / s; y = s / 4; z = (m(1, 2) + m(2, 1)) / s; } else { const s = Math.sqrt(1 + m(2, 2) - m(0, 0) - m(1, 1)) * 2; w = (m(1, 0) - m(0, 1)) / s; x = (m(0, 2) + m(2, 0)) / s; y = (m(1, 2) + m(2, 1)) / s; z = s / 4; }
  out[o] = x; out[o + 1] = y; out[o + 2] = z; out[o + 3] = w;
}

// ---- making a pose ----
// A moment of a recorded motion. t in samples; motions go round, or to and fro when `swing`.
export function sample(clip, fig, t, pose) {
  const n = clip.n; if (clip.swing) { const m = 2 * (n - 1); t = ((t % m) + m) % m; if (t > n - 1) t = m - t; } else t = ((t % n) + n) % n; const a = Math.floor(t) % n, b = clip.swing ? Math.min(n - 1, a + 1) : (a + 1) % n, k = t - Math.floor(t), Q = clip.q, A = a * BONES * 4, B = b * BONES * 4, q = pose.q, back = fig.back;
  for (let i = 0; i < BONES * 4; i += 4) { const x = Q[A + i], y = Q[A + i + 1], z = Q[A + i + 2], w = Q[A + i + 3]; let j = k; if (x * Q[B + i] + y * Q[B + i + 1] + z * Q[B + i + 2] + w * Q[B + i + 3] < 0) j = -k; const h = 1 - k; T[0] = x * h + Q[B + i] * j; T[1] = y * h + Q[B + i + 1] * j; T[2] = z * h + Q[B + i + 2] * j; T[3] = w * h + Q[B + i + 3] * j; const l = 1 / Math.hypot(T[0], T[1], T[2], T[3]); T[0] *= l; T[1] *= l; T[2] *= l; T[3] *= l; mul(T, 0, back, i, q, i); }
  const r = clip.root, h = 1 - k; pose.x = r[a * 3] * h + r[b * 3] * k; pose.y = (r[a * 3 + 1] * h + r[b * 3 + 1] * k) * fig.hip; pose.z = r[a * 3 + 2] * h + r[b * 3 + 2] * k; return pose;
}
export function mix(a, b, k) {
  if (k <= 0) return a; const p = a.q, q = b.q, h = 1 - k; for (let i = 0; i < BONES * 4; i += 4) { const s = p[i] * q[i] + p[i + 1] * q[i + 1] + p[i + 2] * q[i + 2] + p[i + 3] * q[i + 3] < 0 ? -k : k; const x = p[i] * h + q[i] * s, y = p[i + 1] * h + q[i + 1] * s, z = p[i + 2] * h + q[i + 2] * s, w = p[i + 3] * h + q[i + 3] * s, l = 1 / (Math.hypot(x, y, z, w) || 1); p[i] = x * l; p[i + 1] = y * l; p[i + 2] = z * l; p[i + 3] = w * l; }
  a.x = a.x * h + b.x * k; a.y = a.y * h + b.y * k; a.z = a.z * h + b.z * k; return a;
}
export function still(fig, pose) { for (let i = 0; i < BONES; i++) { pose.q[i * 4] = pose.q[i * 4 + 1] = pose.q[i * 4 + 2] = 0; pose.q[i * 4 + 3] = 1; } pose.x = fig.at[0]; pose.y = fig.at[1]; pose.z = fig.at[2]; return pose; }
// Turns a joint and all that hangs from it.
export function swing(pose, bone, x, y, z, angle) { axis(x, y, z, angle, T); const a = T[0], b = T[1], c = T[2], w = T[3]; for (const i of BELOW[bone]) { T[0] = a; T[1] = b; T[2] = c; T[3] = w; mul(T, 0, pose.q, i * 4, pose.q, i * 4); } return pose; }
// Looks aside by `yaw` (left positive), mostly with the head.
export function look(pose, yaw) { if (Math.abs(yaw) < .01) return pose; swing(pose, 3, 0, 1, 0, yaw * .12); swing(pose, 4, 0, 1, 0, yaw * .3); swing(pose, 5, 0, 1, 0, yaw * .58); return pose; }
// Where every joint is.
export function joints(fig, pose, from = 0) { const P = pose.at, A = fig.at; if (!from) { P[0] = pose.x; P[1] = pose.y; P[2] = pose.z; } for (let i = Math.max(1, from); i < BONES; i++) { const p = PARENT[i]; turned(pose.q, p * 4, A[i * 3] - A[p * 3], A[i * 3 + 1] - A[p * 3 + 1], A[i * 3 + 2] - A[p * 3 + 2], V); P[i * 3] = P[p * 3] + V[0]; P[i * 3 + 1] = P[p * 3 + 1] + V[1]; P[i * 3 + 2] = P[p * 3 + 2] + V[2]; } return P; }
// Puts the end of a limb (upper joint `a`) at a point, its elbow or knee bent out towards `px, py, pz`.
export function reach(fig, pose, a, [l1, l2], x, y, z, px, py, pz) {
  const P = pose.at, ox = P[a * 3], oy = P[a * 3 + 1], oz = P[a * 3 + 2]; let ux = x - ox, uy = y - oy, uz = z - oz, d = Math.hypot(ux, uy, uz) || 1e-4; ux /= d; uy /= d; uz /= d; d = clamp(d, Math.abs(l1 - l2) + .01, (l1 + l2) * .9985); const k = px * ux + py * uy + pz * uz; px -= ux * k; py -= uy * k; pz -= uz * k; const m = Math.hypot(px, py, pz) || 1; px /= m; py /= m; pz /= m;
  const c = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), s = Math.sqrt(1 - c * c), mx = (ux * c + px * s) * l1, my = (uy * c + py * s) * l1, mz = (uz * c + pz * s) * l1, pole = [px, py, pz]; between(fig.frames[a], basis([mx, my, mz], pole), pose.q, a * 4); between(fig.frames[a + 1], basis([ux * d - mx, uy * d - my, uz * d - mz], pole), pose.q, (a + 1) * 4);
}
const hold = (fig, pose, hand, dir, thumb) => between(fig.frames[hand], basis(dir, thumb), pose.q, hand * 4);
const lay = (pose, bone, x, a) => { axis(1, 0, 0, a, T); pose.q.set(T, bone * 4); };

// ---- riding ----
// Seats and handles in metres in the frame of the vehicle: x to its left, y up, z ahead of the middle.
export const RIDE = {
  cycle: { seat: [.835, -.205], lean: .13, grip: [.262, 1.035, .235], crank: [.29, -.035, .163], pedal: .112, stand: [.2, -.02], tilt: .085, hand: [-.1, -.25, .96] },
  scooter: { seat: [.745, -.285], lean: .05, grip: [.31, .985, .31], floor: [.12, .305, .2], stand: [.27, -.02], tilt: .06, hand: [-.12, -.3, .94] },
  moto: { seat: [.80, -.23], lean: .27, grip: [.335, 1.03, .36], floor: [.2, .385, -.1], stand: [.3, -.06], tilt: .05, hand: [-.18, -.35, .92] },
};
// `k`: size of the vehicle and rider over the figure's; turn: angle of the cranks; steer: of the front wheel; rest 0..1: a foot on the ground; look: yaw of the head.
export function ride(fig, pose, kind, { size = 1, turn = 0, steer = 0, rest = 0, gaze = 0 } = {}) {
  const R = RIDE[kind], s = 1 / size, a = R.lean, q = pose.q; still(fig, pose); lay(pose, 0, 0, a * .35 - .12); for (const [b, k] of [[1, .7], [2, 1], [3, 1.15], [6, 1.15], [10, 1.15], [4, .75], [5, .2]]) lay(pose, b, 0, a * k); pose.x = 0; pose.y = R.seat[0] * s + .075; pose.z = R.seat[1] * s; joints(fig, pose);
  const P = pose.at, c = Math.cos(steer), n = Math.sin(steer);
  // Hands: the bar swings about the steering head, a little ahead of the rider.
  const hz = R.grip[2] + .07; for (const [w, arm, hand] of [[1, J.armL, J.handL], [-1, J.armR, J.handR]]) { const gx = R.grip[0] * w, gz = R.grip[2] - hz, x = gx * c + gz * n, z = hz + gz * c - gx * n, dx = R.hand[0] * w, back = .085; reach(fig, pose, arm, fig.len.arm, (x - dx * back) * s, (R.grip[1] - R.hand[1] * back + .012) * s, (z - R.hand[2] * back) * s, w * .55, -.75, -.35); hold(fig, pose, hand, [dx, R.hand[1], R.hand[2]], [-w, .15, .15]); }
  for (const [w, leg, foot] of [[1, J.legL, J.footL], [-1, J.legR, J.footR]]) {
    let x, y, z, tip; if (R.crank) { const t = turn + (w > 0 ? 0 : Math.PI), v = Math.sin(t); x = R.pedal * w; y = R.crank[0] - Math.cos(t) * R.crank[2] * -1; z = R.crank[1] + v * R.crank[2]; tip = .16 - .2 * Math.cos(t + .7); y += .098; z -= .115; } else { x = R.floor[0] * w; y = R.floor[1] + .085; z = R.floor[2] - .1; tip = 0; }
    let out = .25; if (rest > 0 && w > 0) { x += (R.stand[0] - x) * rest; y += (.115 - y) * rest; z += (R.stand[1] - z) * rest; tip += (.3 - tip) * rest; out += .25 * rest; }
    reach(fig, pose, leg, fig.len.leg, x * s, y * s, z * s, w * out * .5, .45, 1); axis(1, 0, 0, tip, T); q.set(T, foot * 4); q.set(T, foot * 4 + 4);
  }
  joints(fig, pose); if (gaze) look(pose, gaze); return pose;
}

// Use the same hand targets as the close-up cockpit rig.
export function seatDriver(fig, pose, arms) {
  still(fig, pose);
  for (const i of [1, 2, 3, 6, 10]) lay(pose, i, 0, -.14);
  pose.x = arms.wheel.position.x; pose.y = .447; pose.z = -.068;
  joints(fig, pose);
  for (const [i, side, arm, leg] of [[0, 1, J.armL, J.legL], [1, -1, J.armR, J.legR]]) {
    const { wrist: w, centre: c } = arms.arms[i];
    reach(fig, pose, arm, fig.len.arm, w.x, w.y, w.z, side * .4, -1, -.2);
    hold(fig, pose, arm + 2, [c.x - w.x, c.y - w.y, c.z - w.z], [-side, .6, 0]);
    reach(fig, pose, leg, fig.len.leg, pose.x + side * .11, .33, .66, side * .2, 1, .4);
  }
  joints(fig, pose);
  return pose;
}

// ---- lying in the road ----
const POLE = [[.2, .3, 1], [-.2, .3, 1]];
export function sprawl(fig, pose, seed = 0) {
  still(fig, pose); joints(fig, pose); const r = (i) => { const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return v - Math.floor(v); }, P = pose.at;
  for (const [w, arm, hand, i] of [[1, J.armL, J.handL, 0], [-1, J.armR, J.handR, 1]]) { const up = r(i) * 1.5 - .75, l = (fig.len.arm[0] + fig.len.arm[1]) * (.72 + .22 * r(i + 2)); reach(fig, pose, arm, fig.len.arm, P[arm * 3] + w * Math.cos(up) * l, P[arm * 3 + 1] + Math.sin(up) * l, P[arm * 3 + 2] - .04, w * .1, r(i) < .5 ? -1 : 1, -.35); hold(fig, pose, hand, [w * Math.cos(up), Math.sin(up), -.1], [0, r(i + 4) < .5 ? 1 : -1, .3]); }
  for (const [w, leg, i] of [[1, J.legL, 5], [-1, J.legR, 6]]) { const l = (fig.len.leg[0] + fig.len.leg[1]) * (.78 + .2 * r(i)), out = .1 + .28 * r(i + 2); reach(fig, pose, leg, fig.len.leg, P[leg * 3] + w * Math.sin(out) * l, P[leg * 3 + 1] - Math.cos(out) * l, P[leg * 3 + 2] + .02, w * .8, 0, .7); const f = leg + 2; axis(1, 0, 0, .7, T); pose.q.set(T, f * 4); pose.q.set(T, f * 4 + 4); }
  swing(pose, 4, 0, 1, 0, (r(9) - .5) * 1.1); joints(fig, pose); return pose;
}
// The body going over: turn and shift of the figure `t` seconds after the blow, thrown along (ax, az) while facing (fx, fz).
// Fills m (three rows of four) and says how far it lies down, 0..1. `up`: seconds since it began to get up.
export function topple(t, up, x, y, z, fx, fz, ax, az, height, size, m) {
  let k = clamp(t / .62, 0, 1); k = k * k * (1.6 - .6 * k); if (up > 0) k *= 1 - smooth(0, 1.5, up); const face = fx * ax + fz * az > 0 ? -1 : 1;          // hit in the back: down on the face
  // From standing (left, up, ahead) to lying with the head along the throw. The heading comes round on the way.
  const g = smooth(0, 1, k * 1.4), hx = fx + (-face * ax - fx) * g, hz = fz + (-face * az - fz) * g, h = Math.hypot(hx, hz) || 1, ux = hx / h, uz = hz / h, a = k * Math.PI / 2 * -face, c = Math.cos(a), s = Math.sin(a); const F = [ux * c, -s, uz * c], Y = [ux * s, c, uz * s], L = [Y[1] * F[2] - Y[2] * F[1], Y[2] * F[0] - Y[0] * F[2], Y[0] * F[1] - Y[1] * F[0]];
  const drop = .13 * height / 1.75 * k, mid = height * .5 * k; for (let i = 0; i < 3; i++) { m[i * 4] = L[i] * size; m[i * 4 + 1] = Y[i] * size; m[i * 4 + 2] = F[i] * size; } m[3] = x - Y[0] * mid; m[7] = y + drop; m[11] = z - Y[2] * mid; return k;
}

// ---- for the graphics card ----
// Three rows of four numbers per joint: from the figure as drawn to the world. `m`: figure to world, rows of four.
export function write(fig, pose, m, out, o) {
  const q = pose.q, P = pose.at, A = fig.at; for (let i = 0; i < BONES; i++) {
    const x = q[i * 4], y = q[i * 4 + 1], z = q[i * 4 + 2], w = q[i * 4 + 3], a = 1 - 2 * (y * y + z * z), b = 2 * (x * y - z * w), c = 2 * (x * z + y * w), d = 2 * (x * y + z * w), e = 1 - 2 * (x * x + z * z), f = 2 * (y * z - x * w), g = 2 * (x * z - y * w), h = 2 * (y * z + x * w), j = 1 - 2 * (x * x + y * y), X = A[i * 3], Y = A[i * 3 + 1], Z = A[i * 3 + 2], tx = P[i * 3] - a * X - b * Y - c * Z, ty = P[i * 3 + 1] - d * X - e * Y - f * Z, tz = P[i * 3 + 2] - g * X - h * Y - j * Z;
    for (let r = 0; r < 12; r += 4) { const u = m[r], v = m[r + 1], s = m[r + 2]; out[o++] = u * a + v * d + s * g; out[o++] = u * b + v * e + s * h; out[o++] = u * c + v * f + s * j; out[o++] = u * tx + v * ty + s * tz + m[r + 3]; }
  }
}
// The frame of a joint in the world, moved by (ox, oy, oz) in the figure's metres, as elements of a 4 x 4 matrix by columns.
export function socket(fig, pose, m, bone, ox, oy, oz, out) {
  const q = pose.q, i = bone * 4, P = pose.at; for (let c = 0; c < 3; c++) { turned(q, i, c === 0 ? 1 : 0, c === 1 ? 1 : 0, c === 2 ? 1 : 0, U); for (let r = 0; r < 3; r++) out[c * 4 + r] = m[r * 4] * U[0] + m[r * 4 + 1] * U[1] + m[r * 4 + 2] * U[2]; out[c * 4 + 3] = 0; }
  turned(q, i, ox, oy, oz, U); const x = P[bone * 3] + U[0], y = P[bone * 3 + 1] + U[1], z = P[bone * 3 + 2] + U[2]; for (let r = 0; r < 3; r++) out[12 + r] = m[r * 4] * x + m[r * 4 + 1] * y + m[r * 4 + 2] * z + m[r * 4 + 3]; out[15] = 1; return out;
}

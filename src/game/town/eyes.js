// Where the player looks from: the driver's seat, behind the car, or over the bonnet.
import * as THREE from 'three';

import { SEAT } from '../cockpit/gt86.js';

export const VIEWS = ['seat', 'chase', 'hood'];
const UP = new THREE.Vector3(0, 1, 0), HALF = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI), X = new THREE.Vector3(1, 0, 0), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const P = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Quaternion(), H = new THREE.Quaternion(), T = new THREE.Quaternion(), Z = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), NOW = new THREE.Vector3();

export class Eyes {
  constructor(camera, S) { this.camera = camera; this.S = S; this.mode = 'seat'; this.tilt = new THREE.Quaternion(); this.reset(); }
  reset() { this.fresh = true; this.look = 0; this.into = 0; this.pitch = 0; this.lat = 0; this.lon = 0; this.shake = 0; this.drag = [0, 0]; this.idle = 9; this.t = 0; }
  next() { this.mode = VIEWS[(VIEWS.indexOf(this.mode) + 1) % VIEWS.length]; this.fresh = true; return this.mode; }
  // Dragging looks round; the head turns back once the car has been rolling for a moment.
  turn(dx, dy) { this.drag[0] = clamp(this.drag[0] - dx, -2.4, 2.4); this.drag[1] = clamp(this.drag[1] - dy, -.6, .5); this.idle = 0; }
  hit(v) { this.shake = Math.min(1, this.shake + v / 7); }

  // `look`: { left, right, back, x, y } held by the player.
  update(dt, frame, car, driver, look = {}) {
    const { camera } = this, v = car.vLocal.z, k = (rate) => this.fresh ? 1 : 1 - Math.exp(-rate * dt); frame.decompose(P, B, one); A.set(0, 0, 1).applyQuaternion(B); const heading = Math.atan2(A.x, A.z), a = car.acc; this.t += dt; this.idle += dt;
    const lat = (a.x * car.left.x + a.z * car.left.z) / 9.81, lon = (a.x * car.fwd.x + a.z * car.fwd.z) / 9.81; this.lat += (clamp(lat, -1, 1) - this.lat) * k(5); this.lon += (clamp(lon, -1, 1) - this.lon) * k(5); this.shake *= Math.exp(-dt * 5);
    if (this.idle > 1.3 && Math.abs(v) > 1.2) { this.drag[0] *= Math.exp(-dt * 3); this.drag[1] *= Math.exp(-dt * 3); }
    const side = look.back ? 2.72 : look.left && !look.right ? 1.12 : look.right && !look.left ? -1.12 : 0, stick = look.x || look.y ? clamp(-look.x * 1.7, -1.7, 1.7) : 0, aim = clamp(side + stick + this.drag[0], -2.8, 2.8); this.look += (aim - this.look) * k(look.back ? 6 : 9); this.pitch += ((look.y ? -look.y * .35 : 0) + this.drag[1] - this.pitch) * k(9);
    // Drivers look where they are going, not where the bonnet points.
    const into = car.lever === 'R' ? 0 : clamp(driver.wheel * 1.15, -.38, .38) * (1 - clamp(Math.abs(v) / 15, 0, 1)) * (Math.abs(v) > .3 ? 1 : .35); this.into += (into - this.into) * k(2.6);
    const buzz = this.shake * this.shake * .05, jx = (Math.sin(this.t * 91) + Math.sin(this.t * 57 + 1)) * buzz, jy = (Math.sin(this.t * 83 + 2) + Math.sin(this.t * 47)) * buzz;
    if (this.mode === 'chase') this.#chase(dt, heading, v, k, jx, jy); else this.#ride(dt, heading, k, jx, jy); this.fresh = false; const wide = camera.aspect; camera.fov = this.mode === 'chase' ? clamp(50 + Math.abs(v) * .35, 50, 58) : 60; if (wide < 1.45) camera.fov = Math.min(84, 2 * Math.atan(Math.tan(camera.fov * Math.PI / 360) * 1.45 / wide) * 180 / Math.PI); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  }
  // In the car: the head evens out the body's nodding and leans a little against the forces on it.
  #ride(dt, heading, k, jx, jy) {
    const { camera } = this; H.setFromAxisAngle(UP, heading); T.copy(H).invert().multiply(B); if (this.fresh) this.tilt.copy(T); else this.tilt.slerp(T, k(12)); Z.identity().slerp(this.tilt, .72); H.multiply(Z);
    const seat = this.mode === 'seat', turn = this.look + (seat ? this.into : this.into * .6); if (seat) { A.copy(SEAT); A.x += -this.lat * .035 - Math.sin(clamp(turn, -1.5, 1.5)) * .035 + (Math.abs(turn) > 1.8 ? .16 * Math.min(1, (Math.abs(turn) - 1.8) / .7) : 0); A.z += -this.lon * .03 + Math.abs(Math.sin(turn)) * .05; A.y -= Math.abs(this.lat) * .006; } else A.set(0, 1.3, .52);
    A.x += jx; A.y += jy; camera.position.copy(A).applyQuaternion(B).add(P); camera.quaternion.copy(H).multiply(Z.setFromAxisAngle(UP, turn)).multiply(HALF).multiply(Z.setFromAxisAngle(X, this.pitch - (seat ? .135 : .03) - this.lon * .008));
  }
  #chase(dt, heading, v, k, jx, jy) {
    const { camera, S } = this; if (this.fresh) { this.yaw = heading; this.up = P.y; } this.yaw += wrap(heading - this.yaw) * k(3.4); this.up += (P.y - this.up) * k(5); const yaw = this.yaw + this.look, dist0 = 6.3 + clamp(this.lon, -.5, .5) * .9, h = 2.15 - this.pitch * 5, dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    // Stay in front of walls.
    const free = Math.min(S.ray(P.x, P.z, dx, dz, dist0 + .5) - .45, dist0); this.back = this.fresh ? free : free < this.back ? free : this.back + (free - this.back) * k(2); const d = Math.max(1.4, this.back); NOW.set(P.x + dx * d, this.up + h - (dist0 - d) * .12, P.z + dz * d); const floor = S.height(NOW.x, NOW.z) + .5; if (NOW.y < floor) NOW.y = floor;
    camera.position.copy(NOW); camera.position.x += jx * 1.5; camera.position.y += jy * 1.5; A.set(P.x - dx * 3.2 + Math.cos(yaw) * this.into * 1.4, this.up + 1.05, P.z - dz * 3.2 - Math.sin(yaw) * this.into * 1.4); camera.up.set(0, 1, 0); camera.lookAt(A);
  }
}

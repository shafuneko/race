export function updateAttractCamera(dt, orbitA, { car, camera, isTouch, placeSun, camState }) {
  orbitA += dt * 0.12;
  const P = car.pos, r = 7.2;
  camera.position.set(P.x + Math.sin(orbitA) * r, P.y + 1.3 + Math.sin(orbitA * 0.7) * 0.3, P.z + Math.cos(orbitA) * r);
  camera.fov = 40; camera.up.set(0, 1, 0);
  camera.lookAt(P.x, P.y + 0.2, P.z);
  // shift the car to the right third of the frame (menu sits on the left)
  camera.setViewOffset(innerWidth, innerHeight, -innerWidth * (isTouch ? 0.12 : 0.16), 0, innerWidth, innerHeight);
  camera.updateProjectionMatrix();
  placeSun(P);
  camState.init = false;
  return orbitA;
}

import * as THREE from 'three';
const _sv = new THREE.Vector3(), _sf = new THREE.Vector3(), _sr = new THREE.Vector3(), _su = new THREE.Vector3();
export function positionSun(P, camera, sun, sunDir) {
  const ext = sun.userData.ext || 40;
  camera.getWorldDirection(_sf); _sf.y = 0; if (_sf.lengthSq() < 1e-6) _sf.set(0, 0, 1); _sf.normalize();
  const c = _sv.set(P.x + _sf.x * ext * 0.55, P.y, P.z + _sf.z * ext * 0.55);
  // snap the centre to whole texels in the light's own axes
  const tex = (2 * ext) / sun.shadow.mapSize.x;
  _sr.crossVectors(sunDir, new THREE.Vector3(0, 1, 0)).normalize(); _su.crossVectors(_sr, sunDir).normalize();
  const a = Math.round(c.dot(_sr) / tex) * tex - c.dot(_sr), b = Math.round(c.dot(_su) / tex) * tex - c.dot(_su);
  c.addScaledVector(_sr, a).addScaledVector(_su, b);
  sun.target.position.copy(c); sun.position.copy(c).addScaledVector(sunDir, 700);
}

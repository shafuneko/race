// The shadow map of a world in which nothing moves but a few cars: the shadows of the scenery are drawn once and kept.
//
// The map covers a square that follows the car. It goes round: as the square moves on, the strip that leaves it on one side makes room for the
// one that enters on the other, and only that strip is drawn. One map holds the scenery alone. The other, which the shaders read, is a copy of
// it with the cars on top; the places they covered are copied anew before they are drawn again.
import * as THREE from 'three';

const PARTS = 64;  // the square moves in 64ths of its width
const REACH = 4;   // metres from the middle of a car to the end of it
const SLACK = 500; // metres the square may move along the sun's rays before every depth on the map has to be drawn again

const CHUNK = 'shadowmap_pars_fragment', TEST = 'bool frustumTest = inFrustum && shadowCoord.z <= 1.0;';
// Where on the map the square begins, in 64ths, travels with the intensity as a whole number on top of 1. Other shadows have none.
const BEGIN = `${TEST}
			float begin = floor( max( shadowIntensity - .5, 0. ) );
			shadowCoord.xy += vec2( mod( begin, ${PARTS}. ), floor( begin / ${PARTS}. ) ) / ${PARTS}.;
			shadowIntensity = min( shadowIntensity, 1. );`;

const mod = (a, n) => (a % n + n) % n;

// movers lists the objects that move, each no more than REACH in size; whatever else is in the scene by the first picture is taken to stand still.
// Call it before the first shader is compiled. Returns a function that puts everything back.
export function keepShadows(renderer, scene, sun, sunDir, movers) {
  const { shadowMap } = renderer, { shadow } = sun, draw = shadowMap.render, chunks = THREE.ShaderChunk, plain = chunks[CHUNK];
  if (!plain.includes(TEST)) throw new Error('Missing Three.js shadow lookup');
  const round = chunks[CHUNK] = plain.replaceAll(TEST, BEGIN);

  // Places on the map are counted in texels along the light's own axes, from the origin of the world.
  const size = shadow.mapSize.x, texel = 2 * shadow.camera.right / size, step = size / PARTS, { near, far, bias } = { near: shadow.camera.near, far: shadow.camera.far, bias: shadow.bias };
  const z = sunDir.clone().normalize(), x = new THREE.Vector3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x);
  const range = far + 2 * SLACK - near, frustum = new THREE.Frustum(), M = new THREE.Matrix4(), port = new THREE.Vector4();
  // Two cameras that take turns: three.js does not look at the projection again when the last picture was taken with the same one.
  const eyes = [0, 1].map(() => { const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, near, near + range); eye.quaternion.setFromRotationMatrix(M.makeBasis(x, y, z)); return eye; });

  const sheet = () => {
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
    depth.format = THREE.DepthFormat; depth.compareFunction = THREE.LessEqualCompare; depth.minFilter = depth.magFilter = THREE.LinearFilter; depth.wrapS = depth.wrapT = THREE.RepeatWrapping;
    const t = new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, depthTexture: depth });
    t.scissorTest = true;
    return t;
  };
  // Not in the scene: three.js wants a light to draw a shadow map for.
  const lamp = new THREE.DirectionalLight(), cast = new THREE.Object3D();
  Object.assign(lamp.shadow, { updateMatrices() {}, getFrustum: () => frustum, getViewport: () => port });
  lamp.shadow.mapSize.set(size, size);

  let kept = null, shown = null, still = null, deep = NaN, dirty = [];
  const from = [0, 0], at = [0, 0], want = [0, 0], area = new THREE.Box2(), corner = new THREE.Vector2(), P = new THREE.Vector3();

  // A rectangle of ground, cut where the map starts over.
  const cut = (a, b, w, h) => {
    const list = [];
    for (let i = a; i < a + w;) {
      const u = Math.min(a + w, (Math.floor(i / size) + 1) * size);
      for (let j = b; j < b + h;) { const v = Math.min(b + h, (Math.floor(j / size) + 1) * size); list.push([i, j, u - i, v - j]); j = v; }
      i = u;
    }
    return list;
  };
  const paint = (map, [a, b, w, h], camera) => {
    const u = mod(a, size), v = mod(b, size), eye = lamp.shadow.camera = eyes.reverse()[0];
    eye.left = (a - at[0]) * texel; eye.right = (a + w - at[0]) * texel; eye.bottom = (b - at[1]) * texel; eye.top = (b + h - at[1]) * texel; eye.updateProjectionMatrix();
    frustum.setFromProjectionMatrix(M.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse), eye.coordinateSystem);
    port.set(u / size, v / size, w / size, h / size); map.viewport.set(u, v, w, h); map.scissor.set(u, v, w, h);
    lamp.shadow.map = map; draw.call(shadowMap, [lamp], cast, camera);
  };
  const copy = ([a, b, w, h]) => {
    corner.set(mod(a, size), mod(b, size)); area.min.copy(corner); area.max.set(corner.x + w, corner.y + h);
    renderer.copyTextureToTexture(kept.depthTexture, shown.depthTexture, area, corner);
  };

  function update(camera) {
    const middle = sun.target.position, target = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel(), cars = movers();
    if (!kept) { kept = sheet(); shown = sheet(); still = scene.children.filter((o) => !cars.includes(o)); shadow.map?.dispose(); shadow.map = shown; shadow.bias = bias * (far - near) / range; }
    at[0] = Math.round(middle.dot(x) / texel); at[1] = Math.round(middle.dot(y) / texel);
    // Where the square ought to begin. It stays until that is most of a step away.
    let anew = !(Math.abs(middle.dot(z) - deep) < SLACK);
    for (let k = 0; k < 2; k++) { const a = at[k] - size / 2; want[k] = Math.abs(a - from[k]) < step * .75 ? from[k] : Math.round(a / step) * step; if (Math.abs(want[k] - from[k]) >= size) anew = true; }
    if (anew) deep = middle.dot(z);
    const height = deep + SLACK + sun.position.distanceTo(middle);
    for (const eye of eyes) { eye.position.copy(x).multiplyScalar(at[0] * texel).addScaledVector(y, at[1] * texel).addScaledVector(z, height); eye.updateMatrixWorld(); }
    const strips = [], [dx, dy] = [want[0] - from[0], want[1] - from[1]];
    if (anew) strips.push([want[0], want[1], size, size]);
    else {
      if (dx) strips.push([dx > 0 ? from[0] + size : want[0], want[1], Math.abs(dx), size]);
      if (dy) strips.push([want[0], dy > 0 ? from[1] + size : want[1], size, Math.abs(dy)]);
    }
    from[0] = want[0]; from[1] = want[1];
    renderer.initRenderTarget(shown);
    renderer.setRenderTarget(kept);
    cast.children = still;
    const pieces = strips.flatMap((s) => cut(...s));
    for (const p of pieces) paint(kept, p, camera);
    renderer.state.setScissorTest(false);
    for (const p of pieces) copy(p);
    if (!anew) for (const p of dirty) copy(p);
    dirty = [];
    // Each car on what is there already.
    const { clear } = renderer; renderer.clear = () => {};
    try {
      for (const car of cars) {
        P.setFromMatrixPosition(car.matrixWorld);
        const [a, b, u, v] = [Math.floor((P.dot(x) - REACH) / texel), Math.floor((P.dot(y) - REACH) / texel), Math.ceil((P.dot(x) + REACH) / texel), Math.ceil((P.dot(y) + REACH) / texel)].map((v, k) => Math.max(from[k & 1], Math.min(from[k & 1] + size, v)));
        if (!car.visible || !(u > a && v > b)) continue;
        cast.children = [car];
        for (const p of cut(a, b, u - a, v - b)) { paint(shown, p, camera); dirty.push(p); }
      }
    } finally { renderer.clear = clear; }
    const w = size * texel, r = range;
    shadow.matrix.set(x.x / w, x.y / w, x.z / w, -from[0] / size, y.x / w, y.y / w, y.z / w, -from[1] / size, -z.x / r, -z.y / r, -z.z / r, (height - near) / r, 0, 0, 0, 1);
    shadow.intensity = 1 + mod(from[0], size) / step + PARTS * mod(from[1], size) / step;
    renderer.setRenderTarget(target, face, level);
  }

  shadowMap.render = function (lights, world, camera) {
    if (world !== scene || !lights.includes(sun)) return draw.call(this, lights, world, camera);
    if (!this.enabled || !this.autoUpdate && !this.needsUpdate) return;
    if (this.needsUpdate) deep = NaN; // something that stood still has changed
    update(camera); this.needsUpdate = false;
  };
  return () => {
    shadowMap.render = draw; if (chunks[CHUNK] === round) chunks[CHUNK] = plain;
    for (const t of [kept, shown]) { t?.depthTexture.dispose(); t?.dispose(); }
  };
}

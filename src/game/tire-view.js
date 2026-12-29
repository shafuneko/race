import * as THREE from 'three';

const inverse = new THREE.Quaternion(), normal = new THREE.Vector3();
const side = new THREE.Vector3(), forward = new THREE.Vector3(), center = new THREE.Vector3();
const clamp = (x, max) => Math.max(-max, Math.min(max, x));

// Plane in the rotating wheel's coordinates. All distances are in radii.
export function bindTire(mesh, wheel, radius, origin = [0, 0, 0]) {
  const material = mesh.material;
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const plane = new THREE.Vector4(0, 1, 0, 0);
  const motion = new THREE.Vector2();
  const finish = new THREE.Vector3();
  wheel.tire = { plane, motion, finish };
  material.customProgramCacheKey = () => key + ':contact-v1';
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms.uHub = { value: new THREE.Vector4(...origin, radius) };
    shader.uniforms.uPlane = { value: plane };
    shader.uniforms.uTireFinish = { value: finish };
    shader.uniforms.uMotion = { value: motion };
    shader.vertexShader = `
      uniform vec4 uHub, uPlane;
      uniform vec2 uMotion;
      varying vec3 vWheel; varying vec3 vRubber;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec3 localWheel = (position - uHub.xyz) / uHub.w;
      vRubber = localWheel;
      float radial = length(localWheel.yz);
      vWheel = vec3(radial, uMotion.y, localWheel.x * sign(uHub.x));
      if (uPlane.w > 0.0 && radial > 0.79) {
        float depth = -dot(localWheel, uPlane.xyz);
        float rubber = smoothstep(0.79, 0.94, radial);
        float wall = smoothstep(0.48, 0.94, depth) * rubber;
        float bulge = 0.42 * uPlane.w * smoothstep(0.04, 0.29, abs(localWheel.x));
        localWheel.x += wall * (uMotion.x + sign(localWheel.x) * bulge);
        float penetration = -dot(localWheel, uPlane.xyz) - (1.0 - uPlane.w);
        localWheel += uPlane.xyz * max(0.0, penetration) * rubber;
        transformed = localWheel * uHub.w + uHub.xyz;
      }
    `);
    // Outside faces only. Preserve incident luminance even at high RPM.
    shader.fragmentShader = 'uniform vec3 uTireFinish; varying vec3 vWheel; varying vec3 vRubber;\n' + shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        float tireMask = smoothstep(.77, .84, vWheel.x);
        diffuseColor.rgb = mix(diffuseColor.rgb, min(diffuseColor.rgb, vec3(.032)), tireMask);
        roughnessFactor = mix(roughnessFactor, .83, tireMask);
      `)
      .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        float grain = dot(vRubber, vec3(93., 68., 57.));
        float detail = 1.-smoothstep(.8, 3., fwidth(grain));
        float ridge = sin(vWheel.x * 198.);
        float ribs = sin(vRubber.x * 43.);
        float groove = smoothstep(.61,.96,ribs) * (1. - smoothstep(.21,.33,abs(vRubber.x)));
        float tread = smoothstep(.95, .99, vWheel.x);
        groove *= 1. - .57 * uTireFinish.x;
        float relief = mix(ridge, ribs, tread);
        float textureWeight = tireMask * detail * (1.-vWheel.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.014,.015,.017) + diffuseColor.rgb*.46, tireMask);
        // Circumferential channels stay visible when the wheel spins.
        float shoulder = smoothstep(.78,.88,vWheel.x) * (1.-smoothstep(.93,.99,vWheel.x));
        diffuseColor.rgb *= 1. + textureWeight * (.14*relief + .05*sin(grain))
          + .14 * shoulder - .42 * groove * tread;
        roughnessFactor = mix(roughnessFactor, .68 + .16 * groove, tireMask * tread);
        float scuff = uTireFinish.x * tireMask * (.32 + .68 * tread);
        float grit = uTireFinish.y * tireMask * (.45 + .3 * tread + .12 * relief * detail);
        float dust = uTireFinish.z * (1. - tireMask) * smoothstep(.12,.54,vWheel.x);
        diffuseColor.rgb *= 1. + .19 * scuff;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.17,.117,.066), grit);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.042,.03,.024), dust * .63);
        roughnessFactor = clamp(roughnessFactor - .14 * scuff + .24 * grit + .29 * dust, .05, 1.);
        normal = normalize(normal + vec3(relief, sin(grain), 0.) * textureWeight * .055);
      `)
      .replace('#include <lights_physical_fragment>', `
        #include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= 1. - tireMask;
        #endif
      `)
      .replace('#include <metalnessmap_fragment>', `
        #include <metalnessmap_fragment>
        metalnessFactor *= 1. - tireMask;
      `)
      .replace('#include <opaque_fragment>', `
      float face = smoothstep(.03, .20, vWheel.z);
      float rim = smoothstep(.14, .34, vWheel.x) * (1.0 - smoothstep(.65, .76, vWheel.x));
      float blur = rim * face * vWheel.y;
      outgoingLight = mix(outgoingLight, outgoingLight / (1. + outgoingLight * 3.), blur);
      outgoingLight *= mix(.38, 1., smoothstep(-.23, -.02, vWheel.z));
      #include <opaque_fragment>
    `);
  };
}

export function contactPatches() {
  const geometry = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(new Float32Array(48), 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', attr);
  const index = [], uv = [];
  for (let i = 0; i < 16; i += 4) {
    index.push(i,i+1,i+2,i+2,i+1,i+3);
    uv.push(-1,-1,1,-1,-1,1,1,1);
  }
  geometry.setIndex(index);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: `varying vec2 vPatch;
      void main(){ vPatch=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `varying vec2 vPatch;
      void main(){
        float d = dot(vPatch,vPatch);
        float contact = .52*(1.-smoothstep(.045,.32,d)) + .39*(1.-smoothstep(.06,1.,d));
        gl_FragColor=vec4(.003,.004,.006,contact);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

export function updateTires(view, far = false, replay = false) {
  const patches = view.patches;
  if (!patches) return;
  const positions = patches.geometry.attributes.position;
  const root = view.root;
  patches.visible = !far && !replay;
  for (const v of view.wheels) {
    const { plane, motion } = v.tire, w = v.w;
    if (view.finish && !replay) v.tire.finish.fromArray(view.finish, w.i * 4);
    else v.tire.finish.set(0, 0, 0);
    motion.y = replay ? 0 : THREE.MathUtils.smoothstep(Math.abs(w.omega), 15, 85) * 0.86;
    const loaded = !replay && w.contact && w.defl > 0 && w.Fz > 0;
    plane.w = loaded ? Math.min(0.16, w.defl / w.R) : 0;
    motion.x = loaded ? clamp(w.fy / 150000, 0.044) : 0;
    if (loaded) {
      inverse.copy(root.quaternion).multiply(v.steer.quaternion).multiply(v.spin.quaternion).invert();
      normal.copy(w.n).applyQuaternion(inverse);
      plane.set(normal.x, normal.y, normal.z, plane.w);
    }
    if (!patches.visible) continue;
    inverse.copy(root.quaternion).invert();
    normal.copy(w.n).applyQuaternion(inverse);
    center.copy(v.steer.position).addScaledVector(normal, -w.R + (loaded ? w.defl : 0) + 0.009);
    side.copy(w.lat).applyQuaternion(inverse);
    center.addScaledVector(side, motion.x * w.R);
    const load = Math.min(1.5, Math.max(0, w.Fz / 3500));
    side.multiplyScalar(loaded ? .19 + .075*load : 0);
    forward.copy(w.fwd).applyQuaternion(inverse).multiplyScalar(loaded ? .17 + 1.4*Math.sqrt(2*w.R*w.defl) : 0);
    for (let j = 0; j < 4; j++) {
      const x = j & 1 ? 1 : -1, z = j & 2 ? 1 : -1;
      positions.setXYZ(w.i*4+j, center.x+x*side.x+z*forward.x,
        center.y+x*side.y+z*forward.y, center.z+x*side.z+z*forward.z);
    }
  }
  if (patches.visible) positions.needsUpdate = true;
}

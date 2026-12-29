import * as THREE from 'three';

// Add local detail to the glossy layer only. The sky PMREM continues to
// provide diffuse lighting and broad specular reflections.
export function bindLocalReflection(material, sampler, glass, origin, commuter=false) {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + ':local:' + glass + ':' + commuter;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.trackReflection = sampler;
    shader.uniforms.trackOrigin = origin;
    // Fade by car position, independent of chase or replay camera distance.
    shader.vertexShader = 'uniform vec3 trackOrigin; varying float vTrackFade;\n' +
      shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vec3 trackCenter = ${commuter ? '(modelMatrix * instanceMatrix[3]).xyz' : 'modelMatrix[3].xyz'};
        vTrackFade = 1. - smoothstep(12., ${commuter ? '52.' : '58.'}, distance(trackCenter, trackOrigin));`);
    shader.fragmentShader = 'uniform samplerCube trackReflection; varying float vTrackFade;\n' +
      shader.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
        // Replace only indirect specular. Keep the directional sun, shadows
        // and lamp emission intact, including on tinted opponent liveries.
        if (vTrackFade > 0. ${commuter && !glass ? '&& panel.w==1.' : ''}) {
          vec3 Ntrack = ${glass ? 'normal' : 'clearcoatNormal'};
          vec3 Vtrack = normalize(vViewPosition);
          float edge = 1. - saturate(dot(Ntrack, Vtrack));
          vec3 ray = inverseTransformDirection(reflect(-Vtrack, Ntrack), viewMatrix);
          vec3 localLight = min(textureCube(trackReflection, ray, ${glass ? '.64' : '.42'}).rgb, vec3(4.));
          ${glass ? `
            reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular,
              localLight * (.16 + .54 * edge * edge), .76 * vTrackFade);` : `
            // One coarse sample of the published cube for local diffuse bounce.
            // Look below the horizon to pick up pavement, grass and kerbs.
            vec3 groundN = inverseTransformDirection(normal, viewMatrix);
            float sill = 1. - smoothstep(.08,.46,${commuter ? 'panel.y' : 'vStopLensPosition.y'});
            float lower = saturate(.55 - .55 * groundN.y + .19*sill);
            vec3 bounce = textureLod(trackReflection, vec3(groundN.x, -.42 - .39*sill, groundN.z), 4.5).rgb;
            float visibility = ${commuter ? 'archShade * smoothstep(.12,.41,panel.y)' : 'vBodyAO * smoothstep(.012, .12, vStopLensPosition.y)'};
            reflectedLight.indirectDiffuse += material.diffuseColor * min(bounce, vec3(.68))
              * ((.72 + .42*sill) * lower * visibility * vTrackFade);
            vec3 coatF = F_Schlick(material.clearcoatF0, material.clearcoatF90, 1. - edge);
            clearcoatSpecularIndirect = mix(clearcoatSpecularIndirect,
              localLight * (coatF + .032 + .12 * edge * edge) * mix(.35, 1., visibility), .85 * ${commuter ? '1.' : 'finishMask'} * vTrackFade);`}
        }
      `);
  };
  material.needsUpdate = true;
}

// Relative contribution of the existing track capture at normal/grazing
// incidence, followed by the cube mip level for each material.
const courseFinish = {
  asphalt: [0.08, 0.46, 3.8],
  paint: [0.13, 0.48, 3.1],
  rail: [0.18, 0.55, 2.3],
  board: [0.12, 0.42, 2.9],
  glass: [0.48, 0.81, 1.35],
  facade: [0.54, 0.86, 1.65],
};

function bindCourseMaterial(material, kind, sampler, capturing) {
  const [near, grazing, mip] = courseFinish[kind];
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + ':course:' + kind;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.trackReflection = sampler;
    shader.uniforms.capturingTrack = capturing;
    // Filter before the BRDF so reflections respect the surface's roughness.
    // No local feedback during capture, and no distant parallax on the horizon.
    shader.fragmentShader = 'uniform samplerCube trackReflection; uniform bool capturingTrack;\n' +
      shader.fragmentShader.replace('#include <lights_fragment_end>', `
        #if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
          if (!capturingTrack && vViewPosition.z < 72.0${kind==='facade'?' && pane > .01':''}) {
            vec3 ray = reflect(-geometryViewDir, geometryNormal);
            float edge = 1.0 - saturate(dot(geometryViewDir, geometryNormal));
            float fade = 1.0 - smoothstep(16.0, 72.0, length(vViewPosition));
            vec3 surroundings = textureLod(trackReflection,
              inverseTransformDirection(ray, viewMatrix), ${mip}).rgb;
            float weight = mix(${near}, ${grazing}, edge * edge) * fade${kind==='facade'?' * pane':''};
            // Coarse local irradiance proxy for indirect light only, never
            // attenuate direct sunlight or the directional shadow map.
            float bounce = dot(surroundings, vec3(.213,.715,.072));
            float ambient = clamp(.81 + .38 * bounce, .81, 1.07);
            iblIrradiance *= mix(1., ambient, fade * .65);
            radiance = mix(radiance, min(surroundings, vec3(3.0)), weight);
          }
        #endif
        #include <lights_fragment_end>
      `);
  };
  material.needsUpdate = true;
}

export class TrackReflection {
  constructor() {
    const makeTarget = () => new THREE.WebGLCubeRenderTarget(128, {
      type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.target = makeTarget();
    this.display = makeTarget();
    this.capturing = { value: false };
    this.courseMaterials = new WeakSet();
    this.sampler = { value: this.display.texture };
    this.origin = { value: new THREE.Vector3() };
    this.carMaterials = new WeakSet();
    this.camera = new THREE.CubeCamera(0.5, 8000, this.target);
    this.last = new THREE.Vector3();
    this.face = 0;
    this.tick = 0;
  }
  attachCourse(scene) {
    const bind = m => {
      const kind = m?.userData?.courseFinish;
      if (!m || this.courseMaterials.has(m)) return;
      if (kind==='commuter' || kind==='commuterGlass') {
        this.courseMaterials.add(m);
        bindLocalReflection(m,this.sampler,kind==='commuterGlass',this.origin,true);
        return;
      }
      if (!Object.hasOwn(courseFinish, kind)) return;
      this.courseMaterials.add(m);
      bindCourseMaterial(m, kind, this.sampler, this.capturing);
    };
    scene.traverse(o => {
      if (Array.isArray(o.material)) o.material.forEach(bind);
      else if (o.material) bind(o.material);
    });
  }
  attach(view) {
    view.root.traverse(o => {
      if (o.name === 'transparent_glazing' || o.material?.defines?.STOCK_STOP_LENS) {
        if (this.carMaterials.has(o.material)) return;
        this.carMaterials.add(o.material);
        bindLocalReflection(o.material, this.sampler, o.name === 'transparent_glazing', this.origin);
      }
    });
  }
  update(renderer, scene, position, force = false) {
    const cube = this.camera;
    if (!force && (++this.tick % 2 || (!this.face && this.last.distanceToSquared(position) < 1))) return;
    if (cube.coordinateSystem !== renderer.coordinateSystem) {
      cube.coordinateSystem = renderer.coordinateSystem;
      cube.updateCoordinateSystem();
    }
    const old = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
    const shadows = renderer.shadowMap.autoUpdate;
    try {
      this.capturing.value = true;
      renderer.shadowMap.autoUpdate = false;
      if (force) this.face = 0;
      if (!this.face) {
        this.last.copy(position);
        cube.position.copy(position);
        cube.position.y += 0.45;
        cube.updateMatrixWorld();
      }
      // Capture all faces on load, then amortize over twelve frames.
      do {
        this.target.texture.generateMipmaps = this.face === 5;
        renderer.setRenderTarget(this.target, this.face);
        renderer.render(scene, cube.children[this.face]);
        this.face = (this.face + 1) % 6;
      } while (force && this.face);
      // Publish only a complete cube, never a mix of different positions.
      if (!this.face) {
        const previous = this.display;
        this.display = this.target;
        this.target = previous;
        this.sampler.value = this.display.texture;
        this.origin.value.copy(cube.position);
      }
    } finally {
      this.capturing.value = false;
      renderer.setRenderTarget(old, face, level);
      renderer.shadowMap.autoUpdate = shadows;
    }
  }
  dispose() { this.target.dispose(); this.display.dispose(); }
}

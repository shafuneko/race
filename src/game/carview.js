import { smoothBody } from './body-normals.js';
import { bindTire, contactPatches, updateTires } from './tire-view.js';
import { suspensionMotion, wheelTilt } from './suspension-motion.js';
// Placeholder car visual (procedural coupe) + optional GLB body (e.g. Tripo export) via ?car=URL.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { fitCarGlass } from './car-glass.js';
import { STOP_LENS, stopLampOn } from './stop-lamps.js';

const LEN = 4.24, WID = 1.775;

const gltfCache = new Map();
function markShared(gltf) { gltf.scene.traverse((o) => { if (o.geometry) o.geometry.userData.shared = true; }); return gltf; }
function loadGLTF(url, signal) {
  if (!gltfCache.has(url)) {
    gltfCache.set(url, url.endsWith('.json')
      // GLB packed as base64 inside JSON (hosts that only serve web file types)
      ? fetch(url, { signal }).then((r) => { if (!r.ok) throw new Error('Asset HTTP ' + r.status); return r.json(); }).then((j) => {
        const bin = atob(j.glb); const u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        return new Promise((res, rej) => new GLTFLoader().parse(u.buffer, '', res, rej));
      }).then(markShared)
      : new Promise((res, rej) => new GLTFLoader().load(url, res, undefined, rej)).then(markShared));
    // A cancelled or failed launch can be retried.
    const request = gltfCache.get(url);
    request.catch(() => { if (gltfCache.get(url) === request) gltfCache.delete(url); });
  }
  return gltfCache.get(url);
}
export function prepareCarModel(url, signal) {
  if (!url) return Promise.resolve();
  if (signal?.aborted) return Promise.reject(signal.reason);
  const request = loadGLTF(url, signal);
  if (!signal) return request;
  // GLTFLoader's download/decoding can outlive a launch abort, even when
  // the packed JSON fetch itself takes a signal. Stop waiting immediately.
  return new Promise((resolve, reject) => {
    const abort = () => {
      if (gltfCache.get(url) === request) gltfCache.delete(url);
      reject(signal.reason);
    };
    const finish = (callback, value) => {
      signal.removeEventListener('abort', abort);
      callback(value);
    };
    signal.addEventListener('abort', abort, { once: true });
    request.then(value => finish(resolve, value), error => finish(reject, error));
  });
}
export function resetCarViews() {
  gltfCache.clear();
  upgraded.clear();
}
// Tripo exports one baseColor texture with a flat matte PBR. We classify every texel by colour into
// paint / glass / lamp / bright metal / dark trim / rubber and give each a physical response:
//   paint  : metallic base (flakes) under a mirror clearcoat
//   glass  : dark tint, perfectly smooth -> reads as glass through reflections, not as a grey panel
//   lamps  : emissive (tail lamps brighten under braking)
//   metal  : rims / exhaust tips, brushed metal
//   trim   : satin plastic, rubber: rough and dark
const upgraded = new Map();
// texture budget: base colour at 2048 (1024 on 'low'); PBR + emissive/paint-mask maps at half of that
const TEXQ = { base: 2048 };
export function setCarTextureQuality(level) { TEXQ.base = level === 'low' ? 1024 : 2048; }
// a canvas texture frees its CPU-side canvas once it is on the GPU (context loss reloads the page)
function gpuTex(c, srgb, flipY) {
  const t = new THREE.CanvasTexture(c); t.flipY = flipY; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8;
  t.onUpdate = () => { setTimeout(() => { if (c.width > 1) { c.width = 1; c.height = 1; } }, 0); };
  return t;
}
// classification of one model texture (cached on the texture, so the source image can be released afterwards)
//   base : colour (glass darkened)          sRGB
//   pbr  : R clearcoat, G roughness, B metal  linear
//   em   : R lamp, B paint mask               linear (paint mask drives opponent liveries in the shader)
function classify(tex, mode = 'auto') {
  const cache = tex.userData.cls || (tex.userData.cls = {});
  if (cache[mode]) return cache[mode];
  const img = tex.image;
  if (!img || !img.width) return null;
  const S = Math.min(TEXQ.base, img.width), S2 = Math.max(256, S >> 1);
  const mk = (n) => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
  const cBase = mk(S);
  const gb = cBase.getContext('2d', { willReadFrequently: true }); gb.imageSmoothingQuality = 'high'; gb.drawImage(img, 0, 0, S, S);
  const id = gb.getImageData(0, 0, S, S), d = id.data;
  const pbr = new ImageData(S, S), pd = pbr.data, em = new ImageData(S, S), ed = em.data;
  let lpSum = 0, lpW = 0, red = 0, green = 0, blue = 0;
  // dominant saturated hue = body colour (if the car itself is red, no texel is treated as a lamp)
  const hist = new Float32Array(36);
  const hsl = (r, g, b) => {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, c = mx - mn;
    const s = c < 1e-4 ? 0 : c / (1 - Math.abs(2 * l - 1));
    let h = 0; if (c > 1e-4) h = mx === r ? ((g - b) / c + 6) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
    return [h * 60, s, l];
  };
  for (let i = 0; i < d.length; i += 64) { const [h, sat, l] = hsl(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255); if (sat > 0.3 && l > 0.12) hist[Math.floor(h / 10) % 36] += 1; }
  let dom = 0; for (let k = 1; k < 36; k++) if (hist[k] > hist[dom]) dom = k;
  const domHue = dom * 10 + 5, carIsRed = domHue < 25 || domHue > 335;
  const hueDist = (a, b) => { const x = Math.abs(a - b) % 360; return x > 180 ? 360 - x : x; };
  const smooth = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    const [h, sat, l] = hsl(r, g, b);
    // 'light': white / silver body -> bright, low-saturation texels are paint (not chrome)
    const paint = mode === 'light'
      ? Math.max((1 - smooth(0.1, 0.2, sat)) * smooth(0.55, 0.68, l), smooth(0.2, 0.34, sat) * smooth(0.06, 0.14, l) * 0.6 * (1 - smooth(25, 45, hueDist(h, domHue))))
      : smooth(0.2, 0.34, sat) * smooth(0.06, 0.14, l) * (1 - smooth(25, 45, hueDist(h, domHue)) * 0.6);
    const glass = (1 - smooth(0.16, 0.26, sat)) * smooth(0.22, 0.32, l) * (1 - smooth(0.74, 0.84, l)) * (1 - smooth(18, 30, hueDist(h, 198))) * (1 - paint);
    const lamp = carIsRed ? 0 : smooth(0.3, 0.45, sat) * (1 - smooth(14, 26, hueDist(h, 355))) * smooth(0.12, 0.2, l);
    const rubber = 1 - smooth(0.1, 0.17, l);
    const metal = (1 - smooth(0.2, 0.3, sat)) * smooth(0.3, 0.45, l) * (1 - glass) * (1 - paint);
    const trim = Math.max(0, 1 - paint - glass - lamp - rubber - metal);
    red += paint*r*r; green += paint*g*g; blue += paint*b*b;
    lpSum += paint * (0.2126 * r * r + 0.7152 * g * g + 0.0722 * b * b); lpW += paint;   // ≈ linear luminance of the paint
    const rough = paint * 0.42 + glass * 0.03 + lamp * 0.12 + rubber * 0.9 + metal * 0.3 + trim * 0.62;
    const metl = paint * 0.32 + metal * 0.9;
    const coat = Math.min(1, paint + glass + lamp * 0.8);
    pd[i] = 255 * coat; pd[i + 1] = 255 * Math.min(1, rough); pd[i + 2] = 255 * metl; pd[i + 3] = 255;
    const gk = 1 - glass * 0.9;
    d[i] *= gk; d[i + 1] *= gk; d[i + 2] *= gk * (1 + glass * 0.1);
    ed[i] = 255 * lamp; ed[i + 1] = 0; ed[i + 2] = 255 * Math.min(1, paint); ed[i + 3] = 255;
  }
  gb.putImageData(id, 0, 0);
  // PBR / emissive: softened (jpeg noise -> speckled masks otherwise) and halved in resolution
  const half = (data) => { const t = mk(S); t.getContext('2d').putImageData(data, 0, 0); const c = mk(S2), g = c.getContext('2d'); g.filter = 'blur(0.6px)'; g.drawImage(t, 0, 0, S2, S2); t.width = t.height = 1; return c; };
  const fy = tex.flipY;
  const C = { mode, base: gpuTex(cBase, true, fy), pbr: gpuTex(half(pbr), false, fy), em: gpuTex(half(em), false, fy), paintL: lpW > 0 ? Math.max(0.03, lpSum / lpW) : 0.3 };
  C.paintColor = lpW > 0 ? new THREE.Color(red/lpW, green/lpW, blue/lpW) : null;
  cache[mode] = C;
  // the 4096² source image is no longer needed (64 MB decoded): release it
  if (img.close) { try { img.close(); } catch (e) { /* not closable */ } }
  tex.image = null;
  return C;
}
// car paint shader: livery re-colour from the paint mask (per-material uniform, no extra textures), lamp
// emission from the mask's red channel, metallic flakes under the clearcoat (faded out below pixel size)
function carShader(mat, paintL) {
  const U = {
    uTint: { value: new THREE.Color(1, 1, 1) }, uTintOn: { value: 0 }, uPaintL: { value: paintL },
    uDeposits: { value: new THREE.Vector2() },
    uStopLens: { value: new THREE.Vector4() }, uStopLamp: { value: 0 },
  };
  mat.userData.U = U; mat.userData.paintL = paintL; mat.userData.carShader = true;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = '#ifdef STOCK_STOP_LENS\nattribute float bodyAO; varying float vBodyAO; varying vec3 vStopLensPosition;\n#endif\n' +
      sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef STOCK_STOP_LENS
          vStopLensPosition = position;
          vBodyAO = bodyAO;
        #endif`);
    sh.fragmentShader = 'uniform vec3 uTint; uniform float uTintOn; uniform float uPaintL;\n' +
      '#ifdef STOCK_STOP_LENS\nuniform mat4 modelMatrix; varying float vBodyAO; varying vec3 vStopLensPosition;\nuniform vec2 uDeposits; uniform vec4 uStopLens; uniform float uStopLamp;\n#endif\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        #ifdef USE_EMISSIVEMAP
        // The stock S15 atlas misclassifies a baked wing silhouette as trim.
        // Shade this part of the deck as adjacent white paint before applying
        // opponent tint. Bounds use the original 4096 px atlas at every LOD.
        #ifdef S15_DECK
          vec2 deckUV = vMapUv * 4096.0;
          float deck = smoothstep(1885., 1897., deckUV.x) * (1. - smoothstep(2237., 2248., deckUV.x))
                     * smoothstep(2100., 2139., deckUV.y) * (1. - smoothstep(2222., 2246., deckUV.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.663, 0.673, 0.663), deck);
        #else
          const float deck = 0.;
        #endif
        #ifdef STOCK_STOP_LENS
          vec3 lensPos = vStopLensPosition;
          float windowMask = smoothstep(uStopLens.x, uStopLens.x + .006, abs(lensPos.x))
            * smoothstep(uStopLens.y, uStopLens.y + .006, lensPos.y)
            * (1. - smoothstep(uStopLens.z - .006, uStopLens.z, lensPos.y))
            * (1. - smoothstep(uStopLens.w - .012, uStopLens.w, lensPos.z));
          vec3 lensColor = diffuseColor.rgb;
          float redContrast = (lensColor.r - max(lensColor.g, lensColor.b)) / max(lensColor.r, .02);
          float lensTint = smoothstep(.012, .050, lensColor.r) * smoothstep(.37, .64, redContrast);
          float ax = abs(lensPos.x);
          #ifdef STOP_LENS_KAZE
            // The lower edge descends toward the wing. Exclude a red atlas
            // reflection on the trunk directly below the optical strip.
            float lowerEdge = .1665 - .007 * smoothstep(.117, .149, ax);
            float inside = smoothstep(lowerEdge - .001, lowerEdge + .001, lensPos.y);
            float spill = windowMask * lensTint * (1. - inside);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012,.023,.065), spill);
            lensTint *= inside;
          #elif defined(STOP_LENS_86)
            // Red body and dark tail optics share one atlas. Use the measured
            // optical path instead of treating adjacent red paint as glass.
            float eye = length(vec2((ax - .157) / .014, (lensPos.y - .188) / .007));
            float ring = smoothstep(.49, .68, eye) * (1. - smoothstep(.83, 1., eye));
            float strip = smoothstep(.096, .103, ax) * (1. - smoothstep(.147, .156, ax))
                        * (1. - smoothstep(.0011, .0024, abs(lensPos.y - (.1972 - .032 * (ax - .104)))));
            lensTint = max(ring, strip);
          #elif defined(STOP_LENS_720)
            float xOff = ax - .149;
            float stripY = .1532 + 7.4 * xOff * xOff;
            lensTint = smoothstep(.132, .143, ax) * (1. - smoothstep(.178, .188, ax))
                       * (1. - smoothstep(.0016, .0039, abs(lensPos.y - stripY)));
          #endif
          float stopLens = windowMask * lensTint;
          // Front reflector recesses: restrict the optical layer to neutral
          // highlights in the outboard nose, excluding painted bodywork.
          float lampArea = smoothstep(.365,.411,lensPos.z) * smoothstep(.073,.116,ax)
            * smoothstep(.084,.108,lensPos.y) * (1.-smoothstep(.157,.182,lensPos.y));
          #ifdef S15_DECK
            lampArea *= 1. - smoothstep(.127, .143, lensPos.y);
          #endif
          float chrome = min(lensColor.r,min(lensColor.g,lensColor.b));
          float headLens = lampArea * smoothstep(.028,.20,chrome)
            * (1.-smoothstep(.08,.36,max(max(lensColor.r,lensColor.g),lensColor.b)-chrome));
          float cover = stopLens;
          #ifdef STOP_LENS_KAZE
            // The reflector and the clear outer shoulder share the red cover.
            float bottom = lowerEdge + .011 * smoothstep(.17, .184, ax);
            float top = .188 + .004 * smoothstep(.10, .17, ax);
            cover = max(cover, smoothstep(.080, .088, ax) * smoothstep(-.08, .32, redContrast)
              * smoothstep(bottom, bottom + .002, lensPos.y)
              * (1. - smoothstep(top, top + .002, lensPos.y))
              * (1. - smoothstep(-.397, -.386, lensPos.z)));
          #endif
          float optic = smoothstep(.018, .55, lensColor.r);
          float lensDetail = .15 + .85 * optic * optic;
          #if defined(STOP_LENS_86) || defined(STOP_LENS_720)
            lensDetail = max(.74, lensDetail);
          #endif
          // Optically layered tinted cover: a small lift through the red lens;
          // no framebuffer transparency or holes in the shared opaque body.
          diffuseColor.rgb = mix(diffuseColor.rgb, lensColor * vec3(.42, .18, .14), stopLens);
        #endif
        { float pm = mix(texture2D(emissiveMap, vEmissiveMapUv).b, 1., deck) * uTintOn;
          #ifdef STOCK_STOP_LENS
          pm *= 1. - cover;
          #endif
          float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          diffuseColor.rgb = mix(diffuseColor.rgb, uTint * clamp(l / uPaintL, 0.22, 1.5), pm); }
        #endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        #if defined(STOCK_STOP_LENS) && defined(USE_EMISSIVEMAP)
          roughnessFactor = mix(roughnessFactor, .21, stopLens);
          roughnessFactor = mix(roughnessFactor, .13, headLens);
        #endif`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        #ifdef STOCK_STOP_LENS
          metalnessFactor *= 1. - stopLens;
        #endif
        #ifdef S15_DECK
          roughnessFactor = mix(roughnessFactor, 0.36, deck);
          metalnessFactor = mix(metalnessFactor, 0.32, deck);
        #endif`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        #ifdef STOCK_STOP_LENS
          float underbody = smoothstep(.015, .115, vStopLensPosition.y);
          float occlusion = vBodyAO * mix(.44, 1., underbody);
          reflectedLight.indirectDiffuse *= occlusion;
          reflectedLight.indirectSpecular *= mix(.48, 1., occlusion);
          vec3 worldN = inverseTransformDirection(normal, viewMatrix);
          // Approximate the visible ground hemisphere and cool sky fill.
          float ground = saturate(.5 - .5 * worldN.y);
          reflectedLight.indirectDiffuse *= mix(1.0, .86, ground);
          reflectedLight.indirectDiffuse += material.diffuseColor * vec3(.096,.094,.088)
            * ground * occlusion * mix(.18, 1., underbody);
          clearcoatSpecularIndirect *= mix(.34, 1., occlusion);
        #endif`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef STOCK_STOP_LENS
          material.clearcoat = mix(material.clearcoat, 1., headLens);
          material.clearcoatRoughness = mix(material.clearcoatRoughness, .075, headLens);
          material.clearcoatRoughness = mix(material.clearcoatRoughness, min(.62, .087 + geometryRoughness + .32 * deposits), finishMask);
        #endif
        #ifdef S15_DECK
          material.clearcoat = mix(material.clearcoat, 1., deck);
        #endif`)
      .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
        #if defined(STOCK_STOP_LENS) && defined(USE_CLEARCOAT)
          // The clear film has a shallower, longer ripple than the flakes below.
          vec2 grain = (paintMetres.xy + paintMetres.z * vec2(.63,.77)) * 520.;
          float fade = 1.-smoothstep(1.,3.8,length(fwidth(grain)));
          vec2 peel = sin(grain.xy + sin(grain.yx*1.37));
          clearcoatNormal = normalize(clearcoatNormal + paintFrame * vec3(peel,0.) * .002 * finishMask * fade);
        #endif`)
      .replace('#include <emissivemap_fragment>', `#ifdef USE_EMISSIVEMAP
        { float lm = texture2D(emissiveMap, vEmissiveMapUv).r; lm *= lm; totalEmissiveRadiance *= vec3(lm, lm * 0.021, lm * 0.021); }
        #ifdef STOCK_STOP_LENS
          // Stock LEDs are added behind the cover after specular lighting.
          totalEmissiveRadiance = vec3(0.);
        #endif
        #endif`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #ifdef STOCK_STOP_LENS
          // Filter the broad metallic reflection through the pigment only.
          // The physical shader adds the untinted dielectric coat afterwards.
          reflectedLight.directSpecular *= paintFilter * (1. + sparkle);
          reflectedLight.indirectSpecular *= paintFilter;
        #endif`)
      .replace('#include <opaque_fragment>', `#if defined(STOCK_STOP_LENS) && defined(USE_EMISSIVEMAP)
        // Recess the reflector behind the cool, glossy headlamp cover.
        float fresnel = pow(1. - saturate(dot(normal,normalize(vViewPosition))), 3.);
        vec3 reflector = outgoingLight * vec3(.76,.85,.94) + vec3(.05,.075,.10)*fresnel;
        outgoingLight = mix(outgoingLight, reflector, headLens);
        // Tint the reflector and compress sky highlights without flattening
        // the internal pattern. The backing remains opaque to the body.
        float reflected = dot(outgoingLight, vec3(.30, .55, .15));
        float red = .72 * outgoingLight.r + .48 * reflected;
        vec3 lens = vec3(.38 * red / (.21 + red), .004 * reflected, .003 * reflected);
        lens += vec3(.11, .018, .012) * min(1., reflected);
        outgoingLight = mix(outgoingLight, lens, cover);
        outgoingLight += vec3(1.04, .0008, .0003) * uStopLamp * stopLens * lensDetail;
      #endif
      #include <opaque_fragment>`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      float finishMask = 0., deposits = 0.;
      vec3 paintFilter = vec3(1.);
      float sparkle = 0.;
      #ifdef STOCK_STOP_LENS
        float paintScale = max(.0001,length(modelMatrix[0].xyz));
        vec3 paintMetres = vStopLensPosition * paintScale;
        mat3 paintFrame = mat3(viewMatrix) * mat3(modelMatrix) / paintScale;
      #endif
      #ifdef USE_CLEARCOATMAP
      {
        float coatM = texture2D(clearcoatMap, vClearcoatMapUv).r;
        float metM = texture2D(metalnessMap, vMetalnessMapUv).b;
        float pm = coatM * smoothstep(0.14, 0.30, metM);
        #ifdef S15_DECK
          pm = mix(pm, 1., deck);
        #endif
        #ifdef STOCK_STOP_LENS
          finishMask = pm * (1.-cover) * (1.-headLens);
          float facing = saturate(dot(normal, normalize(vViewPosition)));
          vec3 panel = vStopLensPosition;
          float soil = mix(uDeposits.y, uDeposits.x, smoothstep(-.06,.06,panel.x));
          float streak = sin(dot(panel, vec3(53.,311.,17.)) + 2. * sin(panel.z * 41.));
          deposits = finishMask * soil * (1. - smoothstep(.08,.42,panel.y))
            * (.77 + .21 * streak * (1. - smoothstep(.4,2.,fwidth(panel.y)*311.)));
          float clean = finishMask * (1.-deposits);
          float edge = 1.-facing;
          vec3 base = diffuseColor.rgb;
          vec3 pigment = base / max(.035,max(base.r,max(base.g,base.b)));
          // Longer optical path through coloured binder at oblique angles.
          vec3 absorption = (1.-pigment)*(.09+.36*edge*edge);
          diffuseColor.rgb *= mix(vec3(1.),(1.-absorption)*(.78+.35*facing),clean);
          paintFilter = 1.-clean*absorption;
          roughnessFactor = mix(roughnessFactor,.295+.095*edge,finishMask);
          metalnessFactor = mix(metalnessFactor,.49,finishMask);
          // Hash three-dimensional cells on the panel, independent of UV seams.
          // Subpixel flakes converge to the mean metallic lobe on distant cars.
          vec3 cells = paintMetres * 245.;
          float footprint = length(fwidth(cells));
          float resolved = clean*(1.-smoothstep(.34,1.7,footprint));
          vec3 seed = fract(floor(cells)*vec3(.1031,.1030,.0973));
          seed += dot(seed,seed.yxz+33.33);
          vec3 flake = fract((seed.xxy+seed.yxx)*seed.zyx)-.5;
          normal = normalize(normal + paintFrame*flake*(.044*resolved));
          sparkle = resolved*(smoothstep(.30,.50,flake.z)-.10)*.32;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.14,.101,.071), .54 * deposits);
          roughnessFactor += .25 * deposits;
          metalnessFactor *= 1. - .8 * deposits;
        #endif
      }
      #endif`);
  };
  mat.customProgramCacheKey = () => 'carpaint4';
}
function upgradeMaterial(m, lamps = true, mode = 'auto') {
  const key = m.uuid + (lamps ? ':L' : ':N') + mode;
  if (upgraded.has(key)) return upgraded.get(key);
  const C = m.map ? classify(m.map, mode) : null;
  let out = m;
  if (C) {
    out = new THREE.MeshPhysicalMaterial({
      map: C.base, roughness: 1, metalness: 1, roughnessMap: C.pbr, metalnessMap: C.pbr,
      clearcoat: 1, clearcoatMap: C.pbr, clearcoatRoughness: 0.155,
      emissive: lamps ? 0xffffff : 0x000000, emissiveMap: lamps ? C.em : null, emissiveIntensity: 0.35,
      specularIntensity: 1, envMapIntensity: 1,
    });
    carShader(out, C.paintL);
    out.userData.paintColor = C.paintColor;
    out.userData.shared = true;
  }
  upgraded.set(key, out);
  return out;
}
// every car gets its own material instance (textures shared): brake lights, livery colour, glow stay per car
function instanceMat(mat, tint) {
  const c = mat.clone();
  c.userData = {};
  if (mat.userData.carShader) {
    carShader(c, mat.userData.paintL);
    c.userData.paintColor = mat.userData.paintColor;
    if (tint != null) { c.userData.U.uTint.value.setHex(tint); c.userData.U.uTintOn.value = 1; }
  }
  return c;
}
// shared sprites / blob texture (one each for all cars)
let flameTexShared = null, blobTexShared = null;
function flameTexture() {
  if (flameTexShared) return flameTexShared;
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,230,1)'); gr.addColorStop(0.25, 'rgba(255,190,80,0.9)'); gr.addColorStop(0.6, 'rgba(255,90,20,0.35)'); gr.addColorStop(1, 'rgba(255,40,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return (flameTexShared = new THREE.CanvasTexture(c));
}
function blobTexture() {
  if (blobTexShared) return blobTexShared;
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  // Pack occlusion, reflected paint and the two rear lights into one
  // linear lookup. Positive V points behind the car after plane rotation.
  const pixels = g.createImageData(64, 128);
  const smooth = THREE.MathUtils.smoothstep;
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
    const u = Math.abs(x / 31.5 - 1) * 1.9;
    const v = (1 - y / 63.5) * 1.6;
    const radius = Math.pow(u**4 + v**4, .25);
    const core = 1 - smooth(radius, .46, 1.42);
    const sill = smooth(radius, .74, 1.06) * (1 - smooth(radius, 1.06, 1.56));
    const lamp = Math.exp(-(((u-.66)/.39)**2 + ((v-.97)/.19)**2)) * smooth(v,.76,1);
    const i = 4 * (y*64+x);
    pixels.data[i] = 247 * core;
    pixels.data[i+1] = 255 * sill;
    pixels.data[i+2] = 255 * lamp * (1 - smooth(v,1.36,1.6));
    pixels.data[i+3] = 255;
  }
  g.putImageData(pixels, 0, 0);
  blobTexShared = new THREE.CanvasTexture(c);
  blobTexShared.colorSpace = THREE.NoColorSpace;
  return blobTexShared;
}
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _m4 = new THREE.Matrix4();

function profileShape(pts) {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  return s;
}

export class CarView {
  constructor(car, opts = {}) {
    this.car = car;
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.shell = new THREE.Group();
    this.body.add(this.shell);
    this.motion = {};
    const ghost = !!opts.ghost;
    this.ghost = ghost; this.paintMode = opts.paint || 'auto'; this.tint = opts.tint != null ? opts.tint : null;
    const gy = -car.spec.cgHeight; // ground level in body frame
    const paint = ghost
      ? new THREE.MeshStandardMaterial({ color: 0x66ccff, transparent: true, opacity: 0.28, depthWrite: false, roughness: 0.3 })
      : new THREE.MeshPhysicalMaterial({ color: opts.color || 0xc8102e, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 });
    const glass = ghost ? paint : new THREE.MeshPhysicalMaterial({ color: 0x0c1218, metalness: 0.2, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.85 });
    const dark = ghost ? paint : new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 });
    this.placeholder = new THREE.Group();
    // side profile (z forward, y up), ground at 0
    const lower = profileShape([
      [2.12, 0.2], [2.17, 0.42], [2.05, 0.6], [1.2, 0.72], [0.7, 0.8], [-1.55, 0.86], [-2.02, 0.9], [-2.13, 0.82], [-2.12, 0.28], [-1.6, 0.2],
      [-1.55, 0.36], [-1.45, 0.52], [-1.2, 0.6], [-0.9, 0.6], [-0.7, 0.5], [-0.6, 0.2], [0.8, 0.2], [0.9, 0.48], [1.1, 0.6], [1.45, 0.6], [1.7, 0.48], [1.78, 0.2],
    ]);
    const lowerG = new THREE.ExtrudeGeometry(lower, { depth: WID - 0.12, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 3, steps: 1 });
    lowerG.translate(0, 0, -(WID - 0.12) / 2);
    lowerG.rotateY(-Math.PI / 2); // shape x -> +z (forward), extrude -> width
    const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const taper = (g, fn) => { const p = g.getAttribute('position'); for (let k = 0; k < p.count; k++) { p.setX(k, p.getX(k) * fn(p.getY(k), p.getZ(k))); } g.computeVertexNormals(); };
    taper(lowerG, (y, z) => 1 - 0.07 * ss(0.5, 0.9, y) - 0.16 * ss(1.55, 2.2, z) * ss(0.2, 0.7, y) - 0.1 * ss(1.75, 2.15, -z) - 0.04 * ss(0.3, 0.05, y));
    const bodyMesh = new THREE.Mesh(lowerG, paint);
    bodyMesh.castShadow = !ghost;
    this.placeholder.add(bodyMesh);
    const cabin = profileShape([[0.72, 0.8], [0.0, 1.27], [-0.6, 1.31], [-1.12, 1.18], [-1.62, 0.88]]);
    const cabinG = new THREE.ExtrudeGeometry(cabin, { depth: WID - 0.5, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.07, bevelSegments: 3 });
    cabinG.translate(0, 0, -(WID - 0.5) / 2);
    cabinG.rotateY(-Math.PI / 2);
    taper(cabinG, (y) => 1 - 0.2 * ss(0.85, 1.32, y));
    const cab = new THREE.Mesh(cabinG, glass); cab.castShadow = !ghost;
    this.placeholder.add(cab);
    // roof panel (paint) on top of glasshouse
    const roof = new THREE.Mesh(new THREE.BoxGeometry(WID - 0.86, 0.05, 0.9), paint);
    roof.position.set(0, 1.33, -0.38); roof.rotation.x = 0.03; this.placeholder.add(roof);
    if (!ghost) {
      const lightG = new THREE.BoxGeometry(0.42, 0.1, 0.05);
      const hl = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xeef4ff, emissiveIntensity: 0.6 });
      this.tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1010, emissiveIntensity: 0.3 });
      for (const x of [0.58, -0.58]) {
        const h = new THREE.Mesh(lightG, hl); h.position.set(x, 0.6, 2.1); h.rotation.x = -0.4; this.placeholder.add(h);
        const t = new THREE.Mesh(lightG, this.tailMat); t.position.set(x, 0.8, -2.12); this.placeholder.add(t);
      }
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 0.05), dark); grille.position.set(0, 0.35, 2.15); this.placeholder.add(grille);
      const diff = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.18, 0.1), dark); diff.position.set(0, 0.3, -2.14); this.placeholder.add(diff);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.03, 0.22), dark); wing.position.set(0, 0.95, -1.95); this.placeholder.add(wing);
    }
    this.placeholder.position.y = gy;
    // contact shadow (ambient occlusion blob) under the car, projected on the ground each frame
    if (!ghost) {
      const t = blobTexture();
      this.blob = new THREE.Mesh(new THREE.PlaneGeometry((car.spec.dims?.[1] ?? WID) * 1.9, (car.spec.dims?.[0] ?? LEN) * 1.6), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, opacity: 0.75 }));
      const tint = new THREE.Color(this.tint ?? paint.color);
      this.roadLight = { uPaintBounce: { value: tint }, uBrakeGlow: { value: 0 }, uPavement: { value: 1 } };
      this.blob.material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, this.roadLight);
        shader.fragmentShader = 'uniform vec3 uPaintBounce; uniform float uBrakeGlow, uPavement;\n' +
          shader.fragmentShader.replace('#include <map_fragment>', `
            vec3 masks = texture2D(map, vMapUv).rgb;
            float bounce = masks.g * .078 * uPavement;
            float lamp = masks.b * .032 * uBrakeGlow * uPavement;
            float a = masks.r + bounce + lamp;
            vec3 paint = uPaintBounce / max(.16, max(max(uPaintBounce.r,uPaintBounce.g),uPaintBounce.b));
            diffuseColor.rgb = (vec3(.005,.007,.011)*masks.r + (.065 + .22*paint)*bounce
              + vec3(.69,.021,.008)*lamp) / max(a,.001);
            diffuseColor.a *= min(1., a);
          `);
      };
      this.blob.rotation.x = -Math.PI / 2;
      this.blobRoot = new THREE.Group(); this.blobRoot.add(this.blob);
      this.blobRoot.renderOrder = 2;
    }
    this.shell.add(this.placeholder);

    // wheels
    this.wheels = [];
    const R = car.spec.wheelRadius;
    const tireG = new THREE.CylinderGeometry(R, R, 0.215, 28, 1); tireG.rotateZ(Math.PI / 2);
    const rimG = new THREE.CylinderGeometry(R * 0.68, R * 0.68, 0.2, 20, 1); rimG.rotateZ(Math.PI / 2);
    const tireM = ghost ? paint : new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.85 });
    const rimM = ghost ? paint : new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.9, roughness: 0.25 });
    const spokeG = new THREE.BoxGeometry(0.04, R * 1.3, 0.06);
    const discG = new THREE.CylinderGeometry(R * 0.58, R * 0.58, 0.028, 28); discG.rotateZ(Math.PI / 2);
    const calG = new THREE.BoxGeometry(0.07, 0.16, 0.2);
    this.discMats = [];
    for (const w of car.wheels) {
      const steer = new THREE.Group();
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(tireG, tireM); tire.castShadow = !ghost;
      spin.add(tire);
      const rim = new THREE.Mesh(rimG, rimM); rim.position.x = w.left ? 0.012 : -0.012; spin.add(rim);
      if (!ghost) for (let k = 0; k < 5; k++) {
        const sp = new THREE.Mesh(spokeG, rimM);
        sp.rotation.x = k * Math.PI * 2 / 5; sp.position.x = w.left ? 0.1 : -0.1; spin.add(sp);
      }
      if (!ghost) {
        // brake disc (glows with temperature) + caliper (fixed to upright)
        const dm = new THREE.MeshStandardMaterial({ color: 0x6d6f73, metalness: 0.85, roughness: 0.38, emissive: 0x000000 });
        this.discMats.push(dm);
        const disc = new THREE.Mesh(discG, dm); disc.position.x = w.left ? -0.03 : 0.03; spin.add(disc);
        const cal = new THREE.Mesh(calG, new THREE.MeshStandardMaterial({ color: 0xd4202a, roughness: 0.4, metalness: 0.3 }));
        cal.position.set(w.left ? -0.03 : 0.03, R * 0.42, w.front ? -0.06 : 0.06); steer.add(cal);
      }
      steer.add(spin);
      steer.position.set(w.hp.x * 0.985, 0, w.hp.z);
      this.body.add(steer);
      const wheel = { steer, spin, w };
      this.wheels.push(wheel);
      if (!ghost) {
        tire.material = tireM.clone();
        bindTire(tire, wheel, R);
      }
    }
    if (!ghost) {
      this.patches = contactPatches();
      this.body.add(this.patches);
    }
    // exhaust flames (additive sprites), positions updated when a model loads
    this.flames = [];
    if (!ghost) {
      this.flameTex = flameTexture();
      this.setExhaust([new THREE.Vector3(0.45, -0.28, -2.18), new THREE.Vector3(-0.45, -0.28, -2.18)]);
    }
    this.flameT = 0;
    if (opts.glb) { this.placeholder.visible = false; for (const v of this.wheels) v.steer.visible = false; if (this.blobRoot) this.blobRoot.visible = false; this.ready = this.loadGLB(opts.glb); }
  }

  loadGLB(url) {
    return loadGLTF(url).then((gltf) => {
      if (this.disposed) return;
      const sp = this.car.spec;
      const scene = gltf.scene.clone(true);
      const byName = {};
      scene.traverse((o) => { if (o.isMesh) byName[o.name] = o; });
      const info = gltf.asset && gltf.asset.extras && gltf.asset.extras.wheels;
      const ghostMat = this.ghost ? new THREE.MeshStandardMaterial({ color: 0x66ccff, transparent: true, opacity: 0.28, depthWrite: false }) : null;
      const prep = (m, lamps = false) => { m.castShadow = !this.ghost; m.receiveShadow = !this.ghost; m.material = ghostMat || instanceMat(upgradeMaterial(m.material, lamps, this.paintMode), lamps ? this.tint : null); };
      if (!info || !byName.body || !byName.wheel_FL) {
        // plain model: fit by length, keep placeholder wheels
        scene.traverse((o) => { if (o.isMesh) prep(o, true); });
        const box = new THREE.Box3().setFromObject(scene); const size = box.getSize(new THREE.Vector3());
        if (size.x > size.z) scene.rotation.y = Math.PI / 2;
        const box2 = new THREE.Box3().setFromObject(scene); const s2 = box2.getSize(new THREE.Vector3());
        scene.scale.multiplyScalar(LEN / Math.max(s2.x, s2.z));
        const box3 = new THREE.Box3().setFromObject(scene); const c = box3.getCenter(new THREE.Vector3());
        scene.position.sub(new THREE.Vector3(c.x, box3.min.y, c.z));
        const holder = new THREE.Group(); holder.add(scene); holder.position.y = -sp.cgHeight + 0.02;
        this.placeholder.visible = false; this.shell.add(holder); return;
      }
      // split model: body + wheel_XX (rotating) + caliper_XX (fixed to upright), model space, +Z forward
      const zF = info.FL.center[2], zR = info.RL.center[2], yc = info.FL.center[1];
      const s = sp.wheelbase / (zF - zR);
      const a = sp.wheelbase * (1 - sp.frontWeight);
      const ride = sp.rideOffset ? sp.rideOffset[0] : 0;
      const yWheel = sp.hardpointY - this.car.sStatic - ride;
      if (!this.ghost) {
        fitCarGlass(byName.body, url);
        if (Object.hasOwn(STOP_LENS, url)) byName.body.geometry = smoothBody(byName.body.geometry);
      }
      const holder = new THREE.Group();
      holder.scale.setScalar(s);
      holder.position.set(0, yWheel - s * yc, a - s * zF);
      prep(byName.body, true); holder.add(byName.body);
      if (!this.ghost) {
        this.tailMat = byName.body.material;
        if (this.tint == null && this.tailMat.userData.paintColor)
          this.roadLight.uPaintBounce.value.copy(this.tailMat.userData.paintColor);
        if (url === './s15.json' && this.tailMat.userData.carShader) this.tailMat.defines.S15_DECK = 1;
        const bounds = Object.hasOwn(STOP_LENS, url) ? STOP_LENS[url] : null;
        if (bounds && this.tailMat.userData.carShader && this.tailMat.emissiveMap) {
          this.tailMat.defines.STOCK_STOP_LENS = 1;
          if (url === './car.json') this.tailMat.defines.STOP_LENS_KAZE = 1;
          if (url === './gt86.json') this.tailMat.defines.STOP_LENS_86 = 1;
          if (url === './mclaren.json') this.tailMat.defines.STOP_LENS_720 = 1;
          this.tailMat.userData.U.uStopLens.value.fromArray(bounds);
        }
      }
      this.shell.add(holder);
      this.placeholder.visible = false;
      const names = ['FL', 'FR', 'RL', 'RR'];
      this.wheels.forEach((v, i) => {
        const n = names[i], wi = info[n], wm = byName['wheel_' + n], cm = byName['caliper_' + n];
        if (!wm) return;
        const k = sp.wheelRadius / wi.radius; // wheel scaled to the physical rolling radius
        for (const ch of [...v.spin.children]) ch.visible = false;
        for (const ch of [...v.steer.children]) if (ch !== v.spin) ch.visible = false;
        const pivot = (m) => { const g = new THREE.Group(); g.scale.setScalar(k); prep(m); m.position.set(-wi.center[0], -wi.center[1], -wi.center[2]); g.add(m); return g; };
        v.spin.add(pivot(wm));
        if (!this.ghost) bindTire(wm, v, wi.radius, wi.center);
        if (cm) v.steer.add(pivot(cm));
        v.steer.position.x = wi.center[0] * s;
      });
      this.discMats = [];
      this.glbRoot = holder;
      // quad exhaust tips of the model (model space, measured from the rear orthographic view)
      const tips = (gltf.asset.extras && gltf.asset.extras.exhaust) || [[0.134, 0.0625, -0.49], [0.113, 0.0625, -0.49], [-0.113, 0.0625, -0.49], [-0.134, 0.0625, -0.49]];
      const toBody = (t) => new THREE.Vector3(t[0] * s, holder.position.y + t[1] * s, holder.position.z + t[2] * s - 0.04);
      this.setExhaust(tips.map(toBody));
    }).then(() => { if (this.disposed) return; for (const v of this.wheels) v.steer.visible = true; if (this.blobRoot) this.blobRoot.visible = true; this.onReady && this.onReady(); }).catch((e) => { if (this.disposed) return; console.warn('GLB load failed', e); this.placeholder.visible = true; if (this.blobRoot) this.blobRoot.visible = true; for (const v of this.wheels) v.steer.visible = true; this.onReady && this.onReady(); });
  }

  // free this car's own GPU objects (model geometry and the shared textures stay cached)
  dispose() {
    const done = new Set();
    const free = (o) => {
      if (o.geometry && !o.geometry.userData.shared && !done.has(o.geometry)) { done.add(o.geometry); o.geometry.dispose(); }
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m && !m.userData.shared && !done.has(m)) { done.add(m); m.dispose(); }
    };
    this.root.traverse(free);
    if (this.blobRoot) this.blobRoot.traverse(free);
    this.disposed = true;
  }

  setStopLamp(pedal) {
    const on = stopLampOn(pedal);
    if (this.roadLight) this.roadLight.uBrakeGlow.value = +on;
    if (!this.tailMat) return;
    if (this.tailMat.defines?.STOCK_STOP_LENS) {
      this.tailMat.emissiveIntensity = 0.3;
      this.tailMat.userData.U.uStopLamp.value = +on;
    } else this.tailMat.emissiveIntensity = on ? 2.5 : 0.3;
  }
  updateReplay(p, q, steer, spin, brake) {
    this.shell.rotation.set(0, 0, 0);
    for (const v of this.wheels) v.steer.rotation.z = (v.w.left ? 1 : -1) * 0.02;
    this.root.position.set(p[0], p[1], p[2]);
    this.root.quaternion.set(q[0], q[1], q[2], q[3]);
    for (const v of this.wheels) { v.steer.position.y = v.w.hp.y - this.car.sStatic; v.steer.rotation.y = v.w.front ? steer : 0; v.spin.rotation.x = spin; }
    this.tailMat?.userData?.U?.uDeposits?.value?.set(0, 0);
    updateTires(this, false, true);
    this.setStopLamp(brake);
    if (this.roadLight) this.roadLight.uPavement.value = 1;
    if (this.blob) this.blob.material.opacity = .87;
    if (this.blobRoot) { this.blobRoot.position.set(p[0], p[1] - this.car.spec.cgHeight + 0.03, p[2]); this.blobRoot.quaternion.set(q[0], q[1], q[2], q[3]); }
  }

  updateGhost(p, q, steer) {
    this.root.position.set(p[0], p[1], p[2]);
    this.root.quaternion.set(q[0], q[1], q[2], q[3]);
    for (const v of this.wheels) { v.steer.position.y = v.w.hp.y - this.car.sStatic; v.steer.rotation.y = v.w.front ? steer : 0; }
  }

  setExhaust(points) {
    if (!this.flameTex) return;
    for (const f of this.flames) this.shell.remove(f);
    this.flames = points.map((p) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flameTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      sp.position.copy(p); sp.userData.base = p.clone(); this.shell.add(sp); return sp;
    });
  }

  fire(strength) { this.flameT = Math.max(this.flameT, 0.06 + 0.06 * strength); this.flameS = 0.35 + 0.45 * strength * Math.random(); }

  // pose from sim state (pos/quat) + wheel states
  update(state, far = false) {
    const c = state || this.car;
    // Keep wheel centres on the simulated hubs. Only accent the sprung body.
    const motion = suspensionMotion(this.car, this.motion);
    this.shell.rotation.set(motion.dive * 0.22, 0, motion.lean * 0.25);
    this.root.position.set(c.pos.x, c.pos.y, c.pos.z);
    this.root.quaternion.set(c.q.x, c.q.y, c.q.z, c.q.w);
    for (const v of this.wheels) {
      const w = v.w;
      v.steer.position.y = w.hp.y - w.s;
      v.steer.rotation.y = w.steer;
      v.spin.rotation.x = w.angle;
      v.steer.rotation.z = wheelTilt(this.car.spec, w);
    }
    const soil = this.tailMat?.userData?.U?.uDeposits?.value;
    const f = this.finish;
    if (soil && f) soil.set((f[3] + f[11]) * .5, (f[7] + f[15]) * .5);
    updateTires(this, far);
    if (this.flames.length) {
      this.flameT = Math.max(0, this.flameT - 1 / 60);
      const per = this.flames.length > 2 ? 0.42 : 0.7;
      for (const f of this.flames) {
        const on = this.flameT > 0; f.material.opacity = on ? Math.min(1, this.flameT * 12) : 0;
        const k = (this.flameS || 0.5) * per * (0.75 + Math.random() * 0.5);
        f.scale.set(k * 0.8, k * 0.6, k);
        f.position.copy(f.userData.base); f.position.z -= k * 0.45; // flame centre sits just behind the tip
      }
    }
    this.setStopLamp(this.car.input.brake);
    // disc glow: black-body-ish ramp from ~450°C
    for (let i = 0; i < this.discMats.length; i++) {
      const T = this.wheels[i].w.brk.T;
      const k = Math.max(0, Math.min(1, (T - 430) / 420));
      this.discMats[i].emissive.setRGB(k * 1.0, k * k * 0.35, k * k * k * 0.05);
      this.discMats[i].emissiveIntensity = 1 + k * 3;
    }
    if (this.blobRoot) {
      // average contact points & ground normal
      let x = 0, y = 0, z = 0, nx = 0, ny = 0, nz = 0, gap = 0;
      for (const v of this.wheels) { const w = v.w; x += w.cp.x; y += w.cp.y; z += w.cp.z; nx += w.n.x; ny += w.n.y; nz += w.n.z; gap += Math.max(0, -(w.defl || 0)); }
      this.blobRoot.position.set(x / 4, y / 4 + 0.02, z / 4);
      const n = _v1.set(nx, ny, nz).normalize();
      const f = _v2.set(c.fwd.x, c.fwd.y, c.fwd.z); f.addScaledVector(n, -f.dot(n)).normalize();
      const l = _v3.crossVectors(n, f);
      this.blobRoot.quaternion.setFromRotationMatrix(_m4.makeBasis(l, n, f));
      // Contact points follow airborne hubs. Project back onto the road and
      // fade the indirect shadow as suspension droop turns into an air gap.
      gap *= .25;
      this.blobRoot.position.addScaledVector(n, -gap);
      let pavement = 0;
      for (const { w } of this.wheels) {
        if (w.contact) pavement += w.surf === 2 || w.surf === 3 ? .035 : .25;
      }
      this.roadLight.uPavement.value = far ? 0 : pavement;
      this.blob.material.opacity = .91 * (1 - THREE.MathUtils.smoothstep(gap, 0, .68));
    }
  }
}

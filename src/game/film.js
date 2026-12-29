import * as THREE from 'three';

// Called once at output, either by the material or by OutputPass. Reflection
// captures and bloom see scene-linear radiance, never the display transform.
const film = balance => `
vec3 CustomToneMapping(vec3 radiance) {
  vec3 x = clamp(radiance * toneMappingExposure * vec3(${balance.toArray().map(x => x.toFixed(6)).join(",")}), vec3(0.), vec3(256.));
  // Monotone in each channel, anchored near 18% grey. A finite slope at
  // black preserves detail, and the shoulder approaches white gradually.
  vec3 rgb = x * (x + .078) / (x * (x + .38) + .17);
  float y = dot(rgb, vec3(.2126, .7152, .0722));
  float shadow = 1. - smoothstep(.015, .27, y);
  float sun = smoothstep(.32, .85, y);
  // Fade the tint out at the endpoints. Keep saturated signal reds intact.
  vec3 tint = shadow * vec3(-.022, .009, .026) + sun * vec3(.041, .006, -.041);
  rgb += rgb * (1. - rgb) * tint;
  float signalRed = smoothstep(.25, .58, rgb.r - max(rgb.g, rgb.b));
  rgb = mix(vec3(y), rgb, mix(.965, 1., signalRed));
  return .001 + .996 * rgb;
}
`;

export function installFilm(renderer, balance = new THREE.Color(1,1,1)) {
  const originalMode = renderer.toneMapping;
  const chunks = THREE.ShaderChunk;
  const previous = chunks.tonemapping_pars_fragment;
  const curve = film(balance);
  const source = previous.replace(/vec3 CustomToneMapping\s*\([^)]*\)\s*\{[^}]*\}/, curve);
  if (!source.includes(curve)) throw new Error('Missing Three.js custom tone mapping hook');
  chunks.tonemapping_pars_fragment = source;
  renderer.toneMapping = THREE.CustomToneMapping;
  return () => {
    if (renderer.toneMapping === THREE.CustomToneMapping) renderer.toneMapping = originalMode;
    if (chunks.tonemapping_pars_fragment === source) chunks.tonemapping_pars_fragment = previous;
  };
}

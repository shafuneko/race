// SUGO pilot: original terrain albedo/cover, no edits to sun, grade, or surface physics.
// Reuse the existing world-noise fields and blade tile's spare G channel.
export function sugoCoverGLSL(roadVerge) {
  return `
    float cover = smoothstep(-0.012, 0.053, vColor.g - vColor.r);
    float gravel = smoothstep(0.036, 0.095, vColor.r - vColor.g)
                 * smoothstep(0.065, 0.13, vColor.r - vColor.b);
    // Dry, sparse vegetation and deeper, more continuous foliage form irregular
    // patches across the same slope. Rock shows on steep local faces, not by altitude.
    float growthPatch = smoothstep(0.28, 0.67, n1 * 0.72 + n0 * 0.28 + (n2 - 0.5) * 0.19);
    float tussocks = rrNoise(wp * 1.29 + vec2(41.2, -72.8));
    vec3 summer = mix(vec3(0.184, 0.218, 0.099), vec3(0.079, 0.167, 0.058), growthPatch);
    float sparse = smoothstep(0.49, 0.70, n2 * 0.48 + n3 * 0.32 + n1 * 0.20);
    float rockBank = (1.0 - smoothstep(0.58, 0.83, vWNrm.y)) * (0.55 + 0.45 * n2);
    ${roadVerge ? `
    float edgeM = vStripeU * 4.0;
    float edgeWidth = 0.22 + 0.71 * smoothstep(0.29, 0.72, n3) + 0.33 * tussocks;
    float breaks = smoothstep(0.34, 0.66, n3 * 0.44 + tussocks * 0.28 + n2 * 0.28);
    float exposed = (1.0 - smoothstep(edgeWidth * 0.22, edgeWidth, edgeM)) * breaks;
    ` : 'float exposed = 0.0;'}
    float bare = max(max(sparse * 0.65, rockBank * 0.73), exposed * 0.97);
    vec3 soil = mix(vec3(0.148, 0.111, 0.076), vec3(0.238, 0.184, 0.123), n2 * 0.69 + n3 * 0.31);
    float stone = texture2D(map, wp / 0.93 + vec2(0.29, 0.49)).g;
    float nearCam = 1.0 - smoothstep(24.0, 112.0, camD);
    float rockGrain = 1.0 + (stone - 0.52) * 0.80 * nearCam;
    // Preserve the two-scale blade pattern already present in main. Metre-scale
    // clumps break up broad areas without extending fine noise to the horizon.
    float bladeGrain = 1.0 + (det - 1.0) * 1.12;
    float value = mix(0.65, 1.30, n2 * 0.58 + n0 * 0.24 + n3 * 0.18)
                * (1.0 + (tussocks - 0.5) * 0.24 * nearCam);
    float contact = ${roadVerge ? 'clamp(vColor.g / 0.39, 0.68, 1.10)' : 'clamp(vColor.g / 0.36, 0.82, 1.15)'};
    vec3 vegetation = mix(summer * bladeGrain, soil * rockGrain, bare) * value * contact;
    vec3 trap = mix(vec3(0.27, 0.225, 0.165), vec3(0.41, 0.357, 0.278), n2) * rockGrain * (1.0 + (d2 - 0.64) * 0.22 * nearCam);
    diffuseColor.rgb *= mix(mix(base * det * 0.56, vegetation, cover), trap, gravel * 0.95);
  `;
}

export function packSugoAggregate(destination, random) {
  const W = destination.width;
  const ink = Object.assign(document.createElement('canvas'), { width: W, height: W });
  const g = ink.getContext('2d'); g.fillStyle = '#818181'; g.fillRect(0, 0, W, W);
  for (let i = 0; i < 5600; i++) {
    const x = random() * W, y = random() * W, r = 1.2 + 4.5 * random() ** 2, h = 0.8 + 2.1 * random();
    const v = Math.floor(50 + random() * 161), a = random() * Math.PI;
    g.fillStyle = `rgb(${v},${v},${v})`;
    // Wrap all near-boundary flecks so the narrow verge won't show tile seams.
    for (const dx of [-W, 0, W]) for (const dy of [-W, 0, W]) {
      if (x + dx < -6 || x + dx > W + 6 || y + dy < -6 || y + dy > W + 6) continue;
      g.beginPath(); g.ellipse(x + dx, y + dy, r, h, a, 0, Math.PI * 2); g.fill();
    }
  }
  const agg = g.getImageData(0, 0, W, W).data;
  const dst = destination.getContext('2d'), im = dst.getImageData(0, 0, W, W);
  for (let i = 0; i < agg.length; i += 4) im.data[i + 1] = agg[i];
  dst.putImageData(im, 0, 0);
}

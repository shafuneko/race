// Keep Three's atmospheric single scattering and one sky draw. Shape a broken
// fair-weather cloud field with the built-in FBM plus its one existing regional
// noise tap. No textures, extra scattering samples or raymarch.
export function naturalDaySky(source) {
  return source
    .replace('// Clouds\n', `// Broad blue overhead; aerosol light loses chroma near the horizon.
      float lowSky = 1.0 - smoothstep(0.025, 0.46, direction.y);
      vec3 clearSky = texColor - sundiscColor;
      float greySky = dot(clearSky, vec3(0.2126, 0.7152, 0.0722));
      texColor = mix(clearSky, greySky * vec3(0.91, 0.99, 1.08), 0.32 + 0.42 * lowSky) + sundiscColor;
      texColor += vec3(0.027, 0.036, 0.046) * lowSky;
      // Clouds
`)
    .replace('direction.xz / ( direction.y * elevation )', 'direction.xz / ( max(0.018, direction.y * elevation) + 0.045 )')
    .replace('cloudUV *= cloudScale;', 'cloudUV = cloudUV * cloudScale * 1.14 + vec2(0.0041, -0.0037);')
    .replace('float region = noise( cloudUV * 300.0 ) * 0.37 + 0.5;', `
      // Offset the existing macro noise sample toward the sunlight to vary which
      // banks show a grey underside. This is a directional cue, not a volume trace.
      float region = noise(cloudUV * 270.0 + vSunDirection.xz * 0.12) * 0.53 + 0.5;`)
    .replace('cloudCoverage + ( region - 0.5 ) * 0.6', 'cloudCoverage + 0.10 + ( region - 0.5 ) * 0.6')
    .replace('threshold + 0.3', 'threshold + 0.25')
    .replace('direction.y );\n\t\t\t\tcloudMask *= horizonFade;', 'direction.y );\n      horizonFade *= smoothstep(0.015, 0.135, direction.y);\n      cloudMask *= horizonFade;')
    .replace('cloudDensity * -12.0', 'cloudDensity * -17.0')
    .replace('mix( texColor, cloudColor, Fex )', 'mix(texColor, cloudColor, clamp(Fex * 1.27, 0.0, 1.0))')
    .replace('vec3 cloudColor = skyAmbient + sunColor * shade;', `
      float cumulusBase = smoothstep(threshold, threshold + 0.32, cloudNoise + 0.24 * (region - 0.5));
      vec3 cloudBase = mix(vec3(0.61, 0.68, 0.78), vec3(1.0, 0.97, 0.90), shade);
      vec3 cloudColor = mix(skyAmbient * 0.65 + sunColor * 0.55, skyAmbient * 0.52 + sunColor * 1.33, cumulusBase) * cloudBase;`);
}

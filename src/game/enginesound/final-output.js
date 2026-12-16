// Sample-peak safety after the shared compressor and all parallel returns.
// No engine gain, IR, mix balance or nominal volume is changed.
export const OUTPUT_KNEE = 31 / 32;
export const OUTPUT_CEILING = 127 / 128;
let curve;
function peakCurve() {
  if (curve) return curve;
  curve = new Float32Array(8193);
  const width = OUTPUT_CEILING - OUTPUT_KNEE;
  for (let i = 0; i < curve.length; i++) {
    const x = (i - 4096) / 2048, a = Math.abs(x);
    curve[i] = a <= OUTPUT_KNEE ? x : Math.sign(x) *
      (OUTPUT_KNEE - width * Math.expm1(-(a - OUTPUT_KNEE) / width));
  }
  return curve;
}
// Native-only factory: create and validate both nodes before touching the
// route, so unsupported construction leaves the old direct path available.
export function connectFinalOutput(ctx, source, destination = ctx.destination) {
  let scale, limiter;
  try { scale = ctx.createGain(); limiter = ctx.createWaveShaper();
    scale.gain.value = 0.5;
    limiter.curve = peakCurve();
    limiter.oversample = 'none';
  } catch {
    source.connect(destination);
    return { node: source, status: 'direct' };
  }
  source.connect(scale).connect(limiter).connect(destination);
  return { node: limiter, status: 'native-ceiling' };
}

"""Derive D_DRY in src/game/enginesound/irs.js from exhaust response D: the same colour without the reverberation.

D (engine-sim) carries exhaust, muffler and surroundings in one 0.23 s response. The mechanism synth already solves the
pipes and the muffler, so it only takes the broad colour: 1/3-octave smoothed power spectrum, minimum phase, 20 ms.
  node -e "import('./src/game/enginesound/irs.js').then(m=>console.log(JSON.stringify(m.EXHAUST_IRS.D)))" > ir-D.json
  python tools/engine-audio-qa/dry-response.py ir-D.json     prints the D_DRY entry
"""
import base64, json, sys
import numpy as np

src = json.load(open(sys.argv[1])); sr = src['sr']
D = np.frombuffer(base64.b64decode(src['b64']), '<i2') / 32767 * src['scale']
n = 1 << 16; k = np.arange(n // 2 + 1)
total = np.concatenate([[0], np.cumsum(np.abs(np.fft.rfft(D, n)) ** 2)])
lo = (k * 2 ** (-1 / 6)).astype(int); hi = np.minimum(len(k), (k * 2 ** (1 / 6)).astype(int) + 1)
smooth = (total[hi] - total[lo]) / (hi - lo)
# minimum phase from the folded real cepstrum
cep = np.fft.irfft(0.5 * np.log(smooth + smooth.max() * 1e-8), n)
fold = np.zeros(n); fold[0] = fold[n // 2] = 1; fold[1:n // 2] = 2
m = round(0.020 * sr); fade = round(0.005 * sr)
h = np.fft.irfft(np.exp(np.fft.rfft(cep * fold)), n)[:m]
h[-fade:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fade))
pcm = np.round(h / np.abs(h).max() * 32767).astype('<i2')
scale = np.sqrt(np.sum(D ** 2) / np.sum((pcm / 32767) ** 2))   # the energy of D
print(json.dumps({'sr': sr, 'scale': float(scale), 'b64': base64.b64encode(pcm.tobytes()).decode()}))

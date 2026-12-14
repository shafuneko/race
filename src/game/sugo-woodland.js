// A seeded, position-correlated woodland mask. Larger patches leave ragged
// clearings; the small octave breaks up their edges. No track-specific
// vegetation survey is implied by this procedural scenery.
function hash(x, z, seed) {
  let h = (Math.imul(x, 0x1f123bb5) ^ Math.imul(z, 0x5f356495) ^ seed) | 0;
  h = Math.imul(h ^ h >>> 16, 0x21f0aaad);
  h = Math.imul(h ^ h >>> 15, 0x735a2d97);
  return ((h ^ h >>> 15) >>> 0) / 4294967296;
}

function field(x, z, size, seed) {
  const a = x / size, b = z / size, i = Math.floor(a), j = Math.floor(b);
  let u = a - i, v = b - j;
  u *= u * (3 - 2 * u); v *= v * (3 - 2 * v);
  const p = hash(i, j, seed), q = hash(i, j + 1, seed);
  const c = p + (hash(i + 1, j, seed) - p) * u;
  const d = q + (hash(i + 1, j + 1, seed) - q) * u;
  return c + (d - c) * v;
}

export function woodlandCover(x, z) {
  return 0.64 * field(x, z, 104, 221) + 0.25 * field(x, z, 39, 333) + 0.11 * field(x, z, 15, 448);
}

export function woodlandSpecies(x, z) {
  return field(x, z, 72, 191);
}

export function woodlandProbability(cover, setback) {
  // Meadows still occasionally carry a tree. Slightly favor the less manicured
  // ground farther from the barriers over an even line down the race corridor.
  const edge = Math.max(0, Math.min(1, (cover - 0.42) / 0.25));
  // Keep scattered field-edge crowns on SUGO instead of entirely bald bowls.
  return 0.115 + edge * edge * (3 - 2 * edge) * (0.56 + 0.24 * Math.min(1, setback / 130));
}

// Local pilot adaptation of the original woodland work (cd04716 / PR #15).
export function paintWoodlandAtlas(g, w, h, R) {
  g.clearRect(0, 0, w, h);
  const blob = (x, y, rx, ry, col) => { g.fillStyle = col; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill(); };
  const cedar = (ox, old) => {
    const cx = ox + 126, top = old ? 36 : 15, base = old ? 465 : 426, lean = old ? 14 : -8;
    const stem = (y) => cx + (base - y) / (base - top) * lean;
    g.strokeStyle = '#463b2c'; g.lineCap = 'round'; g.lineWidth = 9;
    g.beginPath(); g.moveTo(cx, h); g.lineTo(stem(top + 12), top + 12); g.stroke();
    // Broken branch whorls rather than an even cone. The lower half
    // carries wider branches and a visibly irregular outer edge.
    const levels = [];
    for (let y = top + 8; y < base; y += 13 + R() * 11) {
      const t = (y - top) / (base - top);
      const spread = (16 + (old ? 104 : 77) * Math.pow(t, 0.58)) * (1 - Math.pow(t, 5) * 0.72);
      levels.push([y, spread, t]);
    }
    for (const [y, spread, t] of levels.reverse()) {
      const x0 = stem(y), ry = (11 + 10 * t) * (0.7 + R() * 0.6);
      blob(x0, y + 5, spread * 0.51, ry, old ? '#24372a' : '#243e33');
      for (const side of [-1, 1]) {
        const reach = spread * (0.52 + R() * 0.44);
        for (let k = 0; k < 21; k++) {
          const d = reach * (0.06 + R() * 0.94), zz = d / reach;
          const x = x0 + side * d, yy = y + Math.sin(zz * Math.PI * .7) * 0.24 * reach + (R() - .5) * ry * 1.45;
          const l = 15 + R() * 9 + (1 - zz) * 4 + (side < 0 ? 2 : 0);
          blob(x, yy, 4.5 + R() * 11, 3.5 + R() * 6, `hsl(${old ? 103 + R() * 25 : 126 + R() * 19},${23 + R() * 15}%,${l}%)`);
        }
      }
    }
  };
  const broadleaf = (ox, oval) => {
    const cx = ox + 128, ybase = h - 4;
    g.strokeStyle = '#4a4032'; g.lineCap = 'round'; g.lineWidth = 13;
    g.beginPath(); g.moveTo(cx, ybase); g.quadraticCurveTo(cx + (oval ? 11 : -13), 430, cx - 7, 325); g.stroke();
    const lobes = oval ? [[-43,184,51,102],[31,163,64,116],[-61,246,48,78],[45,263,49,85],[-14,297,65,78]]
                       : [[-59,209,49,76],[-21,133,52,83],[39,175,60,92],[-55,273,54,73],[46,259,62,72]];
    const leaves = [];
    for (const [dx, yy, rx, ry] of lobes) {
      const x = cx + dx + (R() - .5) * 13, y = yy + (R() - .5) * 14;
      g.strokeStyle = '#514737'; g.lineWidth = 7;
      g.beginPath(); g.moveTo(cx, 426); g.lineTo(x, y + ry * .33); g.stroke();
      leaves.push([x, y, rx, ry]);
    }
    leaves.sort((a,b) => b[1] - a[1]);
    for (const [x, y, rx, ry] of leaves) {
      blob(x, y, rx * .78, ry * .81, oval ? '#34442c' : '#384b31');
      for (let k = 0; k < 240; k++) {
        const a = R() * Math.PI * 2, rr = Math.sqrt(R()), u = Math.cos(a) * rr, v = Math.sin(a) * rr;
        const shade = 23 + (R() - .5) * 16 - v * 7 - u * 3;
        blob(x + u * rx, y + v * ry, 3 + R() * 8, 2.5 + R() * 7, `hsl(${(oval ? 88 : 105) + R() * 22},${25 + R() * 13}%,${shade}%)`);
      }
    }
  };
  for (let i=0; i<4; i++) {
    const x = i * 256;
    g.save(); g.beginPath(); g.rect(x + 2, 0, 252, h); g.clip();
    if (i < 2) cedar(x, i === 1); else broadleaf(x, i === 3);
    g.restore();
  }
}

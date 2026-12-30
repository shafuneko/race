// Cars of the town. Each body is lofted from a few curves and dressed with drawings of its side, front and back,
// so that windows, lamps and seams follow the same curves as the metal. The designs are generic.
import * as THREE from 'three';
import { CAR_KINDS, SHAPES as S } from '../../sim/town/vehicles.js';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
// Straight runs between points [d, y, r], rounded over r on either side of a point. d is measured back from the nose.
function curve(pts) {
  return (d) => {
    const n = pts.length; if (d <= pts[0][0]) return pts[0][1]; if (d >= pts[n - 1][0]) return pts[n - 1][1];
    for (let i = 1; i < n - 1; i++) { const [x, y, r = 0] = pts[i]; if (Math.abs(d - x) >= r) continue; const a = pts[i - 1], b = pts[i + 1], s = (y - a[1]) / (x - a[0]), t = (b[1] - y) / (b[0] - x), u = d - x + r; return y - s * r + s * u + (t - s) * u * u / (4 * r); }
    let i = 1; while (pts[i][0] < d) i++; const a = pts[i - 1], b = pts[i]; return a[1] + (b[1] - a[1]) * (d - a[0]) / (b[0] - a[0]);
  };
}

// Paint of parked and passing cars by kind, roughly as seen on the street.
const WHITE = 0xf1f1ee, PEARL = 0xe6e5df, SILVER = 0xa9adb0, GUN = 0x5a5e62, BLACK = 0x17181a, NAVY = 0x1b2a47, RED = 0x8d1c20, WINE = 0x4b1a24, BLUE = 0x2e5b93, SKY = 0x9fc0cc, BEIGE = 0xc9bda3, BROWN = 0x4c3a30, GREEN = 0x55685a, PINK = 0xd9b0b3, YELLOW = 0xd9b13a;
export const PAINTS = { tall: [WHITE, WHITE, PEARL, SILVER, BLACK, SKY, BEIGE, PINK, BROWN, NAVY, GREEN], kei: [WHITE, SILVER, PEARL, SKY, BEIGE, RED, PINK, YELLOW, BLUE], compact: [WHITE, WHITE, SILVER, BLACK, BLUE, RED, GUN, BEIGE], liftback: [WHITE, PEARL, SILVER, BLACK, GUN, NAVY], sedan: [WHITE, SILVER, BLACK, NAVY], van: [WHITE, PEARL, BLACK, BLACK, SILVER, NAVY, WINE], suv: [WHITE, BLACK, GUN, PEARL, NAVY, RED, GREEN], cargo: [WHITE, WHITE, SILVER], taxi: [0x1a1f3c], truck: [WHITE, WHITE, SILVER], lorry: [WHITE, 0x3f6db0, WHITE], bus: [0xefeee8] };

function shape(kind) {
  const s = S[kind]; if (s.made) return s.made; const top = curve(s.top), belt = curve(s.belt), len = s.cab || s.L, half = s.W / 2 - .008;
  // Half width in plan: rounded towards both ends.
  const width = (d) => half - s.plan * .9 * Math.pow(clamp(1 - d / .75), 2.6) - s.plan * .55 * Math.pow(clamp(1 - (len - d) / .55), 2.6);
  const beltAt = (d) => Math.min(belt(d), top(d) - .045), sideX = (d, y) => { const b = beltAt(d), h = width(d) * .975; return h - Math.max(0, y - b) * s.lean - .012 * Math.max(0, y - b) ** 2; };
  return s.made = { ...s, kind, len, half, topAt: top, beltAt, width, sideX, front: s.fo, rear: s.fo + s.wb };
}

// ---- drawings ----
const PX = 200;
function layout() {
  // Shelf packing of side, front and back views, two centimetres apart.
  const cells = {}, W = 4096; let x = 0, y = 0, row = 0; for (const kind of CAR_KINDS) { const c = shape(kind), k = c.L > 5 ? 110 : PX, H = (c.box ? 2.25 : c.H) + .12, views = c.coach ? [['side', c.len], ['near', c.len], ['front', c.W + .1], ['rear', c.W + .1]] : [['side', c.len], ['front', c.W + .1], ['rear', c.W + .1]]; cells[kind] = {}; for (const [v, w] of views) { const pw = Math.ceil(w * k), ph = Math.ceil(H * k); if (x + pw + 4 > W) { x = 0; y += row + 4; row = 0; } cells[kind][v] = { x, y, w: pw, h: ph, k, H }; x += pw + 4; row = Math.max(row, ph); } }
  const wheel = 256; if (x + 2 * wheel > W) { x = 0; y += row + 4; row = 0; } cells.wheel = { steel: { x, y, w: wheel, h: wheel }, alloy: { x: x + wheel + 4, y, w: wheel, h: wheel } }; return { cells, W, H: Math.ceil((y + Math.max(row, wheel)) / 256) * 256 };
}

export function drawSkins(scale = 1) {
  const { cells, W, H } = layout(), make = (k) => { const c = document.createElement('canvas'); c.width = W * k; c.height = H * k; const g = c.getContext('2d'); g.scale(k, k); return [c, g]; }, [tc, t] = make(scale), [mc, m] = make(scale / 2);
  t.clearRect(0, 0, W, H); m.fillStyle = '#000'; m.fillRect(0, 0, W, H); m.globalCompositeOperation = 'lighter';
  const GLASS = '#f00', BRAKE = '#0f0', TURN = '#00f', DARK = '#0b0d0f', TRIM = '#1b1d1f';
  for (const kind of CAR_KINDS) for (const view of Object.keys(cells[kind])) {
    const c = shape(kind), q = cells[kind][view], side = view === 'side' || view === 'near', all = [t, m]; for (const g of all) { g.save(); g.beginPath(); g.rect(q.x, q.y, q.w, q.h); g.clip(); g.translate(q.x + (side ? 0 : q.w / 2), q.y + q.h); g.scale(q.k, -q.k); g.lineJoin = 'round'; g.lineCap = 'butt'; }
    const poly = (g, p) => { g.beginPath(); p.forEach(([a, b], i) => i ? g.lineTo(a, b) : g.moveTo(a, b)); g.closePath(); }, fill = (g, p, colour) => { g.fillStyle = colour; poly(g, p); g.fill(); }, line = (p, w = .006, colour = 'rgba(14,16,18,.82)') => { t.strokeStyle = colour; t.lineWidth = w; t.beginPath(); p.forEach(([a, b], i) => i ? t.lineTo(a, b) : t.moveTo(a, b)); t.stroke(); };
    const box = (x0, y0, x1, y1, r = .01) => { const o = []; for (const [cx, cy, a] of [[x1 - r, y1 - r, 0], [x0 + r, y1 - r, 1], [x0 + r, y0 + r, 2], [x1 - r, y0 + r, 3]]) for (let i = 0; i <= 4; i++) { const u = (a + i / 4) * Math.PI / 2; o.push([cx + Math.cos(u) * r, cy + Math.sin(u) * r]); } return o; };
    // Glass with a dim cabin behind: seats and head restraints a little lighter than the dark.
    const pane = (p, cabin) => { fill(t, p, DARK); fill(m, p, GLASS); if (cabin) { t.save(); poly(t, p); t.clip(); cabin(); t.restore(); } }, seat = (x, y, w, h) => { fill(t, box(x - w / 2, y - h, x + w / 2, y, .05), '#17191c'); fill(t, box(x - w * .3, y + .02, x + w * .3, y + .19, .05), '#1b1e21'); };
    if (side) {
      const B = c.beltAt, f = .05, lid = (d) => { if (c.coach) return 2.36; const e = .01, s = (c.topAt(d + e) - c.topAt(d - e)) / (2 * e); return c.topAt(d) - .055 - f * Math.hypot(1, s); };
      // Sills, arches and cladding.
      if (c.clad || c.box) { fill(t, box(0, 0, c.len, c.bot + .13, .01), TRIM); for (const a of [c.front, c.rear]) if (a < c.len) { t.fillStyle = TRIM; t.beginPath(); t.arc(a, c.r, c.r + .115, 0, Math.PI); t.lineTo(a - c.r - .115, 0); t.lineTo(a + c.r + .115, 0); t.fill(); } } else fill(t, box(c.front, 0, Math.min(c.len, c.rear), c.bot + .055, .01), '#202224');
      for (const a of [c.front, c.rear]) if (a < c.len + .3) { t.strokeStyle = 'rgba(8,9,10,.9)'; t.lineWidth = .035; t.beginPath(); t.arc(a, c.r, c.r + .06, 0, Math.PI); t.stroke(); }
      // Side windows between the pillars, following the roof line.
      const [first, last] = [c.glass[0][0], c.glass[c.glass.length - 1][1]], n = 40, edge = (a, b) => { const p = []; for (let i = 0; i <= n; i++) { const d = mix(a, b, i / n); p.push([d, Math.max(B(d) + .025, lid(d))]); } for (let i = n; i >= 0; i--) { const d = mix(a, b, i / n); p.push([d, B(d) + .02]); } return p; };
      const wide = edge(first - (c.coach ? 0 : .2), Math.min(c.back - .1, last + .02)); fill(t, wide, '#101214'); c.glass.forEach(([a, b], i) => { const p = edge(i ? a : a - (c.coach ? 0 : .2), b); if (c.kind === 'cargo' && i === 2 && view === 'side') { fill(t, p, '#23272a'); } pane(p, () => { if (c.coach) { for (let x = a + .25; x < b; x += .78) seat(x, 1.62, .42, .5); t.strokeStyle = '#3b4146'; t.lineWidth = .03; t.beginPath(); t.moveTo(a, 2.2); t.lineTo(b, 2.2); t.stroke(); } else seat((a + b) / 2 + .16, B(a) + .15, .34, .5); }); });
      line([[first - .1, B(first) + .012], [last, B(last) + .012]], .016, c.lamp === 'slim' || kind === 'van' ? '#8f9496' : '#17191b');
      // Doors.
      const low = c.bot + .07, arch = (a, d, y) => { const u = Math.abs(d - a), r = c.r + .09; return u < r ? Math.max(y, c.r + Math.sqrt(r * r - u * u)) : y; }; c.doors.forEach((d, i) => { const lastDoor = i === c.doors.length - 1, p = []; for (let k = 0; k <= 12; k++) { let y = mix(low, B(d) + .02, k / 12), x = d; if (lastDoor && !c.slide && !c.cab) { const u = Math.max(0, c.r + .1 - (y - c.r)); x = Math.min(d, c.rear - Math.sqrt(Math.max(0, (c.r + .1) ** 2 - Math.max(0, y - c.r) ** 2)) - .015); void u; if (y > c.r + .2) x = d; } p.push([x, y]); } line(p); });
      if (c.doors.length) { const a = c.doors[0], b = Math.min(c.doors[c.doors.length - 1], c.rear - c.r - .1); line([[a, low], [Math.max(a, Math.min(b, c.rear - c.r - .12)), low]]); void arch; }
      const grip = (x, y) => { fill(t, box(x - .08, y - .018, x + .08, y + .018, .016), 'rgba(20,22,24,.55)'); fill(t, box(x - .075, y - .008, x + .075, y + .017, .012), 'rgba(235,236,234,.55)'); }; if (c.doors.length > 1) { grip(c.doors[1] - .14, B(c.doors[1]) - .1); if (c.doors[2]) grip(c.slide ? c.doors[1] + .16 : c.doors[2] - .14, B(c.doors[1]) - .095); }
      if (c.slide && c.doors[2]) line([[c.doors[2], B(c.doors[2]) - .06], [c.len - .22, B(c.len - .3) - .06]], .012);
      // Shoulder and sill creases, light above dark.
      for (const [h, k] of c.coach ? [] : [[.12, .5], [c.H > 1.7 ? .5 : .42, .35]]) { const p = [], r = []; for (let i = 0; i <= 20; i++) { const d = mix(.3, c.len - .25, i / 20), y = B(d) - h; p.push([d, y]); r.push([d, y - .012]); } line(p, .012, `rgba(255,255,255,${.13 * k})`); line(r, .014, `rgba(0,0,0,${.24 * k})`); }
      // Lamps wrapping round the corners.
      if (!c.coach) { const y = c.lampY = c.topAt(.12) - (c.lamp === 'tall' ? .1 : .075); fill(t, [[0, y - .09], [c.lamp === 'slim' ? .34 : .18, y - .01], [c.lamp === 'slim' ? .36 : .2, y + .045], [0, y + .05]], '#c9d0d3'); fill(t, [[.02, y - .055], [.16, y - .01], [.16, y + .02], [.02, y + .025]], '#23282c'); }
      if (!c.cab && !c.coach) { const y0 = c.lamp === 'tall' ? B(c.len) - .2 : B(c.len) - .16, h = c.lamp === 'tall' ? .42 : .15, p = [[c.len, y0], [c.len - (c.lamp === 'slim' ? .3 : .1), y0 + h * .4], [c.len - .08, y0 + h], [c.len, y0 + h]]; fill(t, p, '#8d0f12'); fill(m, p, BRAKE); }
      if (c.box) { fill(t, box(1.4, c.bot, c.len, c.bot + .2, .01), TRIM); }
      if (c.coach) { fill(t, box(0, 1.0, c.len, 1.1, .001), '#2c6e4f'); fill(t, box(0, .62, c.len, .7, .001), '#d9b13a'); line([[0, 2.62], [c.len, 2.62]], .012, 'rgba(0,0,0,.35)'); if (view === 'near') for (const [a, b] of [[.72, 1.62], [3.35, 4.45]]) { fill(t, box(a - .04, .3, b + .04, 2.42, .03), '#24282b'); for (const [u, v] of [[a, (a + b) / 2 - .02], [(a + b) / 2 + .02, b]]) pane(box(u, .42, v, 2.34, .04)); } fill(t, box(4.7, 1.9, 6.4, 2.25, .02), 'rgba(0,0,0,0)'); }
    } else {
      const fr = view === 'front', H1 = c.H, x = (y) => { const d = fr ? .5 : c.len - .4; return c.sideX(fr ? c.roof : c.back - .2, y) - .0 * d; }, ws = (y0, y1, inset) => { const p = [], n = 14; for (let i = 0; i <= n; i++) { const y = mix(y0, y1, i / n); p.push([x(y) - inset, y]); } for (let i = n; i >= 0; i--) { const y = mix(y0, y1, i / n); p.push([-x(y) + inset, y]); } return p; };
      const cowl = c.topAt(c.cowl + .02), roofY = c.topAt(fr ? c.roof + .1 : c.back - .1) - .045;
      if (fr) {
        if (c.coach) { fill(t, box(-1.1, 1.0, 1.1, 2.84, .08), '#0d0f11'); pane(box(-1.06, 1.14, 1.06, 2.42, .08)); fill(t, box(-.86, 2.5, .86, 2.78, .03), '#1a1a18'); t.save(); t.scale(1, -1); t.fillStyle = '#ffb43a'; t.font = '700 .19px "Yu Gothic",Meiryo,sans-serif'; t.textAlign = 'center'; t.textBaseline = 'middle'; t.fillText('国11  谷保駅', 0, -2.64); t.restore(); }
        else { fill(t, ws(cowl + .005, roofY + .02, .02), '#0d0f11'); pane(ws(cowl + .05, roofY, .06), () => { for (const s of [-1, 1]) seat(s * c.half * .48, c.beltAt(1.3) + .17, .4, .5); fill(t, box(-c.half * .8, cowl, c.half * .8, cowl + .1, .03), '#15171a'); fill(t, box(-.09, roofY - .1, .09, roofY - .04, .01), '#1d2023'); }); for (const s of [-1, 1]) line([[s * .02 + .1, cowl + .035], [s * .02 + (s > 0 ? .62 : -.42) * c.half, cowl + .085]], .014, '#050606'); }
        const y = c.lampY || (c.coach ? .78 : c.topAt(.1) - .1), w = c.half, big = c.lamp === 'tall', slim = c.lamp === 'slim', h = big ? .19 : slim ? .1 : .14, lw = c.coach ? .34 : big ? .3 : slim ? .44 : .33;
        // Grille, intakes, lamps, plate.
        if (!c.coach && !c.cab) { fill(t, box(-w * .56, y - h * .45, w * .56, y + h * .28, .02), kind === 'van' ? '#5f666a' : '#121416'); for (let i = 1; i < 4; i++) line([[-w * .55, y - h * .45 + h * .73 * i / 4], [w * .55, y - h * .45 + h * .73 * i / 4]], .009, kind === 'van' ? '#1a1c1e' : '#2c3033'); } else fill(t, box(-w * .5, y - .05, w * .5, y + .03, .01), '#1a1d1f');
        const yb = c.bot; fill(t, [[-w * .72, yb + .05], [w * .72, yb + .05], [w * .6, yb + .19], [-w * .6, yb + .19]], '#131517'); fill(t, box(-w, 0, w, yb + .04, .01), TRIM);
        for (const s of [-1, 1]) { const X = (v) => s * v, lamp = [[X(w + .02), y - h * .55], [X(w - lw), y - h * .4], [X(w - lw + .03), y + h * .35], [X(w + .02), y + h * .55]]; fill(t, lamp, '#14171a'); const inner = [[X(w - .01), y - h * .4], [X(w - lw + .04), y - h * .28], [X(w - lw + .06), y + h * .24], [X(w - .01), y + h * .4]]; fill(t, inner, '#b9c1c5'); t.fillStyle = '#e9eef0'; m.fillStyle = 'rgba(0,0,0,1)'; for (const u of big ? [.42] : [.32, .68]) { t.beginPath(); t.ellipse(X(w - lw * u - .03), y, Math.min(.062, h * .36), Math.min(.062, h * .36), 0, 0, 7); t.fill(); t.strokeStyle = '#3a4146'; t.lineWidth = .009; t.stroke(); } const turn = box(Math.min(X(w - .07), X(w - .015)), y - h * .36, Math.max(X(w - .07), X(w - .015)), y - h * .02, .008); fill(t, turn, '#d28a35'); fill(m, turn, TURN); if (!c.cab && !c.coach) { t.fillStyle = '#15181a'; t.beginPath(); t.ellipse(X(w * .78), yb + .16, .055, .04, 0, 0, 7); t.fill(); t.fillStyle = '#aab2b5'; t.beginPath(); t.ellipse(X(w * .78), yb + .16, .032, .028, 0, 0, 7); t.fill(); } }
        plateAt(t, 0, yb + (c.coach ? .24 : c.cab ? .22 : .25), c); if (!c.coach) line([[-w * .82, y + h * .62], [-w * .4, c.topAt(.2) + .0], [w * .4, c.topAt(.2)], [w * .82, y + h * .62]], .006);
      } else if (c.cab) { pane(box(-c.half * .74, c.beltAt(.9) + .05, c.half * .74, c.H - .16, .04)); }
      else {
        const y0 = c.trunk ? c.topAt(c.back + .42) + .03 : c.beltAt(c.len - .3) + (c.coach ? .5 : .035), w = c.half; if (c.coach) { pane(box(-.8, 1.6, .8, 2.4, .06)); fill(t, box(-.6, 2.5, .6, 2.74, .03), '#1a1a18'); } else { fill(t, ws(y0 - .02, roofY + .02, .035), '#0d0f11'); pane(ws(y0 + .01, roofY - .03, .075), () => { for (const s of [-1, 1]) seat(s * w * .46, y0 + .16, .4, .4); }); }
        const stop = box(-.16, roofY - .015, .16, roofY + .012, .006); if (!c.trunk) { fill(t, stop, '#5d1012'); fill(m, stop, 'rgba(0,255,0,.9)'); }
        const big = c.lamp === 'tall', ty = big ? y0 - .24 : (c.trunk ? c.topAt(c.len - .2) - .05 : y0) - .17, th = big ? .44 : .15, tw = big ? .15 : c.lamp === 'slim' ? .4 : .3; for (const s of [-1, 1]) { const X = (v) => s * v, q0 = [[X(w + .02), ty], [X(w - tw), ty + th * .12], [X(w - tw * .9), ty + th * .92], [X(w + .02), ty + th]]; fill(t, q0, '#5c0b0e'); fill(t, [[X(w - .012), ty + th * .5], [X(w - tw * .82), ty + th * .5], [X(w - tw * .8), ty + th * .86], [X(w - .012), ty + th * .92]], '#b4161b'); fill(m, [[X(w - .012), ty + th * .5], [X(w - tw * .82), ty + th * .5], [X(w - tw * .8), ty + th * .86], [X(w - .012), ty + th * .92]], BRAKE); const a = [[X(w - .012), ty + th * .27], [X(w - tw * .84), ty + th * .27], [X(w - tw * .83), ty + th * .46], [X(w - .012), ty + th * .46]]; fill(t, a, '#c98a3c'); fill(m, a, TURN); fill(t, [[X(w - .012), ty + th * .08], [X(w - tw * .84), ty + th * .15], [X(w - tw * .84), ty + th * .23], [X(w - .012), ty + th * .23]], '#d7dbdc'); }
        const yb = c.bot; fill(t, box(-w, 0, w, yb + .1, .01), TRIM); for (const s of [-1, 1]) fill(t, box(Math.min(s * w * .62, s * w * .86), yb + .17, Math.max(s * w * .62, s * w * .86), yb + .2, .005), '#7d1417');
        const low = c.trunk ? ty - .02 : yb + .27; line([[-w * .8, ty + th * .5], [-w * .8, low], [w * .8, low], [w * .8, ty + th * .5]]); line([[-w, yb + .27], [w, yb + .27]], .006); plateAt(t, 0, c.coach ? .62 : big ? ty + .02 : c.trunk ? ty + th * .45 : ty - .06, c); if (!c.trunk && !c.coach) line([[.02, y0 + .05], [w * .42, y0 + .12]], .016, '#050606');
        fill(t, box(-.09, c.coach ? .9 : ty + (big ? .19 : th + .02), .09, (c.coach ? .9 : ty + (big ? .19 : th + .02)) + .025, .01), '#9da2a4');
      }
      void H1;
    }
    for (const g of all) g.restore();
  }
  // Wheels: a steel rim under a plastic cover, and a five-spoke alloy.
  for (const [name, spokes] of [['steel', 7], ['alloy', 5]]) { const q = cells.wheel[name], R = q.w / 2; t.save(); t.translate(q.x + R, q.y + R); const disc = (r, k) => { t.fillStyle = k; t.beginPath(); t.arc(0, 0, r * R, 0, 7); t.fill(); }; disc(1, '#17181a'); disc(.98, '#1d1e20'); t.strokeStyle = '#2c2e30'; t.lineWidth = 3; t.beginPath(); t.arc(0, 0, R * .86, 0, 7); t.stroke(); disc(.72, name === 'steel' ? '#9ba0a3' : '#6d7276'); disc(.67, name === 'steel' ? '#b9bdbf' : '#1a1c1e'); for (let i = 0; i < spokes; i++) { t.save(); t.rotate(i / spokes * 6.2832); if (name === 'steel') { t.fillStyle = '#26292b'; t.beginPath(); t.ellipse(0, -R * .47, R * .1, R * .11, 0, 0, 7); t.fill(); } else { t.fillStyle = '#c3c7c9'; t.beginPath(); t.moveTo(-R * .11, 0); t.lineTo(-R * .075, -R * .69); t.lineTo(R * .075, -R * .69); t.lineTo(R * .11, 0); t.fill(); t.fillStyle = '#8f9497'; t.fillRect(-R * .012, -R * .66, R * .024, R * .5); } t.restore(); } disc(.2, name === 'steel' ? '#a4a9ab' : '#b4b8ba'); disc(.12, '#5d6265'); t.restore(); }
  const tex = (c, srgb) => { const x = new THREE.CanvasTexture(c); x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; x.anisotropy = 8; x.premultiplyAlpha = false; return x; };
  return { cells, W, H, tone: tex(tc, true), mask: tex(mc, false), dispose() { this.tone.dispose(); this.mask.dispose(); } };
}
function plateAt(t, x, y, c) {
  const n = 100 + c.kind.length * 731 % 900, w = c.coach || c.box ? .4 : .33, h = w / 2; t.save(); t.translate(x, y); t.scale(1, -1); t.fillStyle = '#4a4e50'; t.fillRect(-w / 2 - .008, -h / 2 - .008, w + .016, h + .016); t.fillStyle = c.yellow ? '#e3b928' : c.kind === 'taxi' || c.coach || c.box ? '#1f5d3b' : '#eef0ec'; t.fillRect(-w / 2, -h / 2, w, h); t.fillStyle = c.yellow ? '#16181a' : c.kind === 'taxi' || c.coach || c.box ? '#f0f2ee' : '#1f5d3b';
  t.textAlign = 'center'; t.textBaseline = 'middle'; t.font = `600 ${w * .13}px "Yu Gothic",Meiryo,sans-serif`; t.fillText('多摩 5' + String(n).slice(0, 2), 0, -h * .29); t.font = `700 ${w * .29}px "Arial Narrow",Arial,sans-serif`; t.fillText(String(n % 90 + 10) + '-' + String(n * 7 % 90 + 10), w * .06, h * .14); t.font = `600 ${w * .12}px "Yu Gothic",Meiryo,sans-serif`; t.fillText('さすせそたちつ'[n % 7], -w * .39, h * .14); t.restore();
}

// ---- bodies ----
// `part`: 0 painted shell, 1 front wheel, 2 rear wheel, 3 dark fittings, 4 white box, 5 lamp on the roof, 6 bare metal.
export function carGeometry(kind, level) {
  const c = shape(kind), P = [], N = [], K = [], I = [], C = []; const vert = (x, y, z, nx, ny, nz, k, ax = 0, ay = 0, az = 0) => { P.push(x, y, z); N.push(nx, ny, nz); K.push(k); C.push(ax, ay, az); return P.length / 3 - 1; }, Z = (d) => c.L / 2 - d;
  // Stations: denser where the outline turns.
  const stops = new Set(), add = (d) => { if (d >= 0 && d <= c.len) stops.add(Math.round(d * 1000)); }; const fine = level === 0; for (const [d, , r = 0] of c.top) for (const k of fine ? [-1, -.5, 0, .5, 1] : [-1, 1]) add(d + r * k); if (fine) for (let i = 0; i <= 16; i++) add(c.len * i / 16); else for (let i = 0; i <= 5; i++) add(c.len * i / 5); const D = [...stops].sort((a, b) => a - b).map((v) => v / 1000).filter((d) => d > .012 && d < c.len - .012);
  const rounds = fine ? [1, .66, .33] : [1], rows = fine ? [[.93, 0], [.985, .07], [1, .34], [1.002, .62], [.996, .86], [.975, 1]] : [[.95, 0], [1, .3], [.975, 1]];
  const section = (d, inset, z) => {
    // Half section from the sill to the centre of the roof.
    const w = c.width(d) - inset, b = c.beltAt(d), T = c.topAt(d) - inset * .5, bot = c.bot + inset * .4 + .06 * Math.pow(clamp(1 - d / .5), 2) + .07 * Math.pow(clamp(1 - (c.len - d) / .5), 2), e = Math.min(.075, (T - b) * .8), out = []; for (const [u, v] of rows) out.push([w * u, mix(bot, b, v)]);
    const xt = c.sideX(d, T - e) - inset; if (fine) { const ym = (b + T - e) / 2; out.push([c.sideX(d, ym) - inset, ym]); } out.push([xt, T - e]); if (fine) out.push([xt - e * .28, T - e * .38], [xt - e * .95, T - e * .06]); else out.push([xt - e * .6, T - .012]); out.push([xt * .55, T + .012]); out.push([0, T + .02]);
    return out.map(([x, y]) => [x, y, z - c.plan * .5 * (d < c.len / 2 ? 1 : -.7) * (x / c.half) ** 2 * clamp(d < c.len / 2 ? 1 - d / .8 : 1 - (c.len - d) / .6)]);
  };
  // The corners of nose and tail turn through a quarter circle before the flat ends close the shell.
  const S0 = [], R0 = c.nose * .5, R1 = c.tail * .5, corner = (u, R) => [R * (1 - Math.sin(u * Math.PI / 2)), R * (1 - Math.cos(u * Math.PI / 2))]; for (const u of rounds) { const [d, inset] = corner(u, R0); S0.push(section(d, inset, Z(d))); }
  for (const d of D) if (d >= R0 && d <= c.len - R1) S0.push(section(d, 0, Z(d))); for (const u of rounds.slice().reverse()) { const [d, inset] = corner(u, R1); S0.push(section(c.len - d, inset, Z(c.len - d))); }
  const m = S0[0].length, full = S0.map((s) => [...s.map(([x, y, z]) => [x, y, z]), ...s.slice(0, -1).reverse().map(([x, y, z]) => [-x, y, z])]), w = 2 * m - 1, base = P.length / 3;
  // Smooth normals from the neighbouring points of the grid.
  const at = (i, j) => full[clamp(i, 0, full.length - 1)][clamp(j, 0, w - 1)]; for (let i = 0; i < full.length; i++) for (let j = 0; j < w; j++) { const a = at(i - 1, j), b = at(i + 1, j), p = at(i, j - 1), q = at(i, j + 1), ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = q[0] - p[0], vy = q[1] - p[1], vz = q[2] - p[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; vert(...full[i][j], nx / l, ny / l, nz / l, 0); }
  // Stations run backwards, points run from left sill over the roof to right sill.
  for (let i = 0; i + 1 < full.length; i++) for (let j = 0; j + 1 < w; j++) { const a = base + i * w + j; I.push(a, a + w, a + w + 1, a, a + w + 1, a + 1); }
  const cap = (s, sign) => { const n = m, cols = fine ? 6 : 2, b = P.length / 3; for (let r = 0; r < n; r++) for (let k = 0; k <= cols; k++) { const u = 1 - 2 * k / cols, [x, y, z] = s[r], bulge = c.plan * .5 * (sign > 0 ? 1 : .7) * ((x / c.half) ** 2 - (u * x / c.half) ** 2); const l = Math.hypot(u * .35, .08, 1); vert(x * u, y, z + sign * bulge, u * .35 / l, .08 / l, sign / l, 0); } for (let r = 0; r + 1 < n; r++) for (let k = 0; k < cols; k++) { const a = b + r * (cols + 1) + k, q = a + cols + 1; if (sign > 0) I.push(a, q, q + 1, a, q + 1, a + 1); else I.push(a, q + 1, q, a, a + 1, q + 1); } };
  cap(S0[0], 1); cap(S0[S0.length - 1], -1);
  const box = (x0, x1, y0, y1, d0, d1, k) => { const z1 = Z(d0), z0 = Z(d1), f = (nx, ny, nz, p) => { const a = p.map((v) => vert(...v, nx, ny, nz, k)); I.push(a[0], a[1], a[2], a[0], a[2], a[3]); }; f(1, 0, 0, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]); f(-1, 0, 0, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]); f(0, 0, 1, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]); f(0, 0, -1, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]); f(0, 1, 0, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]); f(0, -1, 0, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]); };
  // The dark mass behind the wheels, door mirrors, bed or box, roof lamp.
  { const a = Math.max(.16, c.front - c.r - .1), b = Math.min(c.len - .14, c.rear + c.r + .1); box(-c.half + .24, c.half - .24, c.bot + .03, Math.min(.8, c.beltAt(1) - .12, c.topAt(a) - .07, c.topAt(b) - .07), a, b, 3); } const my = c.beltAt(c.cowl + .3) + .02, mz = c.coach ? -.02 : Math.max(c.cowl + .22, c.glass[0][0] - .06);
  // Door mirrors: an arm, a rounded housing in body colour that narrows forwards, and the glass facing back.
  if (!c.coach) for (const s of [-1, 1]) { const x = c.width(mz), arm = (k) => box(Math.min(s * (x - .1), s * (x + .07)), Math.max(s * (x - .1), s * (x + .07)), my + k, my + .055, mz - .025, mz + .025, 3); if (!fine) { arm(.02); box(Math.min(s * (x + .02), s * (x + .19)), Math.max(s * (x + .02), s * (x + .19)), my + .03, my + .16, mz - .05, mz + .045, 7); continue; }
    arm(.01); const ring = (d, k) => { const o = [], cx = x + .105, cy = my + .098, a = .087 * k, b = .067 * k; for (let i = 0; i < 16; i++) { const t = i / 8 * Math.PI, p = Math.cos(t), q = Math.sin(t); o.push([s * (cx + a * Math.sign(p) * Math.abs(p) ** .55), cy + b * Math.sign(q) * Math.abs(q) ** .55, Z(mz + d), p * s, q]); } return o; }, rings = [ring(-.075, .55), ring(-.06, .8), ring(-.03, .95), ring(.02, 1), ring(.05, .97)], at = rings.map((r, i) => { const k = [-.8, -.5, -.2, 0, .3][i]; return r.map(([X, y, z, nx, ny]) => { const l = Math.hypot(nx, ny, k); return vert(X, y, z, nx / l, ny / l, -k / l, 7); }); });
    const tri = (a, b, d) => s > 0 ? I.push(a, b, d) : I.push(a, d, b); for (let i = 0; i + 1 < at.length; i++) for (let j = 0; j < 16; j++) { const n = (j + 1) % 16; tri(at[i][j], at[i + 1][j], at[i + 1][n]); tri(at[i][j], at[i + 1][n], at[i][n]); }
    const disc = (r, nz, k) => { const m = vert(s * (x + .105), my + .098, r[0][2], 0, 0, nz, k), e = r.map((q) => vert(q[0], q[1], q[2], 0, 0, nz, k)); for (let j = 0; j < 16; j++) { const n = (j + 1) % 16; nz > 0 ? tri(m, e[j], e[n]) : tri(m, e[n], e[j]); } }; disc(rings[0], 1, 7); disc(rings[4], -1, 7); disc(ring(.0505, .86), -1, 9); }
  else for (const s of [-1, 1]) { box(Math.min(s * 1.12, s * 1.3), Math.max(s * 1.12, s * 1.3), 2.0, 2.42, -.26, -.16, 3); box(Math.min(s * 1.1, s * 1.2), Math.max(s * 1.1, s * 1.2), 2.42, 2.46, -.22, .1, 3); }
  if (c.bed) { const { from: a, y, h } = c.bed, W = c.half; box(-W, W, y - .05, y, a, c.L, 7); for (const s of [-1, 1]) box(Math.min(s * W, s * (W - .035)), Math.max(s * W, s * (W - .035)), y, y + h, a, c.L, 7); box(-W, W, y, y + h, a, a + .035, 7); box(-W, W, y, y + h, c.L - .035, c.L, 7); box(-W * .5, W * .5, y - .33, y - .05, a - .1, c.L - .1, 3); for (const s of [-1, 1]) box(Math.min(s * W, s * (W - .24)), Math.max(s * W, s * (W - .24)), y - .17, y - .07, c.L - .03, c.L + .005, 8); for (const s of [-1, 1]) box(s * (W - .05) - .012, s * (W - .05) + .012, y + h, 1.72, a + .01, a + .035, 6); box(-W + .04, W - .04, 1.7, 1.725, a + .01, a + .035, 6); }
  if (c.box) { const { from: a, y, top, w: W } = c.box; box(-W / 2, W / 2, y, top, a, c.L, 4); box(-.42, .42, .5, y, a - .3, c.L - .1, 3); for (const s of [-1, 1]) { box(Math.min(s * .92, s * .62), Math.max(s * .92, s * .62), .62, .74, c.L - .06, c.L + .01, 8); box(Math.min(s * .95, s * .92), Math.max(s * .95, s * .92), .42, .78, 2.1, 3.9, 6); } }
  if (c.sign) box(-.16, .16, c.H - .02, c.H + .13, c.roof + .35, c.roof + .55, 5);
  // Wheels: tread and a face that takes the drawn rim. The centre lets the shader roll and steer them.
  const sides = fine ? 20 : 9; for (const [d, k] of [[c.front, 1], [c.rear, 2]]) for (const s of [1, -1]) { const r = c.r, xo = s * (c.half - .012), xi = s * (c.half - .012 - (c.box || c.coach ? .24 : .185)), z = Z(d), b = P.length / 3; for (let i = 0; i <= sides; i++) { const a = i / sides * 2 * Math.PI, u = Math.cos(a), v = Math.sin(a); vert(xo, r + v * r, z + u * r, 0, v, u, k, s * 2, r, z); vert(xi, r + v * r, z + u * r, 0, v, u, k, s * 2, r, z); } for (let i = 0; i < sides; i++) { const a = b + i * 2; if (s < 0) I.push(a, a + 1, a + 3, a, a + 3, a + 2); else I.push(a, a + 3, a + 1, a, a + 2, a + 3); } const o = vert(xo + s * -.012, r, z, s, 0, 0, k, s, r, z), e = P.length / 3; for (let i = 0; i <= sides; i++) { const a = i / sides * 2 * Math.PI; vert(xo + s * .002, r + Math.sin(a) * r, z + Math.cos(a) * r, s, 0, 0, k, s, r, z); } for (let i = 0; i < sides; i++) s > 0 ? I.push(o, e + i + 1, e + i) : I.push(o, e + i, e + i + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('part', new THREE.Float32BufferAttribute(K, 1)); g.setAttribute('axle', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeBoundingSphere(); return g;
}

// Instance data: `signals` = brake, left lamp, right lamp, wheel angle; `steer` = steering angle of the front wheels.
// (A bare Vector4 has w = 1, which would hoist one wheel by a metre.)
export const LEVEL = new THREE.Vector4(0, 0, 0, 0);
// `travel`: how far each wheel is up or down against the body.
export function carMaterial(skins, kind, { low = false, depth = false, travel = { value: LEVEL } } = {}) {
  const c = shape(kind), q = skins.cells[kind], cell = (v) => new THREE.Vector4(v.x / skins.W, 1 - (v.y + v.h) / skins.H, v.w / skins.W, v.h / skins.H), rim = skins.cells.wheel[c.lamp === 'slim' || kind === 'van' ? 'alloy' : 'steel'];
  const m = depth ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }) : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .3, metalness: 0 });
  const uniforms = { uTone: { value: skins.tone }, uMask: { value: skins.mask }, uSide: { value: cell(q.side) }, uNear: { value: cell(q.near || q.side) }, uFront: { value: cell(q.front) }, uRear: { value: cell(q.rear) }, uRim: { value: cell(rim) }, uBody: { value: new THREE.Vector4(c.len, q.side.H, c.W + .1, c.L / 2) }, uAxles: { value: new THREE.Vector4(c.L / 2 - c.front, c.L / 2 - c.rear, c.r, c.coach ? .06 : .05) }, uTrack: { value: c.half - .1 }, uTravel: travel };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    const roll = 'if(part>.5&&part<2.5) transformed=wheel(transformed-vec3(0.,axle.y,axle.z),sign(axle.x)*uTrack)+vec3(0.,axle.y+(part<1.5?(axle.x>0.?uTravel.x:uTravel.y):(axle.x>0.?uTravel.z:uTravel.w)),axle.z);';
    sh.vertexShader = 'uniform float uTrack; uniform vec4 uTravel; attribute float part; attribute vec3 axle; attribute vec4 signals; attribute float steer; varying vec3 vObj; varying vec3 vObjN; varying vec3 vHub; flat varying float vPart; flat varying vec4 vSig;\n vec3 wheel(vec3 o, float px){ float a=-signals.w,cs=cos(a),sn=sin(a); o.yz=vec2(o.y*cs+o.z*sn,o.z*cs-o.y*sn); if(part<1.5){ float k=cos(steer),l=sin(steer),dx=o.x-px; o=vec3(px+dx*k+o.z*l,o.y,o.z*k-dx*l); } return o; }\n' + sh.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n if(part>.5&&part<2.5) objectNormal=wheel(objectNormal,0.);').replace('#include <begin_vertex>', `#include <begin_vertex>\n vObj=position; vObjN=normal; vPart=part; vSig=signals; vHub=position-axle; ${roll}`);
    if (depth) { sh.fragmentShader = 'varying vec3 vObj; varying vec3 vObjN; flat varying float vPart; uniform vec4 uAxles;\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if(vPart<.5&&abs(vObjN.x)>.4){ float r=uAxles.z+uAxles.w; if(min(length(vObj.zy-vec2(uAxles.x,uAxles.z)),length(vObj.zy-vec2(uAxles.y,uAxles.z)))<r) discard; }'); return; }
    sh.fragmentShader = `varying vec3 vObj; varying vec3 vObjN; varying vec3 vHub; flat varying float vPart; flat varying vec4 vSig; uniform sampler2D uTone,uMask; uniform vec4 uSide,uNear,uFront,uRear,uRim,uBody,uAxles; float cGloss,cRough; vec3 cLit; vec3 cPaint;
      vec2 inCell(vec4 c, vec2 p){ return c.xy+c.zw*clamp(p,vec2(.002),vec2(.998)); }\n` + sh.fragmentShader
      .replace('#include <color_fragment>', `cPaint=vec3(1.);
        #ifdef USE_COLOR
          cPaint=vColor.rgb;
        #endif
        cGloss=0.; cRough=.3; cLit=vec3(0.); vec3 n0=normalize(vObjN); float under=mix(.42,1.,smoothstep(.05,.75,vObj.y));
        vec2 pS=vec2((uBody.w-vObj.z)/uBody.x,vObj.y/uBody.y),pF=vec2(.5+vObj.x/uBody.z,vObj.y/uBody.y),pR=vec2(.5-vObj.x/uBody.z,vObj.y/uBody.y); vec2 sx=dFdx(pS),sy=dFdy(pS),fx=dFdx(pF),fy=dFdy(pF);
        if(vPart<.5){
          vec4 tone=vec4(0.),mask=vec4(0.); bool lateral=abs(n0.x)>max(abs(n0.z)*1.02,.36);
          if(lateral){ float r=uAxles.z+uAxles.w; if(min(length(vObj.zy-vec2(uAxles.x,uAxles.z)),length(vObj.zy-vec2(uAxles.y,uAxles.z)))<r) discard; vec4 q=vObj.x>0.?uNear:uSide; vec2 u=inCell(q,pS); tone=textureGrad(uTone,u,sx*q.zw,sy*q.zw); mask=textureGrad(uMask,u,sx*q.zw,sy*q.zw); }
          else if(n0.z>.2){ vec2 u=inCell(uFront,pF); tone=textureGrad(uTone,u,fx*uFront.zw,fy*uFront.zw); mask=textureGrad(uMask,u,fx*uFront.zw,fy*uFront.zw); }
          else if(n0.z<-.2){ vec2 u=inCell(uRear,pR); tone=textureGrad(uTone,u,-fx*uRear.zw,fy*uRear.zw); mask=textureGrad(uMask,u,-fx*uRear.zw,fy*uRear.zw); }
          // Patrol units have a white upper body and a black sill and bonnet.
          vec3 base=cPaint;
          if(cPaint.r>1.5) base=vObj.y<.72 || (vObj.z>1.1 && vObj.y<.94) ? vec3(.019,.021,.026) : vec3(.86);
          diffuseColor.rgb=mix(base,tone.rgb,tone.a); cGloss=mask.r; cRough=mix(mix(.3,.62,tone.a*(1.-mask.r)),.045,mask.r);
          cLit=vec3(1.,.05,.03)*mask.g*vSig.x*2.6*(1.-mask.r)+vec3(1.,.36,.03)*mask.b*(vObj.x>0.?vSig.y:vSig.z)*3.2*(1.-mask.r); if(mask.g>.4&&mask.r<.3) cRough=.16;
        } else if(vPart<2.5){ vec2 p=vHub.zy/uAxles.z; if(abs(n0.x)>.5){ vec4 k=texture2D(uTone,uRim.xy+uRim.zw*clamp(p*.5+.5,vec2(.004),vec2(.996))); diffuseColor.rgb=k.rgb; float rim=smoothstep(.7,.64,length(p)); cRough=mix(.85,.32,rim); cGloss=.2*rim; } else { diffuseColor.rgb=vec3(.012); cRough=.92; } }
        else if(vPart<3.5){ diffuseColor.rgb=vec3(.014,.015,.017); cRough=.7; } else if(vPart<4.5){ vec2 rib=abs(fract(vec2(vObj.z+vObj.x*.0,vObj.y)*vec2(3.4,3.4))-.5); diffuseColor.rgb=vec3(.78,.79,.79)*(abs(n0.x)>.5?1.-.1*smoothstep(.44,.49,rib.x):1.); cRough=.42; } else if(vPart<5.5){ diffuseColor.rgb=vec3(.85,.83,.7); cLit=vec3(.5,.46,.3); } else if(vPart<6.5){ diffuseColor.rgb=vec3(.42,.43,.44); cRough=.45; } else if(vPart<7.5){ diffuseColor.rgb=cPaint; if(n0.y>.9&&vObj.y<.8) { diffuseColor.rgb=vec3(.16,.17,.17); cRough=.8; } } else if(vPart>8.5){ diffuseColor.rgb=vec3(.03,.035,.04); cGloss=1.; cRough=.04; } else { diffuseColor.rgb=vec3(.28,.02,.02); cLit=vec3(1.,.05,.03)*vSig.x*2.2; cRough=.2; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=cRough;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularColor=material.specularColorBlended=vec3(mix(.045,.075,cGloss));')
      .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse*=under;
        // Lacquer mirrors the street: sky above, a dark band of houses at eye level, pavement below.
        { vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix); float sky=smoothstep(.02,.34,ray.y),road=smoothstep(.0,-.3,ray.y); vec3 street=reflectedLight.indirectSpecular*mix(vec3(.24,.24,.25),vec3(.5,.49,.47),road); reflectedLight.indirectSpecular=mix(street,reflectedLight.indirectSpecular,sky)*mix(.75,1.,under); }`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=cLit;');
  };
  m.customProgramCacheKey = () => 'town-car' + low + depth; return m;
}

// Every car on show, parked or moving, drawn as instances of two levels of detail.
export class Fleet {
  constructor(scene, { low = false, room = low ? 48 : 96 } = {}) {
    this.skins = drawSkins(low ? .5 : 1); this.scene = scene; this.room = room; this.sets = {}; this.low = low; this.m = new THREE.Matrix4();
  }
  #set(kind, level) {
    const key = kind + level; let s = this.sets[key]; if (s) return s; const g = carGeometry(kind, level), n = this.room, mesh = new THREE.InstancedMesh(g, this.#paint(kind), n); s = this.sets[key] = { mesh, signals: new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), steer: new THREE.InstancedBufferAttribute(new Float32Array(n), 1), n: 0 };
    g.setAttribute('signals', s.signals); g.setAttribute('steer', s.steer); mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); for (const a of [mesh.instanceMatrix, mesh.instanceColor, s.signals, s.steer]) a.setUsage(THREE.DynamicDrawUsage); mesh.customDepthMaterial = this.depth[kind]; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0; this.scene.add(mesh); return s;
  }
  #paint(kind) { this.mats ||= {}; this.depth ||= {}; if (!this.mats[kind]) { this.mats[kind] = carMaterial(this.skins, kind, { low: this.low }); this.depth[kind] = carMaterial(this.skins, kind, { depth: true }); } return this.mats[kind]; }
  // One of each, out of sight, so that nothing has to be built or compiled while driving.
  rehearse() { const m = new THREE.Matrix4().makeTranslation(0, -60, 0), c = new THREE.Color(1, 1, 1); this.begin(); for (const kind of CAR_KINDS) for (const level of [0, 1]) this.put(kind, level, m, c); this.end(); }
  begin() { for (const s of Object.values(this.sets)) s.n = 0; }
  // `e`: matrix elements; colour as THREE.Color; lamps 0..1.
  put(kind, level, matrix, colour, brake = 0, left = 0, right = 0, roll = 0, steer = 0) { const s = this.#set(kind, level), i = s.n; if (i >= this.room) return; s.n++; matrix.toArray(s.mesh.instanceMatrix.array, i * 16); colour.toArray(s.mesh.instanceColor.array, i * 3); const a = s.signals.array; a[i * 4] = brake; a[i * 4 + 1] = left; a[i * 4 + 2] = right; a[i * 4 + 3] = roll; s.steer.array[i] = steer; }
  end() { for (const s of Object.values(this.sets)) { s.mesh.count = s.n; s.mesh.visible = s.n > 0; if (!s.n) continue; const up = (a, k) => { a.clearUpdateRanges(); a.addUpdateRange(0, s.n * k); a.needsUpdate = true; }; up(s.mesh.instanceMatrix, 16); up(s.mesh.instanceColor, 3); up(s.signals, 4); up(s.steer, 1); } }
  dispose() { this.skins.dispose(); }
}

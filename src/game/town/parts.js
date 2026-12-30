// Joinery and fittings of ordinary Japanese buildings. Everything is placed on a Face:
// u to the right, v up, d out of the wall. `near` parts carry frames and thickness; far ones are two flat panels.
import { shade } from './kit.js';

export const SASH = { white: 0xe8e8e4, silver: 0xa9adae, bronze: 0x4a4038, black: 0x2b2c2e, cream: 0xd9d2c0 };

// A hollow border: front, outer edge and inner reveal.
function border(f, u0, u1, v0, v1, t, d0, d1, back = d0) {
  const k = f.kit, p = (u, v, d) => f.at(u, v, d), a0 = u0 + t, a1 = u1 - t, b0 = v0 + t, b1 = v1 - t;
  f.rect(u0, u1, v0, b0, d1); f.rect(u0, u1, b1, v1, d1); f.rect(u0, a0, b0, b1, d1); f.rect(a1, u1, b0, b1, d1);
  k.quad(p(u0, v0, d0), p(u0, v0, d1), p(u0, v1, d1), p(u0, v1, d0)); k.quad(p(u1, v0, d1), p(u1, v0, d0), p(u1, v1, d0), p(u1, v1, d1)); k.quad(p(u0, v1, d1), p(u1, v1, d1), p(u1, v1, d0), p(u0, v1, d0)); k.quad(p(u0, v0, d0), p(u1, v0, d0), p(u1, v0, d1), p(u0, v0, d1));
  k.quad(p(a0, b0, d1), p(a0, b0, back), p(a0, b1, back), p(a0, b1, d1)); k.quad(p(a1, b0, back), p(a1, b0, d1), p(a1, b1, d1), p(a1, b1, back)); k.quad(p(a0, b1, back), p(a1, b1, back), p(a1, b1, d1), p(a0, b1, d1)); k.quad(p(a0, b0, d1), p(a1, b0, d1), p(a1, b0, back), p(a0, b0, back));
}

export function glass(f, u0, u1, v0, v1, d, seed, frosted = false, kind = 1) { const k = f.kit; k.use('smooth', 0xffffff, frosted ? .9 : .2, seed, kind); k.pane = Math.round((u1 - u0) * 100); f.rect(u0, u1, v0, v1, d, [0, 0, u1 - u0, 0, u1 - u0, v1 - v0, 0, v1 - v0]); k.pane = 0; }

// A window with a sliding pair of panes, or a single fixed or casement pane.
//   sash colour; panes 1|2|4; frosted; sill; hood; roll (shutter box); boards (sliding storm shutter case); grille
export function window_(f, u, v, w, h, o, near) {
  const k = f.kit, s = o.seed || 0, c = o.sash;
  if (!near) { k.use('smooth', c, .3, s); f.rect(u, u + w, v, v + h, .03); glass(f, u + .05, u + w - .05, v + .05, v + h - .05, .045, s, o.frosted); return; }
  const t = .042; k.use('smooth', c, .35, s); border(f, u, u + w, v, v + h, t, 0, .052, .012);
  const panes = o.panes ?? (w > 1.15 ? 2 : 1); glass(f, u + t, u + w - t, v + t, v + h - t, .014, s, o.frosted);
  k.use('smooth', c, .35, s); for (let i = 1; i < panes; i++) f.box(u + w * i / panes - .024, u + w * i / panes + .024, v + t, v + h - t, .014, .04, false);
  if (panes > 1 && h > 1.7 && o.rail) f.box(u + t, u + w - t, v + h * .42, v + h * .42 + .05, .014, .03, false);
  if (o.sill !== false) f.box(u - .03, u + w + .03, v - .035, v, 0, .075);
  if (o.hood) { k.use('seam', o.hoodColour || shade(c, .9), .6, s); f.box(u - .12, u + w + .12, v + h + .1, v + h + .15, 0, .42); }
  if (o.roll) { k.use('smooth', c, .35, s); f.box(u - .05, u + w + .05, v + h, v + h + .23, 0, .17); f.box(u - .05, u, v, v + h, 0, .07); f.box(u + w, u + w + .05, v, v + h, 0, .07); if (o.closed) { k.use('shutter', c, .5, s); f.rect(u, u + w, v + h * (1 - o.closed), v + h, .06); } }
  if (o.boards) { const b = w * .56, x = o.boards > 0 ? u + w + .03 : u - .03 - b; k.use('smooth', o.boardColour, .5, s); f.box(x, x + b, v - .02, v + h + .04, 0, .11); k.use('louver', o.boardColour, .5, s); f.rect(x + .05, x + b - .05, v + .04, v + h - .03, .113); k.use('smooth', c, .35, s); f.box(u - .02, u + w + .02, v + h, v + h + .05, 0, .11); }
  if (o.grille) { k.use('smooth', c, .3, s); f.box(u - .04, u + w + .04, v + h - .06, v + h - .03, .05, .12); f.box(u - .04, u + w + .04, v + .03, v + .06, .05, .12); bars(f, u - .02, u + w + .02, v - .02, v + h + .02, .115, c, .075, .35, s); }
}

// Railings are drawn as coverage, so thin bars stay smooth at any distance.
const net = (kind) => (f, u0, u1, v0, v1, d, colour, pitch, fill, seed = 0) => { const k = f.kit.wire || f.kit; k.ground = f.kit.ground; k.use('smooth', colour, fill, seed, kind); k.pane = Math.round(pitch * 1000); k.quad(f.at(u0, v0, d), f.at(u1, v0, d), f.at(u1, v1, d), f.at(u0, v1, d), [0, 0, u1 - u0, 0, u1 - u0, v1 - v0, 0, v1 - v0]); k.pane = 0; };
export const bars = net(3), mesh = net(5);

// The guard of a balcony or outside corridor along [u0, u1] at depth d: 'solid', 'bars' or 'glass'.
export function guard(f, u0, u1, y, d, type, colour, metal, near, seed, wall) {
  const k = f.kit, h = 1.12;
  if (type === 'solid') { k.use(...wall); if (near) { f.box(u0, u1, y - .2, y + h - .04, d - .11, d); k.quad(f.at(u1, y - .2, d - .11), f.at(u0, y - .2, d - .11), f.at(u0, y + h - .04, d - .11), f.at(u1, y + h - .04, d - .11)); k.use('smooth', metal, .3, seed); f.box(u0 - .02, u1 + .02, y + h - .04, y + h, d - .14, d + .03); } else f.rect(u0, u1, y - .2, y + h, d); return; }
  k.use('smooth', metal, .3, seed); if (near) { f.box(u0, u1, y + h - .05, y + h, d - .06, d); f.box(u0, u1, y + .06, y + .1, d - .045, d - .01); const n = Math.max(1, Math.round((u1 - u0) / 1.5)); for (let i = 0; i <= n; i++) { const u = u0 + .025 + (u1 - u0 - .05) * i / n; f.box(u - .025, u + .025, y, y + h - .05, d - .05, d - .005, false); } } else f.rect(u0, u1, y + h - .06, y + h, d);
  if (type === 'glass') { k.use('smooth', colour, .85, seed, 1); k.pane = 100; f.rect(u0, u1, y + .1, y + h - .05, d - .03, [0, 0, u1 - u0, 0, u1 - u0, 1, 0, 1]); k.pane = 0; } else bars(f, u0, u1, y + .1, y + h - .05, d - .028, metal, .11, .26, seed);
}

// A projecting balcony with its slab, guards on three sides, and washing on some days.
export function balcony(f, u0, u1, y, depth, o, near) {
  const k = f.kit; k.use('smooth', o.under || 0xcfcac0, .7, o.seed); f.box(u0 + .015, u1 - .015, y - .185, y - .02, 0, depth - .015);
  if (o.type === 'solid') guard(f, u0, u1, y, depth, 'solid', 0, o.metal, near, o.seed, o.wall); else { guard(f, u0, u1, y, depth, o.type, o.panel || 0xffffff, o.metal, near, o.seed); }
  // The returns to the wall.
  const L = f.turn(u0, 0, 1), R = f.turn(u1, depth, -1), hide = near ? .1 : 0;
  guard(L, 0, depth - hide, y, 0, o.type, o.panel || 0xffffff, o.metal, near, o.seed, o.wall); guard(R, hide, depth, y, 0, o.type, o.panel || 0xffffff, o.metal, near, o.seed, o.wall);
  if (near && o.washing) washing(f, u0 + .25, u1 - .25, y, depth * .62, o.seed);
}

const CLOTH = [0xe9e9ec, 0xd8dce4, 0x8da3bd, 0x3e4a63, 0xc9b8a4, 0xb0524f, 0xe5d9c1, 0x6f8f86, 0x55555c, 0xd7a9b0, 0xf2f2f0, 0xa8b9a1];
export function washing(f, u0, u1, y, d, seed) {
  const k = f.kit; k.use('smooth', 0xc9ccce, .2, 0); k.rod(f.at(u0, y + 1.86, d), f.at(u1, y + 1.86, d), .014, .014, 5, false); let u = u0 + .1, i = Math.floor(seed * 13); while (u < u1 - .35) { const c = CLOTH[i % CLOTH.length], w = .28 + .18 * ((i * 7) % 5) / 4, h = .45 + .4 * ((i * 11) % 7) / 6; k.use('plaster', c, 0, i); const p = [f.at(u, y + 1.83 - h, d + .03), f.at(u + w, y + 1.83 - h, d - .02), f.at(u + w, y + 1.83, d), f.at(u, y + 1.83, d)]; k.quad(p[0], p[1], p[2], p[3]); k.quad(p[1], p[0], p[3], p[2]); u += w + .05 + .22 * ((i * 5) % 3); i += 3; }
}

export function airUnit(f, u, y, d, seed, big = false) {
  const k = f.kit, w = big ? .9 : .78, h = big ? .95 : .55, c = 0xdcdad2; k.use('smooth', c, 1.1, seed); f.box(u, u + w, y + .08, y + .08 + h, d, d + .29); k.use('smooth', 0x8d8f8e, .6, seed); f.box(u + .08, u + .14, y, y + .08, d, d + .29); f.box(u + w - .14, u + w - .08, y, y + .08, d, d + .29);
  k.use('louver', 0x6e7171, .4, seed); const cu = u + w * .4, cv = y + .08 + h / 2, r = h * .4, n = 12; for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI, b = (i + 1) / n * 2 * Math.PI; k.tri(f.at(cu, cv, d + .293), f.at(cu + r * Math.cos(a), cv + r * Math.sin(a), d + .293), f.at(cu + r * Math.cos(b), cv + r * Math.sin(b), d + .293), [r, r, r + r * Math.cos(a), r + r * Math.sin(a), r + r * Math.cos(b), r + r * Math.sin(b)]); }
}
export function duct(f, u, v0, v1, colour, seed) { f.kit.use('smooth', colour, .9, seed); f.box(u, u + .075, v0, v1, 0, .06); }
export function downpipe(f, u, v0, v1, colour, out = 0) { const k = f.kit; k.use('smooth', colour, .4, 0); k.rod(f.at(u, v0, .07), f.at(u, v1, .07), .032, .032, 6, false); if (out > .1) k.rod(f.at(u, v1, .07), f.at(u, v1 + .22, out - .03), .032, .032, 6, false); }
export function meter(f, u, v, seed) { const k = f.kit; k.use('smooth', 0xc9c8c0, .8, seed); f.box(u, u + .19, v, v + .32, 0, .13); k.use('smooth', 0x6b7378, .2, seed); f.rect(u + .035, u + .155, v + .14, v + .27, .132); }

const DOORS = [0x5d4030, 0x3b2b23, 0x7f6044, 0x2e3135, 0x8d7457, 0x4c5558, 0x6d3b2f];
// An entrance door with its frame, side light, step and hood.
export function door(f, u, v, o, near) {
  const k = f.kit, s = o.seed, c = o.colour ?? DOORS[Math.floor(s * 7) % DOORS.length];
  if (o.type === 'sliding') { const w = 1.69, h = 2.02; k.use('smooth', o.sash, .5, s); if (near) border(f, u, u + w, v, v + h, .055, 0, .07, .02); else f.rect(u, u + w, v, v + h, .03); glass(f, u + .055, u + w - .055, v + .3, v + h - .055, .022 + (near ? 0 : .025), s, true); k.use('smooth', o.sash, .5, s); f.rect(u + .055, u + w - .055, v + .055, v + .3, near ? .03 : .045); if (near) { for (let i = 1; i < 12; i++) { const x = u + w * i / 12, t = i === 6 ? .035 : .011; f.box(x - t, x + t, v + .3, v + h - .055, .022, i === 6 ? .055 : .045, false); } f.box(u + .055, u + w - .055, v + 1.05, v + 1.09, .022, .047, false); } return w; }
  const w = .93, h = 2.12, side = o.light ? .32 : 0; k.use('smooth', o.sash, .4, s); if (near) border(f, u, u + w + side, v, v + h, .045, 0, .06, .015); else f.rect(u, u + w + side, v, v + h, .02);
  k.use(o.metal ? 'smooth' : 'grain', c, .3, s); f.rect(u + .045, u + w - (side ? .02 : .045), v + .03, v + h - .045, near ? .03 : .035); if (side) glass(f, u + w + .02, u + w + side - .045, v + .06, v + h - .06, near ? .02 : .035, s, true);
  if (near) { k.use('smooth', 0xb9bbbb, .1, s); if (o.metal) f.box(u + w - .19, u + w - .11, v + .98, v + 1.05, .03, .1); else f.box(u + w - .17, u + w - .135, v + .72, v + 1.48, .03, .085); if (!o.metal && s % .3 < .15) { glass(f, u + .38, u + .5, v + .35, v + 1.85, .034, s, true); } } return w + side;
}

export function hood(f, u0, u1, v, depth, colour, near, posts = false) { const k = f.kit; k.use('smooth', colour, .5, 0); f.box(u0, u1, v, v + .13, 0, depth); if (near && posts) { k.use('smooth', shade(colour, .8), .4, 0); for (const u of [u0 + .06, u1 - .06]) k.rod(f.at(u, 0, depth - .08), f.at(u, v, depth - .08), .04, .04, 8, false); } }
export function step(f, u0, u1, v, depth, near) { const k = f.kit; k.use('flag', 0xb4a894, .3, 0); f.box(u0, u1, -.1, v, 0, depth, false); if (near && v > .22) { f.box(u0, u1, -.1, v * .5, depth, depth + .3, false); } }

// Shutter doors for shops, garages and stores.
export function rollDoor(f, u0, u1, v0, v1, colour, near, open = 0, seed = 0) { const k = f.kit; k.use('shutter', colour, 1.2, seed); f.rect(u0, u1, v0 + (v1 - v0) * open, v1, .02); if (near) { k.use('smooth', shade(colour, .82), .7, seed); f.box(u0 - .07, u0, v0, v1, 0, .07); f.box(u1, u1 + .07, v0, v1, 0, .07); f.box(u0 - .07, u1 + .07, v1, v1 + .3, 0, .2); f.box(u0, u1, v0 + (v1 - v0) * open, v0 + (v1 - v0) * open + .05, .02, .045); } }

// A cloth awning: a slope and a short valance.
export function awning(f, u0, u1, v, drop, depth, colour, near) { const k = f.kit, p = (u, y, d) => f.at(u, y, d); k.use('plaster', colour, .5, 0); const L = Math.hypot(drop, depth); k.quad(p(u0, v - drop, depth), p(u1, v - drop, depth), p(u1, v, .02), p(u0, v, .02), [u0, 0, u1, 0, u1, L, u0, L]); f.rect(u0, u1, v - drop - .2, v - drop, depth); if (near) { k.quad(p(u1, v - drop, depth), p(u0, v - drop, depth), p(u0, v, .02), p(u1, v, .02)); k.quad(p(u1, v - drop - .2, depth - .01), p(u0, v - drop - .2, depth - .01), p(u0, v - drop, depth - .01), p(u1, v - drop, depth - .01)); k.tri(p(u0, v - drop, 0), p(u0, v - drop, depth), p(u0, v, .02)); k.tri(p(u1, v - drop, depth), p(u1, v - drop, 0), p(u1, v, .02)); } }

export function aerial(kit, x, y, z, yaw) { const c = Math.cos(yaw), s = Math.sin(yaw), P = (a, b, h) => [x + c * a - s * b, y + h, z + s * a + c * b]; kit.use('smooth', 0xa8abab, .5, 0); kit.rod(P(0, 0, -.3), P(0, 0, 1.9), .016, .016, 5, false); kit.rod(P(-.55, 0, 1.75), P(.75, 0, 1.75), .009, .009, 4, false); for (let i = 0; i < 9; i++) { const a = -.5 + i * .15, w = i ? .16 : .26; kit.rod(P(a, -w, 1.75), P(a, w, 1.75), .005, .005, 3, false); } }

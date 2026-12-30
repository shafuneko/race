// Road paint: lines, crossings, arrows and lettering, worn by traffic.
import * as THREE from 'three';
import { Line, unpack } from '../../sim/town/map.js';
import { Quilt, sewn } from './quilt.js';

const G = {};
export function buildMarks(T, S) {
  const tiles = new Map(), tile = (x, z) => { const k = Math.floor(x / 128) + ',' + Math.floor(z / 128); let t = tiles.get(k); if (!t) tiles.set(k, t = { p: [], n: [], uv: [], c: [], i: [] }); return t; };
  const vertex = (t, x, z, u, v, tone, lift = .006) => { const g = S.terrain(x, z, G), l = 1 / Math.hypot(g.gx, 1, g.gz); t.p.push(x, g.y + S.lift(x, z) + lift, z); t.n.push(-g.gx * l, l, -g.gz * l); t.uv.push(u, v); t.c.push(tone); return t.p.length / 3 - 1; };
  const ribbon = (line, s0, s1, w, tone) => { const m = line.at((s0 + s1) / 2, {}), t = tile(m.x, m.z), n = Math.max(1, Math.ceil((s1 - s0) / 1.6)); let last = null; for (let i = 0; i <= n; i++) { const s = s0 + (s1 - s0) * i / n, p = line.smooth(s, {}, .6), row = [vertex(t, p.x + p.tz * w / 2, p.z - p.tx * w / 2, 0, 0, tone), vertex(t, p.x - p.tz * w / 2, p.z + p.tx * w / 2, 0, 0, tone)]; if (last) t.i.push(last[0], last[1], row[1], last[0], row[1], row[0]); last = row; } };
  // A rectangle in the frame of a heading: `a` along it, `b` to its left. uv 0 means solid paint.
  const plate = (x, z, yaw, a0, a1, b0, b1, tone, cell) => {
    const fx = Math.sin(yaw), fz = Math.cos(yaw), t = tile(x, z), n = Math.max(1, Math.ceil((a1 - a0) / 1.5)), k = Math.max(1, Math.ceil(Math.abs(b1 - b0) / 2.5)); const rows = [];
    for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, row = []; for (let j = 0; j <= k; j++) { const b = b1 + (b0 - b1) * j / k; row.push(vertex(t, x + fx * a + fz * b, z + fz * a - fx * b, cell ? cell[0] + (cell[2] - cell[0]) * j / k : 0, cell ? cell[1] + (cell[3] - cell[1]) * i / n : 0, tone)); } rows.push(row); }
    for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) t.i.push(rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i][j], rows[i + 1][j + 1], rows[i + 1][j]);
  };
  const atlas = lettering();
  for (const m of T.raw.marks) {
    if (m[0] === 'l') { const line = new Line(unpack(m[4])), w = m[1] / 100, tone = m[2]; if (!m[3]) ribbon(line, 0, line.length, w, tone); else { const [on, off] = m[3].map((v) => v / 100); for (let s = off / 2; s < line.length - on * .4; s += on + off) ribbon(line, s, Math.min(line.length, s + on), w, tone); } }
    else if (m[0] === 'z') { const [, x, z, yaw, w, l] = m, n = Math.max(1, Math.round(l / 100 / .9)), gap = l / 100 / n; for (let i = 0; i < n; i++) { const b = -l / 200 + gap * (i + .5); plate(x / 100, z / 100, yaw / 1000, -w / 200, w / 200, b - .225, b + .225, 0); } }
    else if (m[0] === 'a') plate(m[1] / 100, m[2] / 100, m[3] / 1000, -2.5, 2.5, -.55, .55, 0, atlas.cell[m[4]]);
    else if (m[0] === 't') plate(m[1] / 100, m[2] / 100, m[3] / 1000, -m[6] / 200, m[6] / 200, -m[5] / 200, m[5] / 200, m[4] === '止まれ' ? 0 : 1, atlas.cell[m[4]]);
    else if (m[0] === 'd') plate(m[1] / 100, m[2] / 100, m[3] / 1000, -2.5, 2.5, -.75, .75, 0, atlas.cell.d);
  }
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .78, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uText = { value: atlas.texture }; sh.vertexShader = 'attribute float tint; varying float vTint; varying vec2 vCell;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vTint=tint; vCell=uv;');
    sh.fragmentShader = `uniform sampler2D uText; varying float vTint; varying vec2 vCell;
      float ph(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      float pn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(ph(i),ph(i+vec2(1,0)),f.x),mix(ph(i+vec2(0,1)),ph(i+1.),f.x),f.y); }\n` + sh.fragmentShader.replace('#include <map_fragment>', `
      vec2 w=vFogWorld.xz; float fine=pn(w*58.)*.5+pn(w*117.)*.3+pn(w*23.)*.2,broad=pn(w*.9)*.6+pn(w*2.7+4.)*.4,k=1.-smoothstep(6.,34.,vFogDepth);
      float worn=mix(.5,fine,k)*.62+broad*.5; diffuseColor.a=1.-smoothstep(.62,.80,worn)*.86; diffuseColor.a*=.95;
      if(vCell.x>0.) diffuseColor.a*=smoothstep(.35,.62,texture2D(uText,vCell).r);
      diffuseColor.rgb=mix(vec3(.60,.60,.585),vec3(.60,.33,.045),step(.5,vTint)*1.)*(.84+.22*broad);`);
  };
  material.customProgramCacheKey = () => 'town-paint'; const q = Quilt.of([...tiles.values()].map((t) => ({ data: { position: [t.p, 3], normal: [t.n, 3], uv: [t.uv, 2], tint: [t.c, 1] }, index: t.i })), sewn(material), { order: 3 });
  q.userData.dispose = () => atlas.texture.dispose(); return q;
}

// Stretched lettering and arrows, white on black. Rows run away from the driver.
function lettering() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 512); g.fillStyle = g.strokeStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; const cell = {}, put = (name, x, y, w, h, draw) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); draw(w, h); g.restore(); cell[name] = [(x + 2) / 1024, 1 - (y + h - 2) / 512, (x + w - 2) / 1024, 1 - (y + 2) / 512]; };
  put('止まれ', 0, 0, 220, 500, (w, h) => { [...'止まれ'].forEach((s, i) => { g.save(); g.translate(w / 2, h * (.17 + .33 * i)); g.scale(1.42, 1.06); g.font = '900 140px "Yu Gothic","Hiragino Sans","Noto Sans JP",sans-serif'; g.lineWidth = 5; g.fillText(s, 0, 4); g.strokeText(s, 0, 4); g.restore(); }); });
  const numeral = (text) => (w, h) => { g.save(); g.translate(w / 2, h / 2); g.scale(.62, 1.62); g.font = '800 230px "Arial Narrow",Arial,sans-serif'; g.fillText(text, 0, 14); g.restore(); };
  put('30', 230, 0, 170, 250, numeral('30')); put('50', 230, 256, 170, 250, numeral('50'));
  const arrow = (straight, turn) => (w, h) => { const m = w / 2 - turn * 14, s = 13; if (straight) { g.fillRect(m - s, h * .34, s * 2, h * .66); g.beginPath(); g.moveTo(m, 6); g.lineTo(m + 34, h * .36); g.lineTo(m - 34, h * .36); g.fill(); } else g.fillRect(m - s, h * .47, s * 2, h * .53); if (turn) { const y = straight ? h * .56 : h * .47, x = m + turn * 34; g.beginPath(); g.moveTo(m, y + 46); g.lineTo(m, y + 12); g.lineTo(x, y - 4); g.lineTo(x, y + 28); g.fill(); g.beginPath(); g.moveTo(x + turn * 32, y + 6); g.lineTo(x - turn * 2, y - 44); g.lineTo(x - turn * 2, y + 58); g.fill(); } };
  put('s', 420, 0, 130, 500, arrow(true, 0)); put('sl', 560, 0, 130, 500, arrow(true, -1)); put('sr', 700, 0, 130, 500, arrow(true, 1)); put('r', 840, 0, 130, 246, arrow(false, 1)); put('d', 840, 256, 130, 250, (w, h) => { g.lineWidth = 17; g.beginPath(); g.moveTo(w / 2, 14); g.lineTo(w - 14, h / 2); g.lineTo(w / 2, h - 14); g.lineTo(14, h / 2); g.closePath(); g.stroke(); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return { texture: t, cell };
}

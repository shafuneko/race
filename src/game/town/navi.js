// The map on the dashboard display and in the corner of the screen: the town drawn once, then turned with the car.
import * as THREE from 'three';

const JP = '"Yu Gothic","Hiragino Sans","Noto Sans JP",Meiryo,sans-serif', ZONE = { wood: '#c9ddb4', park: '#d3e6bf', grass: '#dbe8c8', farm: '#e6e6c4', water: '#a9d0ea', square: '#e7e3da' };

export class Navi {
  constructor(T, { w = 640, h = 360, scale = 2 } = {}) {
    this.T = T; this.scale = scale; this.half = T.view; const c = this.canvas = document.createElement('canvas'); c.width = w; c.height = h; this.g = c.getContext('2d'); this.texture = new THREE.CanvasTexture(c); this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 4; this.texture.generateMipmaps = true; this.wait = 0; this.#draw(); this.update(0, 0, 0, 0);
  }
  #draw() {
    const { T, scale: s } = this, n = Math.round(this.half * 2 * s), c = this.map = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); g.fillStyle = '#efede6'; g.fillRect(0, 0, n, n); g.setTransform(s, 0, 0, s, n / 2, n / 2); g.lineCap = g.lineJoin = 'round';
    const ring = (r) => { for (let i = 0; i < r.length; i += 2) i ? g.lineTo(r[i], r[i + 1]) : g.moveTo(r[i], r[i + 1]); g.closePath(); }, path = (l) => { g.beginPath(); for (let i = 0; i < l.p.length; i += 2) i ? g.lineTo(l.p[i], l.p[i + 1]) : g.moveTo(l.p[i], l.p[i + 1]); };
    for (const z of T.zones) { g.fillStyle = ZONE[z.kind] || '#e2e4d2'; g.beginPath(); for (const rings of z.shapes) for (const r of rings) ring(r); g.fill('evenodd'); }
    g.fillStyle = '#dbd7ce'; g.strokeStyle = '#c4bfb4'; g.lineWidth = .35; g.beginPath(); for (const b of T.buildings) ring(b.p); g.fill(); g.stroke();
    const roads = T.edges.slice().sort((a, b) => a.width - b.width); for (const e of roads) { path(e.line); g.strokeStyle = '#aaa498'; g.lineWidth = e.width + 1.5; g.stroke(); } for (const e of roads) { path(e.line); g.strokeStyle = e.width > 9 ? '#f7d57e' : e.width > 5.6 ? '#fff6d8' : '#ffffff'; g.lineWidth = Math.max(2.6, e.width); g.stroke(); }
    for (const l of T.tracks) { path(l); g.strokeStyle = '#4c5257'; g.lineWidth = 3; g.stroke(); g.setLineDash([6, 6]); g.strokeStyle = '#fff'; g.lineWidth = 1.7; g.lineCap = 'butt'; g.stroke(); g.setLineDash([]); g.lineCap = 'round'; }
    this.marks = T.nodes.filter((n) => n.signal).map((n) => ({ kind: 'signal', x: n.x, z: n.z, name: n.name })); for (const x of T.crossings) this.marks.push({ kind: 'rail', x: x.x, z: x.z }); const p = T.platforms[0]; if (p) { let x = 0, z = 0; for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; } this.marks.push({ kind: 'station', x: x / (p.length / 2), z: z / (p.length / 2), name: '谷保駅' }); }
  }
  // Ten times a second is enough; `zoom` in pixels per metre.
  update(dt, x, z, yaw, zoom = 2.1) {
    if ((this.wait -= dt) > 0) return; this.wait = .1; const { g, canvas: c, scale: s } = this, w = c.width, h = c.height, oy = h * .64, k = zoom / s, turn = yaw + Math.PI; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#efede6'; g.fillRect(0, 0, w, h);
    // Heading up: the car's direction (sin yaw, cos yaw) points to the top of the picture.
    g.translate(w / 2, oy); g.rotate(turn); g.scale(k, k); g.imageSmoothingQuality = 'high'; g.drawImage(this.map, -(x + this.half) * s, -(z + this.half) * s); g.setTransform(1, 0, 0, 1, 0, 0);
    const cs = Math.cos(turn), sn = Math.sin(turn), at = (mx, mz) => { const a = (mx - x) * zoom, b = (mz - z) * zoom; return [w / 2 + a * cs - b * sn, oy + a * sn + b * cs]; }; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const m of this.marks) { const [a, b] = at(m.x, m.z); if (a < -60 || b < -30 || a > w + 60 || b > h + 30) continue; if (m.kind === 'signal') { g.fillStyle = '#20262b'; g.beginPath(); g.roundRect(a - 13, b - 6, 26, 12, 6); g.fill(); ['#28b463', '#f4c430', '#e23b2e'].forEach((q, i) => { g.fillStyle = q; g.beginPath(); g.arc(a - 7.5 + i * 7.5, b, 3, 0, 7); g.fill(); }); } else if (m.kind === 'rail') { g.fillStyle = '#f4c92c'; g.strokeStyle = '#20262b'; g.lineWidth = 2; g.save(); g.translate(a, b); g.rotate(Math.PI / 4); g.fillRect(-8, -8, 16, 16); g.strokeRect(-8, -8, 16, 16); g.restore(); g.strokeStyle = '#20262b'; g.beginPath(); g.moveTo(a - 5, b - 5); g.lineTo(a + 5, b + 5); g.moveTo(a + 5, b - 5); g.lineTo(a - 5, b + 5); g.stroke(); }
      if (m.name) { g.font = `700 ${m.kind === 'station' ? 21 : 16}px ${JP}`; const margin = g.measureText(m.name).width / 2 + 6, ty = b - (m.kind === 'station' ? 0 : 19);
        if (a < margin || a > w - margin || ty < 16 || ty > h - 16 || (a + margin > w - 60 && ty < 72)) continue;
        g.lineWidth = 5; g.strokeStyle = 'rgba(255,255,255,.92)'; g.lineJoin = 'round'; g.strokeText(m.name, a, ty); g.fillStyle = m.kind === 'station' ? '#1c4f8f' : '#2b3136'; g.fillText(m.name, a, ty); } }
    for (const c of this.patrols || []) {
      if (!c.chasing && !c.stallUntil) continue;
      const [a,b] = at(c.px,c.pz);
      g.fillStyle = c.chasing ? '#c5162b' : '#e99815';
      g.strokeStyle = '#fff'; g.lineWidth = 3;
      g.beginPath(); g.arc(a,b,10,0,Math.PI*2); g.fill(); g.stroke();
      g.fillStyle = '#fff'; g.font = 'bold 15px sans-serif'; g.fillText(c.chasing ? 'P' : '!',a,b);
    }
    g.save(); g.translate(w / 2, oy); g.fillStyle = 'rgba(20,30,40,.22)'; g.beginPath(); g.arc(0, 0, 26, 0, 7); g.fill(); g.beginPath(); g.moveTo(0, -21); g.lineTo(15, 16); g.lineTo(0, 8); g.lineTo(-15, 16); g.closePath(); g.fillStyle = '#e0362a'; g.strokeStyle = '#fff'; g.lineWidth = 4; g.lineJoin = 'round'; g.stroke(); g.fill(); g.restore();
    // North arrow.
    g.save(); g.translate(w - 34, 36); g.fillStyle = 'rgba(255,255,255,.86)'; g.beginPath(); g.arc(0, 0, 22, 0, 7); g.fill(); g.rotate(turn); g.fillStyle = '#d0392c'; g.beginPath(); g.moveTo(0, -16); g.lineTo(6, 0); g.lineTo(-6, 0); g.fill(); g.fillStyle = '#69737a'; g.beginPath(); g.moveTo(0, 16); g.lineTo(6, 0); g.lineTo(-6, 0); g.fill(); g.restore(); this.texture.needsUpdate = true;
  }
  dispose() { this.texture.dispose(); }
}

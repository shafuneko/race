// Instruments behind the wheel, the display on the dashboard and the printed marks on knobs and keys.
import * as THREE from 'three';

const W = .335, H = .116, PX = 3057, FONT = '"Arial",sans-serif', JP = '"Yu Gothic",Meiryo,sans-serif', SWEEP = 120 * Math.PI / 180, angle = (v, max) => -SWEEP + 2 * SWEEP * Math.max(0, Math.min(1, v / max));
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }, texture = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
// A glass front with something shining behind it, facing the driver. `tip`: how far it leans back.
const pane = (tex, w, h, x, y, z, tip, glow, rough = .16) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ color: 0x030303, roughness: rough, metalness: 0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: glow, envMapIntensity: .22 })); m.position.set(x, y, z); m.rotation.set(-tip, Math.PI, 0, 'YXZ'); return m; };

function drawFace() {
  const [c, g] = canvas(1024, 354);
  g.fillStyle = '#050608';
  g.fillRect(0, 0, c.width, c.height);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  function dial(x, R, max, steps, tach) {
    const X = 512 + x * PX, Y = 177;
    const at = (a, r) => [X + Math.sin(a) * r * R, Y - Math.cos(a) * r * R];
    const ring = (r, colour, width) => {
      g.strokeStyle = colour; g.lineWidth = width;
      g.beginPath(); g.arc(X, Y, r, 0, 2 * Math.PI); g.stroke();
    };
    const shade = g.createRadialGradient(X, Y, 0, X, Y, R);
    shade.addColorStop(0, tach ? '#c7c4bc' : '#191c1f');
    shade.addColorStop(.78, tach ? '#fdfbf7' : '#0c0f13');
    shade.addColorStop(1, tach ? '#888681' : '#020407');
    g.fillStyle = shade; g.beginPath(); g.arc(X, Y, R, 0, 7); g.fill();
    ring(R + 4, '#55565a', 6); ring(R, '#dddede', 2);
    ring(R - 4, tach ? '#bc2416' : '#a1a6ae', 3);
    if (tach) {
      g.strokeStyle = '#d52313'; g.lineWidth = 22;
      g.beginPath(); g.arc(X, Y, R - 18, angle(7.4, max) - Math.PI / 2, SWEEP - Math.PI / 2); g.stroke();
    }
    for (let i = 0; i <= steps; i++) {
      const v = i * max / steps, big = i % 5 === 0, a = angle(v, max);
      g.strokeStyle = g.fillStyle = tach && v < 7.4 ? '#16171a' : '#ffffff';
      g.lineWidth = big ? 5 : 2;
      g.beginPath(); g.moveTo(...at(a, .95)); g.lineTo(...at(a, big ? .79 : .88)); g.stroke();
      if (big) {
        g.font = 'italic 800 ' + (tach ? 36 : 22) + 'px Arial';
        if (tach && v >= 7.4) g.fillStyle = '#bc1409';
        g.fillText(String(v), ...at(a, .66));
      }
    }
    g.fillStyle = tach ? '#28282a' : '#e6ebf0'; g.font = '700 16px Arial';
    g.fillText(tach ? '휐00 r/min' : 'km/h', X, Y + R * .43);
    if (tach) {
      g.fillStyle = '#991b14'; g.font = 'italic 900 34px Arial'; g.fillText('86', X, Y + R * .73);
    }
  }
  dial(-.101, 131, 180, 45, false);
  dial(0, 164, 9, 45, true);
  return c;
}

// Printed marks: name → cell of one small sheet.
function drawMarks() {
  const [c, g] = canvas(512, 256), cell = {}; let x = 0, y = 0; g.textAlign = 'center'; g.textBaseline = 'middle'; const put = (name, w, h, draw) => { if (x + w > 512) { x = 0; y += 66; } g.save(); g.translate(x + w / 2, y + h / 2); draw(w, h); g.restore(); cell[name] = [x / 512, 1 - (y + h) / 256, (x + w) / 512, 1 - y / 256]; x += w + 2; };
  const line = (w, pts, close) => { g.lineWidth = w; g.lineJoin = g.lineCap = 'round'; g.beginPath(); pts.forEach(([a, b], i) => i ? g.lineTo(a, b) : g.moveTo(a, b)); if (close) g.closePath(); g.stroke(); }; g.strokeStyle = g.fillStyle = '#fff';
  put('hazard', 64, 64, () => { g.strokeStyle = '#ff3b28'; line(6, [[0, -24], [26, 20], [-26, 20]], true); line(4, [[0, -8], [12, 13], [-12, 13]], true); }); for (const k of 'PRND') put(k, 40, 48, () => { g.font = `700 40px ${FONT}`; g.fillText(k, 0, 3); });
  put('fan', 64, 64, () => { for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); g.beginPath(); g.ellipse(0, -14, 7, 13, .5, 0, 7); g.fill(); } }); put('warm', 64, 64, () => { g.lineWidth = 5; g.beginPath(); g.arc(0, 0, 22, 2.4, 7.0); g.stroke(); g.font = `700 22px ${FONT}`; g.fillText('°C', 0, 1); }); put('face', 64, 64, () => { g.beginPath(); g.arc(-10, -14, 8, 0, 7); g.fill(); line(8, [[-10, -2], [-10, 14], [6, 14], [8, 26]]); line(4, [[24, -14], [8, -14]]); line(4, [[24, 2], [8, 2]]); });
  put('ac', 64, 48, () => { g.font = `700 30px ${FONT}`; g.fillText('A/C', 0, 2); }); put('auto', 72, 48, () => { g.font = `700 27px ${FONT}`; g.fillText('AUTO', 0, 2); }); put('front', 64, 48, () => { line(4, [[-24, 12], [-18, -14], [18, -14], [24, 12]], true); for (const u of [-9, 0, 9]) line(3, [[u, 18], [u + 3, 2], [u - 1, -6]]); }); put('rear', 64, 48, () => { g.lineWidth = 4; g.strokeRect(-24, -15, 48, 28); for (const u of [-10, 0, 10]) line(3, [[u, 18], [u + 3, 3], [u - 1, -7]]); }); put('loop', 64, 48, () => { line(4, [[-26, 14], [-20, -4], [-8, -14], [14, -14], [26, 0], [26, 14]], true); line(3, [[8, 6], [-8, 6], [-8, -4]]); });
  put('start', 64, 64, () => { g.font = `700 13px ${FONT}`; g.fillText('ENGINE', 0, -16); g.fillText('START', 0, 1); g.fillText('STOP', 0, 17); }); put('bag', 190, 40, () => { g.font = `600 22px ${FONT}`; g.fillText('SRS AIRBAG', 0, 2); });
  put('sticker', 64, 64, () => { g.fillStyle = '#e9f2f4'; g.fillRect(-32, -32, 64, 64); g.fillStyle = '#334'; g.font = `600 8px ${JP}`; g.fillText('自動車の検査証の', 0, -20); g.fillText('有効期間の満了する日', 0, -9); g.font = `700 11px ${JP}`; g.fillText('令和10年', 0, 5); g.fillText('3月14日', 0, 19); }); return { c, cell };
}

export class Cluster {
  constructor(head, navi, rim) {
    const G = this.group = new THREE.Group(), x = head.wheel.c[0], junk = this.junk = [], mesh = (m) => { junk.push(m.geometry, m.material); return m; }; const face = texture(drawFace()), [ic, ig] = canvas(232, 256), info = this.info = texture(ic); this.ink = ig; junk.push(face, info);
    // Markings live on the wheel mesh, so they follow steering and head movement.
    const [hub, pen] = canvas(512, 512);
    pen.fillStyle = '#131519'; pen.beginPath(); pen.arc(256,256,253,0,Math.PI*2); pen.fill();
    pen.strokeStyle = '#bdc2c7'; pen.lineWidth = 15;
    pen.beginPath(); pen.arc(256,256,232,0,Math.PI*2); pen.stroke();
    pen.fillStyle = '#f6f7f8'; pen.textAlign = 'center'; pen.font = 'italic 900 262px Arial';
    pen.fillText('86',242,346);
    pen.fillStyle = '#db2317'; pen.fillRect(150,374,212,15);
    const emblem = texture(hub);
    const badge = mesh(new THREE.Mesh(new THREE.CircleGeometry(.0148,48),new THREE.MeshStandardMaterial({
      map: emblem, roughness: .32, metalness: .36, emissiveMap: emblem, emissive: 0x404040,
    })));
    junk.push(emblem);
    badge.rotation.y = Math.PI; badge.position.set(0,-.012,-.0266); rim.add(badge);
    const [labels, ink] = canvas(1024, 384);
    ink.textAlign = 'center'; ink.textBaseline = 'middle'; ink.fillStyle = '#d6dbdf';
    ink.font = 'bold 28px Arial';
    for (const side of [-1,1]) {
      const u = 512 + side* .117 * 3600;
      ink.fillText(side < 0 ? 'VOL +' : '▲',u,192-.0135*3600);
      ink.fillText(side < 0 ? 'VOL −' : '▼',u,192+.0075*3600);
    }
    const labelMap = texture(labels);
    junk.push(labelMap);
    const buttons = mesh(new THREE.Mesh(new THREE.PlaneGeometry(1024/3600,384/3600),new THREE.MeshBasicMaterial({
      map: labelMap, transparent: true, depthWrite: false, color: 0xaeb2b6,
    })));
    buttons.rotation.y = Math.PI; buttons.position.z = -.0153; rim.add(buttons);
    const dash = this.dash = new THREE.Group(); dash.position.set(x, .887, .685); dash.scale.setScalar(.97); dash.rotation.set(-.193, Math.PI, 0, 'YXZ'); G.add(dash); const board = mesh(pane(face, W, H, 0, 0, 0, 0, .62)); board.rotation.set(0, 0, 0); board.receiveShadow = true; dash.add(board); const mid = mesh(pane(info, .076, .0839, 0, 0, 0, 0, .7)); mid.rotation.set(0, 0, 0); mid.position.set(.100, 0, .0006); dash.add(mid);
    // The instrument surrounds catch sunlight as the car changes heading.
    const lip = new THREE.MeshStandardMaterial({color:0x999da1, metalness:.75, roughness:.31});
    junk.push(lip);
    for (const [u,r] of [[0,.055],[-.101,.0445]]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r,.0015,8,80),lip);
      ring.position.set(u,0,.002); dash.add(ring); junk.push(ring.geometry);
    }
    // Needles turn clockwise from lower left to lower right.
    const shape = new THREE.BufferGeometry(); shape.setAttribute('position', new THREE.Float32BufferAttribute([-.0013, -.008, 0, .0013, -.008, 0, .0005, .0445, 0, -.0005, .0445, 0], 3)); shape.setIndex([0, 1, 2, 0, 2, 3]); junk.push(shape); const red = new THREE.MeshBasicMaterial({ color: new THREE.Color(.95, .16, .05) }), cap = new THREE.CircleGeometry(.0085, 24), black = new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: .4 }); junk.push(red, cap, black);
    this.needles = [0, -.101].map((u) => { const n = new THREE.Mesh(shape, red); n.position.set(u, 0, .0035); if (u) n.scale.y = .84; const k = new THREE.Mesh(cap, black); k.position.set(u, 0, .0045); dash.add(n, k); return n; });
    // Lamps in the face of the instruments.
    const arrow = new THREE.Shape(); [[-.0062, 0], [0, .0055], [0, .0024], [.0056, .0024], [.0056, -.0024], [0, -.0024], [0, -.0055]].forEach(([a, b], i) => i ? arrow.lineTo(a, b) : arrow.moveTo(a, b)); const ag = new THREE.ShapeGeometry(arrow); junk.push(ag); const lamp = (g, u, v, turn, on) => { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x0b0d0e })); m.position.set(u, v, .001); m.rotation.z = turn; m.userData.on = on; dash.add(m); junk.push(m.material); return m; }; const green = new THREE.Color(.04, 1.05, .22); this.left = lamp(ag, -.058, .033, 0, green); this.right = lamp(ag, .058, .033, Math.PI, green);
    const ringed = new THREE.RingGeometry(.0034, .0044, 20), bar = new THREE.PlaneGeometry(.0011, .0042); junk.push(ringed, bar); this.park = lamp(ringed, -.080, .042, 0, new THREE.Color(1.1, .06, .03)); this.park2 = lamp(bar, -.080, .042, 0, this.park.userData.on); this.dark = new THREE.Color(0x0b0d0e);
    // Display.
    if (navi) {
      this.screen = mesh(pane(navi.texture, .184, .1035, 0, .857, .587, .10, .74, .22));
      G.add(this.screen);
    }
    const [panel, ctx] = canvas(1024, 320);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i=0; i<3; i++) {
      const cx = 512 + (i-1)*332;
      const chrome = ctx.createLinearGradient(cx-100,0,cx+100,170);
      ['#383c43','#cfd4dd','#686c75','#afb6be','#1a1b1f'].forEach((c,j)=>chrome.addColorStop(j/4,c));
      ctx.fillStyle = chrome;
      ctx.beginPath(); ctx.arc(cx,154,103,0,Math.PI*2); ctx.fill();
      ctx.fillStyle = '#0e0f12'; ctx.beginPath(); ctx.arc(cx,154,95,0,Math.PI*2); ctx.fill();
      for (let j=0;j<26;j++) {
        ctx.strokeStyle = i===1 ? '#cfd2d7' : j<13 ? '#5497fe' : '#ed4024';
        ctx.lineWidth = 4; ctx.beginPath(); const a=2.45+j*.18;
        ctx.arc(cx,154,86,a,a+.125); ctx.stroke();
      }
      ctx.fillStyle = '#ffa35c'; ctx.font='bold 48px monospace';
      ctx.fillText(['22.0','A/C','22.0'][i],cx,147);
      ctx.fillStyle = '#fff'; ctx.font='bold 20px Arial';
      ctx.fillText(['AUTO','MODE','DUAL'][i],cx,193);
    }
    const dials = texture(panel); junk.push(dials);
    const climate = mesh(new THREE.Mesh(new THREE.PlaneGeometry(.256,.080),new THREE.MeshBasicMaterial({
      map:dials, transparent:true, depthWrite:false, color:0xd1d2d3,
    })));
    climate.rotation.set(-.10, Math.PI, 0, 'YXZ');
    climate.position.set(0,.753,.584); G.add(climate);
    const { c, cell } = drawMarks(), mt = texture(c), P = [], T = [], I = [], mark = (name, px, py, pz, h, tip, turn = 0) => { const q = cell[name], w = h * ((q[2] - q[0]) * 2 / (q[3] - q[1])), s = Math.sin(tip), k = Math.cos(tip), n = P.length / 3; for (const [a, b, u, v] of [[-1, -1, q[0], q[1]], [1, -1, q[2], q[1]], [1, 1, q[2], q[3]], [-1, 1, q[0], q[3]]]) { const r = a * w / 2, t = b * h / 2, ca = Math.cos(turn), sa = Math.sin(turn), X = r * ca - t * sa, Y = r * sa + t * ca; P.push(px - X, py + Y * k, pz + Y * s); T.push(u, v); } I.push(n, n + 1, n + 2, n, n + 2, n + 3); };
    mark('hazard', 0, .941, .599, .017, .08); [['ac', -.092], ['auto', -.046], ['front', 0], ['rear', .046], ['loop', .092]].forEach(([k, u]) => mark(k, -u, .690, .6132, .0085, .06)); for (const [k, u] of [['warm', -.083], ['fan', 0], ['face', .083]]) mark(k, -u, .7855, .6055, .0105, .1); mark('start', -.178, .800, .6045, .019, 0);
    ['P', 'R', 'N', 'D'].forEach((k, i) => mark(k, .030, .5935 + (1.5 - i) * .032 * .165 + .0052, .335 + (1.5 - i) * .032, .0125, Math.PI / 2 - .165)); mark('sticker', -.545, 1.350, .345, .024, -1.04);
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); mg.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); mg.setIndex(I); const marks = mesh(new THREE.Mesh(mg, new THREE.MeshBasicMaterial({ map: mt, transparent: true, depthWrite: false, color: 0x9a9da0, side: THREE.DoubleSide }))); marks.renderOrder = 2; junk.push(mt); G.add(marks); this.v = 0; this.r = 0; this.text = ''; this.wait = 0;
  }
  update(dt, car, driver, { trip = 0, odo = 24310 } = {}) {
    const k = 1 - Math.exp(-dt * 14), kmh = Math.abs(car.vLocal.z) * 3.6; this.v += (kmh - this.v) * k; this.r += ((car.engineW * 9.5493) / 1000 - this.r) * k; this.needles[0].rotation.z = -angle(this.r, 9); this.needles[1].rotation.z = -angle(this.v, 180); const set = (m, on) => m.material.color.copy(on ? m.userData.on : this.dark); set(this.left, driver?.left); set(this.right, driver?.right); const held = car.lever === 'P' || car.input.handbrake > 0; set(this.park, held); set(this.park2, held);
    if ((this.wait -= dt) > 0) return;
    this.wait = .05;
    const gear = car.lever === 'D' ? (car.auto ? 'D' : 'M') + Math.max(1, car.gear) : car.lever || (car.gear < 0 ? 'R' : car.gear || 'N');
    const speed = Math.round(kmh), distance = (trip / 1000).toFixed(1);
    const shift = car.rpm > car.spec.redline - 550;
    const text = [speed, gear, distance, shift].join();
    if (text === this.text) return;
    this.text = text;
    const g = this.ink;
    g.fillStyle = '#030508'; g.fillRect(0, 0, 232, 256);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = shift ? '#ff3016' : '#ff9a54'; g.font = 'bold 46px Arial';
    g.fillText(shift ? 'SHIFT' : gear, 116, 37);
    g.fillStyle = '#ff5124'; g.fillRect(12, 66, 208, 3);
    g.fillStyle = '#fff6ec'; g.font = 'italic bold 89px Arial';
    g.fillText(String(speed), 112, 120);
    g.fillStyle = '#eaa778'; g.font = 'bold 22px Arial'; g.fillText('km/h', 116, 170);
    g.fillStyle = '#ff9b58'; g.font = 'bold 20px monospace';
    g.fillText('TRIP ' + distance + ' km', 116, 207);
    g.fillText('ODO ' + Math.floor(odo + trip / 1000), 116, 235);
    this.info.needsUpdate = true;
  }
  dispose() { for (const j of this.junk) j.dispose(); }
}

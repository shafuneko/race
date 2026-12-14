// Scoped artwork from the repository's #14 trial. Keep the existing sponsor list,
// sequence and 6 m repeat slots in scene.js. The opposite mesh gets each same
// panel horizontally reflected in place, not the whole sequence in reverse.
export function paintPrintedPanels(g, w, h, P, rand) {
  const pw = w / P.length, R2 = rand(9);
  P.forEach((p, k) => {
    const x0 = k * pw;
    // A roughly 6 × 1.35 m printed panel. The backing border, dull
    // edge roll and bolt heads fit in the same atlas rather than new meshes.
    g.save(); g.translate(x0, 0);
    g.fillStyle = '#4a4d4c'; g.fillRect(0, 0, pw, h);
    g.fillStyle = p.bg; g.fillRect(5, 5, pw - 10, h - 12);
    g.save(); g.beginPath(); g.rect(5, 5, pw - 10, h - 12); g.clip();
    if (p.st === 'bar') { g.fillStyle = p.fg; g.globalAlpha = 0.75; g.fillRect(5, h - 22, pw - 10, 3); g.globalAlpha = 1; }
    if (p.st === 'slash') {
      g.fillStyle = 'rgba(255,255,255,.10)'; g.beginPath(); g.moveTo(pw * 0.72, 0);
      g.lineTo(pw, 0); g.lineTo(pw, h); g.lineTo(pw * 0.62, h); g.fill();
    }
    g.fillStyle = p.fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `italic 850 ${p.t.length > 12 ? 49 : 56}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
    g.save(); g.translate(pw / 2, h * 0.48); g.scale(0.92, 1);
    g.fillText(p.t, 0, 0, pw - 36); g.restore();
    const tone = g.createLinearGradient(0, 5, 0, h - 7);
    tone.addColorStop(0, 'rgba(200,206,197,.055)');
    tone.addColorStop(0.63, 'rgba(147,140,126,0)');
    tone.addColorStop(1, 'rgba(98,83,60,.22)');
    g.fillStyle = tone; g.fillRect(5, 5, pw - 10, h - 12);
    // A finely mottled print and sparse rain streaks, strongest at the base.
    for (let j = 0; j < 212; j++) {
      const x = 5 + R2() * (pw - 10), y = 5 + R2() * (h - 12);
      const alpha = 0.025 + 0.08 * Math.pow(y / h, 3);
      g.fillStyle = R2() < 0.65 ? `rgba(34,30,24,${alpha})` : `rgba(236,230,212,${alpha * 0.65})`;
      g.fillRect(x, y, 1 + R2() * 2.7, 1 + R2() * 2.7);
    }
    for (let j = 0; j < 20; j++) {
      g.fillStyle = `rgba(49,43,34,${R2() * 0.09})`;
      g.fillRect(5 + R2() * (pw - 10), h * (0.66 + R2() * 0.2), 1 + R2() * 3, h);
    }
    g.restore();
    g.fillStyle = 'rgba(230,230,214,.23)'; g.fillRect(3, 4, pw - 6, 2);
    g.fillStyle = 'rgba(15,17,16,.55)'; g.fillRect(pw - 2, 0, 2, h); g.fillRect(0, h - 3, pw, 3);
    for (const x of [11, pw - 11]) for (const y of [11, h - 13]) {
      g.fillStyle = '#242525'; g.beginPath(); g.arc(x, y + 0.7, 3.0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#a6a59b'; g.beginPath(); g.arc(x, y, 2.0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#5f5f59'; g.fillRect(x - 1.1, y - 0.35, 2.2, 0.7);
    }
    g.restore();
  });
}

export function mirrorPanelsInPlace(g, source, w, h, count) {
  const panel = w / count;
  for (let i = 0; i < count; i++) {
    const x = i * panel;
    g.save();
    g.translate(x + panel, 0);
    g.scale(-1, 1);
    g.drawImage(source, x, 0, panel, h, 0, 0, panel, h);
    g.restore();
  }
}

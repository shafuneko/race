// Run after tools/build-launch.mjs. Optional argument points to playwright-core/index.mjs.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.argv[2] ? pathToFileURL(path.resolve(process.argv[2])).href : 'playwright-core');
const browser = await chromium.launch({ channel: 'chrome', args: [
  '--enable-gpu', '--force-high-performance-gpu', '--use-angle=d3d11'
] });
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(-500)); });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    // Keep the benchmark offline and use the game's fallback UI fonts.
    if (url.origin === 'https://fonts.googleapis.com')
      return route.fulfill({ contentType: 'text/css', body: '' });
    const file = url.pathname.slice(1) || 'index.html';
    if (url.origin !== 'http://localhost' || !/^[\w./-]+$/.test(file) || file.includes('..')) return route.abort();
    const asset = /^(tex|sky)\//.test(file) || (file.endsWith('.json') && !/^(layouts|launch)\//.test(file));
    return route.fulfill({ path: path.join(asset ? 'assets' : 'dist', file) });
  });
  await page.goto('http://localhost/?q=high&resolution=fixed');
  for (const action of ['course:wangan', 'mode:drive', 'step:1', 'car:KAZE_GT', 'take:KAZE_GT', 'start'])
    await page.locator('[data-launch="' + action + '"]').first().click();
  await page.waitForFunction(() => window.__game?.world.freeDrive, null, { timeout: 120000 });
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => window.__game.car.speed > 1, null, { timeout: 60000 });
  const result = await page.evaluate(async () => {
    const { renderer, world, car } = window.__game;
    const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    const frame = () => new Promise(requestAnimationFrame);
    const warm = await frame();
    while ((await frame()) - warm < 1500) {}
    const start = await frame(), startS = world.s, times = [];
    let prev = start;
    while (prev - start < 10000) {
      const t = await frame();
      if (gl.drawingBufferWidth !== 1920 || gl.drawingBufferHeight !== 1080) throw Error('解像度が変化しました');
      times.push(t - prev);
      prev = t;
    }
    times.sort((a,b) => a-b);
    return { gpu: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL), course: world.track.layout.id,
      startS, endS: world.s, endKmh: car.speed * 3.6, frames: times.length,
      fps: times.length * 1000 / (prev - start), p95ms: times[Math.floor(times.length * .95)] };
  });
  console.log(result);
  if (errors.length) throw Error(errors.join('\n'));
} finally {
  await browser.close();
}

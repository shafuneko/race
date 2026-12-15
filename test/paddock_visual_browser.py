"""Compare original and batched world in the normal local launcher."""
import base64
from pathlib import Path
from io import BytesIO
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

FREEZE = """(() => {
  const raf = window.requestAnimationFrame.bind(window);
  // The launcher runs normally. The first game frame is already drawn by
  // mountGame; hold subsequent animation to compare deterministic scenery.
  window.requestAnimationFrame = fn => raf(t => { if (!window.__game?.renderer) fn(t); });
})()"""

RENDER = """(measure) => {
  const {scene, camera, renderer} = window.__game;
  const roofs = [], canvases = new Set();
  scene.traverse(o => {
    if (o.geometry?.parameters?.width === 58 && o.geometry?.parameters?.depth === 16)
      roofs.push(o);
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m?.uniforms?.uTime) m.uniforms.uTime.value = 0;
      for (const v of Object.values(m || {})) if (v?.image instanceof HTMLCanvasElement) canvases.add(v.image);
    }
  });
  if (!roofs.length) throw Error('no grandstand geometry in this course');
  const stand = roofs[0].parent;
  scene.updateMatrixWorld(true);
  const profiles = roofs.map(o => {
    const p = o.parent, mesh = p.children.filter(x => x.isMesh);
    const allOpaque = mesh.every(x => !Array.from([x.material]).flat().some(m => m.transparent));
    return {
      casts: mesh.filter(x => x.castShadow).length, allOpaque,
      cull: mesh.every(x => x.frustumCulled),
      pos: p.position.toArray(), yaw: p.rotation.y,
    };
  });
  const at = (x,y,z) => stand.localToWorld(camera.position.clone().set(x,y,z));
  camera.position.copy(at(0, 23, 43));
  camera.lookAt(at(0, 5, -7));
  camera.updateMatrixWorld(true);
  renderer.info.reset();
  renderer.render(scene, camera);
  const capture = () => renderer.domElement.toDataURL('image/png').split(',')[1];
  const display = capture(), stats = {...renderer.info.render};
  const restore = [renderer.outputColorSpace, renderer.toneMapping];
  renderer.outputColorSpace = 'srgb-linear'; renderer.toneMapping = 0;
  renderer.render(scene, camera);
  const linear = capture();
  [renderer.outputColorSpace, renderer.toneMapping] = restore;
  const timings = [];
  if (measure) {
    const gl = renderer.getContext();
    for (let i = 0; i < 14; i++) {
      // Measure submitted and completed frames, not command queue depth.
      gl.finish(); const t = performance.now();
      renderer.render(scene, camera); gl.finish();
      if (i >= 4) timings.push(performance.now() - t);
    }
  }
  camera.position.copy(at(30, 8, 18)); camera.lookAt(at(43, 4, -5));
  camera.updateMatrixWorld(true); renderer.render(scene, camera);
  const edge = capture();
  return {
    ...stats, profiles, display, linear, edge, timings,
    geometries: renderer.info.memory.geometries,
    stands: roofs.length,
    canvas: [...canvases].map(c => {
      let h = 2166136261;
      for (const x of c.getContext('2d').getImageData(0, 0, c.width, c.height).data) h = Math.imul(h ^ x, 16777619);
      return [c.width, c.height, h >>> 0].join(':');
    }).sort()
  };
}"""

def launch(browser, prefix, course, quality):
    ctx = browser.new_context(viewport={'width': 960, 'height': 600})
    page = ctx.new_page()
    page.add_init_script(FREEZE)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error'
            and ('WebGL' in msg.text or 'Shader' in msg.text) else None)
    try:
        page.goto(f'http://127.0.0.1:8765/{prefix}?physics=mf&q={quality}&car=none',
                  wait_until='domcontentloaded')
        for action in ('mode:timeattack','step:1',f'course:{course}','step:2','car:NIS_S15','start'):
            if action.startswith('step:') and page.locator(f"button[data-launch='{action}'][aria-current='step']").count():
                continue
            page.locator(f"button[data-launch='{action}']:visible:enabled").first.click(timeout=30000)
        page.wait_for_function('window.__game?.car && window.__game?.ui', polling=25, timeout=120000)
        sample = page.evaluate(RENDER, True)
        assert not errors, errors
        return sample
    finally:
        ctx.close()

with sync_playwright() as client:
    out = Path('paddock-proof'); out.mkdir(exist_ok=True)
    browser = client.chromium.launch(executable_path='/usr/bin/google-chrome',
        chromium_sandbox=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    def quantile(samples, fraction):
        return sorted(samples)[int((len(samples) - 1) * fraction + .5)]

    for course, quality in [('sugo','low'), ('suzuka','mid'), ('sugo','high'), ('suzuka','high')]:
        before, after = (launch(browser, prefix, course, quality) for prefix in ('baseline/', ''))
        assert before['stands'] == after['stands']
        assert before.pop('canvas') == after.pop('canvas'), 'visible generated texture samples differ'
        profile_before, profile_after = before.pop('profiles'), after.pop('profiles')
        assert profile_before == profile_after, (profile_before, profile_after)
        assert all(p['allOpaque'] and p['cull'] and p['casts'] == 2 for p in profile_after)
        assert after['calls'] < before['calls'], (before, after)
        assert after['triangles'] == before['triangles'], (before, after)
        for mode in ('display','linear','edge'):
            ia, ib = (Image.open(BytesIO(base64.b64decode(sample.pop(mode)))).convert('RGB')
                      for sample in (before, after))
            diff = ImageChops.difference(ia, ib)
            key = f'{course}-{quality}-{mode}'
            ia.save(out / f'{key}-before.png')
            ib.save(out / f'{key}-after.png')
            diff.save(out / f'{key}-diff.png')
            hist = diff.histogram()
            channels = ia.width * ia.height * 3
            mae = sum((i % 256) * n for i,n in enumerate(hist)) / channels
            big = sum(n for i,n in enumerate(hist) if i % 256 > 16) / channels
            print(key, 'MAE', mae, 'channels >16', big, flush=True)
            assert ia.size == ib.size and mae < .35 and big < .004, (key, mae, big)
        tb, ta = (x.pop('timings') for x in (before, after))
        print(course, quality, before, after, 'steady renderer milliseconds p50 p95',
              [quantile(tb,q) for q in (.5,.95)], [quantile(ta,q) for q in (.5,.95)], flush=True)
    browser.close()

"""Compare original and batched world in the normal local launcher."""
import base64
from pathlib import Path
from io import BytesIO
from PIL import Image, ImageChops, ImageFilter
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
  renderer.render(scene, camera);
  const displayRepeat = capture();
  const restore = [renderer.outputColorSpace, renderer.toneMapping];
  renderer.outputColorSpace = 'srgb-linear'; renderer.toneMapping = 0;
  renderer.render(scene, camera);
  const linear = capture();
  renderer.render(scene, camera);
  const linearRepeat = capture();
  [renderer.outputColorSpace, renderer.toneMapping] = restore;
  camera.position.copy(at(30, 8, 18)); camera.lookAt(at(43, 4, -5));
  camera.updateMatrixWorld(true); renderer.render(scene, camera);
  const edge = capture();
  renderer.render(scene, camera);
  const edgeRepeat = capture();
  const shadow = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = false;
  renderer.render(scene, camera);
  const noShadowEdge = capture();
  renderer.render(scene, camera);
  const noShadowEdgeRepeat = capture();
  renderer.shadowMap.enabled = shadow;
  camera.position.copy(at(0, 23, 43));
  camera.lookAt(at(0, 5, -7)); camera.updateMatrixWorld(true);
  return {
    ...stats, profiles, display, linear, edge, noShadowEdge,
    repeat: {display: displayRepeat, linear: linearRepeat, edge: edgeRepeat, noShadowEdge: noShadowEdgeRepeat},
    geometries: renderer.info.memory.geometries,
    stands: roofs.length,
    canvas: [...canvases].map(c => {
      let h = 2166136261;
      for (const x of c.getContext('2d').getImageData(0, 0, c.width, c.height).data) h = Math.imul(h ^ x, 16777619);
      return [c.width, c.height, h >>> 0].join(':');
    }).sort()
  };
}"""

SYNC_TIMING = """() => {
  const {scene, camera, renderer} = window.__game;
  const gl = renderer.getContext(), pixel = new Uint8Array(4), times = [];
  // Reading the current framebuffer forces completion, unlike CPU submission time.
  for (let i=0;i<12;i++) {
    const t = performance.now();
    renderer.render(scene, camera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    gl.finish();
    if (i>=2) times.push(performance.now()-t);
  }
  const error = gl.getError();
  if(error !== gl.NO_ERROR) throw Error('WebGL timing readback failed: '+error);
  return times;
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
        return sample, ctx, page, errors
    except BaseException:
        ctx.close()
        raise

with sync_playwright() as client:
    out = Path('paddock-proof'); out.mkdir(exist_ok=True)
    browser = client.chromium.launch(executable_path='/usr/bin/google-chrome',
        chromium_sandbox=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    def quantile(samples, fraction):
        return sorted(samples)[int((len(samples) - 1) * fraction + .5)]

    def img(data):
        return Image.open(BytesIO(base64.b64decode(data))).convert('RGB')

    def diagnose(a, b):
        diff = ImageChops.difference(a, b)
        hist = diff.histogram()
        ma = max(i%256 for i,count in enumerate(hist) if count)
        px = list(diff.getdata())
        hits = [(j%a.width,j//a.width) for j,rgb in enumerate(px) if max(rgb)>0]
        peaks = [(j%a.width,j//a.width) for j,rgb in enumerate(px) if ma and max(rgb) == ma]
        luminance = a.convert('L')
        gradient = ImageChops.difference(luminance.filter(ImageFilter.MaxFilter(3)),
                                         luminance.filter(ImageFilter.MinFilter(3))).load()
        edge_hits = sum(gradient[xy]>=12 for xy in hits)
        boxes = sorted({(x//16,y//16) for x,y in hits})
        return diff, {
            'mean': sum((i%256)*n for i,n in enumerate(hist))/(len(px)*3),
            'max': ma, 'pixels':len(hits), 'peaks':len(peaks), 'peak_locations':peaks[:12],
            'onLocalContrastEdge':edge_hits, 'affected16pxTiles':len(boxes),
            'box':diff.getbbox(), 'over16':sum(max(rgb)>16 for rgb in px),
            'above4':sum(max(rgb)>4 for rgb in px),
        }

    for course, quality in [('sugo','low'), ('suzuka','mid'), ('sugo','high'), ('suzuka','high')]:
        launch_a, launch_b = (launch(browser, prefix, course, quality) for prefix in ('baseline/', ''))
        (before, ca, pa, ea), (after, cb, pb, eb) = launch_a, launch_b
        try:
            assert before['stands'] == after['stands']
            assert before.pop('canvas') == after.pop('canvas'), 'visible generated texture samples differ'
            profile_before, profile_after = before.pop('profiles'), after.pop('profiles')
            assert profile_before == profile_after, (profile_before, profile_after)
            assert all(p['allOpaque'] and p['cull'] and p['casts'] == 2 for p in profile_after)
            for stat in ('calls','triangles'):
                print(course,quality,stat,before[stat],after[stat],flush=True)
            assert after['calls'] < before['calls']
            assert after['triangles'] == before['triangles']
            repeated = before.pop('repeat'), after.pop('repeat')
            for mode in ('display','linear','edge','noShadowEdge'):
                ia, ib = (img(sample.pop(mode)) for sample in (before, after))
                assert ia.size == ib.size
                diff, diag = diagnose(ia, ib)
                repeat = [diagnose(a,img(r[mode]))[1] for a,r in zip((ia,ib),repeated)]
                key = f'{course}-{quality}-{mode}'
                ia.save(out / f'{key}-before.png')
                ib.save(out / f'{key}-after.png')
                diff.save(out / f'{key}-diff.png')
                print(key, diag, 'repeat(baseline,candidate)', repeat, flush=True)
                assert diag['mean'] < .002 and diag['over16'] == 0, (key, diag)
            times=[[],[]]
            blocks=[[],[]]
            for i in (0,1,1,0,0,1,1,0):
                t=(pa,pb)[i].evaluate(SYNC_TIMING)
                times[i].extend(t)
                blocks[i].append(quantile(t,.5))
            print(course,quality,'alternating synchronized ms p50 p95',
                  [[quantile(t,q) for q in (.5,.95)] for t in times],
                  'block medians', blocks,flush=True)
            assert not ea and not eb, (ea,eb)
        finally:
            ca.close(); cb.close()
    browser.close()

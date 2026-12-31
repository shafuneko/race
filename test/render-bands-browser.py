"""Optional local A/B: npm ci; python test/render-bands-browser.py sugo high 24
Needs Playwright for Python plus Chromium (or set CHROME). No deployed hooks.
Compare complete GL frames, including post; readback wall time is NOT device FPS.
"""
import argparse
import functools
import http.server
import json
import math
import os
from pathlib import Path
import shutil
import statistics
import subprocess
import tempfile
import threading

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
arg = argparse.ArgumentParser()
arg.add_argument('course')
arg.add_argument('quality', choices=('low', 'mid', 'high'))
arg.add_argument('frames', type=int)
arg.add_argument('--car', default='TOY_86')
arg.add_argument('--width', type=int, default=640)
arg.add_argument('--height', type=int, default=360)
arg.add_argument('--no-post', action='store_true')
args = arg.parse_args()


def build(tmp, variant):
    work = tmp / variant
    for folder in ('assets', 'tools', 'src'):
        shutil.copytree(ROOT / folder, work / folder)
    for name in ('build.sh', 'index.html', 'package.json'):
        shutil.copy(ROOT / name, work / name)
    if variant == 'reference':
        (work / 'src/game/ribbon-culling.js').write_text('export const cullStaticBands = m => m;')
        # The scenery sewn together, too: every patch is drawn, seen or not.
        quilt = work / 'src/game/town/quilt.js'
        text = quilt.read_text(encoding='utf8')
        token = 'const seen = look(u, true);'
        assert text.count(token) == 1
        quilt.write_text(text.replace(token, 'const seen = 2;'), encoding='utf8')
    # Identical test-only clock shim: drive the real frame callback at 60 Hz.
    main = work / 'src/game/main.js'
    text = main.read_text(encoding='utf8')
    token = 'frameId = requestAnimationFrame(frame);'
    assert text.count(token) == 2 and 'window.__game = {' in text
    text = text.replace(token, 'window.stepFrame = () => frame(last + 1000/60);')
    text = text.replace('window.__game = {', 'last = 1000; window.__game = { probe, localReflection, composer, resetRun,')
    main.write_text(text, encoding='utf8')
    subprocess.run(['sh', 'build.sh'], cwd=work, check=True, stdout=subprocess.DEVNULL)
    shutil.move(work / 'dist', tmp / 'out' / variant)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


MEASURE = """async i => {
  const {world, camera, car, scene, renderer:r, composer, probe, localReflection} = __game;
  const gl=r.getContext(), w=gl.drawingBufferWidth, h=gl.drawingBufferHeight, sync=new Uint8Array(4);
  const read=()=>gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,sync);
  const digest=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',v)),
    n=>n.toString(16).padStart(2,'0')).join('');
  r.info.autoReset=false; r.info.reset(); read();
  // The photo look publishes a finished cube by swapping it with the one shown.
  const shown=()=>localReflection ? localReflection.display : probe?.rt;
  const version=()=>localReflection ? shown().texture.uuid : probe?.rt.texture.pmremVersion;
  const before=version(), t=performance.now();
  if (typeof i==='number') {
    // Replay the same exhaust events. The live AudioWorklet uses wall time,
    // not our simulated frame clock, and can otherwise emit at different frames.
    if (i===-3 || i===8) window.replayPop(0.55);
    stepFrame();
  }
  else {
    const track=world.track, s=track.layout.startS+i.offset;
    const p=track.poseAt(s,i.side), q=track.poseAt(s+i.ahead,0);
    camera.position.set(p.x,p.y+i.height,p.z); camera.lookAt(q.x,q.y+1,q.z);
    if (composer) composer.render(0); else r.render(scene,camera);
  }
  const submit=performance.now()-t;
  read();
  const ms=performance.now()-t, {triangles,calls}=r.info.render;
  const pixels=new Uint8Array(w*h*4);
  gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
  const update=version()!==before;
  let faces=null;
  if (update) {
    const rt=shown(), size=rt.width, n=size*size*4, prev=r.getRenderTarget();
    faces=new Float32Array(6*n);
    for (let f=0;f<6;f++) {
      r.setRenderTarget(rt,f);
      gl.readPixels(0,0,size,size,gl.RGBA,gl.FLOAT,faces,f*n);
    }
    r.setRenderTarget(prev);
  }
  if(gl.getError() || !pixels.some((x,j)=>j%4!==3 && x) || (faces && !faces.some(Boolean))) throw Error('bad readback');
  const state=[world.t,car.speed,car.pos.x,car.pos.y,car.pos.z,camera.position.toArray(),
               camera.quaternion.toArray(),w,h,!!composer,probe?.n,__game.carView.flameT,__game.carView.flameS];
  return {ms,submit,triangles,calls,state,hash:await digest(pixels),cube:faces && await digest(faces)};
}"""


def launch(browser, url, errors):
    page = browser.new_page(viewport=dict(width=args.width, height=args.height), device_scale_factor=1)
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    settings = json.dumps(dict(course=args.course, quality=args.quality, post=not args.no_post))
    page.add_init_script("let seed=9915; Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);"
                         "localStorage.setItem('kirishima_v2:r5-v1',JSON.stringify({settings:" + settings + "}));")
    page.goto(url + '?q=' + args.quality, wait_until='domcontentloaded')
    for action in ['course:'+args.course, 'mode:timeattack', 'step:1', 'car:'+args.car, 'take:'+args.car, 'start']:
        button = 'button[data-launch="' + action + '"]'
        page.locator(button+':visible:enabled').first.click()
    page.wait_for_function('window.__game?.carView?.loaded', timeout=120000)
    assert page.evaluate('[__game.world.track.layout.id, __game.settings.car, !!__game.composer]') == [
        args.course, args.car, args.quality == 'high' and not args.no_post], 'wrong course, car or post mode'
    page.evaluate('''() => {
      document.activeElement?.blur();
      window.replayPop = __game.audio.onPop;
      __game.audio.onPop = null;
      __game.world.quickStart(); __game.resetRun();
    }''')
    return page


def report(rows):
    for key in ('ms', 'submit', 'triangles', 'calls'):
        def summary(side):
            values = sorted(pair[side][key] for pair in rows)
            return [round(v, 2) for v in (statistics.mean(values), statistics.median(values),
                                         values[math.ceil(.95*len(values))-1], max(values))]
        print(key, 'mean/median/p95/max', summary(0), '->', summary(1))


with tempfile.TemporaryDirectory(dir=ROOT) as temp, sync_playwright() as playwright:
    tmp = Path(temp)
    (tmp / 'out').mkdir()
    versions = ('reference', 'candidate')
    for version in versions:
        build(tmp, version)
    handler = functools.partial(Quiet, directory=tmp / 'out')
    with http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = playwright.chromium.launch(executable_path=os.getenv('CHROME'),
            args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'])
        errors, rows = [], []
        pages = [launch(browser, f'http://127.0.0.1:{server.server_port}/{v}/index.html', errors) for v in versions]
        fixed = [dict(offset=12, side=0, ahead=65, height=1.2),
                 dict(offset=750, side=-32, ahead=83, height=75),
                 dict(offset=420, side=4, ahead=-42, height=3)]
        for n, frame in enumerate([*range(-4, args.frames), *fixed]):
            pair = [None, None]
            for side in ((0, 1) if n % 4 in (0, 3) else (1, 0)):
                pair[side] = pages[side].evaluate(MEASURE, frame)
            print(json.dumps([frame, *pair]), flush=True)
            for key in ('hash', 'cube', 'state'):
                assert pair[0][key] == pair[1][key], (key, frame)
            assert not errors, errors
            if isinstance(frame, int) and frame >= 0:
                rows.append(pair)
        assert rows and rows[-1][0]['state'][0] > 0 and rows[-1][0]['state'][1] > 0
        # Only high quality reflects the course around the car; a cube takes 12 frames.
        assert (args.quality == 'high' and args.frames >= 12) == any(row[0]['cube'] for row in rows)
        assert any(a['triangles'] > b['triangles'] for a, b in rows)
        print('All moving frames and three fixed views matched exactly.')
        for label, sample in [('all', rows), ('probe', [p for p in rows if p[0]['cube']]),
                              ('ordinary', [p for p in rows if not p[0]['cube']])]:
            if sample:
                print(label, len(sample))
                report(sample)
        browser.close()
        server.shutdown()

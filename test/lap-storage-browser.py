"""After bash build.sh, run with Playwright Chromium on a disposable localhost origin.

We drive the real timing and save handlers with a prescribed traversal, not a
physics validation. Chromium imposes its actual quota; no app storage is used.
"""
import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import sync_playwright

KEY = "kirishima_v2:r5-v1"
PB = "TOY_86"
MARKER = "この走行のみ（保存できません）"
PARTIAL_MARKER = "自己ベスト・ゴーストは保存できません"

TRAVERSE = """pace => {
  const { world } = window.__game;
  const tm = world.timing;
  const savedStep = world.step;
  let r = -2;
  tm.reset();
  world.step = () => {
    const s = tm.startS + r;
    const p = world.track.poseAt(s);
    world.car.pos.set(p.x, p.y, p.z);
    tm.update(world.t += pace, s, false, world.events);
    r += 24;
    if (tm.lastLap && !tm.lastLap.invalid) world.step = savedStep;
  };
}"""

SEED = """([key, pb]) => {
  const trace = btoa(String.fromCharCode(...new Uint8Array(8)));
  const ghost = btoa(String.fromCharCode(...new Uint8Array(32)));
  const oldLap = {time: 100, sectors:[32,65,100], trace, ghost, marker:'existing lap'};
  localStorage.setItem(key, JSON.stringify({
    settings: {post:false, volume:0},
    bests: {[pb]:oldLap, 'other:TOY_86': {...oldLap, time:120}},
  }));
}"""

FILL = """headroom => {
  let lo = 0, hi = 16 * 1024 * 1024;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    try {
      localStorage.setItem('qa:filler', 'x'.repeat(mid));
      lo = mid;
    } catch (e) {
      if (e.name !== 'QuotaExceededError') throw e;
      hi = mid;
    }
  }
  if (!lo) throw Error('native storage not writable');
  try { localStorage.setItem('qa:extra', 'x'); }
  catch (e) {
    if (e.name !== 'QuotaExceededError') throw e;
    if (headroom) localStorage.setItem('qa:filler', 'x'.repeat(lo-headroom));
    return lo-headroom;
  }
  throw Error('native quota did not reproduce');
}"""


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory="dist")) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROMIUM_PATH"),
            headless=True,
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        for mode in os.getenv("RR_STORAGE_CASES", "quota,best-only,durable,denied").split(","):
            context = browser.new_context(viewport={"width": 640, "height": 360}, service_workers="block")
            context.route("**/*", lambda r: r.continue_() if r.request.url.startswith(url) else r.abort())
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(url + "?q=low&car=none", wait_until="domcontentloaded")
            page.evaluate(SEED, [KEY, PB])
            if mode == "denied":
                page.evaluate("""() => {
                  Object.defineProperty(window, 'localStorage', {configurable:true,
                    get(){throw new DOMException('Synthetic browser denial', 'SecurityError');}});
                }""")
            for action in ["course:kirishima", "mode:timeattack", "step:1", "car:TOY_86", "take:TOY_86", "start"]:
                page.locator(f'[data-launch="{action}"]:visible:enabled').first.click(timeout=30000)
            page.wait_for_function("window.__game?.world.t > .01 && !document.body.classList.contains('rr-shell')", timeout=170000)
            if mode != "denied":
                assert page.evaluate("window.__game.world.timing.best?.time") == 100
                before = page.evaluate("(k) => localStorage.getItem(k)", KEY)
            if mode in ("quota", "best-only"):
                headroom = 4096 if mode == "best-only" else 0
                print(f"Native quota filled: {page.evaluate(FILL, headroom)} characters", flush=True)
            page.evaluate(TRAVERSE, .5)
            page.wait_for_function("""() => window.__game.world.timing.lastLap &&
                document.querySelector('#lapCard.show')""", timeout=170000)
            result = page.evaluate("""() => ({
              time: window.__game.world.timing.lastLap.time,
              best: window.__game.world.timing.best?.time,
              card: document.querySelector('#lcSub').textContent,
              toast: document.querySelector('#toast').textContent,
            })""")
            print(mode, result, "page errors:", errors, flush=True)
            assert 0 < result["time"] < 100 and result["best"] == result["time"], result
            if mode != "denied":
                after = page.evaluate("(k) => localStorage.getItem(k)", KEY)
                if mode == "quota":
                    assert after == before, "failed writes modified an existing record"
                else:
                    record, original = json.loads(after), json.loads(before)
                    assert record["history"][0]["time"] == result["time"]
                    assert record["bests"]["other:TOY_86"] == original["bests"]["other:TOY_86"]
                    if mode == "best-only":
                        assert record["bests"][PB] == original["bests"][PB]
                    else:
                        assert record["bests"][PB]["time"] == result["time"]
            assert not errors, errors
            assert (MARKER in result["card"]) == (mode in ("quota", "denied")), result
            assert (PARTIAL_MARKER in result["card"]) == (mode == "best-only"), result
            if mode != "durable":
                assert result["toast"] != "自己ベスト更新", result
            else:
                assert result["toast"] == "自己ベスト更新", result
            before_next_frame = page.evaluate("window.__game.world.t")
            page.wait_for_function("(t) => window.__game.world.t > t", arg=before_next_frame, timeout=20000)
            if mode == "best-only":
                page.reload(wait_until="domcontentloaded")
                assert page.evaluate("(k) => localStorage.getItem(k)", KEY) == after
            context.close()
        browser.close()

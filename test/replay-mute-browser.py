"""Build with sh build.sh, then run python test/replay-mute-browser.py (Playwright)."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from math import isclose
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check(page, base):
    errors = []
    # This test exercises audio and input, not GPU throughput. Keep the game loop
    # and Web Audio graph real, but allow slow CPU-only runners to skip GPU draws.
    if os.getenv("RR_SKIP_DRAWS") == "1":
        page.add_init_script("""for (const fn of ['drawElements', 'drawElementsInstanced', 'drawArrays', 'drawArraysInstanced'])
            WebGL2RenderingContext.prototype[fn] = () => {};""")
    page.set_default_timeout(60000)
    page.on("pageerror", lambda ex: errors.append(str(ex)))
    page.route("**/*", lambda route: route.continue_()
               if route.request.url.startswith((base, "blob:", "data:")) else route.abort())
    page.goto(base + "?q=low&car=none", wait_until="domcontentloaded")
    for step in ("course:sugo", "mode:timeattack", "step:1", "car:TOY_86", "take:TOY_86", "start"):
        page.locator(f'#launch [data-launch="{step}"]:visible').first.click()
    page.wait_for_function("window.__game?.world.t > 0 && __game.audio.ctx.state === 'running'", timeout=300000)
    page.evaluate("document.activeElement?.blur()")

    def press(key):
        page.keyboard.press(key)
        page.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))")

    def verify(where, muted):
        actual, gain, volume = page.evaluate("() => {const a=__game.audio;return [a.muted, a.master.gain.value, a.volume]}")
        print(where, actual, gain, volume, flush=True)
        assert volume > 0 and actual == muted and isclose(gain, 0 if muted else volume, abs_tol=1e-6), where

    verify("drive", False)
    press("m")
    verify("drive muted", True)
    # Only the recorded lap is synthetic. Use the real menu, keyboard and audio graph.
    page.evaluate("""() => {
        const game = __game, track = game.world.track, n = 60;
        const g = new Float32Array(n*8), x = new Float32Array(n*4);
        for (let i = 0; i < n; i++) {
            const p = track.poseAt(track.layout.spawnS + i*.6);
            g.set([p.x, p.y+.52, p.z, 0, Math.sin(.5*p.yaw), 0, Math.cos(.5*p.yaw), 0], i*8);
            x.set([3400+i*5, .6, 18, 0], i*4);
        }
        game.setReplay({g, x, time:n/30});
    }""")
    press("Escape")
    page.locator('#scrPause [data-act="rpLast"]').click()
    page.wait_for_selector("body.replay")
    verify("replay inherits mute", True)
    press("m")
    verify("replay unmute", False)
    press("c")
    page.wait_for_function("document.querySelector('#rpTime').textContent.includes('追従')")
    press("m")
    verify("replay remute", True)
    press("Escape")
    page.wait_for_selector("#scrPause:visible")
    verify("mute survives replay exit", True)
    assert not errors, errors


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1] / "dist"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(root))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with pw.chromium.launch(executable_path=os.getenv("CHROME"), headless=True,
                                    args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                                          "--disable-dev-shm-usage"]) as browser:
                check(browser.new_page(viewport={"width": 1050, "height": 640}), f"http://127.0.0.1:{server.server_port}/")
        finally:
            server.shutdown()

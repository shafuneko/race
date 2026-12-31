"""Run after bash build.sh. Uses a fresh local Chromium and touch emulation."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import sync_playwright

BUTTONS = ["hbPause", "hbCam", "hbRetry"]
HIT_TEST = """ids => ids.map(id => {
  const button = document.getElementById(id), r = button.getBoundingClientRect();
  return r.width > 0 && r.height > 0 &&
    document.elementFromPoint(r.x + r.width/2, r.y + r.height/2)?.closest('button') === button;
})"""


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def launch(context, origin, errors):
    context.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin + "?q=low&car=none", wait_until="domcontentloaded")
    page.evaluate("""() => localStorage.setItem('kirishima_v2:r5-v1',
      JSON.stringify({settings:{post:false, volume:0}}))""")
    for action in ["course:kirishima", "mode:timeattack", "step:1", "car:TOY_86", "take:TOY_86", "start"]:
        page.locator(f'[data-launch="{action}"]:visible:enabled').first.click(timeout=30000)
    page.wait_for_function("""() => window.__game?.world.t > .01 &&
      document.body.classList.contains('driving') && !document.body.classList.contains('rr-shell')""",
      timeout=160000)
    return page


def resize(page, width, height):
    page.set_viewport_size({"width": width, "height": height})
    page.wait_for_function("aspect => Math.abs(window.__game.camera.aspect - aspect) < 1e-8",
                           arg=width / height, timeout=25000)
    hits = page.evaluate(HIT_TEST, BUTTONS)
    print(f"{width} x {height}, tap targets: {dict(zip(BUTTONS, hits))}", flush=True)
    return hits


with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory="dist")) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROMIUM_PATH"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        print("Chromium", browser.version, flush=True)
        origin = f"http://127.0.0.1:{server.server_port}/"
        errors = []
        touch = browser.new_context(viewport={"width": 720, "height": 420}, has_touch=True, is_mobile=True)
        page = launch(touch, origin, errors)
        assert page.evaluate("matchMedia('(pointer: coarse)').matches && document.body.classList.contains('touch')")
        assert page.evaluate(HIT_TEST, BUTTONS) == [True]*3
        session_start = page.evaluate("window.__game.world.t")
        # Leave both compact media-query thresholds, without leaving the run.
        assert resize(page, 1024, 768) == [True]*3
        assert page.evaluate("window.__game.world.t") >= session_start
        view = page.evaluate("window.__game.settings.camera")
        page.locator("#hbCam").tap()
        page.wait_for_function("before => window.__game.settings.camera !== before", arg=view, timeout=20000)
        page.locator("#hbPause").tap()
        page.locator("#scrPause").wait_for()
        assert page.evaluate("window.__game.ui.isOpen()")
        page.locator("#scrPause [data-act=resume]").tap()
        page.wait_for_function("!window.__game.ui.isOpen()")
        page.locator("#hbRetry").tap()
        page.wait_for_function("window.__game.car.speed > 10", timeout=20000)
        assert resize(page, 720, 420) == [True]*3
        touch.close()

        desktop = browser.new_context(viewport={"width": 940, "height": 602})
        page = launch(desktop, origin, errors)
        assert not page.evaluate("document.body.classList.contains('touch')")
        assert page.evaluate(HIT_TEST, BUTTONS) == [False]*3
        page.keyboard.press("Escape")
        page.locator("#scrPause").wait_for()
        assert not errors, errors
        browser.close()
        print("PASS: touch resize, actual pause/camera/retry taps, desktop keyboard pause", flush=True)

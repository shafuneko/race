"""Run after sh build.sh: RR_SKIP_DRAWS=1 python test/audio-settings-two-tabs-browser.py."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from math import isclose

from playwright.sync_api import expect, sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check(browser, base):
    ctx = browser.new_context(viewport={"width": 1050, "height": 640})
    errors = []
    ctx.route("**/*", lambda route: route.continue_()
              if route.request.url.startswith((base, "blob:", "data:")) else route.abort())
    if os.getenv("RR_SKIP_DRAWS") == "1":
        ctx.add_init_script("""for (const name of ['drawElements','drawElementsInstanced','drawArrays','drawArraysInstanced'])
            WebGL2RenderingContext.prototype[name] = () => {};""")

    def page():
        pg = ctx.new_page()
        pg.on("pageerror", lambda ex: errors.append(str(ex)))
        pg.set_default_timeout(60000)
        pg.goto(base + "?q=low&car=none", wait_until="domcontentloaded")
        return pg

    def command(pg, name):
        pg.locator(f'#launch [data-launch="{name}"]:visible:not([inert] *)').first.click()

    def launch(pg, car):
        for step in ("course:tsukuba1000", "mode:timeattack", "step:1", f"car:{car}", f"take:{car}", "start"):
            command(pg, step)
        pg.wait_for_function("""window.__game?.world.t > 0 && __game.audio.ctx?.state === 'running'
            && !document.body.classList.contains('rr-shell')""", timeout=300000)
        pg.evaluate("document.activeElement?.blur()")

    def pause(pg):
        pg.evaluate("document.activeElement?.blur()")
        pg.keyboard.press("Escape")
        pg.wait_for_selector("#scrPause:visible")

    def saved(pg):
        return pg.evaluate("""() => { const s=JSON.parse(localStorage.getItem('kirishima_v2:r5-v1')).settings;
            return [s.volume,s.engineSynth,s.camera]; }""")

    a = page()
    launch(a, "TOY_86")
    assert saved(a) == [.8, "auto", 0]
    pause(a)
    b = page()
    command(b, "settings")
    b.locator('#launch [data-setting="volume"]').fill("0.25")
    command(b, "set:engineSynth:lite")
    command(b, "settings")
    launch(b, "NIS_S15")
    assert b.evaluate("__game.settings.engineSynth") == "lite"
    assert isclose(b.evaluate("__game.audio.master.gain.value"), .25)
    assert saved(b) == [.25, "lite", 0]
    pause(b)
    b.locator('#scrPause [data-act="title"]').click()
    b.wait_for_function("!window.__game && document.body.classList.contains('rr-shell')")

    a.bring_to_front()
    a.locator('#scrPause [data-act="resume"]').click()
    a.keyboard.press("c")
    a.wait_for_function("__game.settings.camera === 1")
    after_camera = saved(a)
    print("New values in B: [0.25, 'lite']; persisted after switching camera in A:", after_camera, flush=True)

    # An actual volume edit in A must still save just that edit.
    pause(a)
    a.locator('#scrPause [data-go="settings"]').click()
    a.locator('#setTabs [data-tab="snd"]').click()
    a.locator('#optVol').fill("0.45")
    assert isclose(a.evaluate("__game.audio.master.gain.value"), .45, abs_tol=1e-6)
    after_volume = saved(a)
    print("Persisted after actual volume edit in A:", after_volume, flush=True)
    b.bring_to_front()
    command(b, "settings")
    title_volume=b.locator('#launch [data-setting="volume"]').input_value()
    title_mode=b.locator('#launch [data-launch^="set:engineSynth:"][aria-pressed="true"]').get_attribute("data-launch").split(":")[2]
    print("Title in B after both writes:", title_volume, title_mode, flush=True)
    assert after_camera == [.25, "lite", 1], after_camera
    assert after_volume == [.45, "lite", 1], after_volume
    assert (float(title_volume), title_mode) == (.45, "lite"), (title_volume, title_mode)
    # Selecting A's already-active mode explicitly still changes the
    # shared preference from B's lightweight choice to Auto.
    a.bring_to_front()
    a.locator('#setBody [data-key="engineSynth"] [data-v="auto"]').click()
    assert saved(a) == [.45, "auto", 1]
    assert not errors, errors
    ctx.close()


if __name__ == "__main__":
    root = Path(os.environ.get("RR_DIST", Path(__file__).resolve().parents[1] / "dist"))
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(root))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with pw.chromium.launch(executable_path=os.getenv("CHROME"), headless=True,
                                    args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                                          "--disable-dev-shm-usage"]) as browser:
                check(browser, f"http://127.0.0.1:{server.server_port}/")
        finally:
            server.shutdown()

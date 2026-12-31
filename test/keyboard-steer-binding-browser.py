"""Run after bash build.sh: isolated Chromium, launch and use the actual Settings screen."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import sync_playwright

LEFT = "[data-bk=steerL]"
RIGHT = "[data-bk=steerR]"
SAVE = "kirishima_v2:r5-v1"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def start(page, origin):
    page.goto(origin + "?q=low&car=none", wait_until="domcontentloaded")
    for action in ["course:kirishima", "mode:timeattack", "step:1", "car:TOY_86", "take:TOY_86", "start"]:
        page.locator(f'[data-launch="{action}"]:visible:enabled').first.click(timeout=30000)
    page.wait_for_function("""() => window.__game?.world.t > .01 &&
      !document.body.classList.contains('rr-shell')""", timeout=160000)


def open_bind(page):
    page.keyboard.press("Escape")
    page.locator("#scrPause [data-go=settings]").click()
    page.locator("#setTabs [data-tab=bind]").click()


def resume(page):
    page.locator("#scrSettings [data-back]").click()
    page.locator("#scrPause [data-act=resume]").click()
    assert page.evaluate("!window.__game.ui.isOpen()")


def saved(page):
    return page.evaluate("(key) => JSON.parse(localStorage.getItem(key)).settings.bindings.key", SAVE)


def read_steer(page, down, up):
    down()
    try:
        old = page.evaluate("window.__game.world.t")
        page.wait_for_function("t => window.__game.world.t > t", arg=old, timeout=15000)
        return page.evaluate("window.__game.controls.raw.steer")
    finally:
        up()


def key_value(page, key):
    return read_steer(page, lambda: page.keyboard.down(key), lambda: page.keyboard.up(key))


def layout_key(cdp, kind):
    # Emulate the physical JIS yen/backslash key. No claim about real JIS hardware.
    cdp.send("Input.dispatchKeyEvent",
             {"type": kind, "code": "IntlYen", "key": "¥", "windowsVirtualKeyCode": 220})


with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory="dist")) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROMIUM_PATH"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        origin = f"http://127.0.0.1:{server.server_port}/"
        ctx = browser.new_context(viewport={"width": 940, "height": 575})
        ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        start(page, origin)
        open_bind(page)
        left_default = page.locator(LEFT).inner_text()
        page.locator(LEFT).click()
        page.keyboard.press("d")  # a secondary default binding of the opposite direction
        still_waiting = page.evaluate("Boolean(window.__game.controls.capture)")
        label = page.locator(LEFT).inner_text()
        if not still_waiting:
            actual = saved(page)
            resume(page)
            steer = key_value(page, "d")
            print("Stored:", actual["steerL"], actual["steerR"],
                  "shown:", label, "driving D:", steer, flush=True)
            raise AssertionError("Opposite steering accepted the same key and lost steering")
        assert "反対方向" in label, label
        page.keyboard.press("Escape")
        assert page.locator(LEFT).inner_text() == left_default
        # Returning to the road after rejection keeps both original directions.
        resume(page)
        assert key_value(page, "a") == 1
        assert key_value(page, "d") == -1
        # The reverse collision is likewise rejected, but a new physical key
        # can complete the same capture without changing any other binding.
        open_bind(page)
        page.locator(RIGHT).click()
        page.keyboard.press("a")
        assert "反対方向" in page.locator(RIGHT).inner_text()
        cdp = ctx.new_cdp_session(page)
        layout_key(cdp, "rawKeyDown")
        layout_key(cdp, "keyUp")
        actual = saved(page)
        assert actual["steerL"] == ["ArrowLeft", "KeyA"] and actual["steerR"] == ["IntlYen"], actual
        assert actual["brake"] == ["ArrowDown", "KeyS"]
        resume(page)
        assert read_steer(page, lambda: layout_key(cdp, "rawKeyDown"),
                          lambda: layout_key(cdp, "keyUp")) == -1

        start(page, origin)
        assert read_steer(page, lambda: layout_key(cdp, "rawKeyDown"),
                          lambda: layout_key(cdp, "keyUp")) == -1
        open_bind(page)
        page.locator("#bindReset").click()
        restored = saved(page)
        assert restored["steerL"] == ["ArrowLeft", "KeyA"] and restored["steerR"] == ["ArrowRight", "KeyD"]
        resume(page)
        assert key_value(page, "d") == -1
        assert not errors, errors
        print("PASS: opposite-key conflict, focus return, new layout key, reload and restore defaults", flush=True)
        browser.close()

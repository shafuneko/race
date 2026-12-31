"""Run after sh build.sh: RR_SKIP_DRAWS=1 python test/audio-resume-lifecycle-browser.py."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check(page, base):
    errors = []
    page.on("pageerror", lambda ex: errors.append(str(ex)))
    page.add_init_script("""window.resumeErrors = [];
        addEventListener('unhandledrejection', e => resumeErrors.push(String(e.reason)));""")
    if os.getenv("RR_SKIP_DRAWS") == "1":
        page.add_init_script("""for (const name of ['drawElements','drawElementsInstanced','drawArrays','drawArraysInstanced'])
            WebGL2RenderingContext.prototype[name] = () => {};""")
    page.set_default_timeout(60000)
    page.route("**/*", lambda route: route.continue_()
               if route.request.url.startswith((base, "blob:", "data:")) else route.abort())
    page.goto(base + "?q=low&car=none", wait_until="domcontentloaded")

    def launch(*steps):
        for step in (*steps, "start"):
            page.locator(f'#launch [data-launch="{step}"]:visible').first.click()
        page.wait_for_function("window.__game?.world.t > 0 && __game.audio.ctx?.state === 'running' && !document.body.classList.contains('rr-shell')", timeout=300000)
        page.evaluate("document.activeElement?.blur()")

    def pause():
        page.keyboard.press("Escape")
        page.wait_for_selector("#scrPause:visible")

    launch("course:tsukuba1000", "mode:timeattack", "step:1", "car:TOY_86", "take:TOY_86")
    pause()
    hit = page.evaluate("""async () => {
        const {audio,car} = __game;
        window.oldGameAudioContext = audio.ctx;
        // Emulate the native interruption by suspending the actual context,
        // then run the game's warm-pause tick and title handler in one task
        // so the AudioContext.close() races the native resume.
        await audio.ctx.suspend();
        audio.update(car,true);
        const resumeWasPending = audio._resuming === true;
        document.querySelector('#scrPause [data-act="title"]').click();
        return {resumeWasPending, closed: oldGameAudioContext.state==='closed'};
    }""")
    assert hit == {"resumeWasPending": True, "closed": True}, hit
    page.wait_for_function("!window.__game && document.body.classList.contains('rr-shell')")
    print("old context close", hit, "unhandled rejections", page.evaluate("resumeErrors"), flush=True)
    launch("last")
    assert page.evaluate("__game.audio.ctx !== oldGameAudioContext && oldGameAudioContext.state === 'closed'")
    pause()
    await_restart = page.evaluate("""async () => {
        const {audio,car} = __game, ctx = audio.ctx;
        await ctx.suspend();
        document.querySelector('#scrPause [data-act="restart"]').click();
        return {same:__game.audio.ctx === ctx, menu:__game.ui.isOpen()};
    }""")
    assert await_restart == {"same": True, "menu": False}, await_restart
    page.wait_for_function("__game.audio.ctx.state === 'running'")
    rejections = page.evaluate("resumeErrors")
    print("new context running; pit restart resumed", await_restart, "rejections", rejections, flush=True)
    assert not errors and not rejections, (errors, rejections)


if __name__ == "__main__":
    root = Path(os.environ.get("RR_DIST", Path(__file__).resolve().parents[1] / "dist"))
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(root))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with pw.chromium.launch(executable_path=os.getenv("CHROME"), headless=True,
                                    args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                                          "--disable-dev-shm-usage"]) as browser:
                check(browser.new_page(viewport={"width": 1050, "height": 640}), f"http://127.0.0.1:{server.server_port}/")
        finally:
            server.shutdown()

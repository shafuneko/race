"""Run after sh build.sh: RR_SKIP_DRAWS=1 python test/audio-active-mode-browser.py."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


# Hold the first module registration, then opt into its real release or reject
# it as an unsupported environment would. The actual oscillator and worklet
# graphs, menus, controls and Web Audio context stay native.
GATE = """
const worklet = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'audioWorklet');
const resumeInstall = new Promise(resolve => { window.completeEngineInstall = resolve; });
Object.defineProperty(BaseAudioContext.prototype, 'audioWorklet', {
    ...worklet, get() {
        const native = worklet.get.call(this);
        return {addModule: async (...args) => {
            if (!await resumeInstall) throw new DOMException('Test worklet unavailable', 'NotSupportedError');
            return native.addModule(...args);
        }};
    }
});
"""


def check(browser, base, allow_install):
    errors = []
    page = browser.new_page(viewport={"width": 1050, "height": 640})
    page.on("pageerror", lambda ex: errors.append(str(ex)))
    page.set_default_timeout(60000)
    page.route("**/*", lambda route: route.continue_()
               if route.request.url.startswith((base, "blob:", "data:")) else route.abort())
    page.add_init_script(GATE)
    if os.getenv("RR_SKIP_DRAWS") == "1":
        page.add_init_script("""for (const name of ['drawElements','drawElementsInstanced','drawArrays','drawArraysInstanced'])
            WebGL2RenderingContext.prototype[name] = () => {};""")
    page.goto(base + "?q=low&car=none", wait_until="domcontentloaded")

    def command(name):
        page.locator(f'#launch [data-launch="{name}"]:visible').first.click()

    command("settings")
    page.locator('#launch [data-setting="engineSynth"]').select_option("mech")
    command("settings")
    for step in ("mode:timeattack", "step:1", "course:tsukuba1000", "step:2", "car:TOY_86", "start"):
        command(step)
    page.wait_for_function("""window.__game?.world.t > 0 && __game.audio.ctx?.state === 'running'
        && !__game.audio.sim && __game.audio.eGain.gain.value > 0.05
        && !document.body.classList.contains('rr-shell')""", timeout=300000)
    page.evaluate("document.activeElement?.blur()")
    page.keyboard.press("Escape")
    page.locator('#scrPause [data-go="settings"]').click()
    page.locator('#setTabs [data-tab="snd"]').click()

    line = page.locator('#setBody .opt').filter(has_text="エンジン音の方式").locator("small")
    pending = line.inner_text().split("現在：")[-1]
    print("awaiting install, native simple oscillator path", pending, flush=True)
    selector = page.locator('#setBody [data-key="engineSynth"] [data-v="mech"]')
    selector.focus()
    selector.evaluate("el => window.engineChoiceFocus = el")
    page.evaluate("allow => completeEngineInstall(allow)", allow_install)
    if allow_install:
        page.wait_for_function("__game.audio.sim && __game.audio.mech && __game.audio._simSynth === 'mech'")
        expect(line).to_contain_text("現在：通常")
        assert selector.evaluate("el => el === engineChoiceFocus && el === document.activeElement")
        for code, label in (("lite", "軽量"), ("classic", "従来版")):
            page.locator(f'#setBody [data-key="engineSynth"] [data-v="{code}"]').click()
            page.wait_for_function("mode => __game.audio._simSynth === mode", arg=code)
            expect(line).to_contain_text("現在：" + label)
    else:
        assert page.evaluate("async () => await __game.audio._simModules") is False
        rejected = line.inner_text().split("現在：")[-1]
        print("worklet installation refused, native simple oscillator path", rejected, flush=True)
        assert not page.evaluate("__game.audio.sim")
        assert rejected == "簡易音声", rejected
    assert pending == "簡易音声", pending
    assert not errors, errors
    page.context.close()


if __name__ == "__main__":
    root = Path(os.environ.get("RR_DIST", Path(__file__).resolve().parents[1] / "dist"))
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(root))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with pw.chromium.launch(executable_path=os.getenv("CHROME"), headless=True,
                                    args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                                          "--disable-dev-shm-usage"]) as browser:
                check(browser, f"http://127.0.0.1:{server.server_port}/", os.getenv("RR_DENY_WORKLET") != "1")
                if os.getenv("RR_DENY_WORKLET") is None:
                    check(browser, f"http://127.0.0.1:{server.server_port}/", False)
        finally:
            server.shutdown()

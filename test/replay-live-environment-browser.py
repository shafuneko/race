"""Run on a built game: RR_SKIP_DRAWS=1 python test/replay-live-environment-browser.py."""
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
    if os.getenv("RR_SKIP_DRAWS") == "1":
        # Skip draw calls only; keep the game loop and real Web Audio graph.
        page.add_init_script("""for (const fn of ['drawElements', 'drawElementsInstanced',
            'drawArrays', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[fn] = () => {};""")
    page.set_default_timeout(60000)
    page.route("**/*", lambda route: route.continue_()
               if route.request.url.startswith((base, "blob:", "data:")) else route.abort())
    page.goto(base + "?q=low&car=none", wait_until="domcontentloaded")
    for step in ("course:sugo", "mode:timeattack", "step:1", "car:TOY_86", "take:TOY_86", "start"):
        page.locator(f'#launch [data-launch="{step}"]:visible').first.click()
    page.wait_for_function("window.__game?.world.t > 0 && __game.audio.ctx?.state === 'running' && !document.body.classList.contains('rr-shell')", timeout=300000)
    print("audio running", flush=True)

    page.evaluate("""() => {
        const {audio, world, setReplay} = __game, track = world.track, n = 120;
        const s = track.layout.spawnS, g = new Float32Array(n*8), x = new Float32Array(n*4);
        for (let i=0; i<n; i++) {
            const p = track.poseAt(s+i*1.3);
            g.set([p.x, p.y+.5, p.z, 0, Math.sin(p.yaw/2), 0, Math.cos(p.yaw/2), 0], i*8);
            x.set([4000, .6, 39, 0], i*4);
        }
        setReplay({g, x, time:(n-1)/30});
        const qa = window.replayEnvironmentTest = {s, gains:{}};
        for (const [key, node] of [['reflection', audio.refGain], ['whoosh', audio.whoGain], ['tunnel', audio.tunGain]]) {
            const param=node.gain, schedule=param.setTargetAtTime.bind(param);
            param.setTargetAtTime=(value, at, tau) => {
                if (document.body.classList.contains('replay')) qa.gains[key]=value;
                schedule(value, at, tau);
            };
        }
    }""")

    attempts = []
    for placement in ("near", "far"):
        # Set only the initial car position, not the audio environment. The
        # actual game loop computes its barrier distance in the next frame.
        page.evaluate("""placement => {
            const {world}=__game, track=world.track, {s}=replayEnvironmentTest;
            world.respawn(s, placement==='near' ? track.wallL[track.poseAt(s).i]-2 : 0);
            replayEnvironmentTest.gains={};
            document.activeElement?.blur();
        }""", placement)
        page.wait_for_function("""near => __game.audio.env != null &&
            (near ? __game.audio.env.wall < 2 : __game.audio.env.wall > 6.1)""", arg=placement == "near")
        wall = page.evaluate("__game.audio.env.wall")
        page.keyboard.press("Escape")
        page.locator('#scrPause [data-act="rpLast"]').click()
        page.wait_for_function("""document.body.classList.contains('replay') &&
            Object.keys(replayEnvironmentTest.gains).length === 3""")
        gains = page.evaluate("replayEnvironmentTest.gains")
        print(placement, "live wall metres", wall, "replay gain targets", gains, flush=True)
        attempts.append(gains)
        page.locator("#rpExit").click()
        page.locator('#scrPause [data-act="resume"]').click()
        page.wait_for_function("!__game.ui.isOpen()")
    assert attempts == [dict(reflection=0, whoosh=0, tunnel=0)] * 2, attempts
    assert not errors, errors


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

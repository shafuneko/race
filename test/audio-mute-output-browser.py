"""Exercise the real launcher and final Web Audio output after M, volume edits and relaunch."""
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
    page.on("pageerror", lambda ex: errors.append(str(ex)))
    page.set_default_timeout(60000)
    page.route("**/*", lambda route: route.continue_()
               if route.request.url.startswith((base, "blob:", "data:")) else route.abort())
    page.add_init_script("""window.audioOutputByDestination = new WeakMap();
        const rawConnect=AudioNode.prototype.connect;
        AudioNode.prototype.connect = function(dest, ...args) {
            if(dest instanceof AudioDestinationNode && !audioOutputByDestination.has(dest))
                audioOutputByDestination.set(dest,this);
            return rawConnect.call(this,dest,...args);
        };""")
    if os.getenv("RR_SKIP_DRAWS") == "1":
        page.add_init_script("""for (const name of ['drawElements','drawElementsInstanced','drawArrays','drawArraysInstanced'])
            WebGL2RenderingContext.prototype[name] = () => {};""")
    page.goto(base + "?q=low&car=none", wait_until="domcontentloaded")

    def command(name):
        page.locator(f'#launch [data-launch="{name}"]:visible:not([inert] *)').first.click()

    def launch(car):
        for step in ("course:tsukuba1000", "mode:timeattack", "step:1", f"car:{car}", f"take:{car}", "start"):
            command(step)
        page.wait_for_function("""window.__game?.world.t > 0 && __game.audio.ctx?.state === 'running'
            && !document.body.classList.contains('rr-shell')""", timeout=300000)
        page.evaluate("document.activeElement?.blur()")

    def verify(where, volume, effective, persisted=True):
        oscope = page.evaluate("""() => {
            const {audio,settings}=__game;
            return [settings.volume, audio.master.gain.value,
                JSON.parse(localStorage.getItem('kirishima_v2:r5-v1')).settings.volume, audio.muted];
        }""")
        print(where, oscope, flush=True)
        assert isclose(oscope[0], volume) and isclose(oscope[1], effective, abs_tol=1e-6), oscope
        if persisted:
            assert isclose(oscope[2], volume), oscope

    def pause():
        page.evaluate("document.activeElement?.blur()")
        page.keyboard.press("Escape")
        page.wait_for_selector("#scrPause:visible")

    def sound_settings():
        page.locator('#scrPause [data-go="settings"]').click()
        page.locator('#setTabs [data-tab="snd"]').click()

    def slider(vol):
        page.locator("#optVol").fill(str(vol))

    command("settings")
    page.locator('#launch [data-setting="volume"]').fill("0.65")
    command("settings")
    launch("TOY_86")
    verify("first launch", .65, .65)
    page.keyboard.press("c")
    page.wait_for_function("__game.settings.camera === 1")
    verify("after camera switch", .65, .65)
    page.evaluate("""async () => {
        const audio=__game.audio, ctx=audio.ctx, out=audioOutputByDestination.get(ctx.destination);
        if(!out) throw new Error('Could not find final output node');
        const t=window.muteQA={samples:[],mark:null};
        const m=audio.toggleMute.bind(audio);
        audio.toggleMute=() => { t.mark=ctx.currentTime; m(); };
        const url=URL.createObjectURL(new Blob([`registerProcessor('sample-final-output',class extends AudioWorkletProcessor{
            process(inputs){
                let sum=0,n=0;
                for(const ch of inputs[0] || []) for(const x of ch){ sum+=x*x; n++; }
                this.port.postMessage([currentTime,Math.sqrt(sum/Math.max(1,n))]);
                return true;
            }
        });`],{type:'application/javascript'}));
        try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
        const node=new AudioWorkletNode(ctx,'sample-final-output');
        node.port.onmessage=({data}) => {
            t.samples.push(data); if(t.samples.length>2000)t.samples.shift();
        };
        // The probe never sends a signal back into the game's audible output.
        out.connect(node).connect(ctx.destination);
    }""")
    page.keyboard.down("ArrowUp")
    page.wait_for_function("__game.car.speed > 8 && muteQA.samples.length > 140 && muteQA.samples.slice(-80).some(s => s[1] > 0.001)")
    page.keyboard.press("m")
    page.keyboard.up("ArrowUp")
    page.wait_for_function("muteQA.mark!==null && muteQA.samples.at(-1)?.[0]>muteQA.mark+.19")
    samples = page.evaluate("""() => {
        const {samples,mark}=muteQA;
        const max=(a,b)=>Math.max(...samples.filter(([t])=>t >= mark+a && t <= mark+b).map(([,r])=>r));
        return {before:max(-.12,-.015), after:max(.015,.18)};
    }""")
    print("actual final output RMS before and 15–180ms after M:", samples, flush=True)
    verify("mute does not save volume 0", .65, 0)
    pause()
    sound_settings()
    slider(.35)
    verify("edit while muted", .35, 0)
    page.keyboard.press("Escape")
    page.locator('#scrPause [data-act="resume"]').click()
    page.keyboard.press("m")
    page.wait_for_function("!__game.audio.muted")
    verify("unmute restores edited volume", .35, .35)
    pause()
    sound_settings()
    slider(0)
    verify("persist zero", 0, 0)
    page.keyboard.press("Escape")
    page.locator('#scrPause [data-act="title"]').click()
    command("settings")
    assert float(page.locator('#launch [data-setting="volume"]').input_value()) == 0
    command("settings")
    launch("NIS_S15")
    verify("new car starts with saved zero", 0, 0)
    assert samples["before"] > .001 and samples["after"] <= 1e-7, samples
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

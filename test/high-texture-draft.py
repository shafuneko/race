#!/usr/bin/env python3
"""Test settings visibility and persistence in sandboxed Chrome on a private loopback."""
import argparse
import hashlib
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import TimeoutError as PlaywrightTimeout, expect, sync_playwright

BASE = "http://127.0.0.1:8765/"
ORIGIN = ("http", "127.0.0.1", 8765)
FONT = "https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@300;400;500;600;700&family=Zen+Kaku+Gothic+New:wght@500;700&display=swap"
MF, R5 = "kirishima_v2", "kirishima_v2:r5-v1"
URL = BASE + "?physics=mf&q=mid#settings-proof"
AFTER = BASE + "?physics=mf#settings-proof"


# esbuild emits these static imports as leading compact ESM statements:
# import{...}from"./chunks/..."; or import"./chunks/...";
# Dynamic import(...) is never matched and cannot enter this allowlist.
STATIC_IMPORT = re.compile(r'''\s*import\s*(?:[^;"'()]+?\s*from\s*)?["'](\.[./][^"']+\.js)["']\s*;''')


def static_launch_scripts():
    dist = Path("dist").resolve()
    scripts = {}
    todo = [dist / "launch.js"]
    while todo:
        script = todo.pop().resolve()
        key = "/" + script.relative_to(dist).as_posix()
        if key in scripts:
            continue
        assert not re.match(r"^(main|carview)-", script.name), key
        source = script.read_text(encoding="utf-8")
        scripts[key] = script.stat().st_size
        cursor = 0
        while match := STATIC_IMPORT.match(source, cursor):
            todo.append(script.parent / match.group(1))
            cursor = match.end()
    return scripts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("loopback", choices=[BASE])
    parser.add_argument("target", choices=("baseline", "candidate"))
    target = parser.parse_args().target
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", chromium_sandbox=True)
        try:
            ctx = browser.new_context(service_workers="block", viewport={"width": 1280, "height": 820})
            forbidden, errors, requests = [], [], []

            def guard(route):
                req = route.request
                u = urlsplit(req.url)
                if req.url == FONT and req.resource_type == "stylesheet":
                    route.fulfill(status=200, content_type="text/css", body="")
                elif (u.scheme, u.hostname, u.port) == ORIGIN or u.scheme in ("data", "blob"):
                    route.continue_()
                else:
                    forbidden.append(str(u.hostname))
                    route.abort()

            ctx.route("**/*", guard)
            page = ctx.new_page()
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.on("console", lambda msg: errors.append(msg.text) if msg.type in ("error","warning") else None)
            page.on("request", lambda req: requests.append(urlsplit(req.url).path) if req.url.startswith(BASE) else None)
            page.add_init_script("""{
              window.__glCalls = 0;
              const original = HTMLCanvasElement.prototype.getContext;
              HTMLCanvasElement.prototype.getContext = function(kind, ...args) {
                if (typeof kind === 'string' && kind.startsWith('webgl')) window.__glCalls++;
                return original.call(this, kind, ...args);
              };
            }""")

            def saved():
                return page.evaluate("(keys) => keys.map(k => localStorage.getItem(k))", [MF, R5])

            def launch(action):
                return page.locator(f'#launch [data-launch="{action}"]:visible').first

            def setting(key):
                return page.locator(f'#launch [data-setting="{key}"]:visible')

            def expect_segment(key, value, root="#setBody"):
                active = page.locator(f'{root} [data-key="{key}"] [aria-pressed="true"]')
                expect(active).to_have_count(1)
                expect(active).to_have_attribute("data-v", value)
                expect(active).to_have_class("on")

            repro = []
            for level, post in [("mid", True), ("high", False), ("high", True)]:
                page.goto(BASE + "?physics=mf", wait_until="domcontentloaded")
                launch("settings").wait_for()
                page.evaluate("([k,s])=>localStorage.setItem(k,JSON.stringify({settings:s}))",
                              [MF, {"post":post,"quality":level,"camera":0}])
                errors.clear()
                requests.clear()
                page.goto(BASE + "?physics=mf&q=" + level, wait_until="domcontentloaded")
                for action in ("mode:timeattack", "course:sugo", "step:2", "car:TOY_86", "start"):
                    launch(action).click()
                page.wait_for_function("window.__game && !document.body.classList.contains('rr-shell')", timeout=90000)
                page.wait_for_function("window.__game.renderer.info.render.frame > 8", timeout=45000)
                diag=page.evaluate("""() => {
                  const {renderer:r,scene,world,car,camera}=window.__game, gl=r.getContext();
                  const maps={}, seen=new Set(), errors=[];
                  scene.traverse(o=>{for(const m of (Array.isArray(o.material)?o.material:[o.material])){
                    if(!m||seen.has(m)) continue; seen.add(m);
                    for(const k of ['map','normalMap','roughnessMap','aoMap','alphaMap','envMap']){
                      const t=m[k]; if(!t)continue; const a=maps[k]??={refs:0,noImage:0};
                      a.refs++; if(!t.source?.data)a.noImage++;
                    }
                  }});
                  for(let i=0;i<12;i++){const e=gl.getError();if(!e)break;errors.push(e);}
                  const d=gl.getExtension('WEBGL_debug_renderer_info');
                  return {maps,errors,lost:gl.isContextLost(),textures:r.info.memory.textures,
                    frame:r.info.render.frame,viewport:[gl.drawingBufferWidth,gl.drawingBufferHeight],
                    quality:window.__game.settings.quality, post:window.__game.settings.post, shadows:r.shadowMap.enabled, shadowType:r.shadowMap.type,
                    maxSamples:gl.getParameter(gl.MAX_SAMPLES),colorFloat:!!gl.getExtension('EXT_color_buffer_float'),
                    gpu:d?gl.getParameter(d.UNMASKED_RENDERER_WEBGL):null,
                    course:world.track.layout.id,car:car.spec.carId,camera:camera.position.toArray()};
                }""")
                row={"level":level,"post":post,"diagnostics":diag,"requests":sorted(set(requests)),
                    "browser_messages":list(errors)}
                print(json.dumps(row),flush=True)
                assert diag["course"]=="sugo" and diag["car"]=="TOY_86" and not diag["lost"]
                assert diag["quality"] == level and diag["post"] == post and diag["shadows"], row
                assert "/layouts/sugo.json" in requests and "/gt86.json" in requests, row
                assert diag["maps"].get("map", {}).get("refs", 0) > 0, row
                mismatch = (1282 in diag["errors"] or any("sampler type" in e.lower() or
                    "sampler format" in e.lower() or "GL_INVALID_OPERATION" in e for e in errors))
                repro.append((level, post, mismatch))
                if target == "candidate":
                    assert not diag["errors"] and not mismatch, row
                    assert not any("PCFSoftShadowMap" in e for e in errors), row
                shot=Path("/tmp") / f"rr-high-{level}-post{int(post)}.png"
                try:
                    canvas=page.locator("#app > canvas")
                    page.screenshot(path=str(shot), timeout=6000, animations="disabled")
                    assert shot.stat().st_size > 1000
                    print(json.dumps({"level":level,"post":post,"visual":"viewport screenshot captured",
                        "canvas_bounds":canvas.bounding_box(timeout=1000),"screenshot":str(shot),
                        "sha256":hashlib.sha256(shot.read_bytes()).hexdigest()}),flush=True)
                except PlaywrightTimeout as err:
                    print(json.dumps({"level":level,"post":post,"visual":"NOT VERIFIED: screenshot timeout",
                        "reason":str(err).splitlines()[0]}),flush=True)
            if target == "baseline":
                assert repro == [("mid",True,False),("high",False,True),("high",True,True)], repro
            assert not forbidden, forbidden
        finally:
            browser.close()

if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Disposable-profile native smoke for the already built exact R5v1 private alpha."""
import argparse
import base64
import json
import math
import struct
from urllib.parse import urlsplit, urlunsplit

from playwright.sync_api import sync_playwright

MF = ["kirishima_v2", "rr:last-session"]
R5 = ["kirishima_v2:r5-v1", "rr:last-session:r5-v1"]
EXPERIMENT = ["kirishima_v2:r5-test", "rr:last-session:r5-test"]
OLD = MF + EXPERIMENT
KEYS = OLD + R5
MARKER = "58.321"
# Exact index.html font CSS only: locally supply an empty stylesheet in this offline test.
# Typography is out of scope. Host networking must independently enforce loopback-only egress
# (Playwright request routing does not control speculative preconnect sockets).
FONT_STYLESHEET = "https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@300;400;500;600;700&family=Zen+Kaku+Gothic+New:wght@500;700&display=swap"

SNAP = """() => {
  const {world,car,raceMode,renderer,controls,ui} = window.__game;
  const active=document.activeElement;
  const gl=renderer.getContext(), draw=renderer.info.render;
  return {t:world.t, p:[car.pos.x,car.pos.y,car.pos.z], speed:car.speed,
    fwd:[car.fwd.x,car.fwd.y,car.fwd.z], mode:car.previewTire ?? null,
    race:raceMode!==null, gear:car.gear,
    tapePose:[car.pos.x,car.pos.y,car.pos.z,car.q.x,car.q.y,car.q.z,car.q.w,car.wheels[0].steer],
    tapeControl:[car.rpm,car.throttleEff,car.speed,car.input.brake],
    input:{arrowUp:controls.keys.has('ArrowUp'), raw:controls.raw.throttle,
      filtered:controls.f.throttle, applied:car.input.throttle, throttleEff:car.throttleEff},
    focus:{tag:active?.tagName,id:active?.id,type:active?.type,hasFocus:document.hasFocus(),
      menuOpen:ui.isOpen(),menu:ui.current(),controlMenuOpen:controls.menuOpen,
      visibility:document.visibilityState,bodyClass:document.body.className},
    webgl:{frame:draw.frame,calls:draw.calls,lost:gl.isContextLost(),
      width:gl.drawingBufferWidth,height:gl.drawingBufferHeight},
    assists:[car.auto,car.abs,car.tc,car.tcSport,car.tcDrift],
    wheels:car.wheels.map(w=>({finite:[w.Fz,w.fx,w.fy,w.omega].every(Number.isFinite),
      fz:w.Fz, own:Object.hasOwn(w,'_previewBrush'), n:w._previewBrush?.brush.x.length ?? null}))};
}"""
def synthetic_tape(before, after):
    """Fixture only: interpolate two native endpoints, not a captured lap."""
    p0, p1 = [x["tapePose"] for x in (before, after)]
    c0, c1 = [x["tapeControl"] for x in (before, after)]
    assert len(p0) == len(p1) == 8 and len(c0) == len(c1) == 4
    assert all(math.isfinite(x) for x in p0+p1+c0+c1)
    assert after["t"] > before["t"] and p0[:3] != p1[:3]
    def unit(q):
        norm = math.hypot(*q)
        assert math.isfinite(norm) and norm > 0
        return [v/norm for v in q]
    def lerp(a, b, u):
        return [(1-u)*x+u*y for x,y in zip(a,b)]
    q0, q1 = unit(p0[3:7]), unit(p1[3:7])
    if sum(x*y for x,y in zip(q0,q1)) < 0:
        q1 = [-x for x in q1]
    g, controls = [], []
    for sample in range(24):
        u = sample/23
        g.extend(lerp(p0[:3],p1[:3],u)+unit(lerp(q0,q1,u))+lerp(p0[7:],p1[7:],u))
        controls.extend(lerp(c0,c1,u))
    return {"g":g,"x":controls}

def encode(values):
    return base64.b64encode(struct.pack("<"+"f"*len(values), *values)).decode("ascii")

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("loopback", help="The one allowed same-unit private test origin")
    base = "http://127.0.0.1:8765/"
    if ap.parse_args().loopback != base:
        ap.error("Required private fixture URL: " + base)
    mfurl = urlunsplit(urlsplit(base)._replace(query="physics=mf&q=low"))
    r5url = urlunsplit(urlsplit(base)._replace(query="q=low"))
    origin = ("http", "127.0.0.1", 8765)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', chromium_sandbox=True)
        try:
            ctx = browser.new_context(service_workers="block")
            forbidden, errors = [], []
            def guard(route):
                q = urlsplit(route.request.url)
                actual = (q.scheme, q.hostname, q.port or (443 if q.scheme == "https" else 80))
                if route.request.url == FONT_STYLESHEET and route.request.resource_type == "stylesheet":
                    route.fulfill(status=200, content_type="text/css", body="")
                elif actual == origin or q.scheme in ("data", "blob"):
                    route.continue_()
                else:
                    forbidden.append(q.scheme + "://" + str(q.hostname))
                    route.abort()
            ctx.route("**/*", guard)
            page = ctx.new_page()
            def watch(page):
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            watch(page)

            def saved():
                return page.evaluate("(keys)=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)]))", KEYS)

            def choose(url, race=False):
                page.goto(url, wait_until="domcontentloaded")
                for key in ("mode:race" if race else "mode:timeattack", "course:sugo", "step:2", "car:TOY_86"):
                    page.locator(f'#launch [data-launch="{key}"]:visible').first.click()
                if race:
                    page.locator('#l-race summary:visible').click()
                    page.locator('#l-race [data-option="rOpps"]:visible').select_option("1")
                page.locator('#launch [data-launch="start"]:visible').first.click()
                page.wait_for_function("window.__game && !document.body.classList.contains('rr-shell')")

            def motion(capture=False):
                before=page.evaluate(SNAP)
                print(json.dumps({"stage":"before-ArrowUp","snapshot":before}),flush=True)
                page.keyboard.down("ArrowUp")
                try:
                    post_key=page.evaluate(SNAP)
                    print(json.dumps({"stage":"after-ArrowUp","snapshot":post_key}),flush=True)
                    page.wait_for_function("""p=>{
                      const g=window.__game;
                      return g.world.t>p.t+.15 && g.car.speed>.75 &&
                        (g.car.pos.x-p.p[0])*p.fwd[0]+(g.car.pos.z-p.p[2])*p.fwd[2]>.1;
                    }""",arg=before,timeout=8000)
                    now=page.evaluate(SNAP)
                    print(json.dumps({"stage":"motion-pass","snapshot":now}),flush=True)
                except Exception as failure:
                    print(json.dumps({"stage":"motion-failed","error":str(failure),
                                      "native_errors":errors[-8:],"blocked_origins":forbidden[-8:]}),flush=True)
                    try:
                        at_failure=page.evaluate(SNAP)
                        print(json.dumps({"stage":"motion-failed-snapshot","snapshot":at_failure}),flush=True)
                    except Exception as snapshot_error:
                        print(json.dumps({"stage":"motion-failed-snapshot-unavailable","error":str(snapshot_error)}),flush=True)
                    raise
                finally:
                    page.keyboard.up("ArrowUp")
                assert now["t"]>before["t"] and all(w["finite"] for w in now["wheels"])
                assert not now["race"]
                draw=now["webgl"]
                assert not draw["lost"] and draw["width"]>0 and draw["height"]>0, draw
                assert draw["frame"]>before["webgl"]["frame"] and draw["calls"]>0, draw
                return now,synthetic_tape(before,now) if capture else None

            def pause():
                page.keyboard.press("Escape")
                page.locator("#scrPause:visible").wait_for()

            def title():
                page.evaluate("""()=>window.addEventListener('rr:home',()=>{document.body.dataset.rrTestHome='1'},{once:true})""")
                page.locator('#scrPause [data-act="title"]:visible').click()
                page.wait_for_function("""() => !window.__game && document.body.dataset.rrTestHome==='1'
                  && document.body.classList.contains('rr-shell')""")

            choose(mfurl)
            mf,tape=motion(capture=True)
            assert mf["mode"] is None and all(not w["own"] for w in mf["wheels"])
            pause()
            title()
            page.evaluate("""keys=>{
              localStorage.setItem(keys[0],JSON.stringify({bests:{'sugo:TOY_86':{time:26.123,test:'old-test-only'}}}));
              localStorage.setItem(keys[1],JSON.stringify({mode:'timeattack',course:'sugo',car:'TOY_86'}));
            }""",EXPERIMENT)
            assert len(tape["g"])==192 and len(tape["x"])==96
            # Distinct synthetic MF competition record, preserving that context's real settings.
            old_best={"time":66.432,"sectors":[22,44,66.432],"trace":encode([0,0,1,1]),
                      "ghost":encode(tape["g"]),"xr":encode(tape["x"])}
            page.evaluate("""([key,record])=>{
              const raw=localStorage.getItem(key);
              if(raw===null) throw Error('Missing native MF store after mount');
              const existing=JSON.parse(raw);
              existing.bests={...existing.bests,'sugo:TOY_86':record};
              localStorage.setItem(key,JSON.stringify(existing));
            }""",[MF[0],old_best])
            original=saved()
            assert json.loads(original[MF[0]])["bests"]["sugo:TOY_86"]["time"]==66.432
            assert all(original[k] is None for k in R5)
            assert all(original[k] is not None for k in MF)
            # Disposable synthetic record interpolated from two native endpoints, not a recorded lap.
            seed={"bests":{"sugo:TOY_86":{"time":float(MARKER),"sectors":[18,38,float(MARKER)],
                 "trace":encode([0,0,1,1]),"ghost":encode(tape["g"]),"xr":encode(tape["x"])}},
                 "existingR5v1Marker":"disposable-alpha"}
            page.evaluate("([k,v])=>localStorage.setItem(k,v)",[R5[0],json.dumps(seed)])

            choose(r5url)
            exp,_=motion()
            assert exp["mode"]=="r5" and exp["assists"]==mf["assists"]
            assert all(w["own"] and w["n"]==16 for w in exp["wheels"])
            assert any(w["fz"]>0 for w in exp["wheels"])
            now=saved()
            assert [now[k] for k in OLD]==[original[k] for k in OLD]
            saved_exp=json.loads(now[R5[0]])
            assert saved_exp["existingR5v1Marker"]=="disposable-alpha"
            assert "FR" not in saved_exp["bests"] and "best" not in saved_exp
            assert json.loads(now[R5[1]])["course"]=="sugo"
            assert page.evaluate("window.__game.world.timing.best?.time")==float(MARKER)

            pause()
            page.locator('#scrPause [data-act="rpBest"]:visible').click()
            page.wait_for_function("""marker=>{
              const el=document.querySelector('#rpTime'), t=el?.textContent;
              const match=t?.match(/([0-9.]+)\\s*\\//);
              return document.body.classList.contains('replay') && t?.includes('ベストラップ') &&
                t?.includes(marker) && match && Number(match[1])>0;
            }""",arg=MARKER)
            page.locator("#rpExit:visible").click()
            page.locator("#scrPause:visible").wait_for()
            title()
            assert [saved()[k] for k in OLD]==[original[k] for k in OLD]
            page.wait_for_function("""() => {
              const last=document.querySelector('#launch [data-launch="last"]');
              return last?.getClientRects().length>0;
            }""")

            # One warm Race launch only; actual player and CPU must use immutable R5.
            choose(r5url, race=True)
            race = page.wait_for_function("""() => {
              const {car,world,raceMode}=window.__game;
              if(!raceMode || world.opps.length!==1) return false;
              const cars=[car,...world.opps.map(entry=>entry.car)];
              const summary=cars.map(c=>{
                const pin=Object.getOwnPropertyDescriptor(c,'previewTire');
                return {r5:pin?.value==='r5', pinned:pin?.writable===false && pin?.configurable===false,
                  fz:c.wheels.map(w=>w.Fz), cells:c.wheels.map(w=>w._previewBrush?.brush.x.length ?? null)};
              });
              return summary.every(c=>c.r5 && c.pinned &&
                c.fz.every(v=>Number.isFinite(v) && v>0) && c.cells.every(n=>n===16)) &&
                {opponents:world.opps.length,cars:summary};
            }""").json_value()
            assert [saved()[k] for k in OLD]==[original[k] for k in OLD]
            pause()
            title()

            # Fresh, disposable context with simulated origin storage denial; no store inspection or mutation.
            denied = browser.new_context(service_workers="block")
            denied.route("**/*",guard)
            denied.add_init_script("""Object.defineProperty(window,'localStorage',{
              configurable:true,get(){throw new DOMException('private smoke denial','SecurityError');}
            });""")
            page = denied.new_page()
            watch(page)
            choose(r5url)
            page.wait_for_function("""() => {
              const el=document.getElementById('toast');
              return el?.classList.contains('show') && el.textContent==='記録を保存できません';
            }""")
            volatile = page.wait_for_function("""() => {
              const {car,world,raceMode}=window.__game;
              const p=Object.getOwnPropertyDescriptor(car,'previewTire');
              return !raceMode && p?.value==='r5' && p.writable===false && world.t>0.10 &&
                car.wheels.every(w=>Number.isFinite(w.Fz) && w.Fz>0 && w._previewBrush?.brush.x.length===16) &&
                {mode:p.value,t:world.t};
            }""").json_value()
            denied.close()
            assert not errors and not forbidden, {"page_errors": errors, "blocked_origins": forbidden}
            print(json.dumps({"status":"pass","chrome":browser.version,"MF":mf,"R5":exp,
                              "replay_marker":MARKER,"race_warm":race,"storage_denied":volatile},
                             ensure_ascii=False))
        finally:
            browser.close()

if __name__ == "__main__":
    main()

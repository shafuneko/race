#!/usr/bin/env python3
"""Test settings visibility and persistence in sandboxed Chrome on a private loopback."""
import argparse
import json
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

BASE = "http://127.0.0.1:8765/"
ORIGIN = ("http", "127.0.0.1", 8765)
FONT = "https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@300;400;500;600;700&family=Zen+Kaku+Gothic+New:wght@500;700&display=swap"
MF, R5 = "kirishima_v2", "kirishima_v2:r5-v1"
URL = BASE + "?physics=mf&q=mid#settings-proof"
AFTER = BASE + "?physics=mf#settings-proof"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("loopback", choices=[BASE])
    parser.parse_args()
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
            page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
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

            # Seed once, not through init_script: the later quality reload must see the actual saved edit.
            page.goto(BASE + "?physics=mf", wait_until="domcontentloaded")
            launch("settings").wait_for()
            seed = [json.dumps({"settings":{"quality":"high","auto":True,"volume":0.8}}),
                    json.dumps({"settings":{"quality":"low","volume":0.55}})]
            page.evaluate("([k1,k2,values]) => {localStorage.setItem(k1,values[0]);localStorage.setItem(k2,values[1]);}",
                          [MF, R5, seed])
            requests.clear()
            page.goto(URL, wait_until="domcontentloaded")
            launch("settings").click()
            expect(setting("quality")).to_have_value("high")
            setting("volume").focus()
            expect(setting("volume")).to_be_focused()
            setting("volume").press("ArrowDown")
            expect(setting("volume")).to_have_value("0.85")
            setting("volume").select_option("0.35")
            setting("auto").select_option("false")
            expect(setting("engineSynth")).to_have_value("auto")
            expect(setting("steerSens")).to_have_value("1")
            launch("settings").click()
            launch("settings").click()
            expect(setting("volume")).to_have_value("0.35")
            expect(setting("auto")).to_have_value("false")
            assert saved() == seed, saved()
            launch("settings").click()
            for action in ("mode:timeattack", "course:sugo", "step:2", "car:TOY_86"):
                launch(action).click()
            assert saved() == seed, saved()
            assert page.evaluate("!window.__game && window.__glCalls === 0 && !document.querySelector('#app > canvas')")
            # Known tiny shell/route chunks are allowed; no large 3D module or model/track data.
            bad = [path for path in requests if path.endswith((".json",".glb",".gltf",".wasm"))
                   or (path.startswith("/chunks/") and (Path("dist") / path.lstrip("/")).stat().st_size > 500)]
            assert not bad, (bad, requests)
            print("Title: real focus, settings draft, zero WebGL/model fetch, no persistence", flush=True)

            launch("start").click()
            page.wait_for_function("window.__game && !document.body.classList.contains('rr-shell')", timeout=90000)
            page.wait_for_function("""() => {
              const gl = window.__game.renderer.getContext();
              return gl.drawingBufferWidth > 0 && !gl.isContextLost() &&
                window.__game.renderer.info.render.frame > 0;
            }""", timeout=30000)
            prefs, r5 = saved()
            prefs = json.loads(prefs)["settings"]
            assert (prefs["quality"], prefs["volume"], prefs["auto"]) == ("high", .35, False), prefs
            assert r5 == seed[1] and not page.evaluate("window.__game.car.auto")
            page.keyboard.press("Escape")
            page.locator('#scrPause [data-go="settings"]').click()
            page.locator('#setTabs [data-tab="view"]').click()
            expect_segment("quality", "mid")
            expect_segment("line", "false")
            expect_segment("tele", "true")
            assert json.loads(saved()[0])["settings"]["quality"] == "high"
            print("Run: live WebGL, MT/volume persisted independently; actual q=mid highlighted", flush=True)

            # This is the real in-game panel and DOM listener; call the existing UI router
            # seam to open it without completing a CPU race in the test.
            page.evaluate("window.__game.ui.show('race')")
            race = page.locator('#raceBody [data-key="rOpps"]')
            before = race.locator('[aria-pressed="true"]').get_attribute("data-v")
            after = "2" if before == "1" else "1"
            race.locator(f'[data-v="{after}"]').click()
            expect_segment("rOpps", after, "#raceBody")
            expect(race.locator(f'[data-v="{before}"]')).to_have_attribute("aria-pressed", "false")
            assert json.loads(saved()[0])["settings"]["rOpps"] == int(after)

            page.evaluate("window.__game.ui.show('settings')")
            page.locator('#setTabs [data-tab="view"]').click()
            expect_segment("quality", "mid")
            page.locator('#setBody [data-key="quality"] [data-v="low"]').click()
            page.wait_for_url(AFTER, wait_until="domcontentloaded")
            launch("settings").click()
            expect(setting("quality")).to_have_value("low")
            prefs, r5 = saved()
            prefs = json.loads(prefs)["settings"]
            assert (prefs["quality"], prefs["volume"], prefs["auto"], r5) == ("low", .35, False, seed[1])
            assert not errors and not forbidden, {"errors": errors, "blocked_origins": forbidden}
            print("Race panel ARIA/class synchronized; explicit quality drops only q, preserving MF/hash", flush=True)
        finally:
            browser.close()


if __name__ == "__main__":
    main()

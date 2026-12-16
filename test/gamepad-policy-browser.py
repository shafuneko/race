"""Run after bash build.sh. Exercise actual Permissions-Policy handling; no gamepad required."""
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

# Only serve this checkout to a fresh test page. Chromium enforces the actual
# header; neither navigator nor getGamepads is stubbed.
ORIGIN = 'http://127.0.0.1:8765/'


def serve(route):
    url = route.request.url
    if not url.startswith(ORIGIN):
        return route.abort()
    name = url[len(ORIGIN):] or 'index.html'
    if '..' in name or name.startswith('/'):
        return route.abort()
    file = Path(name) if name.startswith('src/') else Path('dist') / name
    if not file.is_file():
        return route.abort()
    route.fulfill(path=file, headers={'Permissions-Policy': 'gamepad=()'})


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'), headless=True)
    page = browser.new_page(viewport={'width': 940, 'height': 510})
    page.route('**/*', serve)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(ORIGIN, wait_until='domcontentloaded')
    assert page.evaluate("""() => {
      try { navigator.getGamepads(); } catch (e) { return e.name === 'SecurityError'; }
      return false;
    }"""), 'the test browser did not enforce the policy'
    page.locator('[data-launch="mode:timeattack"]').click()
    page.locator('[data-launch="course:sugo"]').wait_for()
    # Use the real controls and menu on the same page, without loading WebGL.
    page.evaluate("""async () => {
      const { Controls } = await import('/src/game/input.js');
      const { createUI } = await import('/src/game/ui.js');
      const c = window.testControls = new Controls();
      document.body.classList.remove('rr-shell', 'rr-home');
      window.testMenu = createUI({controls:c, settings:c.settings, engines:{}, cars:{},
        car:{spec:{engine:'F', drive:'RWD'}}, history:()=>[], onMenu(open){ c.menuOpen = open; }});
      testMenu.close();
    }""")
    page.keyboard.down('w')
    page.keyboard.down('a')
    assert page.evaluate("""() => {
      const c = testControls;
      c.poll();
      return c.raw.throttle === 1 && c.raw.steer === 1 && c.pads().length === 0;
    }""")
    page.keyboard.up('a')
    page.keyboard.up('w')
    page.evaluate("() => { testMenu.show('pause'); testMenu.pollPad(); }")
    page.locator('#scrPause').wait_for()
    page.keyboard.press('Escape')
    assert page.evaluate("!testMenu.isOpen()")
    assert not errors, errors
    browser.close()
    print('PASS: browser-denied gamepad; launcher, keyboard driving input and pause')

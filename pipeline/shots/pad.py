import asyncio
from playwright.async_api import async_playwright
FAKE = """() => {
  const mk = () => ({ id: 'Fake Wheel (Vendor: 046d)', index: 0, connected: true, mapping: '', axes: [0, 1, 1, 0, 0, 0], buttons: Array.from({length: 16}, () => ({pressed: false, value: 0})) });
  window.__pad = mk();
  navigator.getGamepads = () => [window.__pad];
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width':1366,'height':768})
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.add_init_script(FAKE.replace('() => {','(() => {',1) + ')()')
        await pg.goto('http://localhost:8765/index.html?q=low'); await pg.wait_for_timeout(3000)
        await pg.click('[data-go=settings]'); await pg.wait_for_timeout(500)
        await pg.click('[data-tab=bind]'); await pg.wait_for_timeout(500)
        # bind throttle to axis 1 (a pedal resting at +1, pressed toward -1)
        await pg.click('[data-bp=throttle]'); await pg.wait_for_timeout(300)
        await pg.evaluate("() => { window.__pad.axes[1] = -0.9; }"); await pg.wait_for_timeout(300)
        await pg.evaluate("() => { window.__pad.axes[1] = 1; }")
        # bind brake to axis 2
        await pg.click('[data-bp=brake]'); await pg.wait_for_timeout(300)
        await pg.evaluate("() => { window.__pad.axes[2] = -0.95; }"); await pg.wait_for_timeout(300)
        await pg.evaluate("() => { window.__pad.axes[2] = 1; }"); await pg.wait_for_timeout(300)
        await pg.screenshot(path='/tmp/bind.png')
        print(await pg.evaluate("() => JSON.stringify({thr: window.__game.settings.bindings.pad.throttle, brk: window.__game.settings.bindings.pad.brake})"))
        await pg.click('[data-tab=ctl]'); await pg.wait_for_timeout(300); await pg.screenshot(path='/tmp/ctl.png', full_page=True)
        # drive with the fake wheel: half throttle (axis -> 0), steer left
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.evaluate("() => document.querySelector('[data-go=drive]').click()"); await pg.wait_for_timeout(1200)
        await pg.evaluate("() => { window.__pad.axes[1] = 0; window.__pad.axes[0] = -0.5; }"); await pg.wait_for_timeout(1500)
        print(await pg.evaluate("() => { const g = window.__game; return { dev: g.controls.device, thr: +g.car.input.throttle.toFixed(2), brk: +g.car.input.brake.toFixed(2), steer: +g.car.input.steer.toFixed(2), v: +(g.car.speed*3.6).toFixed(0) }; }"))
        print('errors', errs)
        await b.close()
asyncio.run(main())

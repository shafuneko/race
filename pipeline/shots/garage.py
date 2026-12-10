import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width':1366,'height':768})
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/index.html?q=low'); await pg.wait_for_timeout(3000)
        await pg.click('[data-go=garage]'); await pg.wait_for_timeout(800)
        await pg.click('.mot[data-m=I6_TURBO]'); await pg.wait_for_timeout(1500)
        await pg.screenshot(path='/tmp/garage.png')
        # drive the turbo car and read boost + audio
        await pg.click('#btnSetupApply'); await pg.wait_for_timeout(1200)
        await pg.keyboard.press('Enter'); await pg.keyboard.down('ArrowUp'); await pg.wait_for_timeout(3000)
        print(await pg.evaluate("() => { const g = window.__game; return { motor: g.car.spec.motor, boost: +g.car.boost.toFixed(2), rpm: g.car.rpm|0, gear: g.car.gear, simKey: g.audio.simKey, code: g.car.spec.code }; }"))
        await pg.screenshot(path='/tmp/turbo_drive.png')
        print('errors', errs)
        await b.close()
asyncio.run(main())

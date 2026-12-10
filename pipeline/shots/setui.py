import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1280,'height':820})
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/index.html?q=low'); await pg.wait_for_timeout(6000)
        await pg.evaluate("() => document.querySelector('[data-go=settings]').click()"); await pg.wait_for_timeout(800)
        await pg.screenshot(path='/tmp/shots/set1.png')
        await pg.evaluate("() => document.querySelector('.segc[data-key=style] button[data-v=custom]').click()"); await pg.wait_for_timeout(600)
        await pg.screenshot(path='/tmp/shots/set2.png')
        await pg.evaluate("() => document.querySelector('.segc[data-key=style] button[data-v=drift]').click()"); await pg.wait_for_timeout(300)
        print(await pg.evaluate("() => { const g = window.__game; return [g.settings.style, g.settings.tc, g.settings.driftAssist, g.car.tcSport, g.car.driftAssist, g.car.tireStartT] }"))
        print(errs)
        await b.close()
asyncio.run(main())

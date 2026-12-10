import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        logs=[]; pg.on('console', lambda m: logs.append(m.type+': '+m.text)); pg.on('pageerror', lambda e: logs.append('ERR '+str(e)))
        await pg.goto('http://localhost:8765/index.html?q=mid'); await pg.wait_for_timeout(3000)
        await pg.click('[data-go=course]'); await pg.wait_for_timeout(500)
        await pg.click('[data-crs=shiokaze]'); await pg.wait_for_timeout(6000)
        await pg.screenshot(path='/tmp/shots/r6_bay_title.png')
        await pg.click('[data-go=race]'); await pg.wait_for_timeout(300)
        await pg.click('#btnRaceGo'); await pg.wait_for_timeout(3000)
        await pg.screenshot(path='/tmp/shots/r7_bay_grid.png')
        print(await pg.evaluate("() => JSON.stringify({course: window.__game.settings.course, L: window.__game.world.track.length|0})"))
        print([l for l in logs if 'error' in l.lower() or 'ERR' in l][:8])
        await b.close()
asyncio.run(main())

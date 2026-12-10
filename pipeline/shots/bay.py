import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        logs=[]; pg.on('console', lambda m: logs.append(m.type+': '+m.text)); pg.on('pageerror', lambda e: logs.append('ERR '+str(e)))
        await pg.goto('http://localhost:8765/index.html?q=mid'); await pg.wait_for_timeout(2500)
        await pg.evaluate("() => { const st = JSON.parse(localStorage.getItem('kirishima_v2')||'{}'); st.settings = Object.assign(st.settings||{}, {course:'shiokaze'}); localStorage.setItem('kirishima_v2', JSON.stringify(st)); }")
        await pg.reload(); await pg.wait_for_timeout(5000)
        await pg.click('[data-go=race]'); await pg.wait_for_timeout(300)
        await pg.click('#btnRaceGo'); await pg.wait_for_timeout(2500)
        # look toward the sea side from a raised camera
        await pg.evaluate("""() => { const g = window.__game, c = g.car; window.__camOverride = (cam) => { cam.position.set(c.pos.x - 30, c.pos.y + 14, c.pos.z + 30); cam.lookAt(c.pos.x + 60, c.pos.y, c.pos.z - 200); cam.fov = 60; cam.updateProjectionMatrix(); }; }""")
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path='/tmp/shots/r8_bay_sea.png')
        await pg.evaluate("() => { window.__camOverride = null; }")
        await pg.wait_for_timeout(1000)
        await pg.screenshot(path='/tmp/shots/r9_bay_grid.png')
        print([l for l in logs if 'error' in l.lower() or 'ERR' in l][:8])
        await b.close()
asyncio.run(main())

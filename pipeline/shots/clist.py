import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1280,'height':900})
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/index.html?q=low'); await pg.wait_for_timeout(800)
        await pg.evaluate("() => { const st = JSON.parse(localStorage.getItem('kirishima_v2')||'{}'); st.settings = Object.assign(st.settings||{}, {course:'suzuka'}); localStorage.setItem('kirishima_v2', JSON.stringify(st)); }")
        await pg.reload(); await pg.wait_for_timeout(5000)
        await pg.evaluate("() => window.__game.ui.show('course')"); await pg.wait_for_timeout(1500)
        await pg.screenshot(path='/tmp/shots/clist.png', full_page=False)
        await pg.evaluate("() => { const g = window.__game, c = g.car; const t = g.world.track; const a=3442; const X=t.x[a],Y=t.y[a],Z=t.z[a]; window.__camOverride = (cam) => { cam.position.set(X+50, Y+18, Z+40); cam.lookAt(X, Y, Z); cam.fov=55; cam.updateProjectionMatrix(); }; g.ui.close(); }")
        await pg.wait_for_timeout(2500)
        await pg.screenshot(path='/tmp/shots/suz_cross.png', timeout=90000)
        print(errs[:3])
        await b.close()
asyncio.run(main())

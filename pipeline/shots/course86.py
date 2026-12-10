import asyncio, os
from playwright.async_api import async_playwright
C = os.environ.get('C', 'suzuka'); TAG = os.environ.get('TAG', C)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        logs=[]; pg.on('pageerror', lambda e: logs.append('ERR '+str(e))); pg.on('console', lambda m: logs.append(m.text) if m.type=='error' and '404' not in m.text else None)
        await pg.goto('http://localhost:8765/index.html?q=' + os.environ.get('Q','mid')); await pg.wait_for_timeout(800)
        await pg.evaluate("(c) => { const st = JSON.parse(localStorage.getItem('kirishima_v2')||'{}'); st.settings = Object.assign(st.settings||{}, {course:c, camera:0, camVer:2, car:'TOY_86'}); localStorage.setItem('kirishima_v2', JSON.stringify(st)); }", C)
        await pg.reload(); await pg.wait_for_timeout(7000)
        await pg.evaluate("() => document.querySelector('.ta-only[data-go=drive]').click()"); await pg.wait_for_timeout(1500)
        await pg.keyboard.down('ArrowUp'); await pg.wait_for_timeout(int(os.environ.get('DRIVE', '4000'))); await pg.keyboard.up('ArrowUp')
        await pg.screenshot(path=f'/tmp/shots/{TAG}_drive.png', timeout=90000)
        await pg.evaluate("() => { window.AX=" + os.environ.get("AX","60") + "; window.AY=" + os.environ.get("AY","45") + "; window.AZ=" + os.environ.get("AZ","80") + "; }")
        await pg.evaluate("""() => { const g = window.__game, c = g.car; window.__camOverride = (cam) => { cam.position.set(c.pos.x + (+window.AX||60), c.pos.y + (+window.AY||45), c.pos.z + (+window.AZ||80)); cam.lookAt(c.pos.x, c.pos.y, c.pos.z); cam.fov = 60; cam.updateProjectionMatrix(); }; }""")
        await pg.wait_for_timeout(2000)
        await pg.screenshot(path=f'/tmp/shots/{TAG}_air.png', timeout=90000)
        print(C, await pg.evaluate("() => { const g = window.__game; return [g.settings.course, (g.car.speed*3.6)|0] }"), logs[:5])
        await b.close()
asyncio.run(main())

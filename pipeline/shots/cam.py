import asyncio, sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        logs=[]; pg.on('console', lambda m: logs.append(m.type+': '+m.text)); pg.on('pageerror', lambda e: logs.append('ERR '+str(e)))
        await pg.goto('http://localhost:8765/index.html?q=high'); await pg.wait_for_timeout(2500)
        for cam in (0, 3):
            await pg.evaluate("(cam) => { const st = JSON.parse(localStorage.getItem('kirishima_v2')||'{}'); st.settings = Object.assign(st.settings||{}, {course:'wangan', camera:cam, camVer:2, post:true}); localStorage.setItem('kirishima_v2', JSON.stringify(st)); }", cam)
            await pg.reload(); await pg.wait_for_timeout(6000)
            await pg.click('[data-go=drive]'); await pg.wait_for_timeout(3000)
            await pg.keyboard.down('ArrowUp'); await pg.wait_for_timeout(9000)
            await pg.screenshot(path=f'/tmp/shots/cam{cam}.png')
            await pg.keyboard.down('ArrowLeft'); await pg.wait_for_timeout(700)
            await pg.screenshot(path=f'/tmp/shots/cam{cam}_turn.png')
            await pg.keyboard.up('ArrowLeft'); await pg.keyboard.up('ArrowUp')
            print(cam, await pg.evaluate("() => { const g = window.__game; return g ? [g.car.speed*3.6|0, g.car.drifting] : null }"))
        print([l for l in logs if 'error' in l.lower() or 'ERR' in l][:8])
        await b.close()
asyncio.run(main())

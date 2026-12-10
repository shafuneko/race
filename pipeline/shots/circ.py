import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        logs=[]; pg.on('pageerror', lambda e: logs.append('ERR '+str(e)))
        await pg.goto('http://localhost:8765/index.html?q=mid'); await pg.wait_for_timeout(1000)
        await pg.evaluate("() => { const st = JSON.parse(localStorage.getItem('kirishima_v2')||'{}'); st.settings = Object.assign(st.settings||{}, {course:'shiokaze'}); localStorage.setItem('kirishima_v2', JSON.stringify(st)); }")
        await pg.reload(); await pg.wait_for_timeout(6000)
        await pg.click('.ta-only[data-go=drive]'); await pg.wait_for_timeout(2000)
        await pg.keyboard.down('ArrowUp'); await pg.wait_for_timeout(3000); await pg.keyboard.up('ArrowUp')
        await pg.screenshot(path='/tmp/shots/e_circ.png')
        print('car', await pg.evaluate("() => { const g = window.__game; return [g.settings.course, (g.car.speed*3.6)|0, document.body.className] }"), logs[:5])
        await b.close()
asyncio.run(main())

import asyncio, os
from playwright.async_api import async_playwright
C = os.environ.get('C', 'kirishima'); Q = os.environ.get('Q', 'high')
VARS = os.environ.get('VARS', 'base').split(',')
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        await pg.goto('http://localhost:8765/index.html?q=' + Q); await pg.wait_for_timeout(800)
        await pg.evaluate("(c) => { const st = JSON.parse(localStorage.getItem('kirishima_v2')||'{}'); st.settings = Object.assign(st.settings||{}, {course:c, camera:0, camVer:2}); localStorage.setItem('kirishima_v2', JSON.stringify(st)); }", C)
        await pg.reload(); await pg.wait_for_timeout(8000)
        await pg.evaluate("() => document.querySelector('.ta-only[data-go=drive]').click()"); await pg.wait_for_timeout(3000)
        for v in VARS:
            await pg.evaluate("(v) => window.__tone && window.__tone(v)", v); await pg.wait_for_timeout(2500)
            await pg.screenshot(path=f'/tmp/shots/tone_{C}_{v}.png', timeout=90000)
        await b.close()
asyncio.run(main())

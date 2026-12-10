import asyncio, os
from playwright.async_api import async_playwright
C = os.environ.get('C', 'suzuka')
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        logs=[]; pg.on('pageerror', lambda e: logs.append('ERR '+str(e)+' '+str(e.stack)[:600]))
        await pg.goto('http://localhost:8765/index.html?q=mid'); await pg.wait_for_timeout(800)
        await pg.evaluate("(c) => { const st = JSON.parse(localStorage.getItem('kirishima_v2')||'{}'); st.settings = Object.assign(st.settings||{}, {course:c}); localStorage.setItem('kirishima_v2', JSON.stringify(st)); }", C)
        await pg.reload(); await pg.wait_for_timeout(6000)
        print(logs[:3])
        await b.close()
asyncio.run(main())

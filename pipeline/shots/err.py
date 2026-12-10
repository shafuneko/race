import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':800,'height':500})
        logs=[]; pg.on('console', lambda m: logs.append(m.type+': '+m.text)); pg.on('pageerror', lambda e: logs.append('ERR '+str(e)))
        await pg.goto('http://localhost:8765/index.html?q=mid'); await pg.wait_for_timeout(2000)
        await pg.evaluate("() => { const st = JSON.parse(localStorage.getItem('kirishima_v2')||'{}'); st.settings = Object.assign(st.settings||{}, {course:'wangan'}); localStorage.setItem('kirishima_v2', JSON.stringify(st)); }")
        await pg.reload(); await pg.wait_for_timeout(5000)
        print([l for l in logs if 'ERR' in l or 'error' in l.lower()][:5])
        await b.close()
asyncio.run(main())

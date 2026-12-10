import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        logs=[]; pg.on('console', lambda m: logs.append(m.type+': '+m.text)); pg.on('pageerror', lambda e: logs.append('ERR '+str(e)))
        await pg.goto('http://localhost:8765/index.html?q=low'); await pg.wait_for_timeout(3500)
        await pg.click('[data-go=course]'); await pg.wait_for_timeout(800)
        await pg.screenshot(path='/tmp/shots/r4_course.png')
        await pg.click('[data-back]:visible') if False else None
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.click('[data-go=race]'); await pg.wait_for_timeout(300)
        await pg.click('#btnRaceGo'); await pg.wait_for_timeout(1500)
        # fake a finished race to render the result screen
        await pg.evaluate("""() => { const g = window.__game, R = g.raceMode.race; R.raceT = 222.4; R.entrants.forEach((e, i) => { e.progress = (R.laps * R.L) - i * 40; e.best = 72.3 + i * 0.4; if (i < 4) e.finish = 210 + i * 1.7; }); g.ui.show('result'); }""")
        await pg.wait_for_timeout(500)
        await pg.screenshot(path='/tmp/shots/r5_result.png')
        print([l for l in logs if 'error' in l.lower() or 'ERR' in l][:8])
        await b.close()
asyncio.run(main())

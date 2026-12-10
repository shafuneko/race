import asyncio, sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        logs=[]; pg.on('console', lambda m: logs.append(m.type+': '+m.text)); pg.on('pageerror', lambda e: logs.append('ERR '+str(e)))
        await pg.goto('http://localhost:8765/index.html?q=mid'); await pg.wait_for_timeout(4000)
        await pg.screenshot(path='/tmp/shots/r0_title.png')
        await pg.click('[data-go=race]'); await pg.wait_for_timeout(600)
        await pg.screenshot(path='/tmp/shots/r1_setup.png')
        await pg.click('#btnRaceGo'); await pg.wait_for_timeout(3500)
        await pg.screenshot(path='/tmp/shots/r2_grid.png')
        await pg.keyboard.down('ArrowUp')
        await pg.wait_for_timeout(9000)
        await pg.screenshot(path='/tmp/shots/r3_run.png')
        st = await pg.evaluate("() => { const w = window.__game.world; return JSON.stringify({ state: w.race && w.race.state, t: w.race && w.race.t.toFixed(1), opps: w.opps.map(o => [o.s|0, (o.car.speed*3.6)|0]), me: [w.s|0, (w.car.speed*3.6)|0] }); }")
        print(st)
        await pg.click('[data-go=course]', timeout=1000) if False else None
        print([l for l in logs if 'error' in l.lower() or 'ERR' in l][:8])
        await b.close()
asyncio.run(main())

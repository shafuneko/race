import asyncio, os
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/index.html?q=mid'); await pg.wait_for_timeout(800)
        await pg.evaluate("() => { const st = JSON.parse(localStorage.getItem('kirishima_v2')||'{}'); st.settings = Object.assign(st.settings||{}, {course:'wangan', camera:0, camVer:2}); localStorage.setItem('kirishima_v2', JSON.stringify(st)); }")
        await pg.reload(); await pg.wait_for_timeout(7000)
        await pg.evaluate("() => document.querySelector('.ta-only[data-go=drive]').click()"); await pg.wait_for_timeout(1500)
        # flying start, then steer into the wall
        await pg.evaluate("() => { const g = window.__game; g.world.quickStart(); const c = g.car; const yaw = Math.atan2(c.fwd.x, c.fwd.z) + 0.3; c.reset(c.pos, yaw, true); c.vel.set(Math.sin(yaw) * 45, 0, Math.cos(yaw) * 45); for (const w of c.wheels) w.omega = 45 / w.Rl; }"); await pg.wait_for_timeout(200)
        await pg.keyboard.down('ArrowUp')
        for k in range(24):
            await pg.wait_for_timeout(250)
            st = await pg.evaluate("() => { const c = window.__game.car; return [ (c.speed*3.6)|0, c.wallContact ? +c.wallContact.t.toFixed(2) : -1, c.wallContact ? +c.wallContact.vt.toFixed(1) : -1 ] }")
            print(k, st)
            if st[1] > 0:
                await pg.keyboard.down('ArrowLeft'); await pg.wait_for_timeout(350)
                await pg.screenshot(path='/tmp/shots/spark.png', timeout=90000)
                print('after', await pg.evaluate("() => { const c = window.__game.car; return [c.wallContact.t, c.wallContact.vt] }")); break
        await pg.keyboard.up('ArrowLeft'); await pg.keyboard.up('ArrowUp')
        print(errs[:3])
        await b.close()
asyncio.run(main())

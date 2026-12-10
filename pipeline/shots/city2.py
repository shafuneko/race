import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        logs=[]; pg.on('pageerror', lambda e: logs.append('ERR '+str(e)))
        await pg.goto('http://localhost:8765/index.html?q=mid'); await pg.wait_for_timeout(1500)
        # from a circuit: course list -> city card -> map -> pick Shinjuku -> reload into city
        await pg.evaluate("() => { const st = JSON.parse(localStorage.getItem('kirishima_v2')||'{}'); st.settings = Object.assign(st.settings||{}, {course:'kirishima', cityPin:null}); localStorage.setItem('kirishima_v2', JSON.stringify(st)); }")
        await pg.reload(); await pg.wait_for_timeout(5000)
        print('t1',flush=True); await pg.click('[data-go=course]'); await pg.wait_for_timeout(1500)
        await pg.screenshot(path='/tmp/shots/d0_courses.png')
        await pg.click('[data-crs=city]'); await pg.wait_for_timeout(2500)
        # Shinjuku West (tocho): local approx x=-5000, z=-1100 -> tap there
        pos = await pg.evaluate("""() => { const M = window.__game.ui ? null : null; const v = document.getElementById('mapView').getBoundingClientRect();
           const inner = document.getElementById('mapInner'); const m = /translate\\(([-\\d.]+)px,\\s*([-\\d.]+)px\\) scale\\(([\\d.]+)\\)/.exec(inner.style.transform);
           const tx=+m[1], ty=+m[2], s=+m[3]; const ix=(-5000+8000)/5, iy=(-1100+7000)/5; return [v.left+tx+ix*s, v.top+ty+iy*s]; }""")
        # pan so the point is visible: drag
        await pg.mouse.move(640, 400); await pg.mouse.down(); await pg.mouse.move(640 + (640 - pos[0]) * 0.9, 400 + (400 - pos[1]) * 0.9, steps=8); await pg.mouse.up()
        pos = await pg.evaluate("""() => { const v = document.getElementById('mapView').getBoundingClientRect(); const inner = document.getElementById('mapInner'); const m = /translate\\(([-\\d.]+)px,\\s*([-\\d.]+)px\\) scale\\(([\\d.]+)\\)/.exec(inner.style.transform);
           const tx=+m[1], ty=+m[2], s=+m[3]; const ix=(-5000+8000)/5, iy=(-1100+7000)/5; return [v.left+tx+ix*s, v.top+ty+iy*s]; }""")
        await pg.mouse.click(pos[0], pos[1]); await pg.wait_for_timeout(500)
        await pg.screenshot(path='/tmp/shots/d1_pick.png')
        print('t2',pos,flush=True); await pg.click('#mapGo'); await pg.wait_for_timeout(12000)
        print('after reload', await pg.evaluate("() => { const g = window.__game; return [g.settings.course, g.settings.cityPin, g.car.pos.x|0, g.car.pos.z|0, document.getElementById('tiLoad').textContent] }"))
        await pg.click('.city-only[data-go=drive]'); await pg.wait_for_timeout(1500)
        await pg.keyboard.down('ArrowUp'); await pg.wait_for_timeout(5000); await pg.keyboard.up('ArrowUp')
        await pg.screenshot(path='/tmp/shots/d2_shinjuku.png')
        print('car', await pg.evaluate("() => { const g = window.__game; return [g.car.pos.x|0, g.car.pos.y.toFixed(1), g.car.pos.z|0, (g.car.speed*3.6)|0] }"))
        print(logs[:5])
        await b.close()
asyncio.run(main())

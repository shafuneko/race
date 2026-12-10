import asyncio, os
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.type+': '+m.text[:300]) if m.type in ('warning','error') else None)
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
                await pg.keyboard.down('ArrowLeft'); await pg.wait_for_timeout(150)
                if os.environ.get('SIDE'): await pg.evaluate("() => { const g = window.__game, c = g.car; window.__camOverride = (cam) => { cam.position.set(c.pos.x + c.fwd.x * 7 - c.left.x * 2.5, c.pos.y + 1.2, c.pos.z + c.fwd.z * 7 - c.left.z * 2.5); cam.lookAt(c.pos.x + c.left.x * 1.0, c.pos.y, c.pos.z + c.left.z * 1.0); cam.fov = 60; cam.updateProjectionMatrix(); }; }")
                await pg.screenshot(path='/tmp/shots/spark.png', timeout=90000)
                print('alive', await pg.evaluate("() => { const s = window.__sparks; let n = 0, i0 = -1; for (let i = 0; i < s.max; i++) if (s.life[i] > 0) { n++; if (i0 < 0) i0 = i; } const o = i0 * 12; return [n, i0, Array.from(s.aPos.slice(o, o + 12)).map(v => +v.toFixed(2)), Array.from(s.aCol.slice(i0 * 16, i0 * 16 + 4)).map(v => +v.toFixed(3)), s.mesh.visible, s.light.intensity, window.__game.car.pos.toArray ? 0 : [window.__game.car.pos.x, window.__game.car.pos.y, window.__game.car.pos.z]]; }"))
                print('after', await pg.evaluate("() => { const c = window.__game.car; return [c.wallContact.t, c.wallContact.vt] }")); break
        await pg.keyboard.up('ArrowLeft'); await pg.keyboard.up('ArrowUp')
        print('\n'.join(e for e in errs if 'GL_' not in e)[:3000])
        await b.close()
asyncio.run(main())

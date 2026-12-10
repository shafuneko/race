import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        errs=[]; pg.on('pageerror', lambda e: errs.append('PAGEERR '+str(e))); pg.on('console', lambda m: errs.append(m.text[:400]) if m.type in ('warning','error') else None)
        await pg.goto('http://localhost:8765/index.html?q=mid'); await pg.wait_for_timeout(800)
        await pg.evaluate("() => { const st = JSON.parse(localStorage.getItem('kirishima_v2')||'{}'); st.settings = Object.assign(st.settings||{}, {course:'wangan', camera:0, camVer:2}); localStorage.setItem('kirishima_v2', JSON.stringify(st)); }")
        await pg.reload(); await pg.wait_for_timeout(7000)
        await pg.evaluate("() => document.querySelector('.ta-only[data-go=drive]').click()"); await pg.wait_for_timeout(1500)
        # continuous emission in front of the car, above it
        await pg.evaluate("""() => { const s = window.__sparks, c = window.__game.car; setInterval(() => { s.emitAt(c.pos.x + c.fwd.x * 3, c.pos.y + 1.0, c.pos.z + c.fwd.z * 3, c.fwd.x * 15, 3, c.fwd.z * 15, 20, c.pos.y - 0.4); s.flash = 1; s.glow.position.set(c.pos.x + c.fwd.x * 3, c.pos.y + 1, c.pos.z + c.fwd.z * 3); }, 50); }""")
        await pg.evaluate("() => { const c = window.__game.car; window.__camOverride = (cam) => { cam.position.set(c.pos.x + c.fwd.x * 3 - c.left.x * 6, c.pos.y + 1.5, c.pos.z + c.fwd.z * 3 - c.left.z * 6); cam.lookAt(c.pos.x + c.fwd.x * 5, c.pos.y + 1, c.pos.z + c.fwd.z * 5); cam.fov = 60; cam.updateProjectionMatrix(); }; }")
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path='/tmp/shots/sdebug.png', timeout=90000)
        print(await pg.evaluate("() => { const s = window.__sparks; let n=0; for (let i=0;i<s.max;i++) if (s.life[i]>0) n++; return [n, s.light.intensity, s.glow.material.opacity, s.mesh.parent ? 'inscene' : 'orphan', s.mesh.material.type, s.geo.index.count, s.mesh.layers.mask, window.__game.camera.layers.mask] }"))
        print('\n'.join(e for e in errs if 'willRead' not in e and '404' not in e)[:3000])
        await b.close()
asyncio.run(main())

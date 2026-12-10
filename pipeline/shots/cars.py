import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width':1366,'height':768})
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
        await pg.goto('http://localhost:8765/index.html?q=mid'); await pg.wait_for_timeout(4000)
        for cid in ['MCL_720S','NIS_S15']:
            await pg.click('[data-go=garage]'); await pg.wait_for_timeout(600)
            await pg.click(f'.carb[data-c={cid}]'); await pg.wait_for_timeout(800)
            if cid=='MCL_720S': await pg.screenshot(path='/tmp/garage_720s.png')
            for i in range(120):
                await pg.wait_for_timeout(1000)
                if await pg.evaluate("document.getElementById('tiLoad').style.display==='none'"): break
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(400)
            await pg.evaluate("() => { document.getElementById('menu').style.display='none'; }")
            for k,(dx,dy,dz,lx,ly,lz,fov) in enumerate([(4.6,1.0,-3.6,0,0.1,0,32),(-4.2,0.8,5.0,0,0.1,0,32)]):
                await pg.evaluate(f"() => {{ window.__camOverride=(cam,car)=>{{const p=car.pos;cam.clearViewOffset();cam.position.set(p.x+({dx}),p.y+({dy}),p.z+({dz}));cam.up.set(0,1,0);cam.fov={fov};cam.lookAt(p.x+({lx}),p.y+({ly}),p.z+({lz}));cam.updateProjectionMatrix();}}; }}")
                await pg.wait_for_timeout(4500)
                await pg.screenshot(path=f'/tmp/{cid}_{k}.png')
            await pg.evaluate("() => { window.__camOverride=null; document.getElementById('menu').style.display=''; }")
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(600)
        print(await pg.evaluate("() => ({ car: window.__game.car.spec.carId, mass: window.__game.car.spec.mass })"))
        print('errors', errs[:5])
        await b.close()
asyncio.run(main())

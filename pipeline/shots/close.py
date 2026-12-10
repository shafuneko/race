import asyncio, sys
from playwright.async_api import async_playwright
Q=sys.argv[1] if len(sys.argv)>1 else 'high'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width':1366,'height':768})
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
        await pg.goto('http://localhost:8765/index.html?q='+Q)
        for i in range(90):
            await pg.wait_for_timeout(1000)
            if await pg.evaluate("document.getElementById('tiLoad').style.display==='none'"): break
        await pg.evaluate("() => { document.getElementById('menu').style.display='none'; }")
        await pg.evaluate("() => { window.__camOverride=(cam,car)=>{const p=car.pos;cam.clearViewOffset();cam.position.set(p.x+4.4,p.y+0.9,p.z-3.4);cam.up.set(0,1,0);cam.fov=34;cam.lookAt(p.x,p.y+0.1,p.z);cam.updateProjectionMatrix();}; }")
        await pg.wait_for_timeout(5000)
        await pg.screenshot(path='/tmp/c1.png')
        await pg.evaluate("() => { window.__camOverride=(cam,car)=>{const p=car.pos;cam.clearViewOffset();cam.position.set(p.x-3.6,p.y+0.7,p.z+4.6);cam.up.set(0,1,0);cam.fov=34;cam.lookAt(p.x,p.y+0.1,p.z);cam.updateProjectionMatrix();}; }")
        await pg.wait_for_timeout(5000)
        await pg.screenshot(path='/tmp/c2.png')
        await pg.evaluate("() => { window.__camOverride=(cam,car)=>{const p=car.pos;cam.clearViewOffset();cam.position.set(p.x+2,p.y+1.4,p.z+9);cam.up.set(0,1,0);cam.fov=60;cam.lookAt(p.x+30,p.y+4,p.z+60);cam.updateProjectionMatrix();}; }")
        await pg.wait_for_timeout(5000)
        await pg.screenshot(path='/tmp/c3.png'); print(errs[:8])
        await b.close()
asyncio.run(main())

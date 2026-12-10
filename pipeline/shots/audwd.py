import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width':640,'height':400})
        logs=[]; pg.on('console', lambda m: logs.append(m.type+': '+m.text)); pg.on('pageerror', lambda e: logs.append('ERR '+str(e)))
        await pg.goto('http://localhost:8765/index.html?q=low'); await pg.wait_for_timeout(3000)
        await pg.click('[data-go=drive]'); await pg.wait_for_timeout(2000)
        await pg.keyboard.down('ArrowUp')
        lv = """() => { const a=window.__game.audio; const an=a.ctx.createAnalyser(); an.fftSize=2048; a.camLP.connect(an); const b=new Float32Array(2048); return new Promise(r=>setTimeout(()=>{an.getFloatTimeDomainData(b); let s=0; for(const v of b) s+=v*v; r(JSON.stringify({post:Math.sqrt(s/b.length).toExponential(1), rebuilds:a._wd.rebuilds, st:a.ctx.state}));},100)); }"""
        print('before', await pg.evaluate(lv))
        # kill the engine processor: a bad preset makes process() throw -> processorerror
        await pg.evaluate("() => window.__game.audio.sim.port.postMessage({ type: 'preset', p: { cyl: 'x' } })")
        await pg.wait_for_timeout(300); print('broken', await pg.evaluate(lv))
        await pg.wait_for_timeout(2500); print('after ', await pg.evaluate(lv))
        print([l for l in logs if 'watchdog' in l or 'ERR' in l][:5])
        await b.close()
asyncio.run(main())

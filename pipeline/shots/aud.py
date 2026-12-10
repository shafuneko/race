import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width':1000,'height':600})
        logs=[]; pg.on('console', lambda m: logs.append(m.type+': '+m.text)); pg.on('pageerror', lambda e: logs.append('ERR '+str(e)))
        await pg.goto('http://localhost:8765/index.html?q=low'); await pg.wait_for_timeout(3000)
        await pg.click('[data-go=drive]'); await pg.wait_for_timeout(1500)
        await pg.keyboard.down('ArrowUp'); await pg.wait_for_timeout(3000)
        await pg.evaluate("""() => { const a = window.__game.audio; const an = a.ctx.createAnalyser(); an.fftSize = 8192; a.simGain.connect(an); window.__an = an; }"""); await pg.wait_for_timeout(1500)
        print(await pg.evaluate("""() => { const b = new Float32Array(8192); window.__an.getFloatTimeDomainData(b); let s = 0, pk = 0; for (const v of b) { s += v*v; pk = Math.max(pk, Math.abs(v)); } return { rms: Math.sqrt(s/b.length), pk }; }"""))
        print(await pg.evaluate("""() => { const a = window.__game.audio; return { sim: !!a.sim, key: a.simKey, state: a.ctx && a.ctx.state, rpm: a.sim && a.sim.parameters.get('rpm').value, load: a.sim && a.sim.parameters.get('load').value, carRpm: window.__game.car.rpm|0 }; }"""))
        print([l for l in logs if 'error' in l.lower() or 'warn' in l.lower() or 'ERR' in l][:6])
        await b.close()
asyncio.run(main())

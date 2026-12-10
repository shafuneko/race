import asyncio, sys
from playwright.async_api import async_playwright
CAR = sys.argv[1] if len(sys.argv) > 1 else ''
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width':800,'height':500})
        logs=[]; pg.on('console', lambda m: logs.append(m.type+': '+m.text)); pg.on('pageerror', lambda e: logs.append('ERR '+str(e)))
        await pg.goto('http://localhost:8765/index.html?q=low'); await pg.wait_for_timeout(3000)
        if CAR: await pg.evaluate(f"() => {{ const b=document.querySelector('[data-c={CAR}]'); b && b.click(); }}"); await pg.wait_for_timeout(500)
        await pg.click('[data-go=drive]'); await pg.wait_for_timeout(1500)
        await pg.evaluate("""() => { const a = window.__game.audio; const mk=(n)=>{const an=a.ctx.createAnalyser(); an.fftSize=4096; n.connect(an); return an;}; window.__an = {sim: mk(a.sim), out: mk(a.simGain)}; 
          const r=(an)=>{const b=new Float32Array(4096); an.getFloatTimeDomainData(b); let s=0; for(const v of b) s+=v*v; return Math.sqrt(s/b.length);};
          window.__lv=()=>({sim:r(window.__an.sim).toExponential(1), out:r(window.__an.out).toExponential(1), st:a.ctx.state, rpm:window.__game.car.rpm|0, g:window.__game.car.gear, thr:+(window.__game.car.throttleEff||0).toFixed(2), sp:(window.__game.car.speed*3.6)|0}); }""")
        for i in range(int(sys.argv[2]) if len(sys.argv)>2 else 70):
            k = i % 6
            if k == 0: await pg.keyboard.down('ArrowUp')
            if k == 4: await pg.keyboard.up('ArrowUp')
            if i % 10 == 3: await pg.keyboard.down('ArrowLeft')
            if i % 10 == 5: await pg.keyboard.up('ArrowLeft')
            await pg.wait_for_timeout(1000)
            print(i, await pg.evaluate("() => JSON.stringify(window.__lv())"), flush=True)
        print([l for l in logs if 'error' in l.lower() or 'ERR' in l][:8])
        await b.close()
asyncio.run(main())

import asyncio, sys
from playwright.async_api import async_playwright
CAR = sys.argv[1] if len(sys.argv) > 1 else ''
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width':640,'height':400})
        logs=[]; pg.on('console', lambda m: logs.append(m.type+': '+m.text)); pg.on('pageerror', lambda e: logs.append('ERR '+str(e)))
        await pg.goto('http://localhost:8765/index.html?q=low'); await pg.wait_for_timeout(3000)
        if CAR: await pg.evaluate(f"() => {{ const b=document.querySelector('[data-c={CAR}]'); b && b.click(); }}"); await pg.wait_for_timeout(500)
        await pg.click('[data-go=drive]'); await pg.wait_for_timeout(1500)
        await pg.evaluate("""() => { const a = window.__game.audio; window.__perr=[]; a.sim.onprocessorerror=(e)=>window.__perr.push('processorerror');
          const mk=(n)=>{const an=a.ctx.createAnalyser(); an.fftSize=2048; n.connect(an); return an;};
          window.__an = {sim: mk(a.sim), out: mk(a.simGain), mst: mk(a.master)};
          const r=(an)=>{const b=new Float32Array(2048); an.getFloatTimeDomainData(b); let s=0, bad=0; for(const v of b){ if(!isFinite(v)) bad++; else s+=v*v;} return (bad?'NaN'+bad+' ':'')+Math.sqrt(s/b.length).toExponential(1);};
          window.__lv=()=>{const c=window.__game.car; return {sim:r(window.__an.sim), out:r(window.__an.out), mst:r(window.__an.mst), st:a.ctx.state, perr:window.__perr.length, rpm:c.rpm|0, g:c.gear, thr:+(c.throttleEff||0).toFixed(2), brk:+c.input.brake.toFixed(2), sp:(c.speed*3.6)|0};}; }""")
        plan = [('ArrowUp', 24), (None, 1), ('ArrowDown', 6), (None, 2), ('ArrowUp', 8), ('ArrowDown', 4), ('ArrowUp', 6)]
        t = 0
        for key, sec in plan:
            if key: await pg.keyboard.down(key)
            for i in range(sec * 2):
                await pg.wait_for_timeout(500); t += 0.5
                if i % 2 == 0 or key == 'ArrowDown': print(t, key, await pg.evaluate("() => JSON.stringify(window.__lv())"), flush=True)
            if key: await pg.keyboard.up(key)
        print([l for l in logs if 'error' in l.lower() or 'ERR' in l][:8])
        await b.close()
asyncio.run(main())

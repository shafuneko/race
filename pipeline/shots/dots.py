import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        await pg.goto('http://localhost:8765/index.html?q=mid'); await pg.wait_for_timeout(800)
        await pg.evaluate("(c) => { const st = JSON.parse(localStorage.getItem('kirishima_v2')||'{}'); st.settings = Object.assign(st.settings||{}, {course:c, camera:0, camVer:2}); localStorage.setItem('kirishima_v2', JSON.stringify(st)); }", 'c1')
        await pg.reload(); await pg.wait_for_timeout(7000)
        await pg.evaluate("() => document.querySelector('.ta-only[data-go=drive]').click()"); await pg.wait_for_timeout(3000)
        info = await pg.evaluate("""() => { const s = window.__game.scene, out = {}; s.traverse(o => { if (o.isMesh || o.isInstancedMesh) { const m = o.material; const k = (m.type||'') + (m.map?'+map':'') + (m.vertexColors?'+vc':'') + (m.emissiveMap?'+em':''); out[k] = (out[k]||0)+1; } }); return out; }""")
        print(info)
        await pg.screenshot(path='/tmp/shots/dA.png', timeout=90000)
        await pg.evaluate("""() => { window.__game.scene.traverse(o => { if (o.isMesh && o.material.map && o.material.vertexColors) o.visible = false; }); }""")
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path='/tmp/shots/dB.png', timeout=90000)
        await b.close()
asyncio.run(main())

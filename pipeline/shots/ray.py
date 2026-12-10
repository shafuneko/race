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
        # use three from scene objects: find Raycaster via module? fallback manual: list meshes near camera
        r = await pg.evaluate("""() => { const g = window.__game, cam = g.camera, out = [];
          g.scene.traverse(o => { if (!o.isMesh || !o.visible) return; const geo = o.geometry; if (!geo.boundingSphere) geo.computeBoundingSphere(); const c = geo.boundingSphere.center.clone().applyMatrix4(o.matrixWorld); const d = c.distanceTo(cam.position) - geo.boundingSphere.radius; if (d < 30) out.push([o.name || '', o.material.type, !!o.material.map, !!o.material.vertexColors, o.receiveShadow, Math.round(d), geo.attributes.position.count, (o.material.color||{getHexString:()=>''}).getHexString(), o.material.polygonOffset]); });
          return out; }""")
        for x in r: print(x)
        await b.close()
asyncio.run(main())

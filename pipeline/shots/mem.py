import asyncio, json, sys
from playwright.async_api import async_playwright
Q = sys.argv[1] if len(sys.argv) > 1 else 'high'
PROBE = """() => {
  const g = window.__game, r = g.renderer || null;
  const sc = g.scene; const tex = new Set(), geos = new Set(); let tris = 0, meshes = 0, vis = 0;
  sc.traverse((o) => { if (o.isMesh || o.isSprite || o.isInstancedMesh) { meshes++; if (o.visible) vis++; if (o.geometry) geos.add(o.geometry); const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) if (m) for (const k in m) { const v = m[k]; if (v && v.isTexture) tex.add(v); } } });
  let texMB = 0; for (const t of tex) { const im = t.image; if (!im) continue; const w = im.width || (im.data && im.width) || 0, h = im.height || 0; texMB += w * h * 4 * 1.33 / 1048576; }
  let geoMB = 0; for (const gg of geos) for (const k in gg.attributes) geoMB += gg.attributes[k].array.byteLength / 1048576;
  const mem = performance.memory ? performance.memory.usedJSHeapSize / 1048576 : -1;
  const info = g.renderer ? g.renderer.info : null;
  return JSON.stringify({ heapMB: mem.toFixed(0), sceneTex: tex.size, texMB: texMB.toFixed(0), geos: geos.size, geoMB: geoMB.toFixed(0), meshes, vis, gpuTex: info && info.memory.textures, gpuGeo: info && info.memory.geometries, calls: info && info.render.calls, tris: info && info.render.triangles, programs: info && info.programs && info.programs.length });
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required','--enable-precise-memory-info','--js-flags=--expose-gc'])
        pg = await b.new_page(viewport={'width':1280,'height':720})
        logs=[]; pg.on('console', lambda m: logs.append(m.type+': '+m.text)); pg.on('pageerror', lambda e: logs.append('ERR '+str(e)))
        await pg.goto(f'http://localhost:8765/index.html?q={Q}'); await pg.wait_for_timeout(6000)
        gc = "() => { if (window.gc) window.gc(); }"
        await pg.evaluate(gc); print('title      ', await pg.evaluate(PROBE))
        await pg.click('[data-go=race]'); await pg.wait_for_timeout(300); await pg.click('#btnRaceGo'); await pg.wait_for_timeout(9000)
        await pg.evaluate(gc); print('race 1     ', await pg.evaluate(PROBE))
        for k in range(2, 5):
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(400)
            await pg.click('[data-act=raceRestart]'); await pg.wait_for_timeout(7000)
            await pg.evaluate(gc); print(f'race {k}     ', await pg.evaluate(PROBE))
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(400); await pg.click('[data-act=raceQuit]'); await pg.wait_for_timeout(3000)
        await pg.evaluate(gc); print('after quit ', await pg.evaluate(PROBE))
        print([l for l in logs if 'ERR' in l or 'rror' in l][:6])
        await b.close()
asyncio.run(main())

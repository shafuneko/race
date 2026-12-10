import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
# usage: shot.py out.png [w h touch] [mode]
out = sys.argv[1]; W = int(sys.argv[2]) if len(sys.argv)>2 else 1366; H = int(sys.argv[3]) if len(sys.argv)>3 else 768
touch = len(sys.argv)>4 and sys.argv[4]=='1'; mode = sys.argv[5] if len(sys.argv)>5 else 'drive'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        ctx = await b.new_context(viewport={'width':W,'height':H}, has_touch=touch, is_mobile=touch, device_scale_factor=1)
        pg = await ctx.new_page()
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/index.html?q='+__import__('os').environ.get('Q','low')+'')
        await pg.wait_for_timeout(6000)
        if mode=='title':
            await pg.screenshot(path=out); print(errs); await b.close(); return
        await pg.evaluate("window.__game.ui ? 0 : 0")
        await pg.evaluate("document.querySelector('[data-go=drive]').click()")
        await pg.wait_for_timeout(1500)
        await pg.keyboard.press('Enter')
        await pg.keyboard.down('ArrowUp')
        await pg.wait_for_timeout(int(sys.argv[6]) if len(sys.argv)>6 else 2500)
        await pg.screenshot(path=out)
        print('errors', errs)
        await b.close()
asyncio.run(main())

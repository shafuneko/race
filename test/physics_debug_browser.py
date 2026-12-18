import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

def count_pixels(page):
    return page.locator(".rr-pdbg canvas[data-vectors]").evaluate("""canvas => {
      const c=canvas.getContext('2d'), raw=c.getImageData(0,0,canvas.width,canvas.height).data;
      let hot=0,blue=0;
      for(let i=0;i<raw.length;i+=4) {
        const [r,g,b]=[raw[i],raw[i+1],raw[i+2]];
        if(r>155 && r>g*1.32 && g>b) hot++;
        if(b>62 && g>55 && b>r*1.18 && g>r*1.16) blue++;
      }
      return [hot,blue];
    }""")

out = Path(os.environ.get("RR_PHYSICS_DEBUG_OUT", "."))
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path="/usr/bin/google-chrome",headless=True,chromium_sandbox=True,args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
    page=browser.new_page(viewport={"width":1280,"height":800},device_scale_factor=1)
    errors=[]
    page.on("pageerror",lambda ex: errors.append(str(ex)))
    page.goto("http://127.0.0.1:8765/?q=low",wait_until="domcontentloaded")
    for act in ["mode:timeattack","step:1","course:kirishima","step:2","car:TOY_86","start"]:
        if act.startswith("step:") and page.locator('button[data-launch="'+act+'"][aria-current="step"]').count(): continue
        target=page.locator('button[data-launch="'+act+'"]:visible:enabled').first
        target.click(timeout=30000)
    page.wait_for_function("window.__game?.car && window.__game?.ui", timeout=120000)
    if page.locator('#scrTitle [data-go=drive]:visible').count():
        page.locator('#scrTitle [data-go=drive]:visible').first.click()
    page.wait_for_function("window.__game && window.__game.world.t>.05", timeout=90000)
    dialog=page.get_by_role("dialog",name="物理デバッグ（一時停止）")
    page.evaluate("document.activeElement?.blur()")
    page.keyboard.press("F8")
    try:
        expect(dialog).to_be_visible(timeout=20000)
    except Exception:
        print("F8 DEBUG", json.dumps(errors,ensure_ascii=False), page.evaluate("({t:window.__game.world.t,active:document.activeElement?.tagName, open:!!document.querySelector('dialog.rr-pdbg[open]')})"))
        page.screenshot(path=str(out/"f8-diagnostic.png"),animations="disabled")
        raise
    expect(dialog.get_by_role('complementary')).to_have_count(0)
    dialog.get_by_role('button',name='数値を見る').click()
    expect(dialog.locator("tbody tr")).to_have_count(4)
    assert all(int(r.replace(',',''))>100 for r in dialog.locator('tbody tr td:nth-child(2)').all_text_contents())
    assert float(dialog.get_attribute("data-closure")) < 1e-7, "body force ledger does not close"
    assert int(dialog.get_attribute("data-mesh-count")) >= 4, "car geometry was not copied"
    assert page.evaluate("""() => {
      const canvas=document.querySelector('[data-model]');
      const gl=canvas.getContext('webgl2');
      if(!gl)return false;
      const pix=new Uint8Array(4);
      gl.readPixels(gl.drawingBufferWidth>>1,gl.drawingBufferHeight>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pix);
      return pix[3]>200 && pix[0]+pix[1]+pix[2]>200;
    }"""), "neutral solid car did not render"
    dialog.get_by_role('button',name='数値を見る').click()
    frozen=page.evaluate("() => [window.__game.world.t,window.__game.renderer.info.render.frame]")
    t=frozen[0]
    page.wait_for_timeout(250)
    assert page.evaluate("() => [window.__game.world.t,window.__game.renderer.info.render.frame]")==frozen, "simulation or textured renderer advanced behind debug screen"
    assert max(count_pixels(page))>20, count_pixels(page)
    page.screenshot(path=str(out/"stationary.png"),animations="disabled")
    page.keyboard.press("Escape")
    expect(dialog).to_have_count(0) # closed dialogs are excluded by get_by_role
    page.wait_for_function("(t)=>window.__game.world.t>t",arg=t)
    page.keyboard.press("Escape")
    expect(page.locator("#scrPause")).to_be_visible()
    page.keyboard.press("F8")
    expect(dialog).to_be_visible()
    dialog.get_by_role("button",name="車体・空力").click()
    dialog.get_by_role("button",name="数値を見る").click()
    expect(dialog.get_by_text("走行中にF8を押すと、この項目も計測できます。")).to_be_visible()
    dialog.get_by_role("button",name="接地 3方向").click()
    t=page.evaluate("window.__game.world.t")
    page.get_by_role("button",name="終了 · F8 / Esc").click()
    expect(page.locator("#scrPause")).to_be_visible()
    page.wait_for_timeout(150)
    assert page.evaluate("window.__game.world.t")==t
    page.locator("#scrPause [data-act=resume]:visible").click()
    # Seed moving state through the public quick-start key, then brake and steer through normal input.
    page.keyboard.press("KeyT")
    page.wait_for_function("window.__game.car.speed>10", timeout=25000)
    page.keyboard.down("ArrowDown");page.keyboard.down("ArrowLeft")
    page.wait_for_function("""() => {
      const w=window.__game.car.wheels;
      const forces=w.map(t=>Math.hypot(t.Fz,t.fx,t.fy));
      return w.reduce((f,t)=>f+t.fx,0)<-3500 && Math.max(...w.map(t=>Math.abs(t.fy)))>1450 &&
            Math.max(...forces)-Math.min(...forces)>1000;
    }""", timeout=20000)
    page.keyboard.press("F8")
    expect(dialog).to_be_visible()
    page.keyboard.up("ArrowDown");page.keyboard.up("ArrowLeft")
    assert float(dialog.get_attribute("data-closure")) < 1e-7, "moving body force ledger does not close"
    page.screenshot(path=str(out/"braking-cornering.png"),animations="disabled")
    dialog.get_by_role("button",name="数値を見る").click()
    rows=dialog.locator("tbody tr").all_text_contents()
    assert len(rows)==4
    dialog.get_by_role("button",name="数値を見る").click()
    dialog.get_by_role("button",name="接地 3方向").click()
    expect(dialog.get_by_text("緑：法線")).to_be_visible()
    dialog.get_by_role("button",name="数値を見る").click()
    dialog.get_by_role("button",name="左前").click()
    expect(dialog.locator("tbody tr")).to_have_count(1)
    dialog.get_by_role("button",name="数値を見る").click()
    page.screenshot(path=str(out/"components.png"),animations="disabled")
    for label, needle, filename in [('車体・空力','重力','chassis'),('足回り','ばね','suspension'),('駆動・制動','ブレーキ','wheel-torque')]:
        dialog.get_by_role('button',name=label).click()
        if label=='車体・空力': dialog.get_by_role('button',name='数値を見る').click()
        expect(dialog.locator('[data-terms]').get_by_text(needle,exact=False).first).to_be_visible()
        page.screenshot(path=str(out/(filename+'.png')),animations='disabled')
    dialog.get_by_role('button',name='衝突',exact=True).click()
    expect(dialog.get_by_text('この刻みに該当する項目はありません。')).to_be_visible()
    dialog.get_by_role("button",name="タイヤ → 路面").click()
    expect(dialog.get_by_text("破線：タイヤが路面を押す力")).to_be_visible()
    dialog.get_by_role("button",name="数値を見る").click()
    dialog.get_by_role("button",name="視点切替").click()
    dialog.get_by_role("button",name="衝突枠").click()
    page.screenshot(path=str(out/"top-view.png"),animations="disabled")
    h,w=count_pixels(page)
    assert max(h,w)>20, (h,w)
    # A pit restart can settle the car without advancing the world clock.
    # Batch menu actions inside one browser task so no physics tick can hide the stale trace.
    restarted=page.evaluate("""() => {
      const game=window.__game;
      const before=[game.world.t,game.car.controlEpoch];
      document.querySelector('.rr-pdbg [data-exit]').click();
      game.ui.show('pause');
      document.querySelector('#scrPause [data-act=restart]').click();
      game.ui.show('pause');
      document.activeElement?.blur();
      window.dispatchEvent(new KeyboardEvent('keydown',{code:'F8',bubbles:true,cancelable:true}));
      const d=document.querySelector('.rr-pdbg');
      return {before,after:[game.world.t,game.car.controlEpoch],open:d.open,closure:d.dataset.closure};
    }""")
    assert restarted["open"]
    assert restarted["before"][0]==restarted["after"][0]
    assert restarted["before"][1]!=restarted["after"][1]
    assert restarted["closure"]=="", restarted
    dialog.get_by_role("button",name="車体・空力").click()
    dialog.get_by_role("button",name="数値を見る").click()
    expect(dialog.get_by_text("走行中にF8を押すと、この項目も計測できます。")).to_be_visible()
    dialog.get_by_role("button",name="終了 · F8 / Esc").click()
    page.locator("#scrPause [data-act=resume]:visible").click()
    page.evaluate("document.activeElement?.blur()")
    page.wait_for_function("(t) => window.__game.world.t>t",arg=restarted["after"][0])
    page.keyboard.press("F8")
    expect(dialog).to_be_visible()
    assert float(dialog.get_attribute("data-closure")) < 1e-7, "new trace was not captured after restart"
    page.keyboard.press("F8")
    expect(dialog).to_have_count(0)
    assert not errors, errors
    print("PASS real launcher, F8 in run/pause, world clock freeze/resume, aligned 4-row loads, force modes and rendered force colors",json.dumps(rows,ensure_ascii=False))
    browser.close()

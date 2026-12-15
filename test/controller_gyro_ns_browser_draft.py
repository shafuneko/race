#!/usr/bin/env python3
"""Fresh local browser only. Hardware is not used or claimed."""
import os, json
from playwright.sync_api import sync_playwright, expect

INIT = "(() => {\n const pad={id:'QA Switch Pro (STANDARD GAMEPAD Vendor: 057e Product: 2009)',connected:true,index:0,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0,pressed:false,touched:false}))};\n let angle=0, pitch=0, streaming=false, enabled=false, tick=0, requests=0, last=0, gaps=0;\n const sizes=(reportId,reportCount)=>[{reportId,items:[{reportSize:8,reportCount}]}];\n const d=Object.assign(new EventTarget(),{vendorId:0x057e,productId:0x2009,opened:false,collections:[{inputReports:sizes(0x30,48),outputReports:sizes(1,47),children:[]}],async open(){this.opened=true;},async close(){this.opened=false;}});\n function emit(reportId,data){d.dispatchEvent(Object.assign(new Event('inputreport'),{device:d,reportId,data}));}\n d.sendReport=async (id,p)=>{\n  if(id!==1||p.length!==47||!([64,3].includes(p[9])))throw Error('unexpected HID output');\n  if(p[9]===64&&p[10]===1)enabled=true;\n  if(p[9]===3&&p[10]===48&&enabled)streaming=true;\n  const a=new DataView(new ArrayBuffer(14)); a.setUint8(12,128);a.setUint8(13,p[9]);emit(0x21,a);\n };\n const hid=new EventTarget();\n hid.requestDevice=async ({filters})=>{requests++;if(!navigator.userActivation.isActive||!filters.some(f=>f.vendorId===0x057e&&f.productId===0x2009))throw Error('unexpected activation/filter');return [d];};\n Object.defineProperty(navigator,'hid',{value:hid,configurable:true});\n Object.defineProperty(navigator,'getGamepads',{value:()=>[pad,null,null,null],configurable:true});\n setInterval(()=>{\n  if(!streaming||!d.opened){last=0;return;}\n  const now=performance.now();if(last&&now-last>100)gaps++;last=now;\n  const a=new DataView(new ArrayBuffer(48));a.setUint8(0,tick++&255);\n  const t=angle*Math.PI/180;\n  a.setInt16(36,Math.round(Math.cos(t)*Math.cos(pitch*Math.PI/180)*4096),true);a.setInt16(38,Math.round(Math.sin(t)*Math.cos(pitch*Math.PI/180)*4096),true);a.setInt16(40,Math.round(Math.sin(pitch*Math.PI/180)*4096),true);\n  emit(0x30,a);\n },16);\n window.qa={pad,setAngle:a=>{angle=a},setPitch:a=>{pitch=a},stop:()=>{streaming=false},resume:()=>{streaming=true},gaps:()=>gaps,requests:()=>requests};\n})();"


PADDED = os.environ.get("CONTROLLER_QA_PADDED", "")
PASSIVE = os.environ.get("CONTROLLER_QA_PASSIVE") == "1"
INIT = INIT.replace("let angle=0", "let writes=0, angle=0").replace("d.sendReport=async (id,p)=>{", "d.sendReport=async (id,p)=>{writes++;").replace("requests:()=>requests", "requests:()=>requests,writes:()=>writes")
if PASSIVE:
    INIT = INIT.replace("streaming=false", "streaming=true", 1).replace("outputReports:sizes(1,47)", "outputReports:[]")
if PADDED:
    INIT = INIT.replace("streaming=false", "streaming=true", 1).replace("sizes(0x30,48)", "sizes(0x30,361)").replace("sizes(1,47)", "sizes(1,48)").replace("p.length!==47", "p.length!==48||p[47]!==0").replace("new ArrayBuffer(48)", "new ArrayBuffer(361)")
    if PADDED == "cold":
        INIT = INIT.replace("Math.round(Math.cos(t)*Math.cos(pitch*Math.PI/180)*4096)", "enabled?Math.round(Math.cos(t)*Math.cos(pitch*Math.PI/180)*4096):0").replace("Math.round(Math.sin(t)*Math.cos(pitch*Math.PI/180)*4096)", "enabled?Math.round(Math.sin(t)*Math.cos(pitch*Math.PI/180)*4096):0")
        # Turn on usable motion at 0x03, after 0x40 alone was acknowledged.
        INIT = INIT.replace("let writes=0, angle=0", "let writes=0, full=false, angle=0").replace("&&enabled)streaming=true;", "&&enabled){streaming=true;full=true;}").replace("enabled?Math.round", "full?Math.round")

ZERO = os.environ.get("CONTROLLER_QA_ZERO") == "1"
if ZERO:
    INIT = INIT.replace("Math.round(Math.cos(t)*Math.cos(pitch*Math.PI/180)*4096)", "0").replace("Math.round(Math.sin(t)*Math.cos(pitch*Math.PI/180)*4096)", "0")

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path="/usr/bin/google-chrome", chromium_sandbox=True, args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    ctx.add_init_script(INIT)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        page.goto("http://127.0.0.1:8765/?physics=mf&q=low&car=none", wait_until="domcontentloaded")
        for action in ("mode:timeattack","step:1","course:kirishima","step:2","car:NIS_S15","start"):
            if action.startswith("step:") and page.locator("button[data-launch='" + action + "'][aria-current='step']").count():
                continue
            page.locator("button[data-launch='" + action + "']:visible:enabled").first.click(timeout=30000)
        page.wait_for_function("window.__game?.car && window.__game?.ui", timeout=120_000)
        if page.locator('#scrTitle [data-go=drive]:visible').count():
            page.locator('#scrTitle [data-go=drive]:visible').first.click()
        page.wait_for_function("!window.__game.ui.isOpen()", timeout=20_000)
        assert page.evaluate("qa.requests()") == 0
        page.keyboard.press("Escape")
        page.locator("#scrPause [data-go=settings]:visible").click()
        page.locator("#setTabs [data-tab=gyro]").click()
        page.locator('#setBody [data-gyro=connect]').click()
        assert page.evaluate("qa.requests()") == 1
        if ZERO:
            expect(page.locator('#setBody')).to_contain_text("センサー値が届きませんでした", timeout=10000)
            receipt=page.locator('#setBody').inner_text()
            assert "NS 診断" in receipt and "03:0x30/48" in receipt and "40:ACK" in receipt and "03:ACK" in receipt and "有効 0" in receipt
            assert not errors, errors
            print("PASS local NS diagnostic receipt distinguishes all-zero frames from no reports")
        else:
            cap=page.locator('#setBody [data-gyro=capture]')
            expect(cap).to_have_text("中央に合わせる")
            page.evaluate("qa.setPitch(80)")
            page.wait_for_timeout(400)
            cap.click()
            expect(cap).to_contain_text("寝かせず")
            page.evaluate("qa.setPitch(25);qa.setAngle(12)")
            page.wait_for_timeout(400)
            cap.click()
            recenter = page.locator('#setBody [data-gyro=center]')
            expect(recenter).to_have_text("中央に合わせる")
            preview=page.locator('[data-gyro-preview]')
            expect(preview.locator('[data-gyro-meter]')).to_have_text("中央 0%")
            recenter.focus()
            page.evaluate("qa.setAngle(34);qa.setPitch(35)")
            expect(preview.locator('[data-gyro-meter]')).to_contain_text("右")
            assert page.locator("[data-gyro-wheel]").evaluate("e=>parseFloat(e.style.transform.slice(7))")>0
            expect(recenter).to_be_focused()
            if PADDED == "passive":
                slider=page.locator("#setBody [data-rk=nsGyroSensitivity]")
                slider.focus()
                page.keyboard.press("Home")
                page.wait_for_function("Number(document.querySelector('[data-gyro-meter]').textContent.match(/\\d+/)?.[0])<16 && document.querySelector('[data-gyro-meter]').textContent.startsWith('右')")
                page.keyboard.press("End")
                page.wait_for_function("Number(document.querySelector('[data-gyro-meter]').textContent.match(/\\d+/)?.[0])>38")
                for _ in range(7):
                    page.keyboard.press("ArrowLeft")
                assert abs(float(slider.input_value())-0.65)<1e-8
            page.evaluate("qa.setAngle(-10);qa.setPitch(25)")
            expect(preview.locator('[data-gyro-meter]')).to_contain_text("左")
            assert page.locator("[data-gyro-wheel]").evaluate("e=>parseFloat(e.style.transform.slice(7))")<0
            page.evaluate("qa.pad.id='QA unrelated pad'")
            expect(preview.locator('[data-gyro-meter]')).to_have_text("入力待ち")
            page.evaluate("qa.stop()")
            expect(preview).to_have_attribute("data-live","off")
            page.evaluate("qa.resume()")
            page.evaluate("qa.pad.id='QA Switch Pro (STANDARD GAMEPAD Vendor: 057e Product: 2009)'")
            page.evaluate("qa.setAngle(0);qa.setPitch(0)")
            page.wait_for_timeout(400)
            recenter.click()
            expect(preview.locator('[data-gyro-meter]')).to_have_text("中央 0%")
            print("PASS separate wheel tab, near-flat rejection, chosen reclined center, signed live preview and focus")
            if PADDED == "passive":
                meter=preview.locator('[data-gyro-meter]')
                page.evaluate("qa.setAngle(75);qa.setPitch(35)")
                expect(meter).to_have_text("右 100%")
                page.evaluate("qa.setAngle(108)")
                expect(meter).to_have_text("右 100%")
                page.evaluate("qa.setAngle(150)")
                expect(meter).to_have_text("右 100%")
                page.evaluate("qa.setAngle(183)")
                expect(meter).to_have_text("右 100%")
                page.evaluate("qa.setAngle(100)")
                expect(meter).to_have_text("右 100%")
                page.evaluate("qa.setAngle(0);qa.setPitch(0)")
                expect(meter).to_have_text("中央 0%")
                print("PASS settings preview full lock survives large hold and returns to center")
            page.keyboard.press("Escape")
            page.locator("#scrPause [data-act=resume]:visible").click()
            # A deliberate stick pulse activates the Gamepad but then returns to zero.
            page.evaluate("qa.pad.axes[0]=.20")
            page.wait_for_function("window.__game.controls.device==='gamepad'")
            page.evaluate("qa.pad.axes[0]=0")
            page.wait_for_function("window.__game.controls.steeringDebug?.mode==='gyro' && Math.abs(window.__game.car.input.steer)<.03")
            # Observe the car command from a real right stick route, not a guessed sign.
            page.evaluate("qa.pad.axes[0]=.65")
            page.wait_for_function("window.__game.controls.steeringDebug?.mode!=='gyro' && Math.abs(window.__game.car.input.steer)>.05")
            right_stick = page.evaluate("window.__game.car.input.steer")
            page.evaluate("qa.pad.axes[0]=0")
            page.wait_for_function("window.__game.controls.steeringDebug?.mode==='gyro' && Math.abs(window.__game.car.input.steer)<.03")
            for angle, expr in [(45,"<-.8"),(-45,">.8")]:
                page.evaluate("(a)=>qa.setAngle(a)",angle)
                page.wait_for_function("(()=>{const a=window.__game;return a.controls.steeringDebug?.mode==='gyro' && a.controls.steeringDebug.base===0 && a.car.input.steer"+expr+"})()")
                tilt_steer = page.evaluate("window.__game.car.input.steer")
                assert (tilt_steer * right_stick > 0) == (angle > 0), (angle, tilt_steer, right_stick)
            page.evaluate("qa.pad.id='QA unrelated pad'")
            page.wait_for_function("window.__game.controls.steeringDebug?.mode!=='gyro'")
            page.evaluate("qa.pad.id='QA Switch Pro (STANDARD GAMEPAD Vendor: 057e Product: 2009)'")
            page.wait_for_function("window.__game.controls.steeringDebug?.mode==='gyro'")
            page.evaluate("qa.stop()")
            page.wait_for_function("window.__game.controls.steeringDebug?.mode!=='gyro' && window.__game.controls.controllerGyro.status()==='returnCenter'")
            page.evaluate("qa.resume()")
            page.wait_for_timeout(300)
            assert page.evaluate("window.__game.controls.steeringDebug?.mode!=='gyro'")
            page.evaluate("qa.setAngle(0)")
            page.wait_for_function("window.__game.controls.steeringDebug?.mode==='gyro' && Math.abs(window.__game.car.input.steer)<.03")
            page.evaluate("qa.setAngle(45)")
            page.wait_for_function("window.__game.controls.steeringDebug?.mode==='gyro' && window.__game.car.input.steer<-.8")
            print("PASS recovery ignores held tilt after packet pause, then recovers at center without re-pairing")
            if PADDED == "passive":
                # Advance through the ±180° representation seam without clipping the physical hold.
                for sign in (1,-1):
                    page.evaluate("qa.setAngle(0);qa.setPitch(0)")
                    page.wait_for_function("window.__game.controls.steeringDebug?.mode==='gyro' && Math.abs(window.__game.car.input.steer)<.03")
                    for angle in (60,90,110,165,185,150,75):
                        page.evaluate("([a,p])=>{qa.setAngle(a);qa.setPitch(p)}",[angle*sign,38])
                        page.wait_for_function("(sign)=>{const g=window.__game;return g.controls.steeringDebug?.mode==='gyro' && g.controls.steeringDebug.base===0 && g.car.input.steer*sign<-.97;}",arg=sign)
                page.evaluate("qa.setAngle(0);qa.setPitch(0)")
                page.wait_for_function("window.__game.controls.steeringDebug?.mode==='gyro' && Math.abs(window.__game.car.input.steer)<.03")
                print("PASS held right/left full lock through 60–185 degrees and back to center")
                def set_gain(expected, key=None):
                    page.evaluate("qa.setAngle(0)")
                    page.keyboard.press("Escape")
                    page.locator("#scrPause [data-go=settings]:visible").click()
                    page.locator("#setTabs [data-tab=gyro]").click()
                    slider=page.locator("#setBody [data-rk=nsGyroSensitivity]")
                    if key:
                        slider.focus()
                        page.keyboard.press(key)
                        assert abs(float(slider.input_value())-expected)<1e-8
                    else:
                        assert abs(float(slider.input_value())-expected)<1e-8
                    if key:
                        assert page.evaluate("(v)=>Math.abs(window.__game.settings.nsGyroSensitivity-v)<1e-8",expected)
                        assert page.evaluate("(v)=>Object.keys(localStorage).some(k=>{try{return Math.abs(JSON.parse(localStorage.getItem(k))?.settings?.nsGyroSensitivity-v)<1e-8;}catch{return false;}})",expected)
                    page.keyboard.press("Escape")
                    page.locator("#scrPause [data-act=resume]:visible").click()
                    page.evaluate("qa.pad.axes[0]=.20")
                    page.wait_for_function("window.__game.controls.device==='gamepad'")
                    page.evaluate("qa.pad.axes[0]=0")
                    page.wait_for_function("window.__game.controls.steeringDebug?.mode==='gyro' && Math.abs(window.__game.car.input.steer)<.03")
                for gain,key in [(0.65,None),(0.4,"Home"),(1,"End"),(1,None)]:
                    set_gain(gain,key)
                    for a in ([5,10,20,45,-5,-10,-20,-45] if key or gain==0.65 else [20,-20]):
                        expected=(-1 if a>0 else 1)*(max(0,(abs(a)-3)/42)**(1/gain))
                        tolerance=min(.035,abs(expected)*.55)
                        for attempt in range(3):
                            gaps_before=page.evaluate("qa.gaps()")
                            page.evaluate("(a)=>qa.setAngle(a)",a)
                            try:
                                page.wait_for_function(
                                    "([expected,tol])=>{const g=window.__game;const d=g.controls.steeringDebug;return d.mode==='gyro' && d.base===0 && Math.abs(g.car.input.steer-expected)<tol;}",
                                    arg=[expected,tolerance],timeout=4000)
                                settled=page.evaluate("window.__game.car.input.steer")
                                print("Sensitivity settled:",gain,a,round(settled,4),round(expected,4))
                                break
                            except Exception:
                                receipt=page.evaluate("(()=>{const g=window.__game;return {gaps:qa.gaps(),value:g.car.input.steer,mode:g.controls.steeringDebug?.mode,status:g.controls.controllerGyro.status()};})()")
                                print("Angle failed to settle:",gain,a,expected,receipt)
                                if attempt==2 or receipt["status"]!="returnCenter" or receipt["gaps"]<=gaps_before:
                                    raise
                                # A genuine mocked transport gap must disable gyro. Resume only at its center.
                                page.evaluate("qa.setAngle(0)")
                                page.wait_for_function("window.__game.controls.steeringDebug?.mode==='gyro' && Math.abs(window.__game.car.input.steer)<.03",timeout=5000)
                print("PASS NS gyro sensitivity settings, persistence, reopen and signed angle map")
            assert page.evaluate("qa.writes()") == (0 if PASSIVE or PADDED == "passive" else 2)
            assert not errors, errors
            print("NS attempt mode=" + (PADDED or "legacy") + "; HID writes=" + str(page.evaluate("qa.writes()")))
            print("passive stream without output descriptor: zero HID writes" if PASSIVE else "controller steering exercised")
            print("PASS real Settings clicks; synthetic NS permission, ACK, calibration, ±hold with zero auto counter, nonmatch and stale")
    except BaseException:
        page.screenshot(path="controller-browser-failure.png", full_page=True)
        print(json.dumps({"errors": errors, "url": page.url, "text": page.locator("body").inner_text()[:2400]}, ensure_ascii=False))
        raise
    finally:
        browser.close()

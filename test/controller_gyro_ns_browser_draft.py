#!/usr/bin/env python3
"""Fresh local browser only. Hardware is not used or claimed."""
import os, json
from playwright.sync_api import sync_playwright, expect

INIT = "(() => {\n const pad={id:'QA Switch Pro (STANDARD GAMEPAD Vendor: 057e Product: 2009)',connected:true,index:0,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0,pressed:false,touched:false}))};\n let angle=0, pitch=0, streaming=false, enabled=false, tick=0, requests=0, last=0, gaps=0, motion=null, motionTrace=[];\n const sizes=(reportId,reportCount)=>[{reportId,items:[{reportSize:8,reportCount}]}];\n const d=Object.assign(new EventTarget(),{vendorId:0x057e,productId:0x2009,opened:false,collections:[{inputReports:sizes(0x30,48),outputReports:sizes(1,47),children:[]}],async open(){this.opened=true;},async close(){this.opened=false;}});\n function emit(reportId,data){d.dispatchEvent(Object.assign(new Event('inputreport'),{device:d,reportId,data}));}\n d.sendReport=async (id,p)=>{\n  if(id!==1||p.length!==47||!([64,3].includes(p[9])))throw Error('unexpected HID output');\n  if(p[9]===64&&p[10]===1)enabled=true;\n  if(p[9]===3&&p[10]===48&&enabled)streaming=true;\n  const a=new DataView(new ArrayBuffer(14)); a.setUint8(12,128);a.setUint8(13,p[9]);emit(0x21,a);\n };\n const hid=new EventTarget();\n hid.requestDevice=async ({filters})=>{requests++;if(!navigator.userActivation.isActive||!filters.some(f=>f.vendorId===0x057e&&f.productId===0x2009))throw Error('unexpected activation/filter');return [d];};\n Object.defineProperty(navigator,'hid',{value:hid,configurable:true});\n Object.defineProperty(navigator,'getGamepads',{value:()=>[pad,null,null,null],configurable:true});\n setInterval(()=>{\n  if(!streaming||!d.opened){last=0;return;}\n  const now=performance.now();if(last&&now-last>100)gaps++;const dt=last?(now-last)/1000:0;last=now;\n  let rate=0,scale=1;\n  if(motion){ const delta=motion.to-angle,step=Math.sign(delta)*Math.min(Math.abs(delta),600*dt);angle+=step;rate=dt>0?step/dt:0;scale=1.34;if(Math.abs(delta)<=Math.abs(step))motion.arrived??=now;if(now-motion.arrived>=70){const done=motion;motion=null;done.resolve();} }\n  const a=new DataView(new ArrayBuffer(48));a.setUint8(0,tick++&255);\n  const t=angle*Math.PI/180;\n  a.setInt16(36,Math.round(Math.cos(t)*Math.cos(pitch*Math.PI/180)*4096*scale),true);a.setInt16(38,Math.round(Math.sin(t)*Math.cos(pitch*Math.PI/180)*4096*scale),true);a.setInt16(40,Math.round(Math.sin(pitch*Math.PI/180)*4096*scale),true);\n  a.setInt16(46,Math.round(-rate*16.384),true);emit(0x30,a);\n  if(scale!==1&&window.__game){const g=window.__game,v=g.controls.controllerGyro.preview(g.controls.pads(),1,g.car.spec);motionTrace.push([angle,v?.roll??null,v?.steer??null]);}\n },16);\n window.qa={pad,fastRoll:to=>new Promise(resolve=>{motionTrace=[];motion={to,resolve}}),motionTrace:()=>motionTrace.slice(),setAngle:a=>{angle=a},setPitch:a=>{pitch=a},stop:()=>{streaming=false},resume:()=>{streaming=true},gaps:()=>gaps,requests:()=>requests};\n})();"


PADDED = os.environ.get("CONTROLLER_QA_PADDED", "")
PASSIVE = os.environ.get("CONTROLLER_QA_PASSIVE") == "1"
INIT = INIT.replace("let angle=0", "let writes=0, angle=0").replace("d.sendReport=async (id,p)=>{", "d.sendReport=async (id,p)=>{writes++;").replace("requests:()=>requests", "requests:()=>requests,writes:()=>writes")
if PASSIVE:
    INIT = INIT.replace("streaming=false", "streaming=true", 1).replace("outputReports:sizes(1,47)", "outputReports:[]")
if PADDED:
    INIT = INIT.replace("streaming=false", "streaming=true", 1).replace("sizes(0x30,48)", "sizes(0x30,361)").replace("sizes(1,47)", "sizes(1,48)").replace("p.length!==47", "p.length!==48||p[47]!==0").replace("new ArrayBuffer(48)", "new ArrayBuffer(361)")
    if PADDED == "cold":
        INIT = INIT.replace("Math.round(Math.cos(t)*Math.cos(pitch*Math.PI/180)*4096*scale)", "enabled?Math.round(Math.cos(t)*Math.cos(pitch*Math.PI/180)*4096*scale):0").replace("Math.round(Math.sin(t)*Math.cos(pitch*Math.PI/180)*4096*scale)", "enabled?Math.round(Math.sin(t)*Math.cos(pitch*Math.PI/180)*4096*scale):0")
        # Turn on usable motion at 0x03, after 0x40 alone was acknowledged.
        INIT = INIT.replace("let writes=0, angle=0", "let writes=0, full=false, angle=0").replace("&&enabled)streaming=true;", "&&enabled){streaming=true;full=true;}").replace("enabled?Math.round", "full?Math.round")

ZERO = os.environ.get("CONTROLLER_QA_ZERO") == "1"
if ZERO:
    INIT = INIT.replace("Math.round(Math.cos(t)*Math.cos(pitch*Math.PI/180)*4096*scale)", "0").replace("Math.round(Math.sin(t)*Math.cos(pitch*Math.PI/180)*4096*scale)", "0")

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
            expect(preview.locator('[data-gyro-meter]')).to_contain_text("ハンドル 0°")
            recenter.focus()
            readiness=page.locator('[data-gyro-ready]')
            expect(readiness).to_contain_text("準備完了")
            page.evaluate("qa.savedReady=document.querySelector('[data-gyro-ready]'); qa.pad.connected=false")
            expect(readiness).to_contain_text("操作用パッドを確認できません")
            expect(preview).to_have_attribute("data-live","off")
            page.evaluate("qa.pad.connected=true; qa.pad.id='QA unrelated pad'")
            expect(readiness).to_contain_text("操作用パッドを確認できません")
            expect(preview).to_have_attribute("data-live","off")
            page.evaluate("qa.pad.id='QA Switch Pro (STANDARD GAMEPAD Vendor: 057e Product: 2009)'")
            expect(readiness).to_contain_text("準備完了")
            expect(preview).to_have_attribute("data-live","on")
            expect(recenter).to_be_focused()
            assert readiness.evaluate("e=>e===qa.savedReady")
            print("PASS live gyro readiness on pad loss, unrelated pad and reconnect, without a settings rebuild")
            page.evaluate("qa.setAngle(34);qa.setPitch(35)")
            expect(preview.locator('[data-gyro-meter]')).to_contain_text("右")
            assert page.locator("[data-gyro-wheel]").evaluate("e=>parseFloat(e.style.transform.slice(7))")>0
            expect(recenter).to_be_focused()
            if PADDED == "passive":
                slider=page.locator("#setBody [data-rk=nsGyroWheelRatio]")
                assert abs(float(slider.input_value())-1)<1e-8
                slider.focus()
                page.keyboard.press("Home")
                page.wait_for_function("Number(document.querySelector('[data-gyro-meter]').textContent.match(/ハンドル ([0-9]+)/)?.[1])===5 || Number(document.querySelector('[data-gyro-meter]').textContent.match(/ハンドル ([0-9]+)/)?.[1])===6")
                page.keyboard.press("End")
                page.wait_for_function("Number(document.querySelector('[data-gyro-meter]').textContent.match(/ハンドル ([0-9]+)/)?.[1])>=84")
                page.keyboard.press("Home")
                for _ in range(15): page.keyboard.press("ArrowRight")
                assert abs(float(slider.input_value())-1)<1e-8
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
            expect(preview.locator('[data-gyro-meter]')).to_contain_text("ハンドル 0°")
            print("PASS separate wheel tab, near-flat rejection, chosen reclined center, signed live preview and focus")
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
            def expected_steer(angle,gain=1):
                return page.evaluate("([angle,gain])=>{const s=window.__game.car.spec;return Math.max(-1,Math.min(1,-angle*gain/(s.maxSteer*(s.steerRatio||11)*180/Math.PI)));}",[angle,gain])
            def hold(angle,gain=1):
                expected=expected_steer(angle,gain)
                for attempt in range(3):
                    gaps=page.evaluate("qa.gaps()")
                    page.evaluate("(a)=>qa.setAngle(a)",angle)
                    try:
                        page.wait_for_function("([target,tol])=>{const g=window.__game;return g.controls.steeringDebug?.mode==='gyro'&&g.controls.steeringDebug.base===0&&Math.abs(g.car.input.steer-target)<tol;}",arg=[expected,min(.035,max(.008,abs(expected)*.25))],timeout=4000)
                        return page.evaluate("window.__game.car.input.steer")
                    except Exception:
                        receipt=page.evaluate("({status:window.__game.controls.controllerGyro.status(),gaps:qa.gaps(),value:window.__game.car.input.steer})")
                        print("Unsettled wheel point:",angle,gain,expected,receipt)
                        if abs(angle)>=180 or attempt==2 or receipt["status"]!="returnCenter" or receipt["gaps"]<=gaps: raise
                        page.evaluate("qa.setAngle(0)")
                        page.wait_for_function("window.__game.controls.steeringDebug?.mode==='gyro' && Math.abs(window.__game.car.input.steer)<.03")
            if PADDED == "passive":
                for target in (90,0,-90,0):
                    expected=expected_steer(target)
                    for attempt in range(3):
                        result=page.evaluate("""async target=>{
                            const gaps=qa.gaps();
                            await qa.fastRoll(target);
                            return {trace:qa.motionTrace(),gaps:qa.gaps()-gaps};
                        }""",target)
                        try:
                            trace=result["trace"]
                            assert len(trace)>=3 and all(row[1] is not None and abs(row[0]+row[1])<6 for row in trace),result
                            assert abs(trace[-1][2]-expected)<.075,(target,expected,result)
                            page.wait_for_function("target=>{const g=window.__game;return g.controls.steeringDebug?.mode==='gyro'&&g.controls.steeringDebug.base===0&&Math.abs(g.car.input.steer-target)<.075;}",arg=expected,timeout=2500)
                            break
                        except AssertionError:
                            if not result["gaps"] or attempt==2: raise
                            page.evaluate("qa.setAngle(0)")
                            page.wait_for_function("window.__game.controls.steeringDebug?.mode==='gyro' && Math.abs(window.__game.car.input.steer)<.03")
                    print("PASS fast ±600°/s HID angle trace at 1.34 g and actual direct game endpoint:",target)
            for angle in (45,-45):
                tilt_steer=hold(angle)
                assert (tilt_steer*right_stick>0)==(angle>0),(angle,tilt_steer,right_stick)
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
            hold(45)
            print("PASS recovery ignores held tilt after packet pause, then recovers at center without re-pairing")
            if PADDED == "passive":
                page.evaluate("qa.setAngle(0)")
                page.keyboard.press("Escape")
                page.locator("#scrPause [data-go=settings]:visible").click()
                page.locator("#setTabs [data-tab=gyro]").click()
                slider=page.locator("#setBody [data-rk=nsGyroWheelRatio]")
                assert abs(float(slider.input_value())-1)<1e-8
                wheel=page.locator('[data-gyro-wheel]')
                for sign in (1,-1):
                    for angle in (60,120,178,195,250,320,380,440,380,320,250,195,145,100,45,0):
                        page.evaluate("(v)=>qa.setAngle(v)",angle*sign)
                        page.wait_for_function("([target,tol])=>{const w=document.querySelector('[data-gyro-wheel]');return w&&Math.abs(parseFloat(w.style.transform.slice(7))-target)<tol;}",arg=[angle*sign,4],timeout=3500)
                print("PASS actual preview tracks >360°, both signs, through seam and unwind")
                slider.focus()
                page.keyboard.press("Home")
                assert abs(float(slider.input_value())-.25)<1e-8
                page.keyboard.press("End")
                assert abs(float(slider.input_value())-4)<1e-8
                assert page.evaluate("Object.keys(localStorage).some(k=>{try{return JSON.parse(localStorage.getItem(k))?.settings?.nsGyroWheelRatio===4;}catch{return false;}})")
                page.keyboard.press("Escape")
                page.locator("#scrPause [data-act=resume]:visible").click()
                page.evaluate("qa.pad.axes[0]=.20")
                page.wait_for_function("window.__game.controls.device==='gamepad'")
                page.evaluate("qa.pad.axes[0]=0")
                page.wait_for_function("window.__game.controls.steeringDebug?.mode==='gyro' && Math.abs(window.__game.car.input.steer)<.03")
                for angle in (10,25,-10,-25): hold(angle,4)
                print("PASS linear wheel multiplier drives actual road-wheel input and persists")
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

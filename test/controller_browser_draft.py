#!/usr/bin/env python3
"""Fresh local browser only. Hardware is not used or claimed."""
import os, json
from playwright.sync_api import sync_playwright, expect

INIT = "(() => {\n const pad = { id:'QA synthetic standard pad', index:0, mapping:'standard', connected:true, timestamp:0,\n   axes:[0,0,0,0], buttons:Array.from({length:17},()=>({pressed:false,touched:false,value:0})) };\n const effects=[];\n const actuator={effects:['dual-rumble'],playEffect:(type,effect)=>{ effects.push([type,{...effect}]); return Promise.resolve('complete'); }};\n pad.vibrationActuator=actuator;\n Object.defineProperty(navigator,'getGamepads',{value:()=>[pad,null,null,null],configurable:true});\n const wait=ms=>new Promise(r=>setTimeout(r,ms));\n const button=(i,on)=>{Object.assign(pad.buttons[i],{pressed:on,touched:on,value:+on});pad.timestamp=performance.now();};\n const pulse=async i=>{button(i,true);await wait(150);button(i,false);await wait(150);};\n const assert=(p,n)=>{if(!p)throw Error(n);};\n window.__padQA={pad,effects,actuator,button,pulse,wait,assert};\n})();"
RUNTIME = "(async () => {\n const {pad,effects,actuator,button,pulse,wait,assert}=window.__padQA;\n const {car,settings,controls,camera}=window.__game;\n assert(settings.auto && car.auto,'start in AT');\n const shifts=[];\n const shift=car.paddleShift;\n car.paddleShift=function(d){shifts.push(d);return shift.call(this,d);};\n try {\n  for(const i of [5,4,0,2]) await pulse(i);\n  assert(JSON.stringify(shifts)==='[1,-1]','RB/LB only, correct signs and single edges');\n  assert(settings.auto && car.auto,'paddles leave AT selected');\n } finally {car.paddleShift=shift;}\n button(1,true);await wait(150);\n assert(controls.raw.handbrake===1,'B handbrake');\n button(1,false);await wait(150);\n assert(controls.raw.handbrake===0,'B releases');\n button(11,true);await wait(150);\n assert(!controls.lookHeld,'R3 no longer rear');\n button(11,false);\n const cam=()=>({q:camera.quaternion.clone(),p:camera.position.clone()});\n const before=cam();\n pad.axes[2]=1;await wait(450);const right=cam();\n assert(controls.viewStick?.x===1 && right.q.angleTo(before.q)>.5,'right stick changes native camera');\n pad.axes[2]=0;pad.axes[3]=1;await wait(450);const rear=cam();\n assert(controls.viewStick?.y===1 && rear.q.angleTo(right.q)>.5,'rear stick changes native camera');\n pad.axes[3]=0;await wait(650);\n assert(!controls.viewStick && cam().q.angleTo(before.q)<.35,'release returns camera');\n // Fixed non-saturated stimulus. Keep the car still/off curb. Only the strong component is used for scale comparison.\n const own=Object.getOwnPropertyDescriptor(car,'wallHit');\n Object.defineProperty(car,'wallHit',{configurable:true,get:()=>.20,set(){}});\n try {\n  // Keep last device gamepad without using pedals.\n  pad.axes[0]=.25;await wait(100);pad.axes[0]=0;\n  for(const [level,expected] of [['off',null],['weak',.2],['standard',.4],['strong',.6]]){\n   settings.rumble=level;await wait(140);effects.length=0;await wait(250);\n   if(expected===null) assert(effects.length===0,'Off does not pulse');\n   else assert(effects.length>0 && effects.every(([type,e])=>type==='dual-rumble'&&e.duration===100&&Math.abs(e.strongMagnitude-expected)<1e-7),level);\n  }\n  delete pad.vibrationActuator;await wait(180);pad.vibrationActuator=actuator;\n  const original=actuator.playEffect;\n  actuator.playEffect=()=>Promise.reject(new Error('QA expected rejection'));await wait(180);actuator.playEffect=original;\n } finally {\n  delete car.wallHit;if(own)Object.defineProperty(car,'wallHit',own);\n  settings.rumble='standard';pad.axes.fill(0);\n }\n return 'runtime synthetic Gamepad and mocked actuator PASS';\n})();"

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome", chromium_sandbox=True)
    ctx = browser.new_context(service_workers="block", viewport={"width": 1280, "height": 800})
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith("http://127.0.0.1:8765/") else (r.fulfill(status=200,content_type="text/css",body="") if r.request.url.startswith("https://fonts.googleapis.com/css2?") else r.abort()))
    ctx.add_init_script(INIT)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        page.goto("http://127.0.0.1:8765/?physics=mf&q=low", wait_until="domcontentloaded")
        def launch(action): return page.locator('#launch [data-launch="' + action + '"]:visible').first
        launch("settings").click()
        page.locator("#launch [data-setting=quality]").select_option("low")
        launch("settings").click()
        launch("mode:timeattack").click()
        launch("step:1").click()
        launch("course:sugo").click()
        launch("step:2").click()
        launch("car:TOY_86").click()
        launch("start").click()
        page.wait_for_function("window.__game?.car && window.__game?.ui", timeout=120_000)
        if page.locator('#scrTitle [data-go=drive]:visible').count():
            page.locator('#scrTitle [data-go=drive]:visible').first.click()
        page.wait_for_function("!window.__game.ui.isOpen()", timeout=20_000)
        print(page.evaluate(RUNTIME))
        page.keyboard.down("KeyV")
        page.wait_for_function("window.__game.controls.lookHeld === true")
        page.keyboard.up("KeyV")
        page.wait_for_function("window.__game.controls.lookHeld === false")
        page.keyboard.press("KeyE")
        page.wait_for_function("window.__game.car.auto === false")
        assert not errors, errors
        print("Trusted keyboard V/KeyE PASS; no page errors")
    except BaseException:
        page.screenshot(path="controller-browser-failure.png", full_page=True)
        print(json.dumps({"errors": errors, "url": page.url, "text": page.locator("body").inner_text()[:2400]}, ensure_ascii=False))
        raise
    finally:
        browser.close()


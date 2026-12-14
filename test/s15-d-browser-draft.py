#!/usr/bin/env python3
"""Chromium native S15 exhaust-only scope check; run from the exact candidate checkout."""
import json, os, sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
assert (root / "src/game/enginesound/s15-tail-path.js").is_file()
class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass
server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(root)))
Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}"
script = r"""async () => {
  const {mechWorkletMain}=await import('/src/game/enginesound/mech.js');
  const {MECH}=await import('/src/game/enginesound/mechpresets.js');
  const {EXHAUST_IRS}=await import('/src/game/enginesound/irs.js');
  const {connectCabinTransfer}=await import('/src/game/enginesound/cabin.js');
  const ok=(value,message)=>{if(!value)throw Error(message);};
  const near=(v,w,t,m)=>ok(Math.abs(v-w)<=t,`${m}: ${v}, expected ${w} ± ${t}`);
  const rms=(a,lo=0,hi=a.length)=>Math.sqrt(a.slice(lo,hi).reduce((s,x)=>s+x*x,0)/(hi-lo));
  const delta=(a,b,lo,hi)=>{let p=0;for(let i=lo;i<hi;i++)p=Math.max(p,Math.abs(a[i]-b[i]));return p;};
  const result={};
  const wide=2.46, chase=4.19, choose=(mode,metres)=>({mode,metres});
  for(const sr of [44100,48000]){
    const dur=1.5,n=sr*dur, tSwitch=.60, tOff=1.03, ir=EXHAUST_IRS.D;
    const bytes=atob(ir.b64), irN=bytes.length>>1, irBuf=new Float32Array(irN);
    for(let i=0;i<irN;i++){
      let v=bytes.charCodeAt(2*i)|(bytes.charCodeAt(2*i+1)<<8);if(v>32767)v-=65536;
      irBuf[i]=v/32767*ir.scale*.8*Math.min(1,ir.sr/sr);
    }
    const ictx=new OfflineAudioContext(1,Math.ceil(irN*sr/ir.sr),sr);
    const iSrc=ictx.createBufferSource(); iSrc.buffer=ictx.createBuffer(1,irN,ir.sr);iSrc.buffer.copyToChannel(irBuf,0);
    iSrc.connect(ictx.destination);iSrc.start();
    const D=await iCtxRender(ictx);
    async function iCtxRender(c){return c.startRendering();}
    const impulse=new Float32Array(n);
    for(let i=-40;i<=40;i++)impulse[.2*sr+i]=Math.exp(-.5*(i/8)**2);
    async function render(mode,stems,lane='tail'){
      const ctx=new OfflineAudioContext(2,n,sr), tail=ctx.createConvolver();
      tail.normalize=false;tail.buffer=D;
      const src=(channels,dst)=>{
        const node=ctx.createBufferSource();node.buffer=ctx.createBuffer(channels.length,n,sr);
        channels.forEach((x,i)=>node.buffer.copyToChannel(x,i));node.connect(dst);node.start();
      };
      const dry=ctx.createGain(),inlet=ctx.createGain(),camLP=ctx.createBiquadFilter();
      camLP.type='lowpass';camLP.frequency.value=18000;camLP.Q.value=.5;camLP.connect(ctx.destination);
      let feed=tail;
      if(['gain-only','delay-only','chase-reference'].includes(mode)){
        const dn=ctx.createDelay(mode==='chase-reference'?25/343:.05), gn=ctx.createGain();
        dn.delayTime.setValueAtTime(mode==='gain-only'?0:chase/343,0);
        gn.gain.setValueAtTime(mode==='delay-only'?1:wide/chase,0);
        tail.connect(dn).connect(gn);feed=gn;
      }
      const receiver=connectCabinTransfer(ctx,feed,dry,camLP,inlet);
      if(lane==='tail')src([stems[0],stems[1]],tail);
      if(lane==='dry')src([stems[2]],dry);
      if(lane==='inlet')src([stems[3]],inlet);
      if(['wide','chase','switch','off','reenter'].includes(mode))receiver.applyS15Tail(mode==='chase'?choose('CHASE',chase):choose('WIDE',wide),0);
      let holds=[];
      if(mode==='switch'||mode==='off'||mode==='reenter')holds.push(ctx.suspend(tSwitch).then(()=>{
        receiver.applyS15Tail(choose('CHASE',chase),ctx.currentTime);ctx.resume();
      }));
      if(mode==='off'||mode==='reenter')holds.push(ctx.suspend(tOff).then(()=>{
        receiver.applyS15Tail(null,ctx.currentTime);ctx.resume();
      }));
      if(mode==='off')holds.push(ctx.suspend(1.11).then(()=>{
        receiver.applyS15Tail(null,ctx.currentTime);ctx.resume();
      }));
      if(mode==='reenter')for(const time of [1.055,1.12])holds.push(ctx.suspend(time).then(()=>{
        receiver.applyS15Tail(choose('CHASE',chase),ctx.currentTime);ctx.resume();
      }));
      const out=await ctx.startRendering();await Promise.all(holds);
      return [out.getChannelData(0),out.getChannelData(1)];
    }
    const [b,w,c,gainOnly,delayOnly,chaseRef]=await Promise.all(['base','wide','chase','gain-only','delay-only','chase-reference'].map(m=>render(m,[impulse,impulse])));
    // Absolute threshold onset is amplitude dependent. Measure normalized energy centroid
    // as well as matching the independently wired native delay's complete waveform.
    const onset=a=>a.findIndex(x=>Math.abs(x)>1e-5);
    const centroid=a=>{let sum=0, moment=0;for(let i=0;i<a.length;i++){const e=a[i]*a[i];sum+=e;moment+=i*e;}return moment/sum;};
    const measured=a=>(centroid(a)-centroid(b[0]))/sr;
    const level=a=>20*Math.log10(rms(a)/rms(b[0]));
    const delays=[measured(w[0]),measured(c[0])], gains=[level(w[0]),level(c[0])];
    const pressure=wide/chase;
    const onsetSamples=[w[0],c[0],gainOnly[0],delayOnly[0]].map(a=>onset(a)-onset(b[0]));
    const delayRef=measured(delayOnly[0]);
    let referenceResidual=0, postFilterResidual=0, referencePeak=0, rss=0, energy=0;
    for(let i=0;i<n;i++){
      const e=c[0][i]-chaseRef[0][i];
      referenceResidual=Math.max(referenceResidual,Math.abs(e));
      postFilterResidual=Math.max(postFilterResidual,Math.abs(c[0][i]-pressure*delayOnly[0][i]));
      referencePeak=Math.max(referencePeak,Math.abs(chaseRef[0][i]));
      rss+=e*e;energy+=chaseRef[0][i]**2;
    }
    console.log(JSON.stringify({sr,onsetSamples,centroidDelaysSamples:delays.map(v=>v*sr),delayRefSamples:delayRef*sr,referenceResidual,postFilterResidual,referencePeak,relativePeak:referenceResidual/referencePeak,relativeRMS:Math.sqrt(rss/energy)}));
    near(delayRef,chase/343,1.5/sr,'independent native CHASE delay');
    near(referenceResidual,0,2e-6,'CHASE matches independent native delay + gain');
    near(delays[0],wide/343,1.5/sr,'WIDE delay');
    near(delays[1],chase/343,1.5/sr,'CHASE delay');
    near(gains[0],0,.06,'WIDE pressure');
    near(gains[1],20*Math.log10(pressure),.06,'CHASE pressure');
    ok(Math.abs(delays[1])>100/sr && Math.abs(delays[1]-2*chase/343)>.010,'delay negative controls');
    ok(Math.abs(gains[1])>4 && Math.abs(gains[1]-2*20*Math.log10(pressure))>4,'gain negative controls');
    near(measured(gainOnly[0]),0,1.5/sr,'native gain-only delay');
    near(level(gainOnly[0]),20*Math.log10(pressure),.06,'native gain-only pressure');
    near(level(delayOnly[0]),0,.06,'native delay-only pressure');
    result[sr]={impulseDelaysMs:delays.map(x=>x*1000),impulseGainDB:gains,onsetSamples,delayRefSamples:delayRef*sr,referenceResidual};
    for(const div of [1,2]){
      const c=new OfflineAudioContext(5,n,sr);
      // A fast OfflineAudioContext can finish before a main-to-worklet MessagePort
      // message is serviced. Give only the fixture the exact preset at construction.
      const workletSource='((registerProcessor)=>{('+mechWorkletMain.toString()+')();})((name,Native)=>globalThis.registerProcessor(name,class extends Native{constructor(options){super(options);this.dsp.setPreset(options.processorOptions.qaPreset);}}));';
      const url=URL.createObjectURL(new Blob([workletSource],{type:'text/javascript'}));
      await c.audioWorklet.addModule(url);URL.revokeObjectURL(url);
      const qaPreset={...MECH.I4_TURBO(),redline:7800,idle:900,levelMax:24};
      const src=new AudioWorkletNode(c,'engine-mech',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[5],processorOptions:{div,qaPreset}});
      let err;src.onprocessorerror=e=>err=e.type;
      src.parameters.get('rpm').setValueAtTime(3600,0);
      src.parameters.get('rpm').linearRampToValueAtTime(4900,1.35);
      src.parameters.get('load').value=.8;src.parameters.get('throttle').value=.75;src.parameters.get('boost').value=.67;
      src.connect(c.destination);
      const out=await c.startRendering();
      const stems=Array.from({length:5},(_,i)=>out.getChannelData(i));
      ok(!err && rms(stems[0])>1e-5 && stems[0].every(Number.isFinite), `worklet tail sr=${sr} div=${div} rms=${rms(stems[0])} error=${err??'none'}`);
      const [base,wideOnly,chaseOnly,sw,off,reenter]=await Promise.all(['base','wide','chase','switch','off','reenter'].map(m=>render(m,stems)));
      const frame=t=>Math.round(t*sr);
      const tr=[0,1].map(i=>[
        delta(wideOnly[i],sw[i],frame(.2),frame(.59)),
        delta(chaseOnly[i],sw[i],frame(.75),frame(1.01)),
        delta(base[i],off[i],frame(1.12),frame(1.42)),
        delta(off[i],reenter[i],frame(1.055),frame(1.10)),
        delta(chaseOnly[i],reenter[i],frame(1.24),frame(1.42))
      ]);
      for(const row of tr)for(const d of row)near(d,0,4e-6,'native steady/replay receiver isolation');
      let switchSlope=0, offSlope=0, steadySlope=0;
      for(let i=frame(.5);i<frame(1.24);i++){
        const max=(x)=>Math.max(...x.map(y=>Math.abs(y[i]-y[i-1])));
        if(i>=frame(.58)&&i<frame(.68))switchSlope=Math.max(switchSlope,max(sw));
        if(i>=frame(1.00)&&i<frame(1.20))offSlope=Math.max(offSlope,max(off),max(reenter));
        steadySlope=Math.max(steadySlope,max(base),max(wideOnly),max(chaseOnly));
      }
      // Matched trajectory slope budget: flag significantly larger steps, not all audible combing.
      ok(switchSlope<1.25*steadySlope,'camera transition slope exceeds matched natural source budget');
      for(const lane of ['dry','inlet']){
        const [pre,after]=await Promise.all([render('base',stems,lane),render('off',stems,lane)]);
        for(const ch of [0,1])near(delta(pre[ch],after[ch],0,n),0,0,'unchanged '+lane+' input');
      }
      result[sr][div===1?'normal':'lite']={tr,switchSlope,offSlope,steadySlope,replayExitOverBudget:offSlope>=1.25*steadySlope};
    }
  }
  return result;
}"""
try:
    with sync_playwright() as p:
        options = {"headless": True, "chromium_sandbox": True}
        if exe := os.getenv("CHROMIUM_EXECUTABLE"):
            options["executable_path"] = exe
        else:
            options["channel"] = "chrome"
        browser = p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'], **options)
        context = browser.new_context()
        context.route("**/*", lambda r: r.continue_() if r.request.url.startswith(url + "/") else r.abort())
        page = context.new_page()
        page.goto(url + "/src/game/enginesound/s15-tail-path.js", wait_until="domcontentloaded")
        page.on('console', lambda msg: print('browser:', msg.text, flush=True))
        result = page.evaluate(script)
        print(json.dumps(dict(browser=browser.version, findings=result), indent=2))
        for sample_rate in result.values():
            for mode in ("normal", "lite"):
                assert not sample_rate[mode]["replayExitOverBudget"], "hard bypass caused excess impulse on exit"
        if len(sys.argv) > 2:
            dist = Path(sys.argv[2]).resolve()
            assert (dist / 'index.html').is_file(), "pass a production sh ./build.sh dist"
            game_server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(dist)))
            Thread(target=game_server.serve_forever, daemon=True).start()
            game_url = f"http://127.0.0.1:{game_server.server_port}"
            try:
                for mode in ("mech", "lite"):
                    live = browser.new_context(viewport={"width": 960, "height": 640})
                    live.route("**/*", lambda r: r.continue_() if r.request.url.startswith(game_url + "/") else r.abort())
                    pg = live.new_page()
                    errors = []
                    pg.on("pageerror", lambda e: errors.append(str(e)))
                    prefs = json.dumps({"settings": {"engineSynth": mode, "camera": 0, "camVer": 2, "post": False, "quality": "low"}})
                    pg.add_init_script("localStorage.setItem('kirishima_v2', JSON.stringify(" + prefs + "));")
                    pg.goto(game_url + "/?physics=mf&q=low&car=none", wait_until="domcontentloaded")
                    for action in ("mode:timeattack","step:1","course:kirishima","step:2","car:NIS_S15","start"):
                        selector=pg.locator("button[data-launch='" + action + "']:visible:enabled").first
                        # Automatic panel advance can make the already-satisfied step button redundant.
                        if action.startswith("step:"):
                            optional=pg.locator("button[data-launch='" + action + "'][aria-current='step']")
                            if optional.count():
                                continue
                        selector.click(timeout=30000)
                    pg.wait_for_function("window.__game?.audio.receiver && __game.audio.ctx.state==='running' && __game.audio.conv.buffer", timeout=60000)
                    pg.evaluate("""() => {const a=__game.audio, rx=a.receiver, orig=rx.applyS15Tail;window._qa={args:null,rx,sim:a.sim};rx.applyS15Tail=function(v,t){_qa.args=v;return orig.call(rx,v,t);};}""")
                    for camera,want in ((0,'WIDE'),(1,'CHASE'),(4,None),(5,None),(0,'WIDE')):
                        pg.evaluate("(m)=>__game.settings.camera=m", camera)
                        pg.wait_for_function("""([m,w])=>__game.settings.camera===m && (_qa.args?.mode??null)===w &&
                           (w===null || (Number.isFinite(_qa.args.metres)&&_qa.args.metres>.75)) && _qa.sim===__game.audio.sim""",
                           arg=[camera,want],timeout=12000)
                    pg.evaluate("""()=>{const ctl=__game.controls;
                      window._orbitQA={method:ctl.pads,pad:{id:'QA synthetic standard pad',index:0,connected:true,mapping:'standard',
                        axes:[0,0,1,0],buttons:Array.from({length:17},()=>({pressed:false,value:0}))}};
                      ctl.pads=()=>[_orbitQA.pad];}""")
                    try:
                        pg.wait_for_function("__game.controls.viewStick?.x===1 && (_qa.args?.mode??null)===null", timeout=12000)
                    except Exception:
                        print("synthetic orbit diagnostic:", pg.evaluate("({stick:__game.controls.viewStick,mode:_qa.args?.mode??null})"), flush=True)
                        raise
                    pg.evaluate("window._orbitQA.pad.axes[2]=0")
                    pg.wait_for_function("!__game.controls.viewStick && _qa.args?.mode==='WIDE'", timeout=12000)
                    pg.evaluate("__game.controls.pads=_orbitQA.method; delete window._orbitQA")
                    pg.evaluate("""()=>{const game=__game, N=60,g=new Float32Array(N*8),x=new Float32Array(N*4);
                      for(let i=0;i<N;i++){const p=game.world.track.poseAt(game.world.track.layout.spawnS+i*.6);
                        g.set([p.x,p.y+.52,p.z,0,Math.sin(.5*p.yaw),0,Math.cos(.5*p.yaw),0],i*8);
                        x.set([3400+i*5,.6,18,0],i*4);}
                      game.setReplay({g,x,time:N/30});game.startReplay('last');}""")
                    pg.wait_for_function("document.body.classList.contains('replay') && _qa.args===null",timeout=12000)
                    assert not errors and pg.evaluate("__game.audio.irId==='D' && !__game.audio._wd?.err"), errors
                    print("S15 live runtime WIDE/CHASE/front/replay gate PASS:",mode)
                    live.close()
            finally:
                game_server.shutdown()
                game_server.server_close()
        browser.close()
finally:
    server.shutdown()
    server.server_close()

"""Builds are rendered in Chrome through the real race launcher; no published preview."""
import base64
import json
import os
import re
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageStat
from playwright.sync_api import sync_playwright

OUT = Path(os.environ["RR_DAYLIGHT_OUT"])
OUT.mkdir(exist_ok=True)
BASE = "http://127.0.0.1:8765"
VIEW = """({offset,distance,height,lateral,aim,angle})=>{
 const {renderer:r,scene,camera:cam,world}=window.__game,t=world.track;
 const s=t.layout.startS+offset, p=t.poseAt(s-distance,lateral), q=t.poseAt(s+aim,0);
 cam.position.set(p.x,p.y+height,p.z);cam.lookAt(q.x,q.y+angle,q.z);cam.fov=62;cam.updateProjectionMatrix();
 const sky=scene.userData.sky, sun=scene.children.find(o=>o.isDirectionalLight);
 const dir=sky.material.uniforms.sunPosition.value.clone().normalize();
 const f=cam.getWorldDirection(dir.clone()); f.y=0; f.normalize();
 const ext=sun.userData.ext, tex=(2*ext)/sun.shadow.mapSize.x;
 const c=f.clone().multiplyScalar(ext*.55).add(cam.position);
 const sr=dir.clone().cross(dir.clone().set(0,1,0)).normalize(), su=sr.clone().cross(dir).normalize();
 c.addScaledVector(sr,Math.round(c.dot(sr)/tex)*tex-c.dot(sr));
 c.addScaledVector(su,Math.round(c.dot(su)/tex)*tex-c.dot(su));
 sun.target.position.copy(c);sun.position.copy(c).addScaledVector(dir,700);
 r.shadowMap.needsUpdate=true;
 r.render(scene,cam);
 const shader=sky.material.fragmentShader;
 const match=shader.match(/float fbm\\s*\\([^]*?i < (\\d+);/);
 return {course:t.layout.id,style:shader.includes('cumulusBase'),octaves:match&&Number(match[1]),sun:sun.intensity,
    fill:scene.environmentIntensity,fog:scene.fog.density,render:{...r.info.render},memory:{...r.info.memory},
    camera:[p.x,p.y+height,p.z,q.x,q.y+angle,q.z],png:r.domElement.toDataURL('image/png').split(',')[1]};
}"""
CASES = {
 'sugo-low': ('sugo','low',dict(offset=980,distance=170,height=59,lateral=31,aim=95,angle=20)),
 'suzuka-mid': ('suzuka','mid',dict(offset=743,distance=6,height=1.3,lateral=1.1,aim=26,angle=1.75)),
}
meta={}
with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",headless=True,chromium_sandbox=True,args=["--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"])
    for key,(course,quality,view) in CASES.items():
        for variant in ('baseline','candidate'):
            pg=b.new_page(viewport={"width":900,"height":506},device_scale_factor=1)
            errors=[]
            pg.on('pageerror',lambda e:errors.append(str(e)))
            pg.on('console',lambda m: errors.append(m.text) if m.type=='error' and re.search(r'Shader|VALIDATE_STATUS|launch failed|WebGL',m.text,re.I) else None)
            payload=json.dumps({"course":course,"quality":quality,"post":False})
            pg.add_init_script("localStorage.setItem('kirishima_v2',JSON.stringify({settings:"+payload+"}));Math.random=(()=>{let a=617288;return()=>{a=(1664525*a+1013904223)>>>0;return a/4294967296}})();")
            pg.goto(f"{BASE}/{variant}/index.html?q={quality}",wait_until="domcontentloaded",timeout=90000)
            for act in ["mode:timeattack","step:1",f"course:{course}","step:2","car:NIS_S15","start"]:
                if act.startswith("step:") and pg.locator('button[data-launch="'+act+'"][aria-current="step"]').count(): continue
                pg.locator('button[data-launch="'+act+'"]:visible:enabled').first.click(timeout=30000)
            pg.wait_for_function("window.__game?.world?.track && window.__game?.scene?.userData?.sky",timeout=120000)
            pg.evaluate("window.requestAnimationFrame=()=>0")
            data=pg.evaluate(VIEW,view)
            path=OUT/f"{key}-{variant}.png"
            path.write_bytes(base64.b64decode(data.pop('png')))
            exp=(2 if quality=='low' else 3) if variant=='candidate' else 4
            assert not errors and data['course']==course and data['style'] and data['octaves']==exp,(key,variant,data,errors)
            assert data['render']['calls']>10 and path.stat().st_size>20000,(key,variant,data)
            meta[(key,variant)]=data
            print(key,variant,json.dumps(data),flush=True)
            pg.close()
    b.close()

fontpath='/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
font=ImageFont.truetype(fontpath,24,index=0)
for key,(course,quality,view) in CASES.items():
    images=[Image.open(OUT/f"{key}-{v}.png").convert('RGB') for v in ('baseline','candidate')]
    a,b=images
    data0,data1=[meta[(key,v)] for v in ('baseline','candidate')]
    assert data0['camera']==data1['camera'],(key,data0['camera'],data1['camera'])
    assert data0['render']['calls']==data1['render']['calls'],(key,data0['render'],data1['render'])
    assert a.size==b.size,(key,a.size,b.size)
    diff=ImageStat.Stat(ImageChops.difference(a,b)).mean
    assert max(diff)>1,(key,diff)
    w,h=a.size
    combined=Image.new('RGB',(w*2+18,h+52),'#111d2b')
    draw=ImageDraw.Draw(combined)
    for i,(im,label) in enumerate(zip(images,['現行 main','自然光案 #8（未公開）'])):
        x=i*(w+18)
        draw.text((x+16,9),f"{label}  ·  {course.upper()} / {quality.upper()}",fill='#edf2f7',font=font)
        combined.paste(im,(x,52))
    combined.save(OUT/f"REAL-RACING-{course}-daylight-compare.png")
    print(key,"mean RGB delta",diff,"matched draw calls",data0['render']['calls'],flush=True)

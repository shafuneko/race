// Switch Pro Bluetooth framing: Chromium nintendo_controller.cc and Linux hid-nintendo.c.
export const switchFilter=Object.freeze({vendorId:0x057e,productId:0x2009});
export function matches(d,f){return d.vendorId===f.vendorId&&d.productId===f.productId;}
export function switchDescriptor(d){
  const input=[], output=[];
  function walk(c){input.push(...c.inputReports);output.push(...c.outputReports);c.children.forEach(walk);}
  d.collections.forEach(walk);
  const has=(arr,id,bits)=>arr.some(r=>r.reportId===id&&r.items.reduce((s,i)=>s+i.reportSize*i.reportCount,0)===bits);
  return has(input,0x30,384)&&has(output,1,376);
}
export function switchSample(e){
  const d=e.data;
  if(e.reportId!==0x30||!(d instanceof DataView)||d.byteLength!==48)return null;
  return {acc:[36,38,40].map(i=>d.getInt16(i,true)),gyro:[42,44,46].map(i=>d.getInt16(i,true)*(Math.PI/180)/16.384),tick:d.getUint8(0)};
}
export async function enableSwitch(d, options={}){
  if (!matches(d,switchFilter))return false;
  let seq=0;
  const observe=typeof options.observe==='function'?options.observe:async()=>false;
  function command(id,value){
    const payload=new Uint8Array(47);payload.set([seq++,0,1,0x40,0x40,0,1,0x40,0x40,id,value]);
    return new Promise(resolve=>{
      function end(ok){clearTimeout(timer);d.removeEventListener('inputreport',reply);resolve(ok);}
      function reply(e){if(e.device===d&&e.reportId===0x21&&e.data.byteLength>=14&&e.data.getUint8(13)===id)end((e.data.getUint8(12)&0x80)!==0);}
      const timer=setTimeout(()=>end(false),900);
      d.addEventListener('inputreport',reply);
      try{d.sendReport(1,payload).catch(()=>end(false));}catch{end(false);}
    });
  }
  if(options.passiveFirst && await observe(450)) return true;
  // A proven passive stream needs no output-report permission or layout.
  if (!d.opened || !switchDescriptor(d)) return false;
  const imu=await command(0x40,1);
  if (options.passiveFirst && await observe(120)) return true;
  if (!imu || !d.opened) return false;
  const full=await command(0x03,0x30);
  return options.passiveFirst ? await observe(650) : full;
}
// Existing report modes and ACK availability can differ between successive WebHID opens.
export async function openSwitchStream(d){
  let recent=[], notify=()=>{};
  function input(e){
    if(e.device!==d)return;
    const s=switchSample(e);
    if(!s)return;
    const m=Math.hypot(...s.acc);
    if(m<128||m>40000||Math.hypot(...s.gyro)>60||recent.at(-1)?.tick===s.tick)return;
    const now=performance.now();
    recent=recent.filter(x=>now-x.now<300);
    if (recent.some(x=>x.tick===s.tick)) return;
    recent.push({now,tick:s.tick});
    if(recent.length>=3)notify();
  }
  function observe(ms){
    const live=()=>recent.filter(x=>performance.now()-x.now<300).length>=3;
    if(live())return Promise.resolve(true);
    return new Promise(resolve=>{
      const timer=setTimeout(()=>{notify=()=>{};resolve(live());},ms);
      notify=()=>{if(live()){clearTimeout(timer);notify=()=>{};resolve(true);}};
    });
  }
  d.addEventListener('inputreport',input);
  try{return await enableSwitch(d,{passiveFirst:true,observe});}
  finally{d.removeEventListener('inputreport',input);}
}
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const mag=a=>Math.hypot(...a);
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
export function switchProjection(core,now=()=>performance.now()){
  let neutral, right, axis, tangent, norm, last;
  let phase='neutralPrompt';
  function reset(){neutral=right=axis=tangent=norm=last=undefined;phase='neutralPrompt';core.reset();}
  function suspend(){reset();core.suspend();}
  function capture(){
    if(!last||now()<last.at||now()-last.at>100||last.n<10||last.at-last.since<120)return false;
    if(phase==='neutralPrompt'){neutral=last.g;norm=last.norm;right=axis=tangent=undefined;last=undefined;phase='rightPrompt';return true;}
    if(phase==='rightPrompt'){
      right=last.g;const angle=Math.acos(Math.max(-1,Math.min(1,dot(neutral,right))));
      if(angle<.26||angle>1.25||Math.abs(last.norm/norm-1)>.15)return false;
      axis=cross(neutral,right).map(v=>v/Math.sin(angle));tangent=cross(axis,neutral);
      // Finish at center; seed the unchanged filter only after returning to neutral.
      phase='returnCenter';return true;
    }
    return false;
  }
  function update(s,t){
    const m=mag(s.acc);
    if (!m)return;
    const g=s.acc.map(v=>v/m);
    if(phase==='neutralPrompt'||phase==='rightPrompt'){
      let stable=last&&t>last.at&&t-last.at<100&&dot(last.g,g)>.9995&&Math.abs(last.norm/m-1)<.05;
      last={g,norm:m,at:t,since:stable?last.since:t,n:stable?last.n+1:1};return;
    }
    const x=dot(s.acc,tangent)/norm,y=dot(s.acc,neutral)/norm,z=dot(s.acc,axis)/norm;
    if(phase==='returnCenter'&&core.status()!=='ready'&&(Math.abs(Math.atan2(x,y))>.08||Math.abs(z)>.28))return;
    core.update({acc:[x,y,z],gyro:[0,0,-dot(s.gyro,axis)],tick:s.tick},t);
  }
  return {reset,suspend,capture,update,sample:core.sample,status:()=>phase==='returnCenter'?(core.status()==='neutral'?'returnCenter':core.status()):phase};
}

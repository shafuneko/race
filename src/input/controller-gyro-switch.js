// Switch Pro Bluetooth framing: Chromium nintendo_controller.cc and Linux hid-nintendo.c.
export const switchFilter=Object.freeze({vendorId:0x057e,productId:0x2009});
export function matches(d,f){return d.vendorId===f.vendorId&&d.productId===f.productId;}
export function descriptorSummary(d){
  const input=[], output=[];
  function walk(c){input.push(...c.inputReports);output.push(...c.outputReports);c.children.forEach(walk);}
  d.collections.forEach(walk);
  const sizes=(arr,id)=>arr.filter(r=>r.reportId===id).map(r=>r.items.reduce((s,i)=>s+i.reportSize*i.reportCount,0)).slice(0,8);
  return { input30:sizes(input,0x30), output01:sizes(output,1) };
}
export function switchDescriptor(d){
  const s=descriptorSummary(d);return s.input30.includes(384)&&s.output01.includes(376);
}
// Windows may expose the 48-byte Nintendo payload followed by collection padding.
export function paddedSwitchInput(d){
  if(!matches(d,switchFilter))return false;
  const {input30,output01}=descriptorSummary(d);
  return input30.length===1&&input30[0]===2888&&output01.length===1&&output01[0]===384;
}
export function switchSample(e,padded=false){
  const d=e.data;
  if(e.reportId!==0x30||!(d instanceof DataView)||(d.byteLength!==48&&!(padded&&d.byteLength===361)))return null;
  return {acc:[36,38,40].map(i=>d.getInt16(i,true)),gyro:[42,44,46].map(i=>d.getInt16(i,true)*(Math.PI/180)/16.384),tick:d.getUint8(0)};
}
export async function enableSwitch(d, options={}){
  if (!matches(d,switchFilter))return false;
  let seq=0, outputLength=47;
  const observe=typeof options.observe==='function'?options.observe:async()=>false;
  function command(id,value){
    const payload=new Uint8Array(outputLength);payload.set([seq++,0,1,0x40,0x40,0,1,0x40,0x40,id,value]);
    return new Promise(resolve=>{
      let done=false;
      function end(ok,outcome){if(done)return;done=true;clearTimeout(timer);d.removeEventListener('inputreport',reply);options.outcome?.(id,outcome);resolve(ok);}
      function reply(e){if(e.device===d&&e.reportId===0x21&&e.data.byteLength>=14&&e.data.getUint8(13)===id){const ok=(e.data.getUint8(12)&0x80)!==0;end(ok,ok?'ACK':'NACK');}}
      const timer=setTimeout(()=>end(false,'timeout'),900);
      d.addEventListener('inputreport',reply);
      try{d.sendReport(1,payload).catch(()=>end(false,'send failed'));}catch{end(false,'send failed');}
    });
  }
  options.phase?.('passive');
  if(options.passiveFirst && await observe(450)) return true;
  // A proven passive stream needs no output-report permission or layout.
  if (!d.opened) return false;
  if (options.sawPadded?.() && paddedSwitchInput(d)) outputLength=48;
  else if (!switchDescriptor(d)) return false;
  options.phase?.('40');
  const imu=await command(0x40,1);
  if (options.passiveFirst && await observe(120)) return true;
  if (!imu || !d.opened) return false;
  options.phase?.('03');
  const full=await command(0x03,0x30);
  return options.passiveFirst ? await observe(650) : full;
}
// Existing report modes and ACK availability can differ between successive WebHID opens.
export async function openSwitchStream(d,receipt,prepare){
  const padded=paddedSwitchInput(d);
  let recent=[], notify=()=>{}, phase='open', sawPadded=false;
  function input(e){
    if(e.device!==d)return;
    if(receipt){const key=phase+':0x'+e.reportId.toString(16)+'/'+e.data.byteLength;const r=receipt.reports;if(key in r||Object.keys(r).length<16)r[key]=(r[key]||0)+1;}
    const reject=key=>{if(receipt)receipt[key]++;};
    if(padded&&e.reportId===0x30&&e.data instanceof DataView&&e.data.byteLength===361)sawPadded=true;
    const s=switchSample(e,padded);
    if(!s){if(e.reportId===0x30)reject('shape');return;}
    const m=Math.hypot(...s.acc);
    if(!m&&!Math.hypot(...s.gyro)){reject('zero');return;}
    if(m<128||m>40000){reject('accel');return;}
    if(Math.hypot(...s.gyro)>60){reject('gyro');return;}
    if(recent.at(-1)?.tick===s.tick){reject('duplicate');return;}
    const now=performance.now();
    recent=recent.filter(x=>now-x.now<300);
    if (recent.some(x=>x.tick===s.tick)){reject('duplicate');return;}
    if(receipt)receipt.valid++;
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
  try{
    if(receipt)receipt.descriptor=descriptorSummary(d);
    if(prepare&&!await prepare())return false;
    return await enableSwitch(d,{passiveFirst:true,observe,sawPadded:()=>sawPadded,phase:value=>{phase=value;},outcome:(id,value)=>{if(receipt)receipt.commands[id]=value;}});
  }
  finally{d.removeEventListener('inputreport',input);}
}
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const mag=a=>Math.hypot(...a);
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
export function switchProjection(core,now=()=>performance.now()){
  // Nintendo Pro raw axes: +X triggers, +Y left, +Z toward the player through buttons.
  // Linux hid-nintendo.c 7acf90fe, axis convention at lines 1549–1557.
  // In wheel posture a right turn is clockwise viewed from +Z. Gravity in body
  // coordinates rotates oppositely, so convert that positive phase to car-right.
  const axis=[0,0,1];
  let neutral, tangent, norm, neutralZ, last;
  let phase='neutralPrompt';
  function reset(){neutral=tangent=norm=neutralZ=last=undefined;phase='neutralPrompt';core.reset();}
  let needsExplicitCenter=false;
  function suspend(){if(!neutral||needsExplicitCenter){reset();needsExplicitCenter=false;return;}phase='returnCenter';core.reset();}
  function capture(){
    if(!last||now()<last.at||now()-last.at>100||last.n<10||last.at-last.since<120)return false;
    const xy=Math.hypot(last.g[0],last.g[1]);
    if(xy<.65)return false; // Face-up cannot resolve gravity-relative rotation around +Z.
    neutral=[last.g[0]/xy,last.g[1]/xy,0];norm=last.norm;neutralZ=last.g[2];tangent=cross(axis,neutral);
    needsExplicitCenter=false;core.reset();phase='returnCenter';return true;
  }
  function update(s,t){
    const m=mag(s.acc);
    const speed=mag(s.gyro);
    if(!Number.isFinite(m)||!Number.isFinite(speed)||m>40000||speed>60||s.gyro.some(v=>Math.abs(v)>=32767*(Math.PI/180)/16.384)||(!m&&!speed))return;
    const g=m?s.acc.map(v=>v/m):null;
    if(!g||speed>Math.PI/18)last=undefined;
    else {
      const stable=last&&t>last.at&&t-last.at<100&&dot(last.g,g)>.9995&&Math.abs(last.norm/m-1)<.05;
      last={g,norm:m,at:t,since:stable?last.since:t,n:stable?last.n+1:1};
    }
    if(phase==='neutralPrompt')return;
    const x=dot(s.acc,tangent)/norm,y=dot(s.acc,neutral)/norm,z=s.acc[2]/norm;
    if(core.status()!=='ready'&&(Math.abs(Math.atan2(x,y))>.08||Math.abs(z-neutralZ)>.24))return;
    // Include cross-axis gyro during a reclined hold: shared projection accounts
    // for the Z component of the measured gravity vector.
    core.update({acc:[x,y,z],gyro:[-dot(s.gyro,tangent),-dot(s.gyro,neutral),-s.gyro[2]],tick:s.tick},t);
    if(core.status()==='recenter')suspend();
    else if(core.status()==='ready')needsExplicitCenter=Math.abs(core.rollDegrees())>=180;
  }
  function sample(stick, now){
    const value=core.sample(stick,now);
    if(core.status()==='recenter')suspend();
    return value===null?null:value===0?0:-value;
  }
  const signed=value=>value===null?null:value===0?0:-value;
  function sampleDegrees(stick,time){const v=core.sampleDegrees(stick,time);if(core.status()==='recenter')suspend();return signed(v);}
  return {reset,suspend,capture,update,sample,sampleDegrees,stickOverride:core.stickOverride,peekDegrees:time=>signed(core.peekDegrees(time)),peek:time=>{const value=core.peek(time);return value===null?null:value===0?0:-value;},status:()=>phase==='returnCenter'?(core.status()==='neutral'?'returnCenter':core.status()):phase};
}

import {switchFilter,matches,paddedSwitchInput,switchSample,openSwitchStream,switchProjection} from './controller-gyro-switch.js';
import {gyroWheelCommand} from './gyro-wheel-ratio.js';
// Experimental DS4 USB adapter. USB report layout: Linux hid-playstation.c @ 2b414a95.
export const filter = Object.freeze({ vendorId: 0x054c, productId: 0x09cc });
export function ownsPad(pads,f=filter) {
  if(pads.length!==1)return false;
  const id=pads[0].id||'';
  return f===switchFilter ? /\bVendor:\s*057e\s+Product:\s*2009\b/i.test(id) : /\bVendor:\s*054c\s+Product:\s*09cc\b/i.test(id);
}
const D = Math.PI / 180, wrap = x => Math.atan2(Math.sin(x), Math.cos(x));
export function parseFactory(d) {
  if (!(d instanceof DataView) || d.byteLength !== 37 || d.getUint8(0) !== 2) return null;
  const i = k => d.getInt16(k, true), speed = i(19) + i(21);
  const g = [0,1,2].map(j => speed / (Math.abs(i(7+4*j)-i(1+2*j)) + Math.abs(i(9+4*j)-i(1+2*j))) * D);
  const a = [0,1,2].map(j => [i(23+4*j),i(25+4*j)]);
  return g.every(x => Number.isFinite(x) && x > 0) && a.every(([p,n]) => p > n) ? {g,a} : null;
}
export function parseInput(e, c) {
  const d = e.data;
  if (e.reportId !== 1 || !(d instanceof DataView) || d.byteLength !== 63 || !c) return null;
  const i = k => d.getInt16(k, true);
  return {gyro:c.g.map((s,j) => s*i(13+2*j)), acc:c.a.map(([p,n],j) => (2*i(19+2*j)-p-n)/(p-n)), tick:d.getUint16(9,true)};
}
export function steering(fixedNeutral, continuousRoll=false) {
  let last, tick, good, streak, neutral, angle, base, bias, override, suspended, attitude, gravityGood, flatSince;
  // NS reports may retain useful angular velocity while hand acceleration
  // distorts gravity. Predict gravity in controller coordinates, then only
  // correct it from trustworthy accelerometer measurements.
  function integrateNS(w, x, y, z, mag, dt, now) {
    const speed=Math.hypot(...w), theta=speed*dt;
    let p=attitude, predicted=angle;
    if(speed>1e-9){
      // Substep larger packet intervals so a wrapped phase difference cannot
      // lose the winding count and a near-flat crossing can't go undetected.
      const count=Math.ceil(theta/.20), [i,j,k]=w.map(v=>v/speed);
      const co=Math.cos(theta/count), si=Math.sin(theta/count);
      for(let step=0;step<count;step++){
        const [a,b,c]=p, parallel=(i*a+j*b+k*c)*(1-co);
        p=[a*co+(b*k-c*j)*si+i*parallel,b*co+(c*i-a*k)*si+j*parallel,c*co+(a*j-b*i)*si+k*parallel];
        if(p[0]*p[0]+p[1]*p[1]<=.30){suspend();return;}
        predicted+=wrap(Math.atan2(p[0],p[1])-Math.atan2(a,b));
      }
    }
    const xy=x*x+y*y;
    const nominal=mag>=.82&&mag<=1.18;
    if(nominal&&xy<=.30&&speed<2){
      flatSince??=now;
      if(now-flatSince>100){suspend();return;}
    }else flatSince=undefined;
    const direction=mag>0?(p[0]*x+p[1]*y+p[2]*z)/mag:-1;
    // At speed, weak or direction-inconsistent gravity must not steer the
    // wheel. At rest gravity is the absolute reference again.
    const fast=Math.min(1,Math.max(0,(speed-1)/2));
    const confidence=nominal&&xy>.30 ? 1-fast+fast*Math.min(1,Math.max(0,(direction-.96)/.04)) : 0;
    if(confidence>.2)gravityGood=now;
    if(now-gravityGood>500){suspend();return;}
    const gain=confidence*(1-Math.exp(-dt/.16));
    const vector=p.map((v,j)=>v+gain*([x,y,z][j]/(mag||1)-v));
    const length=Math.hypot(...vector);
    attitude=vector.map(v=>v/length);
    angle=predicted+wrap(Math.atan2(attitude[0],attitude[1])-Math.atan2(p[0],p[1]));
    if(!Number.isFinite(angle))suspend();
    else good=now;
  }
  function reset() { last=-Infinity; tick=undefined; good=-Infinity; streak=0; neutral=undefined; angle=0; base=0; bias=[0,0,0]; override=false; suspended=false; attitude=undefined; gravityGood=-Infinity; flatSince=undefined; }
  function suspend() { reset(); suspended=true; }
  reset();
  function update({gyro:w,acc:[x,y,z],tick:t}, now) {
    if (suspended || !(now > last) || !Number.isFinite(now)) return;
    if (neutral !== undefined && (now-last > 100 || now-good > 100)) { suspend(); return; }
    if (now-last > 100) reset();
    if (t === tick) return;
    const dt = (now-last)/1000; last=now; tick=t;
    const mag=Math.hypot(x,y,z), xy=x*x+y*y, rel=Math.atan2(x,y);
    const grav=mag>=.82 && mag<=1.18 && xy>.30;
    if (neutral === undefined) {
      if (!grav || Math.hypot(...w)>10*D || (streak && Math.abs(wrap(rel-base))>2*D)) { streak=0; bias=[0,0,0]; return; }
      if (!streak) { base=rel; good=now; }
      for (let j=0;j<3;j++) bias[j]+=w[j];
      if (++streak>=12 && now-good>=120) { bias=bias.map(v=>v/streak); neutral=fixedNeutral ?? rel; angle=wrap(rel-neutral); good=now; if(continuousRoll){attitude=[x/mag,y/mag,z/mag];gravityGood=now;} }
      return;
    }
    if(continuousRoll){integrateNS(w.map((v,j)=>v-bias[j]),x,y,z,mag,dt,now);return;}
    if (!grav) return;
    good=now;
    const [wx,wy,wz]=w.map((v,j)=>v-bias[j]);
    const pred=angle+(wz-z*(wx*x+wy*y)/xy)*Math.min(.025,dt);
    const next=pred+(1-Math.exp(-dt/.16))*wrap(rel-neutral-pred);
    angle=continuousRoll?next:wrap(next);
    if (!Number.isFinite(angle)||(!continuousRoll&&Math.abs(angle)>100*D)) suspend();
  }
  function sample(stick, now) {
    if (suspended || neutral === undefined) return null;
    if (!Number.isFinite(now) || now<last || now-last>100 || now-good>100) { suspend(); return null; }
    if (Math.abs(stick)>.14) override=true;
    if (override) { if (Math.abs(stick)<=.08 && Math.abs(angle)<=3*D) override=false; return null; }
    return Math.sign(angle)*Math.min(1,Math.max(0,(Math.abs(angle)/D-3)/42));
  }
  function peek(now) {
    if(suspended||neutral===undefined||!Number.isFinite(now)||now<last||now-last>100||now-good>100)return null;
    return Math.sign(angle)*Math.min(1,Math.max(0,(Math.abs(angle)/D-3)/42));
  }
  const rollDegrees=()=>angle/D;
  const sampleDegrees=(stick,time)=>sample(stick,time)===null?null:rollDegrees();
  const peekDegrees=time=>peek(time)===null?null:rollDegrees();
  return {update,sample,peek,rollDegrees,sampleDegrees,peekDegrees,stickOverride:()=>override,reset,suspend,status:()=>suspended?'recenter':neutral===undefined?'neutral':'ready'};
}
export function createControllerGyro({nav=globalThis.navigator,win=globalThis.window,doc=globalThis.document,clock=globalThis.performance}={}) {
  const hid=nav?.hid, state=steering();
  const supported=!!win?.isSecureContext && typeof hid?.requestDevice==='function';
  let active, pending=false, epoch=0, change=()=>{}, failure='', receipt;
  const status=()=>pending?'pending':active?active.state.status():'off';
  const blur=()=>{active?.state.suspend();change();};
  const input=e=>{
    if (e.device!==active?.device || doc?.hidden || !doc?.hasFocus?.()) return;
    const s=active.ns?switchSample(e,active.padded):parseInput(e,active.cal);
    if(s){ const before=active.state.status();active.state.update(s,e.timeStamp);if(active.ns&&before!==active.state.status())change(); }
  };
  function disconnect(e) { if (e.device===active?.device) void close(); }
  async function close() {
    epoch++;
    const d=active?.device; active=undefined; state.reset();
    hid?.removeEventListener('disconnect',disconnect); win?.removeEventListener('blur',blur); doc?.removeEventListener('visibilitychange',blur);
    if (d) { d.removeEventListener('inputreport',input); try { await d.close(); } catch {} }
    change();
  }
  async function connect() {
    if (!supported || active || pending) return false;
    pending=true; failure='chooser'; receipt=undefined; const token=++epoch; let device, opened=false;
    try {
      const request=hid.requestDevice({filters:[filter,switchFilter]}); change();
      const devices=await request;
      if (devices.length!==1 || token!==epoch) return false;
      [device]=devices;
      const ns=matches(device,switchFilter);
      failure='descriptor';
      if (!ns&&!matches(device,filter)) return false;
      failure='open';
      if (device.opened) return false;
      let cal=null;
      if(ns){
        receipt={reports:{},commands:{},valid:0,shape:0,zero:0,accel:0,gyro:0,duplicate:0};
        if(!await openSwitchStream(device,receipt,async()=>{
          await device.open(); opened=true; failure='stream'; return token===epoch;
        })||token!==epoch)return false;
      }else{
        await device.open();opened=true;failure='calibration';
        cal=parseFactory(await device.receiveFeatureReport(2));
        if(!cal||token!==epoch)return false;
      }
      state.reset(); active={device,cal,ns,padded:ns&&paddedSwitchInput(device),state:ns?switchProjection(steering(0,true)):state};
      device.addEventListener('inputreport',input); hid.addEventListener('disconnect',disconnect);
      win.addEventListener('blur',blur); doc.addEventListener('visibilitychange',blur);
      return true;
    } catch { return false; }
    finally {
      if (opened && device!==active?.device) { try { await device.close(); } catch {} }
      pending=false; change();
    }
  }
  return {supported,status,connect,close,lastFailure:()=>failure, diagnostic:()=>{
    if(!receipt)return '';
    const r=receipt,d=r.descriptor;
    const reports=Object.entries(r.reports).map(([id,n])=>id+'×'+n).join(', ')||'なし';
    return 'NS 診断（この画面のみ）: 受信 '+reports+' / 有効 '+r.valid+' / ゼロ '+r.zero+' / 長さ '+r.shape+' / 加速度 '+r.accel+' / 角速度 '+r.gyro+' / 重複 '+r.duplicate+' / descriptor 30:'+ (d?.input30.join(',')||'なし')+' bit, 01:'+(d?.output01.join(',')||'なし')+' bit / 40:'+(r.commands[64]||'未送信')+' / 03:'+(r.commands[3]||'未送信');
  },onChange:fn=>{change=fn;},recenter:()=>{active?.state.reset();change();}, capture:()=>{const ok=active?.state.capture?.()||false;if(ok)change();return ok;},
    ownsPad:pads=>!!active&&ownsPad(pads,active.ns?switchFilter:filter),
    isSwitch:()=>!!active?.ns,
    stickOverride:()=>!!active?.state.stickOverride(),
    preview:(pads,gain,spec)=>{
      if(!active?.device.opened||doc?.hidden||!doc?.hasFocus?.()||!ownsPad(pads,active.ns?switchFilter:filter))return null;
      return active.ns?gyroWheelCommand(active.state.peekDegrees(clock.now()),gain,spec):active.state.peek(clock.now());
    },
    sample:(s,gain,spec)=>{
      if(!active?.device.opened||doc?.hidden||!doc?.hasFocus?.())return null;
      if(!active.ns)return active.state.sample(s,clock.now());
      return gyroWheelCommand(active.state.sampleDegrees(s,clock.now()),gain,spec)?.steer ?? null;
    }};
}

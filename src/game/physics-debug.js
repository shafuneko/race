import { carBox } from '../sim/collide.js';
import { V3 } from '../sim/dmath.js';

const vec = (v) => Object.freeze([v.x, v.y, v.z]);
const mag = (a) => Math.hypot(...a);
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const add = (a, b, k=1) => [a[0]+k*b[0], a[1]+k*b[1], a[2]+k*b[2]];
const mul = (a, k) => a.map(x => x*k);
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const unit = (a) => mul(a, 1/(mag(a) || 1));
const vertical = [0,1,0];
const wheelNames = ['左前','右前','左後','右後'];

export function makeForceTrace(){
  const terms=[];
  return {terms,record(group,name,wheel,point,axis,scale=1,unit='N'){
    const force=mul(vec(axis),scale);
    if(Number.isFinite(mag(force)))terms.push(Object.freeze({group,name,wheel,point:vec(point),force:Object.freeze(force),unit}));
  }};
}

// Sections of the visual mesh, rather than the rectangular collision footprint.
// Compute once from position buffers on inspection; no textures, GPU readback or frame cost.
export function bodySections(car, visual) {
  if(!visual)return [];
  const sections=Array.from({length:17},()=>[]);
  let exterior=[];
  const exteriorName=/^body$/i;
  visual.traverseVisible(obj=>{if(obj.isMesh&&obj.geometry?.attributes.position)exterior.push(obj);});
  const model=exterior.filter(obj=>exteriorName.test(obj.name));
  if(model.length)exterior=model;
  const pts=[], b=car.pos, r=car.left, u=car.up, f=car.fwd;
  let zMin=Infinity,zMax=-Infinity;
  visual.updateWorldMatrix(true,true);
  for(const mesh of exterior){
    const a=mesh.geometry.attributes.position,m=mesh.matrixWorld.elements;
    const step=Math.max(1,Math.floor(a.count/30000));
    for(let i=0;i<a.count;i+=step){
      const x=a.getX(i),y=a.getY(i),z=a.getZ(i);
      const px=m[0]*x+m[4]*y+m[8]*z+m[12]-b.x,py=m[1]*x+m[5]*y+m[9]*z+m[13]-b.y,pz=m[2]*x+m[6]*y+m[10]*z+m[14]-b.z;
      const lr=px*r.x+py*r.y+pz*r.z, up=px*u.x+py*u.y+pz*u.z, fw=px*f.x+py*f.y+pz*f.z;
      if(!Number.isFinite(lr+up+fw))continue;
      zMin=Math.min(zMin,fw);zMax=Math.max(zMax,fw);pts.push([lr,up,fw]);
    }
  }
  if(!(zMax-zMin>.1))return [];
  for(const q of pts)sections[Math.min(sections.length-1,Math.floor((q[2]-zMin)/(zMax-zMin)*sections.length))].push(q);
  const center=vec(b), basis=[vec(r),vec(u),vec(f)];
  return sections.map((bin,i)=>{
    if(bin.length<5)return null;
    const z=zMin+(zMax-zMin)*(i+.5)/sections.length;
    const get=(a,h)=>a[0]*Math.cos(h)+a[1]*Math.sin(h);
    return Array.from({length:17},(_,j)=>{
      const angle=j*Math.PI/8, q=bin.reduce((best,a)=>get(a,angle)>get(best,angle)?a:best);
      return add(add(add(center,basis[0],q[0]),basis[1],q[1]),basis[2],z);
    });
  });
}

export function capturePhysicsDebug(world, visual, ledger) {
  const {car, track} = world;
  const total = [0,0,0], center = vec(car.pos);
  const wheels = car.wheels.map(w => {
    const normal=vec(w.n), forward=vec(w.fwd), lateral=vec(w.lat);
    // These are the applied contact.js scalars, *after* surface drag; not normalized grip meters.
    const loaded = !!w.contact && w.Fz > 0;
    const fx=loaded?w.fx:0, fy=loaded?w.fy:0, fz=loaded?w.Fz:0;
    const force = Object.freeze(add(add(mul(normal,fz), forward,fx),lateral,fy));
    for(let i=0;i<3;i++)total[i]+=force[i];
    return Object.freeze({name:wheelNames[w.i],loaded,fx,fy,fz,force,normal,forward,lateral,
      patch:vec(w.cp),hub:vec(w.wc),mount:vec(car.q.rotate(w.hp,new V3()).add(car.pos)),radius:w.R,
      // The solver uses a point contact; only the drawn cylinder width is illustrative.
      drawingWidth:.19});
  });
  const box=Object.freeze(carBox(car,{})), strips=[];
  if(track.poseAt && track.hw && Number.isFinite(world.s)) {
    const lines = [[],[],[],[],[]];
    for(let ds=-14;ds<=14;ds+=1) {
      const s=world.s+ds, i=track.poseAt(s).i;
      if(track.sprint&&(s<0 || s>=track.length || track.isHidden?.(s))) { for(const line of lines)line.push(null); continue; }
      for(const [n,d] of [0,track.hw[i],-track.hw[i],track.wallL?.[i],-track.wallR?.[i]].entries()) {
        if(!Number.isFinite(d)||Math.abs(d)>14){lines[n].push(null);continue;}
        lines[n].push(vec(track.poseAt(s,d)));
      }
    }
    for(let i=0;i<lines.length;i++)strips.push(Object.freeze({points:Object.freeze(lines[i]),center:i===0,barrier:i>2}));
  }
  return Object.freeze({t:world.t, speed:car.speed, center, box, wheels:Object.freeze(wheels),
    sum:Object.freeze(total), chassis:vec(car.force), strips:Object.freeze(strips), body:bodySections(car,visual),
    terms:ledger?.terms??null,
    closure:ledger?mag(add(vec(car.force),ledger.terms.filter(t=>t.unit==='N').reduce((a,t)=>add(a,t.force),[0,0,0]),-1)):null, model:car.previewTire==='r5'?'R5':'MF'});
}

export function forceHue(n) {
  // Absolute force scale: cyan at 0 N, yellow at 4 kN, red at 8 kN and above.
  const q=Math.min(1,Math.max(0,n/8000));
  return q<=.5 ? 188-(188-48)*q*2 : 48-(48-4)*(q-.5)*2;
}
const color = (n) => `hsl(${forceHue(n)}, 96%, 66%)`;
const N = (n) => `${Math.round(n).toLocaleString('ja-JP')} N`;

function draw(c, snap, w, h, mode, view) {
  const {box,center}=snap, f=[box.fx,0,box.fz], l=[box.lx,0,box.lz];
  const scaleForce = mode==='chassis'?7000:mode==='spring'?4600:3500;
  const eye=unit(add(add(mul(f,view===2?.05:view===1?.20:-.79),l,view===2?-1:view===1?-.12:-.85),vertical,view===2?.16:view===1?1.7:.95));
  const right=unit(cross(vertical,eye)), up=unit(cross(eye,right));
  const cx=w*(w<850?.5:.48), cy=h*(w<850?.43:.55), scale=Math.min(w/(w<850?7.6:9),h/(w<850?7.3:6.9));
  const proj=(v)=>{
    const p=add(v,center,-1);
    return [cx+scale*dot(p,right),cy-scale*dot(p,up)];
  };
  function line(a,b,ink,width=1,dash=[]) {
    const p=proj(a), q=proj(b);
    c.beginPath(); c.setLineDash(dash); c.strokeStyle=ink; c.lineWidth=width;
    c.moveTo(...p); c.lineTo(...q); c.stroke(); c.setLineDash([]);
  }
  function path(v,ink,width=1,dash=[]) {
    for(let i=1;i<v.length;i++)if(v[i-1]&&v[i])line(v[i-1],v[i],ink,width,dash);
  }
  function dotMark(p,ink,r=3) {
    c.beginPath();c.fillStyle=ink;c.arc(...proj(p),r,0,2*Math.PI);c.fill();
  }
  function badge(text, x,y,ink) {
    c.font='700 12px ui-monospace, "Noto Sans CJK JP", Meiryo, monospace';c.textBaseline='middle';
    const tw=c.measureText(text).width;
    if(x+tw+14>w)x=w-tw-14;
    x=Math.max(5,x); y=Math.max(14,Math.min(h-14,y));
    c.fillStyle='#081827';c.fillRect(x-5,y-9,tw+10,18);
    c.fillStyle=ink;c.fillText(text,x,y);
  }
  function arrow(base,v,newtonsPerMeter,ink,width,label='',offset=0,dash=[]) {
    const m=mag(v);
    if(m<1)return;
    const tip=add(base,v,1/newtonsPerMeter), a=proj(base), b=proj(tip);
    const dx=b[0]-a[0],dy=b[1]-a[1],p=Math.hypot(dx,dy);
    if(p<3){dotMark(base,ink,3);return;}
    const ux=dx/p,uy=dy/p,head=Math.max(4,Math.min(11,p*.37));
    if(width>=3)line(base,tip,'#081522',width+3);
    line(base,tip,ink,width,dash);
    c.beginPath();c.fillStyle=ink;c.moveTo(...b);
    c.lineTo(b[0]-head*ux+head*.48*uy,b[1]-head*uy-head*.48*ux);
    c.lineTo(b[0]-head*ux-head*.48*uy,b[1]-head*uy+head*.48*ux);c.closePath();c.fill();
    if(label)badge(label,b[0]+9,b[1]+offset,ink);
  }
  c.fillStyle='#08121f';c.fillRect(0,0,w,h);
  const g=c.createRadialGradient(cx,cy,10,cx,cy,Math.max(w,h)*.72);
  g.addColorStop(0,'#142c43');g.addColorStop(1,'#08121f');c.fillStyle=g;c.fillRect(0,0,w,h);
  for(let i=-12;i<=12;i++){
    const origin=[center[0],center[1]-.68,center[2]];
    const a=add(origin,f,i*.5), b=add(origin,l,i*.5);
    const ink=i%4===0?'#35516699':'#35516655';
    line(add(a,l,-7),add(a,l,7),ink);line(add(b,f,-7),add(b,f,7),ink);
  }
  for(const strip of snap.strips)path(strip.points,strip.barrier?'#885560':strip.center?'#446078':'#527b95',1,strip.center?[4,8]:[]);
  // Outline is actual projected car-v-car collision box. No rendered car meshes or textures.
  const base=[box.cx,center[1],box.cz];
  const corners=[[1,1],[1,-1],[-1,-1],[-1,1],[1,1]].map(([x,z])=>add(add(base,l,x*box.hx),f,z*box.hz));
  path(corners,'#86a8c8',1.5,[6,4]);
  line(add(base,f,-box.hz),add(base,f,box.hz),'#5b7692',1,[3,6]);
  for(const a of [1,-1])line(add(add(base,f,a*box.hz*.57),l,-box.hx),add(add(base,f,a*box.hz*.57),l,box.hx),'#507190',1,[3,6]);
  // Vehicle surface shown as blue cross sections, separately from collision.
  for(let i=0;i<snap.body.length;i++){
    const ring=snap.body[i];if(!ring)continue;
    c.beginPath();for(let j=0;j<ring.length;j++){const p=proj(ring[j]);if(j)c.lineTo(...p);else c.moveTo(...p);}
    c.closePath();c.fillStyle='#237ca913';c.fill();
    path(ring,i%3===0?'#82d9ef9c':'#45a6cc70',i%3===0?1.15:.82);
    const prev=snap.body[i-1];if(prev)for(let j=0;j<16;j+=2)line(prev[j],ring[j],'#62bee27d',.88);
  }
  arrow(add(base,f,box.hz*1.00),mul(f,.85),1,'#d3e4ef',1,'前');
  for(const tire of [...snap.wheels].sort((a,b)=>dot(add(a.hub,center,-1),eye)-dot(add(b.hub,center,-1),eye))) {
    const {hub, patch, normal, forward, lateral, radius, drawingWidth}=tire;
    const rings=[-1,1].map(side=>Array.from({length:21},(_,i)=>{
      const a=i*Math.PI/10;return add(add(add(hub,lateral,side*drawingWidth*.5),normal,radius*Math.cos(a)),forward,radius*Math.sin(a));
    }));
    for(const ring of rings)path(ring,'#9db8cc',1);
    for(let i=0;i<20;i+=5)line(rings[0][i],rings[1][i],'#748da9');
    line(tire.mount,hub,'#719dbb',1,[3,3]);
    line(hub,patch,'#719dbb',1,[2,5]);dotMark(hub,'#bad8e8',2.4);
    dotMark(patch,tire.loaded?'#e4f6ff':'#7288a0',tire.loaded?3:2);
    const p=proj(patch);badge(tire.name,p[0]+(p[0]<cx?-34:6),p[1]+15,'#afcfe5');
  }
  for(const tire of snap.wheels) {
    if(!tire.loaded||!['resultant','components','reaction'].includes(mode))continue;
    const {patch,force,normal,forward,lateral,fx,fy,fz}=tire;
    if(mode==='components') {
      arrow(patch,mul(forward,fx),3500,'#ffb565',2.3,Math.abs(fx)>120?'前後 '+N(Math.abs(fx)):'',6,[4,2]);
      arrow(patch,mul(lateral,fy),3500,'#e190ff',2,Math.abs(fy)>120?'横 '+N(Math.abs(fy)):'',-9,[1,3]);
      arrow(patch,mul(normal,fz),3500,color(fz),2.2,'法線 '+N(fz),-7);
    } else {
      const v=mode==='reaction'?mul(force,-1):force, m=mag(v);
      arrow(patch,v,3500,color(m),2.6,N(m),tire.name==='左後'?20:0,mode==='reaction'?[5,3]:[]);
    }
  }
  dotMark(center,'#edf4ff',5);dotMark(center,'#182c42',2);
  const pt=proj(center);badge('重心',pt[0]+8,pt[1]+13,'#dbe8ff');
  // Distinct from tire resultant: spring/aero/gravity etc., before discrete collision impulses.
  if(mode==='resultant'||mode==='components'||mode==='chassis')arrow(center,snap.chassis,scaleForce,'#ffdb9d',4,'車体合力 '+N(mag(snap.chassis)),-27);
  if(['chassis','spring','torque','impact'].includes(mode)&&snap.terms){
    const entries=selectTerms(snap,mode);
    const colors={gravity:'#f1ee91',aero:'#ee8af5',link:'#58d2fe',spring:'#39e0bf',torque:'#d791ff',impact:'#fc725c'};
    const maxImpact=Math.max(35,...entries.map(t=>mag(t.force)));
    for(const [i,t] of entries.entries()){
      const m=mag(t.force), ink=colors[t.group], label=t.name+' '+Math.round(m).toLocaleString('ja-JP')+' '+t.unit;
      if(t.unit!=='N·m'){
        arrow(t.point,t.force,t.unit==='N·s'?maxImpact:scaleForce,ink,2.1,m>80&&t.wheel===null?label:'',i%2?5:-8,t.group==='link'?[4,3]:[]);
        if(m>1)dotMark(t.point,ink,2.2);
        continue;
      }
      if(m<3)continue;
      const a=unit(t.force), v=unit(cross(a,vertical)), u=unit(cross(a,v));
      const radius=.23+Math.min(.25,.00025*m)+i%4*.047;
      const ring=Array.from({length:13},(_,k)=>{const t0=(.16+k*.13+i%4*.38)*Math.PI;return add(add(t.point,v,Math.cos(t0)*radius),u,Math.sin(t0)*radius);});
      path(ring,ink,1.7,[3,2]);arrow(ring[11],add(ring[12],ring[11],-1),1,ink,1.8);
    }
  }
}

const options = [
  ['components','接地 3方向'], ['resultant','接地合力'], ['reaction','タイヤ → 路面'],
  ['chassis','車体・空力'], ['spring','足回り'], ['torque','駆動・制動'], ['impact','衝突'],
];
function selectTerms(snap,mode){
  const groups={chassis:['gravity','aero','link'],spring:['spring'],torque:['torque'],impact:['impact']};
  return (snap.terms??[]).filter(t=>groups[mode]?.includes(t.group));
}
const css=`
.rr-pdbg{position:fixed;inset:0;margin:0;width:100%;height:100%;max-width:none;max-height:none;padding:0;border:0;background:#08121f;color:#e5f3ff;overflow:hidden;font-family:"Noto Sans CJK JP",Meiryo,system-ui,sans-serif;box-sizing:border-box;user-select:none}
.rr-pdbg::backdrop{background:#08121f}
.rr-pdbg canvas{position:absolute;inset:0;width:100%;height:100%}
.rr-pdbg__head,.rr-pdbg__data{position:absolute;background:#0a1725ed;border:1px solid #314b62;border-radius:10px;padding:15px 18px;box-shadow:0 12px 44px #0005}
.rr-pdbg__head{top:18px;left:18px;max-width:min(440px,calc(100% - 36px));box-sizing:border-box}
.rr-pdbg__data{right:18px;bottom:18px;max-width:min(400px,calc(100% - 36px));box-sizing:border-box}
.rr-pdbg__eyebrow{font:700 11px ui-monospace,monospace;letter-spacing:.19em;color:#72cfe4;margin:0 0 5px}
.rr-pdbg h2{font-size:24px;line-height:1.15;letter-spacing:.04em;margin:0 0 8px}
.rr-pdbg p{margin:5px 0;font-size:12px;color:#afc6db;line-height:1.5}
.rr-pdbg__switch{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.rr-pdbg button{padding:6px 9px;border:1px solid #3d556a;border-radius:5px;background:#172b3e;color:#e5f3ff;font:600 12px "Noto Sans CJK JP",Meiryo,system-ui,sans-serif;cursor:pointer}
.rr-pdbg button[aria-pressed=true]{background:#224b60;border-color:#79d6e5}
.rr-pdbg button:focus-visible{outline:2px solid #ffd23f;outline-offset:2px}
.rr-pdbg table{border-collapse:collapse;font:12px ui-monospace,"Noto Sans CJK JP",Meiryo,monospace;width:100%;font-variant-numeric:tabular-nums;text-align:right}
.rr-pdbg th,.rr-pdbg td{padding:4px;border-bottom:1px solid #21374c;white-space:nowrap}
.rr-pdbg th:first-child,.rr-pdbg td:first-child{text-align:left;color:#dceaf8}
.rr-pdbg__band{height:5px;margin-top:10px;border-radius:5px;background:linear-gradient(90deg,#58daef,#76fb56,#ffd55d,#ffa054,#fc6159)}
.rr-pdbg__scale{display:flex;justify-content:space-between;color:#c2d2e2;font:11px ui-monospace,monospace;margin:4px 0}
.rr-pdbg [data-summary]{font-weight:650;color:#ffdb9d}
.rr-pdbg [data-terms]{font:12px ui-monospace,"Noto Sans CJK JP",Meiryo,monospace;max-height:33vh;overflow:auto;font-variant-numeric:tabular-nums}
.rr-pdbg [data-terms] div{border-bottom:1px solid #23394d;padding:5px 0;text-align:right}
.rr-pdbg [hidden]{display:none!important}
@media(max-width:850px){.rr-pdbg__head{top:8px;left:8px}.rr-pdbg__data{bottom:8px;right:8px}.rr-pdbg__head,.rr-pdbg__data{padding:7px 10px}.rr-pdbg h2{font-size:18px}.rr-pdbg p{font-size:11px}.rr-pdbg th,.rr-pdbg td{padding:2px}}
@media(max-height:570px){.rr-pdbg__data{max-width:280px}.rr-pdbg p{font-size:10px}.rr-pdbg th,.rr-pdbg td{padding:2px}}
`;

export function makePhysicsDebug({onClose}) {
  const box=document.createElement('dialog'), style=document.createElement('style');
  box.className='rr-pdbg';box.setAttribute('aria-label','物理デバッグ（一時停止）');
  style.textContent=css;
  box.innerHTML=`<canvas aria-hidden="true"></canvas>
    <section class="rr-pdbg__head">
      <div class="rr-pdbg__eyebrow">REAL RACING / PHYSICS INSPECTOR</div>
      <h2>物理デバッグ</h2><p data-meta></p>
      <div class="rr-pdbg__switch">
        ${options.map(([key,label])=>`<button type="button" data-force-view="${key}">${label}</button>`).join('')}
      </div>
      <div class="rr-pdbg__switch"><button type="button" data-angle>別の角度</button>
      <button type="button" data-exit autofocus>終了 · F8 / Esc</button></div>
      <p data-legend></p>
    </section>
    <section class="rr-pdbg__data" aria-label="タイヤ接地力">
      <p data-summary></p>
      <table><thead><tr><th>接地力 [N]</th><th>垂直</th><th>前後</th><th>横</th><th>合力</th></tr></thead><tbody></tbody></table>
      <div data-terms hidden></div><div class="rr-pdbg__band"></div><div class="rr-pdbg__scale"><span>0 N</span><span>4,000 N</span><span>8,000 N+</span></div>
      <p data-scale-note></p><p>水色の面：外装形状。破線枠：衝突判定。<br>前後＋：タイヤ前方／横＋：タイヤ左方。</p>
    </section>`;
  const canvas=box.querySelector('canvas'), ctx=canvas.getContext('2d');
  let snap=null, mode='components', view=0;
  const render=()=>{
    if(!snap||!box.open)return;
    const w=box.clientWidth,h=box.clientHeight;
    if(!(w&&h))return;
    const dpr=Math.min(2,window.devicePixelRatio||1);
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);draw(ctx,snap,w,h,mode,view);
    for(const p of box.querySelectorAll('[data-force-view]'))p.setAttribute('aria-pressed',String(p.dataset.forceView===mode));
    const legends={
      components:'実線：路面法線　橙の破線：前後　紫の点線：横',
      reaction:'破線：タイヤが路面を押す力（接地力と逆向き）',
      resultant:'色の矢印：路面からタイヤが受ける力',
      chassis:'車体に作用する荷重。リンクは接地力の伝達で、接地合力に再加算しません。',
      spring:'車体側取付点のばね・ダンパー・スタビ・バンプストップ。',
      torque:'ホイール軸まわりの回転矢印。接地・制動はその刻みの実効トルク。',
      impact:'衝突は力ではなく、速度を変えた瞬間の衝撃量。'
    };
    box.querySelector('[data-legend]').textContent=legends[mode];
    box.querySelector('[data-scale-note]').textContent=mode==='impact'?'衝撃量表示（N·s）。矢印はこの刻みの最大値で相対表示。':mode==='torque'?'曲線の向きは回転方向。半径は識別用。':'矢印 1 m = '+(mode==='chassis'?'7,000':mode==='spring'?'4,600':'3,500')+' N';
    const road=['components','resultant','reaction'].includes(mode);
    box.querySelector('table').hidden=!road;
    box.querySelector('.rr-pdbg__band').hidden=!road;
    box.querySelector('.rr-pdbg__scale').hidden=!road;
    const details=box.querySelector('[data-terms]');
    if(road){details.hidden=true;return;}
    details.hidden=false;
    const list=selectTerms(snap,mode);
    details.replaceChildren();
    if(!snap.terms||!list.length){
      details.textContent=snap.terms?'この刻みに該当する項目はありません。':'走行中にF8を押すと、この項目も計測できます。';
      return;
    }
    for(const t of list){
      const row=document.createElement('div');
      const name=(t.wheel===null?'':wheelNames[t.wheel]+' · ')+t.name;
      row.textContent=name+'　'+Math.round(mag(t.force)).toLocaleString('ja-JP')+' '+t.unit;
      details.append(row);
    }
  };
  const hide=()=>{if(!box.open)return;box.close();snap=null;window.removeEventListener('resize',render);onClose();};
  box.addEventListener('cancel',(e)=>{e.preventDefault();hide();});
  box.addEventListener('click',(e)=>{
    if(e.target.closest('[data-exit]')){hide();return;}
    if(e.target.closest('[data-angle]')){view=(view+1)%3;render();return;}
    const opt=e.target.closest('[data-force-view]');if(opt){mode=opt.dataset.forceView;render();}
  });
  document.head.append(style);document.body.append(box);
  return {
    get open(){return box.open;},
    show(world, visual, ledger) {
      snap=capturePhysicsDebug(world,visual,ledger);
      box.dataset.closure=snap.closure??'';
      box.dataset.surfaceSections=snap.body.filter(Boolean).length;
      box.querySelector('[data-meta]').textContent=`一時停止 · ${snap.model} · ${snap.t.toFixed(3)} s · ${(snap.speed*3.6).toFixed(1)} km/h`;
      box.querySelector('[data-summary]').textContent=`車体 ${N(mag(snap.chassis))}（衝突の瞬間的な力を除く） / 4輪合力 ${N(mag(snap.sum))}`;
      const fmt=(n)=>Math.round(n).toLocaleString('ja-JP');
      box.querySelector('tbody').innerHTML=snap.wheels.map(({name,loaded,fx,fy,fz,force})=>
        `<tr><th scope="row">${name}</th><td>${loaded?fmt(fz):'非接地'}</td><td>${fmt(fx)}</td><td>${fmt(fy)}</td><td>${fmt(mag(force))}</td></tr>`).join('');
      box.showModal();window.addEventListener('resize',render);render();
    },
    hide,
    destroy(){if(box.open)box.close();window.removeEventListener('resize',render);box.remove();style.remove();snap=null;},
  };
}

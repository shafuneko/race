import { makeForceViewport } from './physics-force-viewport.js';
import { carBox } from '../sim/collide.js';
import { V3 } from '../sim/dmath.js';

const vec = (v) => Object.freeze([v.x, v.y, v.z]);
const mag = (a) => Math.hypot(...a);
const add = (a, b, k=1) => [a[0]+k*b[0], a[1]+k*b[1], a[2]+k*b[2]];
const mul = (a, k) => a.map(x => x*k);
const wheelNames = ['左前','右前','左後','右後'];

export function makeForceTrace(){
  const terms=[];
  return {terms,record(group,name,wheel,point,axis,scale=1,unit='N'){
    const force=mul(vec(axis),scale);
    if(Number.isFinite(mag(force)))terms.push(Object.freeze({group,name,wheel,point:vec(point),force:Object.freeze(force),unit}));
  }};
}

export function capturePhysicsDebug(world, _visual, ledger) {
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
    sum:Object.freeze(total), chassis:vec(car.force), strips:Object.freeze(strips),
    terms:ledger?.terms??null,
    closure:ledger?mag(add(vec(car.force),ledger.terms.filter(t=>t.unit==='N').reduce((a,t)=>add(a,t.force),[0,0,0]),-1)):null, model:car.previewTire==='r5'?'R5':'MF'});
}

export function forceHue(n) {
  // Absolute force scale: cyan at 0 N, yellow at 4 kN, red at 8 kN and above.
  const q=Math.min(1,Math.max(0,n/8000));
  return q<=.5 ? 188-(188-48)*q*2 : 48-(48-4)*(q-.5)*2;
}


const options=[
  ['resultant','接地合力'], ['components','接地 3方向'], ['reaction','タイヤ → 路面'],
  ['chassis','車体・空力'], ['spring','足回り'], ['torque','駆動・制動'], ['impact','衝突'],
];
const words={
  resultant:'路面 → タイヤの合力。車体合力は別の矢印。',
  components:'緑：法線　橙：前後　紫：横。輪を選ぶと各値を表示。',
  reaction:'破線：タイヤが路面を押す力（接地力と逆向き）',
  chassis:'重力・空力・リンクから車体へ。リンクは接地力の伝達。',
  spring:'ばね・ダンパー・スタビ・バンプストップ。力は車体側取付点。',
  torque:'回転矢印はホイール軸まわり。回転角の尺度ではありません。',
  impact:'衝突インパルスだけ、力とは別の N·s 表示。',
};
const css=`
.rr-pdbg{position:fixed;inset:0;margin:0;width:100%;height:100%;max-width:none;max-height:none;padding:0;border:0;background:#e7ece8;color:#213638;overflow:hidden;font-family:"Noto Sans CJK JP",Meiryo,system-ui,sans-serif;box-sizing:border-box;user-select:none}
.rr-pdbg *{box-sizing:border-box}
.rr-pdbg::backdrop{background:#e7ece8}
.rr-pdbg__plate{position:absolute;inset:0;background:radial-gradient(ellipse 31% 20% at 50% 57%,#c3cecb 0,transparent 81%),radial-gradient(ellipse at 49% 48%,#f2f4ee 16%,#e7ece7 58%,#dce4df 100%);overflow:hidden}
.rr-pdbg__plate::before{content:"";position:absolute;inset:17% 7% 19%;border:solid #a4b6b1;border-width:1px 0;opacity:.35;pointer-events:none}
.rr-pdbg canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.rr-pdbg__header{position:absolute;top:25px;left:38px;right:38px;display:flex;justify-content:space-between;align-items:flex-start;gap:20px}
.rr-pdbg__eyebrow{font:750 10px ui-monospace,monospace;letter-spacing:.18em;color:#4e6967;margin:0 0 8px}
.rr-pdbg h2{font-size:clamp(26px,3.7vw,47px);font-weight:750;line-height:1;letter-spacing:-.045em;margin:0 0 10px}
.rr-pdbg p{margin:0;font-size:12px;color:#425d5a;line-height:1.56}
.rr-pdbg__meta time{font-variant-numeric:tabular-nums}
.rr-pdbg__controls{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.rr-pdbg button{border:0;border-radius:0;padding:8px 11px;background:transparent;color:#213638;font:700 12px "Noto Sans CJK JP",Meiryo,system-ui,sans-serif;cursor:pointer;white-space:nowrap}
.rr-pdbg button:hover{background:#d7e1db}
.rr-pdbg button:focus-visible{outline:2px solid #0d665f;outline-offset:2px}
.rr-pdbg button[aria-pressed=true]{background:#293f3d;color:#f1f6ed}
.rr-pdbg__controls button{border-bottom:1px solid #8ca39a}
.rr-pdbg__bottom{position:absolute;left:38px;right:38px;bottom:23px;border-top:1px solid #8fa69c;display:flex;align-items:flex-end;justify-content:space-between;gap:14px;padding-top:12px}
.rr-pdbg__switch{display:flex;gap:2px;flex-wrap:wrap;margin:0 0 5px}
.rr-pdbg__switch button{padding:8px 10px}
.rr-pdbg__scale{min-width:165px}
.rr-pdbg__band{height:4px;background:linear-gradient(90deg,#1c6a86,#7a8439,#c96435,#bc352b);margin:5px 0 2px}
.rr-pdbg__ticks{display:flex;justify-content:space-between;color:#4b615f;font:11px ui-monospace,monospace;white-space:nowrap}
.rr-pdbg__drawer{position:absolute;right:37px;top:92px;bottom:105px;width:min(315px,37vw);margin:0;padding:15px 15px 13px;background:#f5f7f1f7;border:1px solid #8fa69c;overflow:auto}
.rr-pdbg__drawer h3{margin:0 0 10px;font-size:15px}
.rr-pdbg__drawer table{border-collapse:collapse;font:12px ui-monospace,"Noto Sans CJK JP",Meiryo,monospace;width:100%;font-variant-numeric:tabular-nums;text-align:right}
.rr-pdbg__drawer td,.rr-pdbg__drawer th{padding:5px;border-bottom:1px solid #bdcbc3;white-space:nowrap}
.rr-pdbg__drawer td:first-child,.rr-pdbg__drawer th:first-child{text-align:left}
.rr-pdbg [data-terms] div{font-size:12px;display:flex;justify-content:space-between;gap:4px;border-bottom:1px solid #bfcbc4;padding:5px 0}
.rr-pdbg [data-terms] strong{font-variant-numeric:tabular-nums}
.rr-pdbg [hidden]{display:none!important}
@media(max-width:780px){.rr-pdbg__header{left:14px;right:14px;top:14px}.rr-pdbg__bottom{left:14px;right:14px;bottom:10px}.rr-pdbg__scale{display:none}.rr-pdbg__drawer{right:14px;top:100px;width:min(330px,calc(100vw - 28px));bottom:120px}.rr-pdbg__eyebrow{font-size:9px}.rr-pdbg button{padding:6px 8px}}
`;

export function makePhysicsDebug({onClose}){
  const box=document.createElement('dialog'),style=document.createElement('style');
  box.className='rr-pdbg';box.setAttribute('aria-label','物理デバッグ（一時停止）');
  style.textContent=css;
  box.innerHTML='<div class="rr-pdbg__plate"></div><canvas data-model aria-hidden="true"></canvas><canvas data-vectors aria-hidden="true"></canvas>'+
    '<header class="rr-pdbg__header"><div class="rr-pdbg__meta"><p class="rr-pdbg__eyebrow">REAL RACING &nbsp; / &nbsp; FORCE STUDY</p>'+
    '<h2>荷重の可視化</h2><p data-meta></p></div>'+
    '<div class="rr-pdbg__controls"><button type="button" data-angle>視点切替</button><button type="button" data-collider aria-pressed="false">衝突枠</button>'+
    '<button type="button" data-details aria-expanded="false">数値を見る</button><button type="button" data-exit autofocus>終了 · F8 / Esc</button></div></header>'+
    '<footer class="rr-pdbg__bottom"><div><nav aria-label="力のレイヤー" class="rr-pdbg__switch">'+
    options.map(([key,label])=>'<button type="button" data-force-view="'+key+'">'+label+'</button>').join('')+
    '</nav><p data-legend></p></div><div class="rr-pdbg__scale"><p>接地合力の大きさ</p><div class="rr-pdbg__band"></div><div class="rr-pdbg__ticks"><span>0</span><span>3</span><span>6+ kN</span></div></div></footer>'+
    '<aside class="rr-pdbg__drawer" aria-label="力の数値" hidden><h3>詳細 · <span data-detail-heading></span></h3>'+
    '<div class="rr-pdbg__switch" aria-label="対象輪"><button type="button" data-wheel="-1">全輪</button>'+
    ['左前','右前','左後','右後'].map((label,i)=>'<button type="button" data-wheel="'+i+'">'+label+'</button>').join('')+
    '</div><table><thead><tr><th>接地力 [N]</th><th>法線</th><th>前後</th><th>横</th><th>合力</th></tr></thead><tbody></tbody></table>'+
    '<div data-terms></div><p data-scale-note></p></aside>';
  const $=(selector)=>box.querySelector(selector);
  const viewport=makeForceViewport($('[data-model]'),$('[data-vectors]'));
  let snap=null,mode='resultant',view=0,selected=-1,details=false,collider=false;
  const num=(a)=>Math.round(a).toLocaleString('ja-JP');
  const layerTerms=(mode)=>{
    const g={chassis:['gravity','aero','link'],spring:['spring'],torque:['torque'],impact:['impact']};
    return (snap?.terms??[]).filter(t=>g[mode]?.includes(t.group)&&(selected===-1||t.wheel===null||t.wheel===selected));
  };
  function render(){
    if(!snap||!box.open)return;
    const w=box.clientWidth,h=box.clientHeight;
    if(!(w&&h))return;
    const terms=layerTerms(mode);
    viewport.draw(snap,w,h,{mode,view,selected,terms,collider});
    for(const p of box.querySelectorAll('[data-force-view]'))p.setAttribute('aria-pressed',String(p.dataset.forceView===mode));
    for(const p of box.querySelectorAll('[data-wheel]'))p.setAttribute('aria-pressed',String(+p.dataset.wheel===selected));
    $('[data-collider]').setAttribute('aria-pressed',String(collider));
    $('[data-details]').setAttribute('aria-expanded',String(details));
    $('.rr-pdbg__drawer').hidden=!details;
    $('[data-legend]').textContent=words[mode];
    const road=['components','resultant','reaction'].includes(mode);
    $('.rr-pdbg__scale').hidden=!road;
    if(!details)return;
    $('[data-detail-heading]').textContent=options.find(([key])=>key===mode)[1];
    $('table').hidden=!road;
    $('[data-terms]').hidden=road;
    $('[data-scale-note]').textContent=mode==='impact'?'矢印長は、この刻みの最大値に対する相対表示。':mode==='torque'?'トルクは各輪の回転向き。':'法線＋は路面から上へ、前後＋は前へ、横＋はタイヤ左へ。';
    if(road){
      $('tbody').innerHTML=snap.wheels.map(({name,loaded,fx,fy,fz,force},i)=>(selected===-1||selected===i)
        ? '<tr><th scope="row">'+name+'</th><td>'+(loaded?num(fz):'非接地')+'</td><td>'+num(fx)+'</td><td>'+num(fy)+'</td><td>'+num(mag(force))+'</td></tr>':'').join('');
    }else {
      const out=$('[data-terms]');out.replaceChildren();
      if(!terms.length){out.textContent=snap.terms?'この刻みに該当する項目はありません。':'走行中にF8を押すと、この項目も計測できます。';return;}
      for(const t of terms){
        const row=document.createElement('div'), name=document.createElement('span'), amount=document.createElement('strong');
        name.textContent=(t.wheel===null?'':wheelNames[t.wheel]+' · ')+t.name;
        amount.textContent=num(mag(t.force))+' '+t.unit;row.append(name,amount);out.append(row);
      }
    }
  }
  const hide=()=>{if(!box.open)return;box.close();snap=null;viewport.clear();window.removeEventListener('resize',render);onClose();};
  box.addEventListener('cancel',e=>{e.preventDefault();hide();});
  box.addEventListener('click',e=>{
    if(e.target.closest('[data-exit]')){hide();return;}
    if(e.target.closest('[data-angle]')){view=(view+1)%3;render();return;}
    if(e.target.closest('[data-collider]')){collider=!collider;render();return;}
    if(e.target.closest('[data-details]')){details=!details;render();return;}
    const opt=e.target.closest('[data-force-view]');
    if(opt){mode=opt.dataset.forceView;selected=-1;render();return;}
    const w=e.target.closest('[data-wheel]');
    if(w){selected=+w.dataset.wheel;render();}
  });
  document.head.append(style);document.body.append(box);
  return {
    get open(){return box.open;},
    show(world, visual, ledger){
      snap=capturePhysicsDebug(world,visual,ledger);
      box.dataset.closure=snap.closure??'';
      box.dataset.meshCount=viewport.capture(visual);
      mode='resultant';view=0;selected=-1;details=false;collider=false;
      const name=world.car.spec.carId==='TOY_86'?'86 GT':(world.car.spec.label||world.car.spec.name||world.car.spec.carId||'車両');
      $('[data-meta]').textContent=name+'　/　'+snap.model+'　/　'+snap.t.toFixed(3)+' s　/　'+(snap.speed*3.6).toFixed(1)+' km/h　·　一時停止';
      box.showModal();window.addEventListener('resize',render);render();
    },
    hide,
    destroy(){if(box.open)box.close();window.removeEventListener('resize',render);viewport.destroy();box.remove();style.remove();snap=null;},
  };
}

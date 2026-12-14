import { COURSES, VEHICLES } from './launch-catalog.generated.js';
import { launchSession } from './launch-runtime.js';
import { resolveLaunchContext, isR5v1LaunchContext, initialR5v1Preferences } from './launch-data.js';
const launchContext=resolveLaunchContext(location.search);
const r5v1=isR5v1LaunchContext(launchContext);
let draftQuality;
function initialQuality(){try{return r5v1?initialR5v1Preferences(localStorage).quality:undefined}catch{return undefined}}
const selectedQuality=()=>draftQuality ?? readRecord(launchContext.store)?.settings?.quality ?? initialQuality() ?? '';
const root=document.getElementById('launch');
const courses=Array.isArray(COURSES)?COURSES:Object.values(COURSES), vehicles=Array.isArray(VEHICLES)?VEHICLES:Object.values(VEHICLES);
const names=['モード','コース','車両'], codes=['mode','course','car'];
let draft={mode:null,course:null,car:null,rOpps:3,rLevel:'normal',rGrid:'back',rLaps:3};
let step=0, filter='all', task=null, stage='', error=false, detailsOpen=false, last=null, showSettings=false;
const html=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function readRecord(key){try{return JSON.parse(localStorage.getItem(key)||'null')}catch{return null}}
function saveRecord(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch{}}
const course=()=>courses.find(c=>c.id===draft.course), car=()=>vehicles.find(c=>c.id===draft.car);
const ready=()=>!!(draft.mode&&course()&&car());
const fmtCourse=o=>[(Number(o.length||o.raceLength)/1000).toFixed(2)+' km',o.sprint?'片道':'周回'].join(' ／ ');
const displays=()=>[draft.mode==='race'?'レース':draft.mode==='timeattack'?'タイムアタック':null,course()?.jp,car()?.short||car()?.name];
const okLast=d=>!!d&&['race','timeattack'].includes(d.mode)&&courses.some(c=>c.id===d.course)&&vehicles.some(c=>c.id===d.car);
last=readRecord(launchContext.lastSession);if(!okLast(last))last=null;
const button=(a,t,cl='',extra='')=>'<button type="button" data-launch="'+html(a)+'" class="'+cl+'" '+extra+'>'+t+'</button>';
function pathPreview(o){
 const pts=o.pts||o.points;if(!pts?.length||!Array.isArray(pts[0]))return '';
 const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]),a=Math.min(...xs),b=Math.max(...xs),c=Math.min(...ys),d=Math.max(...ys),k=Math.min(190/Math.max(1,b-a),76/Math.max(1,d-c));
 const p=pts.map(([x,y],i)=>(i?'L':'M')+((x-(a+b)/2)*k+100).toFixed(1)+' '+((y-(c+d)/2)*k+43).toFixed(1)).join('')+(o.sprint?'':'Z');
 return '<svg class="l-map" viewBox="0 0 200 86" aria-hidden="true"><path d="'+p+'" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg>';
}
function header(){return '<header class="l-head"><h1 class="l-logo" aria-label="REAL RACING"><span class="word">REAL</span><span class="word">RACING</span><span class="l-venue">霧島リンク</span></h1><p class="l-meta">STARTING GRID<br>出走準備</p></header>'}
function panelHead(title,desc){return '<div class="l-hero"><div><p class="l-kicker">0'+(step+1)+' / 03</p><h2 tabindex="-1" id="l-screen-title">'+title+'</h2><p>'+desc+'</p></div></div>'}
function stepNav(){let d=displays();return '<nav class="l-steps" aria-label="選択の進み具合">'+names.map((n,i)=>button('step:'+i,'<i>0'+(i+1)+'</i><span>'+n+'</span><strong>'+html(d[i]||'未選択')+'</strong>','l-step',(step===i?'aria-current="step" ':'')+((i===1&&!draft.mode)||(i===2&&!draft.course)?'disabled':''))).join('')+'</nav>'}
function side(){let d=displays();return '<aside class="l-side"><h2>出走条件</h2><dl>'+names.map((n,i)=>'<div class="l-summary-row"><dt>'+n+'</dt><dd>'+(d[i]?button('step:'+i,html(d[i])):'未選択')+'</dd></div>').join('')+'</dl><p class="l-lap">'+html(d.filter(Boolean).join(' ／ ')||'モードから選択')+'</p><p>'+(ready()?'出走時に3Dデータを読み込みます。':'選んだ時点では3Dを読み込みません。')+'</p>'+(step===1?button('step:2','車両を選ぶ','cta',course()?'':'disabled'):step===0?button('step:1','コースを選ぶ','cta',draft.mode?'':'disabled'):button('start',draft.mode==='race'?'レース開始':'コースイン','cta',ready()?'':'disabled'))+'</aside>'}
function modes(){return panelHead('走り方を選ぶ','CPUと競うか、自己ベストに挑むか。')+'<div class="l-grid">'+[['race','RACE','レース','CPUとグリッドから周回レース'],['timeattack','TIME ATTACK','タイムアタック','1人でコースに入り、自己ベストと勝負']].map(([id,en,title,desc])=>button('mode:'+id,'<em>'+en+'</em><b>'+title+'</b><small>'+desc+'</small>','l-card l-mode','aria-pressed="'+(draft.mode===id)+'"')).join('')+'</div>'+(last?'<div class="l-actions">'+button('last','前回の出走条件を呼び出す','ghost')+'</div>':'')+'<div class="l-actions">'+button('settings','設定・操作','ghost')+'</div>'}
const kinds=[['all','すべて'],['real','実在'],['sprint','峠'],['fiction','架空']];
function getFiltered(){return courses.filter(c=>filter==='all'||(filter==='sprint'&&c.sprint)||(filter==='real'&&c.real&&!c.sprint)||(filter==='fiction'&&!c.real&&!c.sprint))}
function tracks(){
 const f=course();return panelHead('コースを選ぶ','軽量な地図で、走るコースを見比べる。')+'<div class="l-tabs" aria-label="コースの種類">'+kinds.map(([id,n])=>button('filter:'+id,n,'','aria-pressed="'+(filter===id)+'"')).join('')+'</div><div class="l-grid l-course-grid">'+getFiltered().map(o=>button('course:'+o.id,pathPreview(o)+'<b>'+html(o.jp||o.name)+'</b><small>'+html(fmtCourse(o))+'</small>','l-card','aria-pressed="'+(o.id===draft.course)+'"')).join('')+'</div>'+(f?'<p class="l-detail">'+html(f.desc||f.tag)+'</p>':'')+'<div class="l-actions">'+button('step:0','戻る','ghost')+'</div>';
}
function raceDetails(){
 if(draft.mode!=='race')return '';
 const opts=[['rOpps','相手の台数',Array.from({length:7},(_,i)=>[i+1,(i+1)+'台'])],['rLevel','CPUの強さ',[['easy','やさしい'],['normal','ふつう'],['hard','つよい'],['ace','エース']]],['rGrid','スタート位置',[['back','最後尾'],['mid','中団'],['pole','ポール'],['random','ランダム']]],['rLaps','周回数',[1,2,3,5,8,10].map(n=>[n,n+'周'])]];
 return '<details id="l-race" class="l-advanced" '+(detailsOpen?'open':'')+'><summary>レースの詳細設定</summary><div class="opts">'+opts.map(([k,n,ls])=>k==='rLaps'&&course()?.sprint?'<label>走行区間<select disabled><option>片道1本</option></select></label>':'<label>'+n+'<select data-option="'+k+'">'+ls.map(([id,title])=>'<option value="'+id+'" '+(String(draft[k])===String(id)?'selected':'')+'>'+title+'</option>').join('')+'</select></label>').join('')+'</div></details>';
}
function cars(){
 const x=car();return panelHead('車両を選ぶ','マシンの特徴を見比べて、出走条件を決める。')+'<div class="l-grid">'+vehicles.map(o=>button('car:'+o.id,'<b>'+html(o.name)+'</b><small>'+html(o.desc)+'</small>','l-card','aria-pressed="'+(o.id===draft.car)+'"')).join('')+'</div>'+(x?'<p class="l-detail">'+html(x.name)+' ／ '+html(x.drive==='RWD'?'後輪駆動':x.drive==='AWD'?'4WD':x.drive==='FWD'?'前輪駆動':x.custom?'エンジンと駆動方式を変更可':'')+'<br>セッティングは出走後、ポーズの「ガレージ」から変更できます。</p>':'')+raceDetails()+'<div class="l-actions">'+button('step:1','戻る','ghost')+'</div>';
}
function settings(){return panelHead('設定・操作','出走前の表示品質と操作を確認。')+'<div class="l-advanced"><label>描画品質<select data-setting="quality"><option value="">端末に合わせる</option>'+[['low','低'],['mid','中'],['high','高']].map(([k,v])=>'<option value="'+k+'" '+(selectedQuality()===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label><p class="l-nohint">ゲーム内の操作割り当て・サウンド・車両のセッティングは、出走後のポーズメニューから変更できます。</p><p class="l-nohint">方向キーで移動、Enterで決定、Escで戻る。ゲームパッドは十字キー、Aで決定、Bで戻る。</p></div><div class="l-actions">'+button('settings','戻る','ghost')+'</div>'}
function pending(){
 const label=stage==='canceling'?'読み込みを中止しています':stage==='initialize'?'走行環境を準備しています':stage==='ready'?'準備完了':'選んだコースと車両を読み込んでいます';
 return '<section class="l-loading" aria-labelledby="l-screen-title"><h2 id="l-screen-title" tabindex="-1">'+(error?'読み込みに失敗しました':'出走準備中')+'</h2><p role="status">'+(error?'選択内容はそのままです。再試行するか、条件を変更できます。':label)+'</p><p class="l-nohint">'+html(displays().join(' ／ '))+'</p>'+(error?'':'<div class="l-loadtrack" aria-hidden="true"><i style="width:'+(stage==='ready'?100:stage==='initialize'?78:26)+'%"></i></div>')+'<div class="l-actions">'+(error?button('start','再試行','cta'):'')+button('cancel',error?'選択に戻る':'中止','ghost',!error&&stage!=='fetch'?'disabled':'')+'</div></section>';
}
function render(focus='',keep=false){
 if(root.querySelector('#l-race'))detailsOpen=root.querySelector('#l-race').open;
 const scroll=root.scrollTop;
 root.innerHTML='<div class="l-wrap">'+header()+((task||error)?pending():showSettings?settings():'<div class="l-layout"><section>'+stepNav()+[modes,tracks,cars][step]()+'</section>'+side()+'</div>')+'<p class="l-foot">出走準備では2Dの地図と仕様のみを表示します。</p></div>';
 root.scrollTop=keep?scroll:0;
 if(focus){
 const el=focus==='heading'?root.querySelector('#l-screen-title'):[...root.querySelectorAll('[data-launch]')].find(b=>b.dataset.launch===focus&&!b.disabled);
 if(el)el.focus({preventScroll:true});
 }
}
async function start(){
 if(!ready()||task)return;
 const token=new AbortController();task=token;stage='fetch';error=false;render('heading');
 const runDraft={...draft};if(course()?.sprint)runDraft.rLaps=1;
 try{
  const launchResult=await launchSession(runDraft,{launchContext,qualityOverride:draftQuality,signal:token.signal,onStage(next){if(task===token&&!token.signal.aborted){stage=next;render('',true)}}});
  if(token.signal.aborted){if(task===token){task=null;step=2;render('heading')}return}
  last={...runDraft};if(!launchResult?.recordsVolatile)saveRecord(launchContext.lastSession,last);draftQuality=undefined;
  document.body.classList.remove('rr-shell','rr-home');task=null;
 }catch(e){
  if(token.signal.aborted){if(task===token){task=null;error=false;step=2;render('heading')}return}
  console.error('REAL RACING: launch failed',e);task=null;error=true;render('heading');
 }
}
function command(key){
 const [action,v]=key.split(':');
 if(action==='settings'){showSettings=!showSettings;render('heading');return}
 if(action==='start'){start();return}
 if(action==='cancel'){
  if(task&&stage!=='fetch')return;
  if(task){stage='canceling';task.abort();render('heading');return}
  error=false;step=2;render('heading');return;
 }
 if(action==='last'&&last){draft={...last};step=2;render('heading');return}
 if(action==='step'){
  const next=Number(v);if(next===1&&!draft.mode||next===2&&!course())return;
  step=next;render('heading');return;
 }
 if(action==='mode'){
  draft.mode=v;step=1;render('heading');return;
 }
 if(action==='filter'){filter=v;render(key,true);return}
 if(action==='course'){draft.course=v;render(key,true);return}
 if(action==='car'){draft.car=v;render(key,true)}
}
root.addEventListener('click',e=>{const el=e.target.closest('[data-launch]');if(el&&!el.disabled)command(el.dataset.launch)});
root.addEventListener('change',e=>{
 const o=e.target.dataset.option;if(o){draft[o]=['rOpps','rLaps'].includes(o)?+e.target.value:e.target.value;return}
 if(e.target.dataset.setting==='quality'){if(r5v1){draftQuality=e.target.value;return;}const store=readRecord(launchContext.store)||{};store.settings={...store.settings};if(e.target.value)store.settings.quality=e.target.value;else delete store.settings.quality;saveRecord(launchContext.store,store)}
});
function controls(key,gamepad=false){
 if(!document.body.classList.contains('rr-shell'))return false;
 if(key==='Escape'){
  if(task||error)command('cancel');else if(showSettings)command('settings');else if(step>0)command('step:'+(step-1));return true;
 }
 const buttons=[...root.querySelectorAll('button:not(:disabled)')].filter(b=>b.offsetParent);
 const curr=buttons.indexOf(document.activeElement);
 if(key==='Enter'&&gamepad){if(buttons[curr])buttons[curr].click();else buttons[0]?.focus();return true}
 if(!key.startsWith('Arrow'))return false;
 const selected=buttons[curr];
 if(selected){
 const bounds=selected.getBoundingClientRect(), x=bounds.x+bounds.width/2,y=bounds.y+bounds.height/2;
 const [,arrow]=key.split('Arrow'),vert=arrow==='Up'||arrow==='Down',dir=arrow==='Up'||arrow==='Left'?-1:1;
 const ranked=buttons.flatMap(b=>{if(b===selected)return [];const rect=b.getBoundingClientRect(),dx=rect.x+rect.width/2-x,dy=rect.y+rect.height/2-y,p=(vert?dy:dx)*dir,q=Math.abs(vert?dx:dy);return p>3?[[p+q*2,b]]:[]}).sort((a,b)=>a[0]-b[0]);
 ranked[0]?.[1].focus();
 }else buttons[0]?.focus();
 return true;
}
document.addEventListener('keydown',e=>{if(e.target.matches('select,input,summary')&&e.key!=='Escape')return;if(controls(e.key))e.preventDefault()});
const map={0:'Enter',1:'Escape',12:'ArrowUp',13:'ArrowDown',14:'ArrowLeft',15:'ArrowRight'};let ticks={};
function pads(now){
 if(document.body.classList.contains('rr-shell')&&navigator.getGamepads){
 const p=Array.from(navigator.getGamepads()).find(Boolean);
 if(p)for(const [i,key] of Object.entries(map)){
  const stick={12:p.axes[1]<-.55,13:p.axes[1]>.55,14:p.axes[0]<-.55,15:p.axes[0]>.55};
  const pressed=p.buttons[i]?.pressed||stick[i];
  if(pressed&&!ticks[i]){controls(key,true);ticks[i]=now+360}
  else if(pressed&&+i>=12&&ticks[i]<now){controls(key,true);ticks[i]=now+155}
  else if(!pressed)ticks[i]=0;
 }}
 requestAnimationFrame(pads);
}
window.addEventListener('rr:home',e=>{
 const next=e.detail?.draft, changedCourse=next?.course&&next.course!==draft.course;
 if(next) draft={...draft,...next,...next.race};
 error=!!e.detail?.error; task=null; showSettings=false;
 document.body.classList.add('rr-home','rr-shell');step=changedCourse||error?2:0;render('heading');
});
render();requestAnimationFrame(pads);

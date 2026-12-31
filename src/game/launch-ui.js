// The launch screen, laid out as a car navigation: a place on the map, the conditions for it, the car from its catalogue, then the guidance starts.
import { gamepadSlots } from '../input/gamepad-access.js';
import { COURSES, VEHICLES } from './launch-catalog.generated.js';
import { launchSession } from './launch-runtime.js';
import { TOWN, resolveLaunchContext, isR5v1LaunchContext, initialR5v1Preferences, launchPreferences } from './launch-data.js';
import { loadPrefs, savePrefs } from './town/prefs.js';
import { createMap } from './launch/map.js';
import { createCatalogue, photo, VIEWS } from './launch/catalogue.js';
const launchContext=resolveLaunchContext(location.search);
const r5v1=isR5v1LaunchContext(launchContext);
let draftPreferences={}, townMood=loadPrefs().mood;
function selectedPreferences(){
 const saved=readRecord(launchContext.store)?.settings;
 let inherited={};if(r5v1&&!saved)try{inherited=initialR5v1Preferences(localStorage)}catch{}
 return {quality:'',volume:.8,engineSynth:'auto',auto:true,steerSens:1,...launchPreferences(inherited),...launchPreferences(saved),...draftPreferences};
}
const root=document.getElementById('launch');
const courses=Array.isArray(COURSES)?COURSES:Object.values(COURSES), vehicles=Array.isArray(VEHICLES)?VEHICLES:Object.values(VEHICLES);
const town={...TOWN,town:true,real:true,pref:'東京都',desc:'国立市の谷保駅前を、実際の地図から再現。信号、踏切、歩行者、自転車。接触判定あり。'};
const order=['yaho','wangan','suzuka','suzuka_east','fuji','motegi','sugo','autopolis','okayama','tsukuba','tsukuba1000','turnpike','haruna','haruna_up'];
const rank=p=>(order.indexOf(p.id)+99)%99;
const places=[town,...courses].sort((a,b)=>rank(a)-rank(b));
const place=id=>places.find(p=>p.id===id);
const modeNames={race:'レース',timeattack:'タイムアタック',drive:'ドライブ'};
const modesOf=p=>p.town?['drive']:p.id==='wangan'?['drive','race','timeattack']:['race','timeattack'];
const kinds=[['all','すべて',()=>true],['real','実在',p=>p.real&&!p.sprint],['sprint','峠',p=>p.sprint],['fiction','架空',p=>!p.real]];
const inKind=p=>kinds.find(k=>k[0]===filter)[2](p);
// 0: where to, on the map.  1: which car, in the catalogue.  2: the conditions for the place chosen.
let step=0, filter='all', task=null, stage='', part=null, error=false, last=null, showSettings=false, peek=null;
let draft={mode:'timeattack',course:null,car:'NIS_S15',rOpps:3,rLevel:'normal',rGrid:'back',rLaps:3};
const html=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function readRecord(key){try{return JSON.parse(localStorage.getItem(key)||'null')}catch{return null}}
function saveRecord(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch{}}
const inTown=()=>draft.mode==='drive'&&draft.course===TOWN.id;
const course=()=>inTown()?town:courses.find(c=>c.id===draft.course), car=()=>inTown()?TOWN.car:vehicles.find(c=>c.id===draft.car);
const ready=()=>!!(draft.mode&&course()&&car());
const okLast=d=>!!d&&(d.mode==='drive'&&d.course===TOWN.id)||!!d&&(['race','timeattack'].includes(d.mode)||(d.mode==='drive'&&d.course==='wangan'))&&courses.some(c=>c.id===d.course)&&vehicles.some(c=>c.id===d.car);
last=readRecord(launchContext.lastSession);if(!okLast(last))last=null;
if(last?.car&&last.course!==TOWN.id)draft.car=last.car;
const here=()=>last?.course??'wangan';
const time=t=>Math.floor(t/60)+':'+(t%60).toFixed(3).padStart(6,'0');
const km=p=>(p.length/1000).toFixed(2)+'km';
const button=(a,t,cl='',extra='')=>'<button type="button" data-launch="'+html(a)+'" class="'+cl+'" '+extra+'>'+t+'</button>';
const choice=(a,now,list)=>'<div class="seg" role="group">'+list.map(([v,t])=>button(a+':'+v,t,'','aria-pressed="'+(String(v)===String(now))+'"')).join('')+'</div>';

root.innerHTML='<canvas class="l-map" aria-hidden="true"></canvas>'+
 '<section class="pan l-dest" aria-labelledby="l-title"><header><h1>REAL RACING</h1>'+button('settings','設定')+'</header><h2 id="l-title">どこを走りますか</h2><div class="l-kinds"></div><div class="l-list"></div><div class="l-last"></div></section>'+
 '<div class="pan l-tools">'+button('zoom:1','＋','','aria-label="拡大"')+button('zoom:-1','−','','aria-label="縮小"')+button('step:0:all','全国')+'</div><div class="l-scale" aria-hidden="true"><span></span><i></i></div><small class="l-credit"></small>'+
 '<section class="pan l-card" aria-label="走る条件"></section><section class="l-catalogue" aria-label="車のカタログ"></section>'+
 '<section class="pan l-guide" aria-labelledby="l-guide"></section><div class="l-veil"><section class="pan l-settings" role="dialog" aria-modal="true" aria-labelledby="l-settings"></section></div>';
const $=q=>root.querySelector(q);
const el={canvas:$('.l-map'),dest:$('.l-dest'),kinds:$('.l-kinds'),list:$('.l-list'),last:$('.l-last'),card:$('.l-card'),book:$('.l-catalogue'),guide:$('.l-guide'),veil:$('.l-veil'),settings:$('.l-settings')};

// ---- map ----
// What the panels leave free of the window.
function frame(){
 if(innerWidth<=760&&innerHeight>520)return {left:14,right:14,top:20,bottom:(step===0?el.dest:el.card).offsetHeight+14||innerHeight*.5};
 if(task||error)return {left:60,right:60,top:190,bottom:60};
 return {left:step&&innerWidth<=760?20:el.dest.offsetWidth+36,right:84,top:30,bottom:step===0?30:el.card.offsetHeight+34};
}
const chart=createMap(el.canvas,{places,frame,onPick:id=>command('course:'+id),onMove:({width,label})=>{$('.l-scale i').style.width=width+'px';$('.l-scale span').textContent=label}});
const reach=ms=>step===0?peek?chart.visit(peek,false,ms):chart.overview(ms):chart.visit(draft.course,true,ms);
const getJSON=async name=>{const r=await fetch('./launch/'+name+'.json');if(!r.ok)throw new Error('HTTP '+r.status+' '+name);return r.json()};
let shown='';
// Moves the map when the place or the panels have changed.
function follow(jump){
 const key=[step===0?'map':'near',step===0?peek:draft.course,!!task,step===2&&el.card.offsetHeight].join();if(key===shown&&!jump)return;shown=key;
 if(task){if(here()!==draft.course)chart.journey(here(),draft.course);return}
 if(step!==1)reach(jump?0:undefined);
}
Promise.all([getJSON('japan'),getJSON('atlas')]).then(([japan,atlas])=>{chart.prepare(japan,atlas);$('.l-credit').textContent=chart.credit;follow(true)}).catch(e=>console.warn('REAL RACING: map not available',e));
addEventListener('resize',()=>{if(!document.body.classList.contains('rr-shell'))return;chart.resize();if(!task)reach(0)});
document.fonts?.ready.then(()=>chart.redraw());

// ---- catalogue ----
let catalogue=null, figures=null;
const loadFigures=()=>figures||=getJSON('cars').catch(e=>{console.warn('REAL RACING: car figures not available',e);figures=null;return []});
async function openCatalogue(id,turn){
 const list=await loadFigures();catalogue||=createCatalogue(el.book,{cars:vehicles,figures:list});
 if(step!==1)return;catalogue.open(id,turn);focusOn('take:'+id);
}

// ---- panels ----
const silhouette=p=>{
 if(p.town)return '<svg viewBox="0 0 44 36" aria-hidden="true"><path d="M2 12H42M12 2V34M12 24H42M29 12V34M2 30L12 24"/></svg>';
 const xs=p.pts.map(q=>q[0]),ys=p.pts.map(q=>q[1]),a=Math.min(...xs),b=Math.max(...xs),c=Math.min(...ys),d=Math.max(...ys),k=Math.min(40/Math.max(1,b-a),32/Math.max(1,d-c));
 return '<svg viewBox="0 0 44 36" aria-hidden="true"><path d="'+p.pts.map(([x,y],i)=>(i?'L':'M')+((x-(a+b)/2)*k+22).toFixed(1)+' '+((y-(c+d)/2)*k+18).toFixed(1)).join('')+(p.sprint?'':'Z')+'"/></svg>';
};
const whereabouts=p=>p.real?p.pref:'架空のコース';
function destinations(){
 const now=step===0?peek:draft.course;
 el.kinds.innerHTML=choice('filter',filter,kinds);
 el.list.innerHTML=places.filter(inKind).map(p=>button('course:'+p.id,silhouette(p)+'<b>'+html(p.jp)+'</b><span>'+html(whereabouts(p))+'</span><em>'+(p.town?'1.4km四方':km(p))+'</em>','','aria-pressed="'+(p.id===now)+'"')).join('');
 const p=place(here());
 el.last.innerHTML=last?button('last','前回の目的地<b>'+html(p.jp)+'　'+html(last.course===TOWN.id?TOWN.car.short:vehicles.find(c=>c.id===last.car).short)+'　'+modeNames[last.mode]+'</b>'):button('course:wangan','おすすめ<b>湾岸ループ</b>');
}
const moods=[['calm','平穏','交通は穏やか。警察の追跡や突発イベントはありません。'],['normal','ふつう','故障車や急ぐ車が出現。危険運転で警察が追跡します。'],['chaos','カオス','突発イベントが増え、速度超過で警察に追われやすくなります。']];
const night=()=>draft.course==='wangan'&&draft.mode==='drive'&&draft.timeOfDay==='night';
const picture=()=>'./launch/place-'+(inTown()?'yaho_'+(townMood||'normal'):draft.course+(night()?'_night':'')+'_'+draft.car)+'.webp';
const row=(name,body)=>'<div class="l-row"><span>'+name+'</span>'+body+'</div>';
function rows(p){
 const out=[row('走り方',choice('mode',draft.mode,modesOf(p).map(m=>[m,modeNames[m]])))];
 if(p.town)out.push(row('街の様子',choice('mood',townMood,moods)),row('クルマ','<p>86 GT<small>この街は86 GTで走ります</small></p>'));
 else out.push(row('クルマ',button('step:1','<img alt="" src="'+photo(draft.car,'front')+'"><b>'+html(car().name)+'</b><em>カタログで選ぶ</em>','l-pick')));
 if(p.id==='wangan'&&draft.mode==='drive')out.push(row('時間帯',choice('time',draft.timeOfDay||'day',[['day','昼'],['night','夜']])));
 if(draft.mode==='race')out.push(row('周回',p.sprint?'<p>片道1本</p>':choice('opt:rLaps',draft.rLaps,[1,2,3,5,8,10].map(n=>[n,n+'周']))),
  row('相手',choice('opt:rOpps',draft.rOpps,[1,2,3,4,5,6,7].map(n=>[n,n+'台']))),
  row('強さ',choice('opt:rLevel',draft.rLevel,[['easy','やさしい'],['normal','ふつう'],['hard','つよい'],['ace','エース']])),
  row('位置',choice('opt:rGrid',draft.rGrid,[['back','最後尾'],['mid','中団'],['pole','ポール'],['random','ランダム']])));
 return out.join('');
}
// The climb along the lap, from the lowest point up.
const profile=p=>{const n=p.alt.length-1,k=36/Math.max(12,...p.alt);return '<svg class="l-climb" viewBox="0 0 '+n+' 40" preserveAspectRatio="none" aria-hidden="true"><path d="M0 40'+p.alt.map((y,i)=>'L'+i+' '+(38-y*k).toFixed(1)).join('')+'L'+n+' 40Z"/></svg>'};
const about=p=>p.town?moods.find(m=>m[0]===townMood)?.[2]??p.desc:p.id==='wangan'&&draft.mode==='drive'?'一般車が行き交う4車線の高速道路。タイムは計りません。一般車との接触判定はありません。':p.desc.replace(/ ?(接続部標高|地図：).*$/,'');
function conditions(){
 const p=place(draft.course);if(!p)return;
 const facts=p.town?[['範囲','1.4km四方'],['クルマ',TOWN.car.short]]:[[p.sprint?'片道':'一周',km(p)],['高低差',p.climb+'m'],...(draft.mode==='drive'?[]:[['ゴールド',time(p.gold[vehicles.findIndex(c=>c.id===draft.car)])]])];
 const body='<div class="l-photo"></div><div class="l-mid"><h2 tabindex="-1">'+html(p.jp)+'<span>'+html(whereabouts(p))+'</span>'+button('step:0','地図に戻る','l-return')+'</h2><p>'+html(about(p))+'</p><div class="l-rows">'+rows(p)+'</div></div>'+
  '<div class="l-act"><dl>'+facts.map(([a,b])=>'<div><dt>'+a+'</dt><dd>'+b+'</dd></div>').join('')+'</dl>'+(p.town?'':profile(p))+button('start','案内開始','l-go')+'</div>';
 const scroll=el.card.scrollTop;el.card.innerHTML=body;el.card.scrollTop=scroll;$('.l-photo').style.backgroundImage='url('+picture()+')';
}
function settings(){
 const p=selectedPreferences(), slide=(k,min,max,by)=>'<div class="l-slide"><input type="range" data-setting="'+k+'" min="'+min+'" max="'+max+'" step="'+by+'" value="'+p[k]+'"><output>'+figure(k,p[k])+'</output></div>';
 el.settings.innerHTML='<header><h2 id="l-settings">設定</h2>'+button('settings','閉じる')+'</header><div class="l-rows">'+
  row('描画品質',choice('set:quality',p.quality,[['','端末に合わせる'],['low','低'],['mid','中'],['high','高']]))+row('音量',slide('volume',0,1,.05))+
  row('エンジン音',choice('set:engineSynth',p.engineSynth,[['auto','自動'],['mech','Firing Order'],['lite','軽量'],['classic','従来版']]))+
  row('変速',choice('set:auto',p.auto,[[true,'AT'],[false,'MT']]))+row('ステア感度',slide('steerSens',.6,1.5,.05))+'</div>'+
  '<p>次の案内開始から使います。読み込みを中止したときは、保存済みの設定を書き換えません。</p><p>操作の割り当てや車両の細かい設定は、走行中のポーズから変更できます。</p>'+
  '<p>方向キーで選び、Enterで決定、Escで戻る。ゲームパッドは十字キーで選び、Aで決定、Bで戻る。</p><p>'+html(chart.credit)+'</p>';
}
const figure=(k,v)=>k==='volume'?Math.round(v*100)+'%':(+v).toFixed(2)+'×';
// The town reports how far it has got, and can be called off until it is ready.
const loaded=()=>stage==='ready'?100:stage==='initialize'?(part===null?78:Math.round(10+90*part)):inTown()?6:26;
const stoppable=()=>stage==='fetch'||stage==='initialize'&&inTown();
function guidance(){
 const label=stage==='canceling'?'読み込みを中止しています':stage==='initialize'?(inTown()?'街並みを組み立てています':'コースとクルマを準備しています'):stage==='ready'?'まもなく到着します':inTown()?'街の地図を読み込んでいます':'コースとクルマを読み込んでいます';
 el.guide.innerHTML='<h2 id="l-guide" tabindex="-1">'+(error?'読み込みに失敗しました':html(course()?.jp)+'へ案内します')+'</h2>'+(error?'':'<div class="l-progress" aria-hidden="true"><i style="width:'+loaded()+'%"></i></div>')+
  '<p role="status">'+(error?'選んだ内容はそのままです。もう一度試すか、条件を変えてください。':label)+'</p><div class="l-guide-do">'+(error?button('start','もう一度試す','l-again'):'')+button('cancel',error?'条件に戻る':'中止','',!error&&!stoppable()?'disabled':'')+'</div>';
}
// The car on the map moves with the loading.
let driven=0;
function drive(){if(!task){driven=0;chart.set({driving:0});return}driven+=(loaded()/100-driven)*.06;chart.set({driving:driven});requestAnimationFrame(drive)}

const scene=()=>showSettings?el.settings:task||error?el.guide:step===1?el.book:step===2?el.card:el.dest;
function focusOn(key){[...scene().querySelectorAll('[data-launch]')].filter(b=>b.dataset.launch===key&&!b.disabled).pop()?.focus({preventScroll:true})}
function render(focus='',keep=false){
 const busy=!!task||error;
 if(!inTown()&&draft.course===TOWN.id)draft.mode='drive';
 if(draft.course&&!modesOf(place(draft.course)).includes(draft.mode))draft.mode=modesOf(place(draft.course)).at(-1);
 if(!draft.course&&step)step=0;
 for(const [name,on] of [['at-map',step===0&&!busy],['at-car',step===1&&!busy],['at-card',step===2&&!busy],['busy',busy],['open',showSettings]])root.classList.toggle(name,on);
 for(const e of [el.dest,el.card,el.book])e.inert=busy||showSettings;
 el.card.inert||=step!==2;el.book.inert||=step!==1;if(step===1)el.dest.inert=true;
 document.body.classList.toggle('rr-night',step>0&&night());chart.night(step>0&&night());
 destinations();conditions();if(busy)guidance();if(showSettings)settings();
 chart.set({selected:step===0?peek:draft.course,here:here(),shown:inKind});chart.run(true);if(!task||!keep)follow();
 if(focus==='heading'){
  if(showSettings)focus='settings';else if(busy)focus=error?'start':'cancel';else if(step===2)focus='start';else if(step===0)focus=peek&&inKind(place(peek))?'course:'+peek:last?'last':'course:'+places.find(inKind).id;
  if(step===1&&!busy&&!showSettings){openCatalogue(draft.car,false);return}
 }
 if(focus)focusOn(focus);
 if(step===0)el.list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
}
async function start(){
 if(!ready()||task)return;
 const token=new AbortController();task=token;stage='fetch';part=null;error=false;render('heading');drive();
 const runDraft={...draft};if(course()?.sprint)runDraft.rLaps=1;
 if(inTown())runDraft.mood=townMood;
 try{
  const launchResult=await launchSession(runDraft,{launchContext,preferenceOverrides:{...draftPreferences},signal:token.signal,onStage(next,k=null){
   if(task!==token||token.signal.aborted)return;
   const same=stage===next;stage=next;part=k;const bar=same&&$('.l-progress i');
   if(bar)bar.style.width=loaded()+'%';else render('heading',true);
  }});
  if(token.signal.aborted){if(task===token){task=null;step=2;render('heading')}return}
  last={...runDraft};if(!launchResult?.recordsVolatile)saveRecord(launchContext.lastSession,last);draftPreferences={};
  document.body.classList.remove('rr-shell','rr-home');task=null;chart.run(false);shown='';
 }catch(e){
  if(token.signal.aborted){if(task===token){task=null;error=false;step=2;render('heading')}return}
  console.error('REAL RACING: launch failed',e);task=null;error=true;render('heading');
 }
}
function command(key){
 const [action,v,w]=key.split(':');
 if(action==='settings'){showSettings=!showSettings;render('heading',true);if(!showSettings&&step===0)focusOn('settings');return}
 if(action==='set'){const value=v==='auto'?w==='true':w;Object.assign(draftPreferences,launchPreferences({[v]:value}));settings();focusOn(key);return}
 if(action==='start'){start();return}
 if(action==='cancel'){
  if(task&&!stoppable())return;
  if(task){stage='canceling';task.abort();render('heading');return}
  error=false;step=2;render('heading');return;
 }
 if(task)return;
 if(action==='zoom'){chart.zoom(v*.9);return}
 if(action==='last'&&last){draft={...draft,...last};if(inTown()&&moods.some(([id])=>id===last.mood))townMood=last.mood;if(!vehicles.some(c=>c.id===draft.car))draft.car='NIS_S15';step=2;render('heading');return}
 if(action==='step'){
  const next=Number(v);if(next&&!draft.course)return;
  if(next===0){peek=w==='all'?null:draft.course;if(w==='all')shown=''}
  step=next;render('heading');return;
 }
 if(action==='mode'){draft.mode=v;render(key,true);return}
 if(action==='filter'){filter=v;render(key,true);return}
 if(action==='course'){draft.course=v;step=2;render('heading');return}
 if(action==='opt'){draft[v]=['rOpps','rLaps'].includes(v)?+w:w;render(key,true);return}
 if(action==='time'){draft.timeOfDay=v;render(key,true);return}
 if(action==='mood'){townMood=v;savePrefs({...loadPrefs(),mood:v});render(key,true);return}
 // In the catalogue: turn to a car, look at it from another side, take it.
 if(action==='car'){openCatalogue(v,true);return}
 if(action==='view'){catalogue?.look(v);return}
 if(action==='take'){draft.car=v;step=2;render('heading')}
}
root.addEventListener('click',e=>{const b=e.target.closest('[data-launch]');if(b&&!b.disabled)command(b.dataset.launch)});
root.addEventListener('input',e=>{
 const key=e.target.dataset.setting;if(!['volume','steerSens'].includes(key))return;
 const value=Number(e.target.value);Object.assign(draftPreferences,launchPreferences({[key]:value}));e.target.nextElementSibling.textContent=figure(key,value);
});
// Going down the list by key or pad, the map shows each place in passing.
el.list.addEventListener('focusin',e=>{
 const b=e.target.closest('[data-launch]');if(step!==0||!b?.matches(':focus-visible'))return;const id=b.dataset.launch.slice(7);if(id===peek)return;
 peek=id;for(const o of el.list.children)o.setAttribute('aria-pressed',String(o===b));chart.set({selected:id});follow();
});
function controls(key,gamepad=false){
 if(!document.body.classList.contains('rr-shell'))return false;
 if(key==='Escape'){
  if(showSettings)command('settings');else if(task||error)command('cancel');else if(step===1)command('step:2');else if(step===2)command('step:0');return true;
 }
 const area=scene(), buttons=[...area.querySelectorAll('button:not(:disabled),input')].filter(b=>b.offsetParent);
 const active=buttons.includes(document.activeElement)?document.activeElement:null;
 if(key==='Enter'&&gamepad){if(active?.matches('button'))active.click();else if(!active)buttons[0]?.focus();return true}
 if(!key.startsWith('Arrow'))return false;
 const vert=key==='ArrowUp'||key==='ArrowDown',dir=key==='ArrowUp'||key==='ArrowLeft'?-1:1;
 if(area===el.book&&catalogue){
  if(vert){const i=VIEWS.findIndex(q=>q[0]===catalogue.view);command('view:'+VIEWS[(i+dir+VIEWS.length)%VIEWS.length][0])}else command('car:'+catalogue.next(dir));
  return true;
 }
 if(!active){buttons[0]?.focus();return true}
 if(!vert&&active.matches('input')){dir>0?active.stepUp():active.stepDown();active.dispatchEvent(new Event('input',{bubbles:true}));return true}
 const group=active.closest('.seg');
 if(!vert&&group){const next=[...group.children][[...group.children].indexOf(active)+dir];if(next){next.click();return true}}
 const a=active.getBoundingClientRect(), x=a.x+a.width/2,y=a.y+a.height/2;
 const ranked=buttons.flatMap(b=>{if(b===active||group&&b.closest('.seg')===group)return [];const r=b.getBoundingClientRect(),dx=r.x+r.width/2-x,dy=r.y+r.height/2-y,p=(vert?dy:dx)*dir,q=Math.abs(vert?dx:dy);return p>3?[[p+q*(vert&&b.closest('.seg,.l-list')?.2:2),b]]:[]}).sort((m,n)=>m[0]-n[0]);
 const best=ranked[0]?.[1];(best?.closest('.seg')?.querySelector('[aria-pressed=true]')||best)?.focus();
 return true;
}
document.addEventListener('keydown',e=>{
 if(!document.body.classList.contains('rr-shell'))return;
 // A key held down must not press the button that the focus has just moved to.
 if(e.repeat&&(e.key==='Enter'||e.key===' ')){e.preventDefault();return}
 if(e.target.matches('input')&&(e.key==='ArrowLeft'||e.key==='ArrowRight'))return;
 if(controls(e.key))e.preventDefault();
});
const map={0:'Enter',1:'Escape',12:'ArrowUp',13:'ArrowDown',14:'ArrowLeft',15:'ArrowRight'};let ticks={};
function pads(now){
 if(document.body.classList.contains('rr-shell')){
 const connected=Array.from(gamepadSlots()).filter(p=>p?.connected);
 for(const [i,key] of Object.entries(map)){
  const pressed=connected.some(p=>{
   const stick={12:p.axes[1]<-.55,13:p.axes[1]>.55,14:p.axes[0]<-.55,15:p.axes[0]>.55};
   return p.buttons[i]?.pressed||stick[i];
  });
  if(pressed&&!ticks[i]){controls(key,true);ticks[i]=now+360}
  else if(pressed&&+i>=12&&ticks[i]<now){controls(key,true);ticks[i]=now+155}
  else if(!pressed)ticks[i]=0;
 }}
 requestAnimationFrame(pads);
}
window.addEventListener('rr:home',e=>{
 const next=e.detail?.draft, changedCourse=next?.course&&next.course!==draft.course;
 if(next) draft={...draft,...next,...next.race};
 if(next?.mood&&next.course===TOWN.id)townMood=next.mood;
 error=!!e.detail?.error; task=null; showSettings=false; peek=next?.course??null;
 document.body.classList.add('rr-home','rr-shell');step=changedCourse||error?2:0;render('heading');
});
render();requestAnimationFrame(pads);(window.requestIdleCallback||setTimeout)(loadFigures);

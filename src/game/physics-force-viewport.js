import * as THREE from 'three';

const V=(a)=>new THREE.Vector3(...a);
const add=(a,b,k=1)=>a.map((x,i)=>x+k*b[i]);
const mul=(a,k)=>a.map(x=>x*k);
const mag=a=>Math.hypot(...a);
const N=(n)=>Math.round(n).toLocaleString('ja-JP');
const INK='#20343c',NET='#263e3f';
const component=['#0c766d','#ac601e','#7d49a3'];
const stops=[[28,106,134],[122,132,57],[201,100,53],[188,53,43]];
export function contactColor(n){
  const s=Math.max(0,Math.min(2.999,n/2000)),i=Math.floor(s),u=s-i;
  return 'rgb('+stops[i].map((x,k)=>Math.round(x+(stops[i+1][k]-x)*u)).join(',')+')';
}
export function makeForceViewport(sceneCanvas, chart){
  const ctx=chart.getContext('2d'), scene=new THREE.Scene();
  const camera=new THREE.OrthographicCamera(), tmp=new THREE.Vector3();
  const body=new THREE.Group();scene.add(body);
  const shell=new THREE.MeshStandardMaterial({color:0x65838d,roughness:.45,metalness:.22,side:THREE.DoubleSide});
  const rubber=new THREE.MeshStandardMaterial({color:0x263536,roughness:.82,side:THREE.DoubleSide});
  const part=new THREE.MeshStandardMaterial({color:0xa3afb0,roughness:.4,metalness:.24,side:THREE.DoubleSide});
  scene.add(new THREE.HemisphereLight(0xf1f8ff,0x6a726c,2.1));
  const l=new THREE.DirectionalLight(0xfff7e4,3.0);l.position.set(-3,9,2);scene.add(l);
  const rim=new THREE.DirectionalLight(0xc2e4f5,1.75);rim.position.set(7,3,-8);scene.add(rim);
  let renderer=null, unavailable=false, shapes=0, cached='';
  function capture(visual){
    body.clear();shapes=0;cached='';
    if(!visual)return shapes;
    visual.updateWorldMatrix(true,true);
    visual.traverseVisible(obj=>{
      if(!obj.isMesh||!obj.geometry?.attributes.position)return;
      const name=obj.name||'', selected=/wheel|tire|pneu/i.test(name)?rubber:/caliper|disc|rim/i.test(name)?part:shell;
      const clone=new THREE.Mesh(obj.geometry,selected);
      clone.matrixAutoUpdate=false;clone.matrix.copy(obj.matrixWorld);
      body.add(clone);shapes++;
    });
    return shapes;
  }
  function clear(){body.clear();shapes=0;cached='';}
  function destroy(){
    clear();shell.dispose();rubber.dispose();part.dispose();
    if(renderer){renderer.dispose();renderer.forceContextLoss();renderer=null;}
  }
  function draw(s,w,h,{mode,view,selected,terms,collider}){
    const dpr=Math.min(window.devicePixelRatio||1,1.5);
    const old=chart.width===Math.round(w*dpr)&&chart.height===Math.round(h*dpr);
    if(!old){chart.width=Math.round(w*dpr);chart.height=Math.round(h*dpr);}
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    const f=V([s.box.fx,0,s.box.fz]), left=V([s.box.lx,0,s.box.lz]), center=V(s.center), UP=new THREE.Vector3(0,1,0);
    const eye=view===1?left.clone().multiplyScalar(-.54).addScaledVector(f,.12).addScaledVector(UP,1.7)
      :view===2?left.clone().multiplyScalar(-1.45).addScaledVector(f,.07).addScaledVector(UP,.31)
      :left.clone().multiplyScalar(-1.35).addScaledVector(f,.95).addScaledVector(UP,.93);
    const aspect=w/h, span=Math.max(4.75,7.45/aspect);
    camera.top=span/2;camera.bottom=-span/2;
    camera.left=-span*aspect/2;camera.right=span*aspect/2;
    camera.near=.1;camera.far=40;camera.position.copy(center).addScaledVector(eye.normalize(),9.5);
    camera.up.copy(UP);camera.lookAt(center);camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
    l.position.copy(center).add(new THREE.Vector3(-4,7,3));l.target.position.copy(center);l.target.updateMatrixWorld();
    rim.position.copy(center).add(new THREE.Vector3(7,3,-8));rim.target.position.copy(center);rim.target.updateMatrixWorld();
    if(!renderer&&!unavailable){try{
      renderer=new THREE.WebGLRenderer({canvas:sceneCanvas,alpha:true,antialias:true,preserveDrawingBuffer:true});
      renderer.setClearColor(0xffffff,0);renderer.setPixelRatio(dpr);
      renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.18;
    }catch{unavailable=true;}}
    const key=w+'x'+h+':'+dpr+':'+view;
    if(renderer&&cached!==key){
      renderer.setSize(w,h,false);renderer.render(scene,camera);cached=key;
    }
    const proj=(v)=>{
      tmp.set(v[0],v[1],v[2]).project(camera);
      return [(tmp.x*.5+.5)*w,(-tmp.y*.5+.5)*h];
    };
    const stroke=(a,b,c,width=1,pattern=[])=>{
      ctx.beginPath();ctx.setLineDash(pattern);ctx.strokeStyle=c;ctx.lineWidth=width;
      ctx.moveTo(...a);ctx.lineTo(...b);ctx.stroke();ctx.setLineDash([]);
    };
    const dot=(p,ink,r=4)=>{
      ctx.beginPath();ctx.fillStyle='#f6f7f3';ctx.arc(...p,r+2,0,Math.PI*2);ctx.fill();
      ctx.beginPath();ctx.fillStyle=ink;ctx.arc(...p,r,0,Math.PI*2);ctx.fill();
    };
    const rects=[];
    const pills=(title,value,at,ink,offset=[8,-11])=>{
      const big=!!value;
      ctx.font='650 12px "Noto Sans CJK JP",Meiryo,sans-serif';
      const top=ctx.measureText(title).width;
      ctx.font='750 19px system-ui,sans-serif';
      const width=Math.max(top,value?ctx.measureText(value).width:0)+19, height=big?50:26;
      let found;
      const opts=[offset,[12,10],[-width-10,-height-4],[-width-10,10],[8,-height-29],[-width-8,34]];
      for(const [dx,dy] of opts){
        const x=Math.max(10,Math.min(w-width-10,at[0]+dx)),y=Math.max(84,Math.min(h-height-66,at[1]+dy));
        const ok=!rects.some(r=>x<r[0]+r[2]+4&&x+width+4>r[0]&&y<r[1]+r[3]+4&&y+height+4>r[1]);
        if(ok){found=[x,y];break;}
      }
      if(!found)return;
      const [x,y]=found;rects.push([x,y,width,height]);
      stroke(at,[Math.max(x,Math.min(x+width,at[0])),Math.max(y,Math.min(y+height,at[1]))],'#829694',1);
      ctx.fillStyle='#f7f8f4ee';ctx.fillRect(x,y,width,height);
      ctx.fillStyle=ink;ctx.fillRect(x,y,2,height);
      ctx.textBaseline='top';ctx.font='650 12px "Noto Sans CJK JP",Meiryo,sans-serif';ctx.fillText(title,x+8,y+4);
      if(value){ctx.font='750 19px system-ui,sans-serif';ctx.fillText(value,x+8,y+21);}
    };
    const arrow=(origin,force,scale,ink,width=3,pattern=[])=>{
      const a=proj(origin),b=proj(add(origin,force,1/scale));
      const dx=b[0]-a[0],dy=b[1]-a[1],d=Math.hypot(dx,dy);
      if(d<3){dot(a,ink,3);return a;}
      const x=dx/d,y=dy/d,head=Math.min(15,Math.max(5,d*.35));
      dot(a,ink,width*.75);
      stroke(a,b,'#f1f4eff0',width+4,pattern);
      stroke(a,b,ink,width,pattern);
      ctx.beginPath();ctx.fillStyle=ink;ctx.moveTo(...b);
      ctx.lineTo(b[0]-x*head+y*head*.42,b[1]-y*head-x*head*.42);
      ctx.lineTo(b[0]-x*head-y*head*.42,b[1]-y*head+x*head*.42);ctx.fill();
      return b;
    };
    const base=[s.box.cx,Math.min(...s.wheels.map(x=>x.patch[1]))-.035,s.box.cz];
    const F=[s.box.fx,0,s.box.fz], L=[s.box.lx,0,s.box.lz];
    const flat=(x,z)=>add(add(base,L,x),F,z);
    if(collider||!renderer||!shapes){
      const corners=[[-1,-1],[-1,1],[1,1],[1,-1],[-1,-1]].map(([x,z])=>proj(flat(x*s.box.hx,z*s.box.hz)));
      for(let i=1;i<corners.length;i++)stroke(corners[i-1],corners[i],'#5a6c73',1.25,[7,5]);
    }
    // Scale line and a front datum are geometric annotations, not simulated airflow.
    const front=flat(0,s.box.hz+.36), frontTip=proj(add(front,F,.62));
    arrow(front,F,1.58,INK,1.7);pills('前方  FRONT','',frontTip,INK,[4,-10]);
    const roadModes=['resultant','reaction','components'];
    if(roadModes.includes(mode)){
      const strongest=s.wheels.reduce((a,b)=>mag(a.force)>=mag(b.force)?a:b);
      const scale=6300;
      for(const tire of [...s.wheels].sort((a,b)=>proj(a.patch)[1]-proj(b.patch)[1])){
        const i=s.wheels.indexOf(tire);
        if(!tire.loaded){dot(proj(tire.patch),'#767d7b',3);continue;}
        const m=mag(tire.force),ink=contactColor(m);
        if(mode==='components'){
          const vs=[mul(tire.normal,tire.fz),mul(tire.forward,tire.fx),mul(tire.lateral,tire.fy)];
          vs.forEach((v,k)=>{
            if(mag(v)<45)return;
            const p=arrow(tire.patch,v,scale,component[k],2.5,k===1?[4,3]:[]);
            if(selected===i)pills(['法線','前後','横'][k],N(mag(v))+' N',p,component[k]);
          });
          if(selected!==i)pills(tire.name,'',proj(tire.patch),INK,[7,8]);
        }else {
          const normal=tire.normal, xy=[-.12,.12], pad=tire.patch;
          const contact=(f,l)=>proj(add(add(add(pad,normal,.004),tire.forward,f),tire.lateral,l));
          stroke(contact(-.16,0),contact(.16,0),'#829a98',1.3);
          stroke(contact(0,xy[0]),contact(0,xy[1]),'#829a98',1.3);
          const p=arrow(pad,mul(tire.force,mode==='reaction'?-1:1),scale,ink,tire===strongest?5:3.7,mode==='reaction'?[5,3]:[]);
          pills(tire.name+(tire===strongest?' · 最大':''),N(m)+' N',p,ink,[8,-46]);
        }
      }
    }
    if(mode==='resultant'||mode==='chassis'){
      const p=arrow(s.center,s.chassis,mode==='chassis'?8000:6300,NET,5.2);
      pills('車体合力',N(mag(s.chassis))+' N',p,NET,[-20,13]);
    }
    if(terms.length){
      const colors={gravity:'#685091',aero:'#006f83',link:'#a85d40',spring:'#027362',torque:'#70459c',impact:'#ab4b27'};
      const imp=Math.max(35,...terms.map(t=>mag(t.force)));
      for(const [i,t] of terms.entries()){
        const m=mag(t.force),ink=colors[t.group];
        if(m<2)continue;
        if(t.unit==='N·m'){
          const axis=V(t.force).normalize(),u=axis.clone().cross(UP).normalize(),v=axis.clone().cross(u),rad=.32+Math.min(.27,m/2300);
          const p0=V(t.point);
          let from=null;
          for(let j=0;j<19;j++){
            const a=j*.23+i%4*.75;
            const next=p0.clone().addScaledVector(u,rad*Math.sin(a)).addScaledVector(v,rad*Math.cos(a));
            const q=proj(next.toArray());
            if(from)stroke(from,q,ink,2.3,j<4?[3,2]:[]);
            if(j===18){
              const previous=p0.clone().addScaledVector(u,rad*Math.sin(a-.29)).addScaledVector(v,rad*Math.cos(a-.29));
              arrow(previous.toArray(),next.clone().sub(previous).toArray(),1,ink,2.5);
              if(selected===t.wheel)pills(t.name,N(m)+' '+t.unit,q,ink,[6,-29+i%3*17]);
            }
            from=q;
          }
        }else{
          const p=arrow(t.point,t.force,t.unit==='N·s'?imp:mode==='chassis'?8000:6250,ink,2.8,t.group==='link'?[5,4]:[]);
          if(t.wheel===null||selected===t.wheel)pills(t.name,N(m)+' '+t.unit,p,ink,[8,-40+i%3*14]);
        }
      }
    }
  }
  return {capture,clear,destroy,draw};
}

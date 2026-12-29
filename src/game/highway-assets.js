import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Bake the broad, static component on road vertices, following the camber.
// Each lamp touches only nearby rows, including across the start line.
export function lampCoverage(track,columns) {
  const pitch=Math.max(1,Math.round(46/track.ds)), stride=columns+1;
  const values=new Uint8Array((track.N+1)*stride);
  const span=Math.ceil(16/track.ds);
  for(let i=0,k=0;i<track.N;i+=pitch,k++) {
    const side=k%2?1:-1;
    const center=side*((side>0?track.wallL[i]:track.wallR[i])+.35-2.4);
    for(let j=-span;j<=span;j++) {
      const row=(i+j+track.N)%track.N;
      for(let col=0;col<=columns;col++) {
        const d=track.hw[row]*(2*col/columns-1);
        const r2=((d-center)/11)**2+(j*track.ds/16)**2;
        const index=row*stride+col;
        values[index]=Math.max(values[index],Math.round(255*Math.max(0,1-r2)**3));
      }
    }
  }
  values.copyWithin(track.N*stride,0,stride);
  return new T.BufferAttribute(values,1,true);
}

export function lampHalos(positions) {
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`
      varying vec2 disk;
      varying float power;
      void main(){
        vec4 center=modelViewMatrix*instanceMatrix[3];
        float range=length(center.xyz);
        disk=uv*2.-1.;
        float elevation=(instanceMatrix[3].y-cameraPosition.y)/max(1.,range);
        power=smoothstep(-.04,.14,elevation)*(1.-smoothstep(90.,220.,range));
        center.xy+=position.xy*clamp(range*.036,1.9,5.);
        gl_Position=projectionMatrix*center;
      }`,
    fragmentShader:`
      varying vec2 disk;
      varying float power;
      void main(){
        float r=dot(disk,disk);
        float haze=max(0.,1.-r);
        float bloom=haze*haze*(.21/(1.+19.*r)+1.6/(1.+430.*r));
        gl_FragColor=vec4(vec3(1.,.77,.48)*bloom,power);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mesh=new T.InstancedMesh(new T.PlaneGeometry(),material,positions.length);
  const pose=new T.Matrix4();
  positions.forEach(([x,y,z],i)=>mesh.setMatrixAt(i,pose.makeTranslation(x,y+.08,z)));
  mesh.renderOrder=2;
  return mesh;
}

// Local +Z points over the carriageway. Keep the emitting underside separate
// from the metal housing so that the casing stays dark even when switched on.
export function highwayLamp(night,low) {
  const pole=new T.CylinderGeometry(.082,.144,9.51,8).translate(0,4.755,0);
  const shell=new T.BoxGeometry(.49,.155,1.02);
  const p=shell.attributes.position;
  for(let i=0;i<p.count;i++) {
    const top=p.getY(i)>0;
    p.setX(i,p.getX(i)*(top?.75:1)*(p.getZ(i)<0?.64:1));
    p.setZ(i,p.getZ(i)*(top?.82:1));
  }
  shell.computeVertexNormals();
  shell.translate(0,9.82,2.31);
  const arm=new T.CylinderGeometry(.058,.079,2.04,low?4:6,1,true)
    .rotateX(Math.atan2(2,.43)).translate(0,9.605,1);
  const parts=[arm,shell];
  if(!low) {
    parts.push(new T.CylinderGeometry(.112,.112,.28,8,1,true).translate(0,9.37,0));
    parts.push(new T.BoxGeometry(.43,.038,.74).translate(0,9.737,2.4));
  }
  const metal=new T.MeshStandardMaterial({color:0x91999e,metalness:.52,roughness:.46});
  const lens=new T.MeshStandardMaterial({color:0xaab4b7,roughness:.28,
    emissive:0xffe3ba,emissiveIntensity:night?2.1:0});
  const glass=new T.BoxGeometry(.35,.042,.62).translate(0,low?9.73:9.71,2.4);
  return {pole,fixture:mergeGeometries(parts),glass,metal,lens};
}

// Keep every transition on a support. Break up the long straights and
// open the elevated stretches while keeping tight corners screened.
export function screenPitch(tr,low) {
  return Math.max(1,Math.round((low?8:4)/tr.ds));
}
export function screenRuns(tr, ranges, side, low) {
  const pitch=screenPitch(tr,low);
  const metal=[],clear=[];
  for(const [a,b] of ranges) {
    let start=a, last;
    for(let i=a;i<b;i+=pitch) {
      const s=i*tr.ds+(side>0?0:97);
      const elevated=tr.y[i]>3.8;
      const section=Math.floor(s/124);
      const offset=s-section*124;
      const length=(elevated?84:44)+((section*7)%5)*8;
      const run=Math.abs(tr.k[i])<.006 && offset<length ? clear : metal;
      if(last && run!==last) {
        last.push([start,i]);
        start=i;
      }
      last=run;
    }
    if(last) last.push([start,b]);
  }
  return {metal,clear};
}

// Eight original street fronts, generated once and shared by all blocks.
function storefronts() {
  const canvas=document.createElement('canvas');
  canvas.width=1024;
  canvas.height=8*160;
  const ctx=canvas.getContext('2d');
  const rect=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h);};
  const shops=[
    ['珈琲 波止場','#473831'],['東浜薬局','#286856'],['港南堂書店','#384357'],
    ['ベイマート','#286883'],['手打ちそば 松風','#494644'],['パン工房 麦','#915133'],
    ['青海クリニック','#476777'],['湾岸ビル','#373d40']
  ];
  for(const [i,[name,tint]] of shops.entries()) {
    ctx.setTransform(1,0,0,1,0,i*160);
    rect(0,0,512,160,'#373c40');
    rect(7,6,498,32,tint);
    rect(7,36,498,3,i===3?'#dd9d40':'#b8b6a8');
    ctx.font='bold 23px sans-serif';
    ctx.textAlign='center';
    ctx.fillStyle='#f0e9d9';
    ctx.fillText(name,256,30);
    const glass=ctx.createLinearGradient(0,44,0,145);
    glass.addColorStop(0,'#22282c');
    glass.addColorStop(.34,i%2?'#757e7e':'#73695a');
    glass.addColorStop(1,'#263339');
    rect(12,44,488,103,glass);
    // Half alpha marks transmissive pixels. Opaque trim is drawn afterwards.
    ctx.globalCompositeOperation='destination-out';
    rect(12,44,488,103,'rgba(0,0,0,.5)');
    ctx.globalCompositeOperation='source-over';
    for(let j=0;j<8;j++) {
      const x=12+j*61;
      rect(x,44,4,104,'#252c30');
      rect(x+10,53,40,3,'#c9c5ab');
      if(j===3 || j===4) {
        rect(x+4,68,57,4,'#303536');
        rect(x+(j===3?54:8),97,2,17,'#b2b4ae');
        rect(x+5,93,56,2,'#adb9b8');
      } else if(i<6) {
        for(let k=0;k<3;k++) {
          rect(x+7,102+k*13,51,3,'#282b2d');
          for(let n=0;n<7;n++)
            rect(x+8+n*7,94+k*13,6,8,['#827862','#afa18d',tint,'#4f5557'][(n*j+k+i)%4]);
        }
      }
    }
    rect(12,42,488,8,'#1e2529');
    rect(12,136,184,12,tint);
    rect(321,136,179,12,tint);
    rect(196,146,125,5,'#a4a39c');
    // The second half of each row covers the interior walls.
    ctx.translate(512,0);
    rect(0,0,512,160,i%2?'#ae9f87':'#b6b9af');
    rect(0,0,512,17,'#605d56');
    rect(0,143,512,17,'#393b3b');
    for(let x=14;x<480;x+=98) {
      rect(x,26,80,105,'#443e36');
      if(i>=6 || i===0 || i===4) {
        rect(x+4,30,72,97,tint);
        rect(x+17,43,45,38,'#bcbcb1');
        rect(x+20,47,39,24,'#70898b');
        rect(x-4,104,89,31,'#82684d');
      } else {
        for(let k=0;k<5;k++) for(let n=0;n<10;n++) {
          const h=9+(n*7+k*i+x)%9;
          rect(x+5+n*7,46+k*20-h,6,h,[tint,'#c8b38e','#886450','#aca696'][(n+k+x)%4]);
        }
      }
    }
  }
  const atlas=new T.CanvasTexture(canvas);
  atlas.colorSpace=T.SRGBColorSpace;
  atlas.anisotropy=4;
  return atlas;
}

// Highway-only scans. Share repeat samplers and skip relief maps on low.
export function highwayFinishes(low,cement,night=false) {
  const loader=new T.TextureLoader(), pending=[], textures=[];
  function scan(name,kind,u=1,v=1) {
    let texture;
    pending.push(new Promise((resolve,reject)=>{
      texture=loader.load('tex/'+name+'_'+kind+'.jpg',resolve,undefined,reject);
    }));
    texture.wrapS=texture.wrapT=T.RepeatWrapping;
    texture.repeat.set(u,v);
    texture.anisotropy=low?2:4;
    if(kind==='diff') texture.colorSpace=T.SRGBColorSpace;
    textures.push(texture);
    return texture;
  }
  function surface(name,u,v,relief) {
    return new T.MeshStandardMaterial({map:scan(name,'diff',u,v), roughness:low?.69:1,
      normalMap:low?null:scan(name,'nor_gl',u,v),normalScale:new T.Vector2(relief,relief),
      roughnessMap:low?null:scan(name,'rough',u,v),side:T.DoubleSide});
  }
  // Borrow shared cast concrete maps without changing their transforms.
  const concrete=new T.MeshStandardMaterial({
    map:cement.map,normalMap:low?null:cement.normal,roughnessMap:low?null:cement.rough,
    roughness:.91,normalScale:new T.Vector2(.37,.37),side:T.DoubleSide
  });
  concrete.onBeforeCompile=sh=>{
    sh.fragmentShader=sh.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
      // The bottom 30 cm are below the driving surface.
      vec2 barrierMetres=vMapUv*4.-vec2(0.,.3);
      vec2 barrierPx=fwidth(barrierMetres);
      float heightRoad=barrierMetres.y;
      float jointDist=abs(fract(vMapUv.x*.5)-.5)*8.;
      float joint=1.-smoothstep(.006,.016+barrierPx.x,jointDist);
      float nearWall=1.-smoothstep(.04,.23,barrierPx.x);
      float runoff=1.-smoothstep(.02,.18,jointDist);
      float aggregate=dot(diffuseColor.rgb,vec3(.28,.6,.12));
      vec3 cementTone=mix(diffuseColor.rgb,vec3(aggregate),.79);
      float stripe=1.-smoothstep(.029,.035+barrierPx.y,abs(heightRoad-.86));
      cementTone=mix(cementTone,vec3(.56,.545,.48),stripe*(.66+.28*aggregate));
      vec2 tie=vec2(fract(barrierMetres.x*.8)-.5,abs(heightRoad-.52)-.25);
      float hole=1.-smoothstep(.014,.023+barrierPx.x,length(tie*vec2(1.25,1.)));
      float dust=1.-smoothstep(.025,.46,heightRoad+.16*(aggregate-.29));
      cementTone*=1.-.25*runoff*smoothstep(.16,1.,heightRoad);
      cementTone*=1.-nearWall*(.64*joint+.55*hole);
      cementTone*=1.-.34*smoothstep(.98,1.05,heightRoad);
      cementTone*=mix(vec3(1.),vec3(.49,.455,.415),dust);
      diffuseColor.rgb=cementTone*(.63+.37*smoothstep(0.,.085,heightRoad));`);
  };
  const panel=surface('box_profile_metal_sheet',1,1,.31);
  panel.metalness=.31;
  panel.onBeforeCompile=sh=>{
    sh.fragmentShader=sh.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
      // Galvanised finish, keeping corrugations and fasteners from the scan.
      vec2 panelUV=vMapUv.yx;
      float ribs=fract(panelUV.y*4.);
      float seam=1.-smoothstep(.01,.032+fwidth(ribs),abs(ribs-.5));
      float wear=.85+.15*sin(floor(panelUV.x)*7.21);
      float value=clamp(diffuseColor.r*1.65,.085,.54);
      diffuseColor.rgb=vec3(.85,.97,1.05)*value*wear*(1.-.62*seam);
      diffuseColor.rgb*=.59+.41*smoothstep(.0,.35,panelUV.y);`);
  };
  const facade=new T.MeshStandardMaterial({map:scan('concrete_tile_facade','diff'),roughness:.8});
  if(night) facade.defines={...facade.defines,CITY_NIGHT:1};
  const shops=low?null:storefronts();
  if(shops) textures.push(shops);
  facade.onBeforeCompile=sh=>{
    // The room hash must see the exact same seed at every pixel of a block.
    const varyings='varying vec2 vFacade; flat varying float vStyle; varying vec3 vRoomRay;\n';
    sh.vertexShader=varyings+sh.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
      vec3 size=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      vStyle=fract(dot(instanceMatrix[3].xz,vec2(.133,.712)));
      float width=abs(normal.x)>.5?size.z:size.x;
      vFacade=uv*max(vec2(1.),floor(vec2(width/(1.5+vStyle),size.y/3.35)));
      if(abs(normal.y)>.5) vFacade=vec2(-1.);
      // Project the eye ray into each box face's UV frame, in room units.
      vec3 ray=(instanceMatrix*vec4(position,1.)).xyz-cameraPosition;
      vec3 localRay=(ray*mat3(instanceMatrix))/size;
      vRoomRay=vec3(dot(localRay,cross(vec3(0.,1.,0.),normal))/(1.5+vStyle),
                    localRay.y/3.35,-dot(localRay,normal)/4.);
      vMapUv=uv*vec2(width,abs(normal.y)>.5?size.z:size.y)*.21;`);
    sh.fragmentShader=varyings+sh.fragmentShader
      .replace('#include <map_fragment>',`#include <map_fragment>
        vec2 cell=fract(vFacade), footprint=fwidth(vFacade);
        vec2 pixel=min(footprint,vec2(.42));
        float distant=smoothstep(.28,.94,max(footprint.x,footprint.y));
        vec2 room=floor(vFacade);
        vec3 seed=fract(vec3(room.xyx+vStyle*71.)*vec3(.1031,.103,.0973));
        seed+=dot(seed,seed.yzx+33.33);
        float blinds=mix(fract((seed.x+seed.y)*seed.z),.5,distant);
        float level=fract((room.y+vStyle)*.618+vStyle*17.);
        float detail=1.-smoothstep(.08,.37,max(pixel.x,pixel.y));
        // Masonry bays, ribbon windows and full-height curtain walls.
        float ribbon=step(.34,vStyle)*(1.-step(.68,vStyle));
        float curtain=step(.68,vStyle);
        vec2 inset=mix(vec2(.155,.18),vec2(.012,.145),ribbon);
        inset=mix(inset,vec2(.028,.038),curtain);
        vec2 bevel=vec2(.026,.048);
        vec2 mask=smoothstep(inset-pixel*.45,inset+bevel+pixel*.45,min(cell,1.-cell));
        mask=mix(mask,1.-2.*inset-bevel,smoothstep(vec2(.28),vec2(.94),footprint));
        float pane=mask.x*mask.y*step(0.,vFacade.y);
        float floorBand=smoothstep(.055,.06+pixel.y,cell.y);
        float fin=1.-smoothstep(.012,.024+pixel.x,abs(cell.x-.5));
        float shade=smoothstep(.82-.42*blinds,.84-.42*blinds+pixel.y,cell.y);
        shade*=step(.56,level)*detail;
        vec3 wall=diffuseColor.rgb*mix(vec3(3.1,3.5,4.),vec3(9.7,8.8,7.5),vStyle);
        wall*=mix(.63+.37*floorBand,.98,distant);
        // Group structural columns across several rooms. Fade thin details
        // before they fall below one pixel on distant blocks.
        float bayWidth=3.+floor(vStyle*4.);
        float pierDist=abs(fract(vFacade.x/bayWidth+.5)-.5)*bayWidth;
        float pier=(1.-smoothstep(.058,.085+pixel.x,pierDist))*detail;
        pane*=1.-pier;
        wall*=mix(1.,.54+.57*smoothstep(.0,.072,pierDist),pier);
        float lintel=1.-smoothstep(.012,.03+pixel.y,abs(cell.y-(1.-inset.y)));
        wall*=1.-.46*lintel*detail;
        vec3 glazing=mix(vec3(.022,.044,.068),vec3(.116,.166,.195),blinds);
        glazing*=mix(.65+.35*smoothstep(.19,.61,cell.y),.86,distant);
        glazing=mix(glazing,vec3(.22,.23,.23),shade*.62);
        float spandrel=curtain*mix(1.-smoothstep(.17,.2+pixel.y,cell.y),.19,distant);
        glazing=mix(glazing,vec3(.036,.061,.078),spandrel);
        glazing*=1.-.28*detail*(1.-smoothstep(.0,.14,pierDist));
        glazing*=1.-.56*fin*detail*step(.34,vStyle);
        #ifdef CITY_NIGHT
        // Neighbouring panes share one tenant. Average first over rooms,
        // then over floors as the skyline approaches pixel size.
        float suite=floor(room.x/bayWidth);
        vec3 officeSeed=fract(vec3(suite,room.y,vStyle*113.)*vec3(.173,.193,.237));
        officeSeed+=dot(officeSeed,officeSeed.yzx+17.17);
        float tenant=fract((officeSeed.x+officeSeed.z)*officeSeed.y);
        float activity=fract(vStyle*31.23);
        float density=.12+.23*activity;
        float busy=clamp(density+.44*(level-.5),.035,.65);
        float occupied=step(1.-busy,tenant)*step(.085,blinds);
        float suiteDetail=1.-smoothstep(.12,.66,max(footprint.x/bayWidth,footprint.y));
        float light=mix(mix(density,busy,1.-distant)*.63,occupied*(.48+.52*blinds),suiteDetail);
        light*=(1.-.63*shade)*(1.-spandrel);
        float cool=fract(vStyle*9.7+level*.31);
        vec3 officeTint=mix(vec3(.65,.365,.165),vec3(.32,.475,.61),smoothstep(.2,.78,cool));
        officeTint=mix(officeTint,vec3(.41,.37,.32),distant);
        #else
        float occupied=step(.91,blinds)*step(.29,level);
        float light=mix(.064,occupied,detail)*(1.-.7*shade)*(1.-spandrel);
        vec3 officeTint=mix(vec3(.34,.242,.135),vec3(.22,.28,.33),level);
        #endif
        if(detail>0. && pane>0.) {
          // Intersect the ray with the first interior wall, floor or ceiling.
          vec3 start=vec3(cell,0.);
          vec3 hitTime=abs(step(vec3(0.),vRoomRay)-start)/max(abs(vRoomRay),vec3(.0001));
          float t=min(hitTime.z,min(hitTime.x,hitTime.y));
          vec3 hit=start+t*vRoomRay;
          float ceiling=step(.999,hit.y);
          float back=step(.999,hit.z);
          float lamp=ceiling*(1.-smoothstep(.075,.13,abs(hit.z-.45)))
                     *(1.-smoothstep(.24,.34,abs(hit.x-.5)));
          float roomValue=.32+.42*hit.y+.26*back+.18*ceiling;
          float recess=1.-smoothstep(.0,.12,min(1.-cell.y,min(cell.x,1.-cell.x)));
          glazing*=mix(1.,roomValue*(1.-.54*recess),detail*(1.-shade));
          light*=mix(1.,.18+.61*roomValue+2.1*lamp,detail);
        }
        // Gradual occlusion below projecting floor slabs and at street level.
        wall*=mix(.68+.32*smoothstep(.0,.19,1.-cell.y),.97,distant);
        float street=.54+.46*smoothstep(0.,5.,vFacade.y);
        if(vFacade.y>=0.) { wall*=street; glazing*=street; }
        else {
          vec2 joint=abs(fract(vMapUv)-.5);
          float seal=smoothstep(.008,.028+max(pixel.x,pixel.y),min(joint.x,joint.y));
          wall=diffuseColor.rgb*mix(vec3(2.1,2.35,2.5),vec3(4.2,4.,3.7),vStyle)*(.65+.35*seal);
        }
        diffuseColor.rgb=mix(wall,glazing,pane);
        totalEmissiveRadiance+=officeTint*light*pane;`)
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=mix(.84,.16,pane);')
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=.34*pane;');
    if(shops) {
      sh.uniforms.shopAtlas={value:shops};
      const coords='varying vec4 shopFront;\n';
      sh.vertexShader='attribute vec4 tenants;\n'+coords+sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
        float codes=normal.x>.5?tenants.x:normal.x<-.5?tenants.y:normal.z>.5?tenants.z:tenants.w;
        float bays=max(1.,floor(width/11.));
        shopFront=vec4(uv.x*bays,codes,bays/width,max(1.,floor(size.y/3.35))/size.y);`);
      sh.fragmentShader=coords+'uniform sampler2D shopAtlas;\n'+sh.fragmentShader
        .replace('#include <color_fragment>',`#include <color_fragment>
          vec2 shopScale=vec2(.5*shopFront.x,vFacade.y/7.15);
          vec2 shopDx=dFdx(shopScale),shopDy=dFdy(shopScale);
          if(vFacade.y>.12 && vFacade.y<.96) {
            float row=mod(floor((shopFront.y+.5)*exp2(-4.*floor(shopFront.x))),16.);
            if(row<8.) {
            float t=(vFacade.y-.12)/.84;
            vec2 coord=vec2(.5*fract(shopFront.x),1.-(row+.97-.94*t)/8.);
            vec4 shopTex=textureGrad(shopAtlas,coord,shopDx,shopDy);
            vec3 front=shopTex.rgb;
            float visibility=1.-smoothstep(85.,180.,length(vViewPosition));
            float glassPanel=clamp(2.*(1.-shopTex.a),0.,1.);
            float interiorFade=1.-smoothstep(42.,90.,length(vViewPosition));
            if(glassPanel>.01 && interiorFade>0.) {
              // Ray-box intersection in a shop with a 3.6 metre depth.
              vec3 entry=vec3(fract(shopFront.x),clamp((t-.06)/.65,0.,1.),0.);
              vec3 dir=vRoomRay*vec3((1.5+vStyle)*shopFront.z,3.35*shopFront.w/(.84*.65),4./3.6);
              vec3 times=abs(step(vec3(0.),dir)-entry)/max(abs(dir),vec3(.0001));
              vec3 point=entry+dir*min(times.z,min(times.x,times.y));
              bool backWall=times.z<=min(times.x,times.y);
              float across=backWall?point.x:point.z;
              vec2 wallUV=vec2(.51+.48*across,1.-(row+.97-.94*point.y)/8.);
              vec3 interior=textureGrad(shopAtlas,wallUV,shopDx,shopDy).rgb;
              interior*=backWall?.64:.42;
              if(times.y<min(times.x,times.z)) {
                vec2 lampDist=abs(fract(point.xz*vec2(4.,2.))-.5);
                float fixture=(1.-smoothstep(.24,.3,lampDist.x))*(1.-smoothstep(.04,.09,lampDist.y));
                vec2 joint=abs(fract(point.xz*vec2(14.,6.))-.5);
                float grout=smoothstep(.46,.5,max(joint.x,joint.y));
                interior=vec3(.11,.105,.098)*(1.-.24*grout)+step(.5,point.y)*fixture*vec3(1.5,1.36,1.14);
              }
              // A reception desk sits in front of the back wall.
              vec2 desk=entry.xy+.58*dir.xy/max(dir.z,.0001);
              if(point.z>.58 && desk.x>.16 && desk.x<.66 && desk.y<.46) {
                interior=mix(vec3(.042,.028,.018),vec3(.18,.104,.061),smoothstep(.02,.18,desk.y));
                if(desk.y>.41) interior=vec3(.32,.29,.24);
              }
              float corner=min(min(point.x,1.-point.x),1.-point.z);
              float contact=times.y<min(times.x,times.z)?corner:point.y;
              interior*=.55+.45*smoothstep(0.,.19,contact);
              front=mix(front,interior,glassPanel*.68*interiorFade);
            }
            diffuseColor.rgb=mix(diffuseColor.rgb,front,visibility);
            #ifdef CITY_NIGHT
            float signBand=smoothstep(.76,.8,t)*(1.-smoothstep(.97,1.,t));
            vec3 shopGlow=front*(.16+1.15*glassPanel+1.49*signBand);
            totalEmissiveRadiance=mix(totalEmissiveRadiance,shopGlow,visibility);
            #else
            totalEmissiveRadiance=mix(totalEmissiveRadiance,front*(.12+.2*glassPanel),visibility);
            #endif
            pane=mix(pane,.68*glassPanel,visibility);
            }
          }
          `);
    }
  };
  const acrylic=new T.MeshStandardMaterial({
    color:0x869da2,metalness:.13,roughness:.14,transparent:true,
    side:T.DoubleSide,depthWrite:false,forceSinglePass:true
  });
  acrylic.userData.courseFinish='glass';
  acrylic.onBeforeCompile=sh=>{
    sh.vertexShader='varying vec2 paneUV;\n'+sh.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\n paneUV=uv;');
    sh.fragmentShader='varying vec2 paneUV;\n'+sh.fragmentShader.replace('#include <opaque_fragment>',`
      float edge=1.-abs(dot(normal,normalize(vViewPosition)));
      float h=paneUV.x;
      float px=max(.001,fwidth(h));
      float span=abs(fract(paneUV.y+.5)-.5);
      float along=max(.0001,fwidth(paneUV.y));
      float detail=1.-smoothstep(.012,.075,along);
      float rim=min(h,1.-h);
      float frame=1.-smoothstep(.014,.022+px,rim);
      float gasket=1.-smoothstep(.003,.008+px,abs(h-.52));
      float clampStrip=(1.-smoothstep(.022,.032+along,span))*detail;
      float rail=max(max(frame,gasket),clampStrip);
      float streak=fract(paneUV.y*31.7);
      float runoff=(1.-smoothstep(.0,.24,h))*(.07+.035*streak*detail);
      float lip=1.-smoothstep(.001,.005+px,abs(rim-.015));
      float dots=length(vec2((span-.039)*1.67,min(abs(rim-.065),abs(h-.52))));
      float fitting=(1.-smoothstep(.008,.013+px,dots))*detail;
      float film=.105+.39*edge*edge+runoff+.06*clampStrip;
      diffuseColor.a=mix(film,1.,max(rail,fitting));
      outgoingLight*=1.-rail*.58;
      outgoingLight+=vec3(.16,.17,.18)*(lip+fitting);
      #include <opaque_fragment>`);
  };
  return {concrete,panel,acrylic,facade,ready:Promise.all(pending),dispose(){for(const t of textures)t.dispose();}};
}

// Repeat service posts, amber delineators and coping without per-post draws.
export function highwayHardware(scene,tr,low) {
  const step=screenPitch(tr,low), count=Math.ceil(tr.N/step)*2;
  const steel=new T.MeshStandardMaterial({color:0x788795,roughness:.43,metalness:.58});
  steel.onBeforeCompile=sh=>{
    sh.vertexShader='varying vec2 supportUV;\n'+sh.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\n supportUV=uv;');
    sh.fragmentShader='varying vec2 supportUV;\n'+sh.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float lipDist=abs(supportUV.x-.5);
      float profile=1.-smoothstep(.06,.31,fwidth(supportUV.x));
      float flange=smoothstep(.32,.39,lipDist);
      float collar=1.-smoothstep(.055,.061,supportUV.y);
      diffuseColor.rgb*=mix(1.,.55+.96*flange,profile)*(1.-.46*collar);
    `);
  };
  const post=new T.InstancedMesh(new T.BoxGeometry(.15,3.26,.135),steel,count);
  const stud=new T.InstancedMesh(new T.BoxGeometry(.068,.135,.245),
    new T.MeshStandardMaterial({color:0xffb935,emissive:0x9f4703,roughness:.34}),count);
  const pose=new T.Object3D();
  post.count=stud.count=0;
  for(let i=0;i<tr.N;i+=step) for(const side of [-1,1]){
    const d=side*(side>0?tr.wallL[i]:tr.wallR[i]), p=tr.poseAt(i*tr.ds,d);
    pose.rotation.y=p.yaw;
    pose.position.set(p.x+side*.095*tr.lx[i],p.y+2.65,p.z+side*.095*tr.lz[i]);
    pose.updateMatrix();post.setMatrixAt(post.count++,pose.matrix);
    if(i%(step*3)===0){
      pose.position.set(p.x-side*.034*tr.lx[i],p.y+.74,p.z-side*.034*tr.lz[i]);
      pose.updateMatrix();stud.setMatrixAt(stud.count++,pose.matrix);
    }
  }
  post.receiveShadow=stud.receiveShadow=true;
  scene.add(post,stud);
}

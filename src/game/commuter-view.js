import * as T from 'three';
import bodies from './commuter-bodies.json' with { type: 'json' };
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { refinePanels } from './commuter-panels.js';
import { commuterWheel } from './commuter-wheel.js';
// One shared mesh per silhouette. Paint, windows and lighting share a draw.
// Source, scale, beltline, roof height and cabin deformation (metres).
export const profiles=[
  [0,1.03,1.21,1.12,.77,1.18,.035,.055,.22], // sedan
  [2,.91,1.07,1.13,1.02,1.49,.29,.14,.28], // people carrier
  [1,.901,1.14,1.02,.75,1.12,.255,.10,.13], // kei hatch
  [2,.96,1.12,1.08,1.02,1.49,0,0,0] // crossover
];
export function vehicle(type,near,parked=false) {
  const [source,sx,sy,sz,belt,top,lift,flare,stretch]=profiles[type],kei=type===2;
  const parts = [], van=type===1;
  function part(g, hex, kind=0,indices=null,shades=ao) {
    if (g.index) g=g.toNonIndexed();
    g.deleteAttribute('uv');
    const n=g.attributes.position.count, c=new T.Color(hex);
    const rgb=new Float32Array(3*n);
    for(let j=0;j<n;j++) {
      const shade=indices ? shades[indices[j]]/255 : 1;
      rgb[j*3]=c.r*shade;
      rgb[j*3+1]=c.g*shade;
      rgb[j*3+2]=c.b*shade;
    }
    g.setAttribute('color',new T.BufferAttribute(rgb,3));
    g.setAttribute('partId',new T.BufferAttribute(new Float32Array(n).fill(kind),1));
    parts.push(g);
  }
  function box(x,y,z,w,h,l,color,kind=0) {
    part(new T.BoxGeometry(w,h,l).translate(x,y,z),color,kind);
  }
  const {p,faces,ao}=bodies[source];
  const positions=new Float32Array(p.length);
  for(let i=0;i<p.length;i+=3) {
    const x=p[i]*.001,y=p[i+1]*.001,z=p[i+2]*.001;
    const roof=Math.max(0,(y-belt)/(top-belt));
    // Keep the van's pillars nearly upright and crown the roof across its width.
    // Use the same continuous deformation for glass, seals and every LOD.
    const dome=van ? roof*roof : 0;
    positions[i]=x*sx*(1+flare*roof+.095*dome);
    positions[i+1]=y*sy+lift*roof+dome*(.024-.096*x*x-.028*(z+.65)**2);
    positions[i+2]=z*sz+stretch*roof*(van ? Math.tanh(1.65*z+.24) :
      Math.sign(z)*Math.min(1,Math.abs(z)*2));
  }
  const trim=0x14171b;
  let glazing;
  for(const [name,sourceIndices] of Object.entries(faces)) {
    let idx=sourceIndices;
    // Drop the crossover's raised luggage rails. Separate the dark B/C
    // pillars by their original millimetre coordinates before smoothing.
    if(van && name==='Black') idx=idx.filter((_,i)=>
      p[3*sourceIndices[i-i%3]+1]<1380);
    if(van && name==='White') {
      const pillars=[];
      idx=[];
      for(let i=0;i<sourceIndices.length;i+=3) {
        const tri=sourceIndices.slice(i,i+3);
        const pillar=tri.every(j=>Math.abs(p[3*j])>600 && p[3*j+1]>=1012 &&
          p[3*j+1]<=1432) && [[-263,-87],[-1241,-1009]].some(([lo,hi])=>
          tri.every(j=>p[3*j+2]>=lo && p[3*j+2]<=hi));
        (pillar ? pillars : idx).push(...tri);
      }
      const frame=new T.BufferGeometry();
      frame.setAttribute('position',new T.BufferAttribute(positions,3));
      frame.setIndex(pillars);
      part(toCreasedNormals(frame,.66),trim,0,pillars);
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.BufferAttribute(positions,3));
    g.setIndex(idx);
    if(near && name==='Windows') {
      glazing=toCreasedNormals(g,.66);
      // Retain only perimeter edges, excluding triangulation inside each pane.
      const edges=new Map();
      for(let i=0;i<idx.length;i+=3) for(let j=0;j<3;j++) {
        const a=idx[i+j],b=idx[i+(j+1)%3];
        const key=Math.min(a,b)*positions.length+Math.max(a,b);
        if(edges.has(key)) edges.delete(key);
        else edges.set(key,[a,b]);
      }
      const up=new T.Vector3(0,1,0),a=new T.Vector3(),b=new T.Vector3();
      for(const [start,end] of edges.values()) {
        a.fromArray(positions,start*3);
        b.fromArray(positions,end*3);
        const length=a.distanceTo(b);
        if(length<.002) continue;
        const seal=new T.CylinderGeometry(.015,.015,length+.013,4,1,true);
        const rotation=new T.Quaternion().setFromUnitVectors(up,b.clone().sub(a).normalize());
        seal.applyQuaternion(rotation);
        part(seal.translate(...a.lerp(b,.5).toArray()),0x0e1114,12);
      }
      continue;
    }
    const [color,kind]=({
      Windows:[0x243443,2],Grey:[trim,0],Black:[trim,0],'Material.007':[0x303339,0],
      TailLights:[0x420713,0],Headlights:[0xb9cede,6]
    })[name] || [0xffffff,1];
    if(near && kind===1) {
      const refined=refinePanels(positions,idx,ao);
      part(refined.geometry,color,kind,refined.indices,refined.shades);
    } else part(toCreasedNormals(g,.66),color,kind,idx);
    if(near && kind===1) {
      // Interior side of the roof and pillars. Only retain cabin-height faces.
      const lining=[];
      for(let i=0;i<idx.length;i+=3) {
        const a=idx[i],b=idx[i+1],c=idx[i+2];
        if(Math.max(positions[a*3+1],positions[b*3+1],positions[c*3+1])>sy*belt-.06)
          lining.push(c,b,a);
      }
      const inside=new T.BufferGeometry();
      inside.setAttribute('position',g.attributes.position);
      inside.setIndex(lining);
      inside.computeVertexNormals();
      part(inside,0x1f2327,12);
    }
  }
  if(near) {
    const sill=sy*belt;
    const [frontZ,rearZ,topY,spacing]=[
      [-.13,-.96,1.207,.34],[-.08,-1.26,1.55,.38],
      [-.08,-.75,1.257,.275],[-.1,-1.10,1.425,.375]
    ][type];
    function cushion(x,y,z,w,h,d,color) {
      part(new T.SphereGeometry(1,8,5).scale(w,h,d).translate(x,y,z),color,12);
    }
    for(const row of [frontZ,rearZ]) for(const side of [-1,1]) {
      const x=side*spacing,y=topY-(row===rearZ ? .052 : 0);
      part(new RoundedBoxGeometry(.426,.49,.17,1,.072).rotateX(-.105)
        .translate(x,y-.36,row),0x212327,12);
      part(new RoundedBoxGeometry(.259,.157,.134,1,.053).rotateX(.08)
        .translate(x,y-.083,row-.018),0x292a2e,12);
      for(const sign of [-1,1]) box(x+sign*.062,y-.164,row,.012,.105,.012,0x85888b,12);
    }
    box(0,sill-.205,.471,spacing*3.75,.235,.447,0x20242a,12);
    box(0,sill-.22,(rearZ+.25)/2,spacing*3.82,.11,.98-rearZ,0x16191d,12);
    box(0,sill-.032,rearZ-.15,spacing*3.55,.062,.28,0x181b22,12);
    // Driver silhouette on the right, screened by the tinted glazing.
    cushion(-spacing,topY-.277,.093,.212,.223,.121,0x2c313a);
    cushion(-spacing,topY-.056,.115,.098,.126,.111,0x543b31);
    cushion(-spacing,topY-.014,.097,.104,.101,.117,0x17161b);
    part(new T.TorusGeometry(.155,.018,5,16).rotateX(-.32)
      .translate(-spacing,sill-.014,.36),0x1b1e21,12);
  }
  // Cross sections along the trunk and quarter panel: x, y, z and lens height.
  // The recess and diffuser follow the panel curvature, including the outer return.
  const lens=[
    [[.235,.849,-2.25,.065],[.38,.841,-2.235,.127],[.51,.839,-2.164,.156],[.63,.848,-2.113,.14],[.706,.867,-2.012,.082]],
    [[.27,.997,-2.19,.05],[.43,.973,-2.154,.088],[.515,.951,-2.122,.203],[.593,.948,-2.088,.208],[.671,.865,-2.001,.109]],
    [[.24,.748,-1.557,.06],[.374,.746,-1.515,.124],[.46,.731,-1.471,.196],[.526,.73,-1.416,.163],[.561,.75,-1.341,.089]],
    [[.233,.973,-2.119,.061],[.40,.975,-2.105,.105],[.53,.976,-2.051,.166],[.634,.987,-1.984,.198],[.715,1.016,-1.903,.128]]
  ][type];
  for(const side of [-1,1]) {
    function strip(lo,hi,depth,color,kind,from=0,to=lens.length-1) {
      const xyz=[],indices=[];
      const optic=near && kind>=9;
      const rows=optic ? [0,.18,.5,.82,1] : [0,1];
      for(let j=from;j<=to;j++) {
        const [x,y,z,h]=lens[j];
        for(const t of rows) {
          const f=lo+t*(hi-lo);
          const crown=optic ? Math.min(.004,h*(hi-lo)*.14)*4*t*(1-t) : 0;
          xyz.push(side*x,y+f*h,z-depth+f*h*.26-crown);
        }
        if(j===from) continue;
        for(let k=0;k<rows.length-1;k++) {
          const a=(j-from-1)*rows.length+k,b=a+rows.length;
          indices.push(a,a+1,b,b,a+1,b+1);
        }
      }
      if(side<0) indices.reverse();
      const g=new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
      g.setIndex(indices);
      g.computeVertexNormals();
      part(g,color,kind);
    }
    strip(-.54,.54,.009,0x250813,0);
    if(near) {
      // Return the perimeter into the body so oblique views see a gasket.
      const rim=[],faces=[];
      for(const f of [-.54,.54]) for(let i=0;i<lens.length;i++) {
        const j=f<0 ? i : lens.length-1-i;
        const [x,y,z,h]=lens[j];
        rim.push(side*x,y+f*h,z-.009+f*h*.26,
          side*(x-.019*j/(lens.length-1)),y+f*h,z+.035+f*h*.26);
      }
      for(let a=0;a<rim.length/3;a+=2) {
        const b=(a+2)%(rim.length/3);
        faces.push(a,b,a+1,b,b+1,a+1);
      }
      if(side<0) faces.reverse();
      const gasket=new T.BufferGeometry();
      gasket.setAttribute('position',new T.Float32BufferAttribute(rim,3));
      gasket.setIndex(faces);
      part(toCreasedNormals(gasket,.75),0x270b12);
    }
    strip(-.41,.425,.015,0x77051a,9);
    strip(.13,.32,.021,0x980411,10);
    strip(-.32,-.13,.021,0x820611,10,1,3);
    strip(-.095,.065,.022,0x625e59,11,2,4);
    if(near) {
      strip(.43,.49,.017,0x838996,0);
      const [x,y,z]=[[.53,.335,-2.264],[.55,.434,-2.197],[.403,.341,-1.56],[.54,.405,-2.115]][type];
      const scale=kei ? .79 : 1;
      part(new T.CylinderGeometry(.049*scale,.049*scale,.36,16).rotateX(Math.PI/2).translate(x*side,y,z+.135),0x797b80);
      part(new T.CircleGeometry(.041*scale,16).rotateY(Math.PI).translate(x*side,y,z-.046),0x0a090a);
      // Dark inset under the bumper hides the transition to the exhaust.
      const valance=new T.BoxGeometry(x+.085,.14,.32,6,1,1);
      const pos=valance.attributes.position;
      for(let j=0;j<pos.count;j++) {
        const u=pos.getX(j)/(x+.085)+.5;
        pos.setXYZ(j,(x+.085)*(side>0?u:u-1),pos.getY(j)+y+.031,
          pos.getZ(j)+z+.16);
        const a=Math.abs(pos.getX(j))/x;
        pos.setZ(j,pos.getZ(j)+.095*(a*a-1)+.135*Math.pow(a,6));
        pos.setY(j,y+(pos.getY(j)-y)*(.85-.29*Math.min(a,1)));
      }
      valance.computeVertexNormals();
      part(valance,0x22252a);
    }
  }
  const [centerY,centerZ,stopY,stopZ]=[
    [.854,-2.251,1.092,-1.424],[.998,-2.204,1.781,-2.027],
    [.752,-1.593,1.398,-1.078],[.981,-2.13,1.586,-1.726]
  ][type];
  box(0,centerY,centerZ,.49,.026,.042,0x979ca1);
  box(0,centerY,centerZ-.026,.092,.067,.022,trim);
  box(0,centerY,centerZ-.04,.069,.033,.009,0xb1b7bf);
  box(0,stopY,stopZ,.345,.036,.038,0x58020a,9);
  if(near && type!==0) {
    const [wy,wz]=type===1?[1.303,-2.123]:kei?[.993,-1.24]:[1.313,-1.94];
    box(0,wy,wz,.078,.053,.061,trim);
    part(new T.BoxGeometry(.427,.021,.022).rotateZ(.104).translate(.204,wy+.026,wz-.025),trim);
    part(new T.BoxGeometry(.47,.016,.022).translate(.282,wy+.055,wz-.022),0x101013);
  }
  const [py,pz]=[[.493,-2.04],[.456,-1.61],[.615,-2.05]][source];
  function plate(w,h,z,color) {
    part(new T.BoxGeometry(w,h,.012).rotateX(.23).translate(0,py*sy,pz*sz+z),color);
  }
  plate(.37,.185,-.003,0x606369);
  plate(.334,.164,-.013,kei?0xe9b520:0xe4e4d9);
  // Generate markings on the sloping plate, merged with the body.
  function ink(x,y,w,h) {
    part(new T.PlaneGeometry(w,h).rotateY(Math.PI).translate(x,y,-.009)
      .rotateX(.23).translate(0,py*sy,pz*sz-.013),0x10271f);
  }
  ink(0,-.021,.022,.008);
  if(near) {
    const digits=['3852','6207','5036','2749'][type];
    const masks=[63,6,91,79,102,109,125,7,127,111];
    for(let i=0;i<4;i++) {
      const x=[.108,.055,-.055,-.108][i];
      for(const [bit,dx,dy] of [[1,0,2],[2,1,1],[4,1,-1],[8,0,-2],[16,-1,-1],[32,-1,1],[64,0,0]]) {
        if(masks[digits[i]]&bit) ink(x-.016*dx,-.022+.018*dy,dx ? .009 : .036,dx ? .036 : .009);
      }
    }
    for(let i=-3;i<=3;i++) ink(i*.022,.051,.014,.018);
  }
  const [rear,front]=[[-1.243,1.196],[-.955,1.04],[-1.251,1.317]][source];
  const edge=[.789,.747,.916][source]*sx;
  const r=[.263,.238,.321][source]*sz;
  for(const side of [-1,1]) {
    const mirrorX=side*edge;
    if(near) {
      const mirrorY=sy*belt+.064,mirrorZ=.74*sz;
      function rounded(x,y,z,w,h,d,round,color,id=0) {
        part(new RoundedBoxGeometry(w,h,d,1,round).translate(x*side,y,z),color,id);
      }
      rounded(edge+.034,mirrorY,mirrorZ,.226,.119,.152,.045,trim);
      rounded(edge+.034,mirrorY+.023,mirrorZ+.012,.23,.092,.148,.042,0xffffff,1);
      rounded(edge+.034,mirrorY,mirrorZ-.077,.185,.077,.009,.004,0x8093a6);
      const [height,xRear,xFront,base]=[
        [.776,.845,.855,.253],[.949,.846,.856,.33],
        [.691,.656,.673,.211],[.984,.897,.915,.32]
      ][type];
      for(const [x,z] of [[xRear,-.728*sz],[xFront,.069*sz]]) {
        rounded(x,height,z,.036,.057,.186,.018,0x252a30);
        rounded(x+.017,height+.007,z,.049,.037,.175,.017,0xffffff,1);
        box((x+.042)*side,height+.014,z,.004,.009,.126,0x9b9da0);
      }
      const length=(front-rear)*sz-2.35*r;
      rounded(edge+.025,base,(front+rear)*sz*.5,.066,.084,length,.026,0x2a3038);
      box((edge+.059)*side,base+.019,(front+rear)*sz*.5,.009,.012,length*.945,0x777d83);
    } else {
      box(mirrorX,sy*belt+.064,.74*sz,.21,.105,.15,trim);
      box(mirrorX,sy*belt+.084,.74*sz,.219,.076,.159,0xffffff,1);
      box(mirrorX,sy*belt+.061,.74*sz-.082,.172,.061,.012,0x83929a);
    }
    for(const z of [rear*sz,front*sz]) {
      if(near) {
        // A rolled lip covers the angular source opening. Keep its inner
        // radius outside the moving tyre, including at the top of the arch.
        const arch=[],faces=[],steps=26;
        const outer=edge+[.049,.064,.013,.061][type];
        const span=[1.27,1.18,1.32,1.25][type]-(z>0 ? .045 : 0);
        for(let j=0;j<=steps;j++) {
          const a=-.11+(Math.PI+.22)*j/steps;
          const s=Math.sin(a),c=Math.cos(a);
          const x=outer-.011*s*s-.044*Math.max(0,c*Math.sign(z));
          for(const [radius,offset] of [[1.062,-.16],[1.062,.002],[1.105,.011],[span,.002],[span+.055,-.083]]) {
            arch.push(side*(x+offset),r+s*radius*r,z+c*radius*r);
          }
          if(j) for(let k=0;k<4;k++) {
            const v=(j-1)*5+k;
            faces.push(v,v+5,v+1,v+1,v+5,v+6);
          }
        }
        if(side<0) faces.reverse();
        const band=new T.BufferGeometry();
        band.setAttribute('position',new T.Float32BufferAttribute(arch,3));
        band.setIndex(faces);
        const cladding=type===3 || type===1;
        part(toCreasedNormals(band,1.14),cladding?0x24272b:0xffffff,cladding?12:1);
        commuterWheel(part,type,side,edge,r,z);
        continue;
      }
      const n=12;
      function disc(radius,offset,depth,color,kind=0) {
        part(new T.CylinderGeometry(radius,radius,depth,n).rotateZ(Math.PI/2)
          .translate((edge+offset)*side,r,z),color,kind);
      }
      disc(r,-.092,.197,0x101114,7);
      disc(r*.68,.009,.012,0x888d91);
      disc(r*.61,.016,.008,trim);
    }
  }
  box(0,.154,0,edge*1.85,.092,(front-rear)*sz,trim);
  if(parked) {
    // A shallow underbody footprint anchors parked cars outside the sun map.
    part(new T.PlaneGeometry(edge*2.15,(front-rear)*sz+1.32)
      .rotateX(-Math.PI/2).translate(0,.005,0),0x23242a,7);
  }
  const g=mergeGeometries(parts);
  const lights=new T.InstancedBufferAttribute(new Float32Array(64*4),4);
  g.setAttribute('signals',lights);
  const mat=new T.MeshPhysicalMaterial({vertexColors:true,roughness:.29,metalness:.42,clearcoat:.54,clearcoatRoughness:.235});
  if(near) {
    mat.userData.courseFinish='commuter';
    mat.defines={...mat.defines,COMMUTER_PAINT:1};
  }
  if(parked) mat.defines={...mat.defines,PARKED_CAR:1};
  mat.onBeforeCompile=sh=>{
    sh.uniforms.bodyScale={value:new T.Vector3(1/edge,1/(sy*belt),1/(sz*[2.11,1.65,2.1][source]))};
    sh.uniforms.axles={value:new T.Vector3(r,rear*sz,front*sz)};
    sh.vertexShader='uniform vec3 axles; uniform vec3 bodyScale; attribute float partId; attribute vec4 signals; varying vec4 panel; varying vec3 glow; varying float windowMask; varying float archShade;\n'+
      sh.vertexShader.replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
        mat2 roll=mat2(1.);
        if(partId==8.) {
          float c=cos(signals.w), s=sin(signals.w);
          roll=mat2(c,s,-s,c);
          objectNormal.yz=roll*objectNormal.yz;
        }`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        if(partId==8.) {
          vec2 hub=vec2(axles.x,position.z<0.?axles.y:axles.z);
          transformed.yz=hub+roll*(position.yz-hub);
        }`)
      .replace('#include <color_vertex>',`#include <color_vertex>
      if(partId!=1.) vColor.rgb=color.rgb;
      windowMask=float(partId==2.);
      vec2 radial=position.yz-vec2(axles.x,position.z<0.?axles.y:axles.z);
      float wheelDist=length(radial)/axles.x;
      float inward=max(0.,-dot(normal.yz,radial)/max(length(radial),.001));
      archShade=partId==1. ? 1.-.86*smoothstep(.12,.73,inward)*(1.-smoothstep(1.19,1.54,wheelDist)) : 1.;
      panel=vec4(position*bodyScale,partId);
      if(partId>=9. && partId<=11.) panel.xyz=position;
      if(partId==7.) {
        panel.xyz=vec3((abs(position.x)-1./bodyScale.x)/axles.x,radial/axles.x);
      }
      glow=vec3(0.);
      if(partId==9.) glow=vec3(.32,.002,.001)*signals.x;
      if(partId==10.) glow=vec3(.23+1.15*signals.x,.002,.001);
      if(partId==11.) {
        float blink=position.x>0.?signals.y:signals.z;
        glow=vec3(2.,.48,.008)*blink;
      }
      if(partId==7.) windowMask=-1.;
      if(partId==6.) glow=vec3(.68,.73,.81);
      #ifdef PARKED_CAR
        glow=vec3(0.);
      #endif`);
    sh.fragmentShader='varying vec4 panel; varying vec3 glow; varying float windowMask; varying float archShade;\n'+
      sh.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
          if(panel.w==12.) roughnessFactor=.88;
          if(panel.w==2.) roughnessFactor=.123;
          if(panel.w==7.) roughnessFactor=.78;`)
        .replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
          if(panel.w==7.) {
            metalnessFactor=0.;
            float radius=length(panel.yz);
            float grooves=abs(fract(panel.x*7.5+.3)-.5);
            float ridge=1.-smoothstep(.003,.012+fwidth(radius),abs(radius-.825));
            float tread=1.-smoothstep(.045,.105+fwidth(panel.x)*6.,grooves);
            diffuseColor.rgb*=(1.+.39*ridge)*(1.-.67*tread*smoothstep(.965,.99,radius));
          }
          if(panel.w==8.) metalnessFactor=.76;
          if(panel.w==13.) metalnessFactor=.62;`)
        .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
          #ifdef COMMUTER_PAINT
          vec3 grainCell=panel.xyz*vec3(202.,234.,530.);
          float resolved=1.-smoothstep(.29,1.05,length(fwidth(grainCell)));
          if(panel.w==1.) {
            float rim=1.-saturate(dot(normal,normalize(vViewPosition)));
            roughnessFactor=.295+.095*rim;
            metalnessFactor=.49;
            vec3 seed=fract(floor(grainCell)*vec3(.1031,.103,.0973));
            seed+=dot(seed,seed.yxz+33.33);
            vec3 flake=fract((seed.xxy+seed.yxx)*seed.zyx)-.5;
            normal=normalize(normal+flake*.016*resolved);
            diffuseColor.rgb*=1.+resolved*(smoothstep(.30,.50,flake.z)-.10)*.09;
          }
          #endif`)
        .replace('#include <clearcoat_normal_fragment_maps>',`#include <clearcoat_normal_fragment_maps>
          #ifdef COMMUTER_PAINT
          if(panel.w==1.) {
            // Round the shoulder above the door handles. Fade before the
            // arches and belt seal so their geometric normals take over.
            float zone=smoothstep(.86,.96,abs(panel.x))*(1.-smoothstep(.39,.61,abs(panel.z)));
            float shoulder=(panel.y-.88)*13.;
            float crease=.068*shoulder*exp(-shoulder*shoulder);
            vec3 up=viewMatrix[1].xyz;
            clearcoatNormal=normalize(clearcoatNormal+zone*crease*up);
          }
          #endif`)
        .replace('#include <lights_physical_fragment>',`#include <lights_physical_fragment>
          material.clearcoat=(panel.w==7. || panel.w==12.) ? 0. : (panel.w==1. ? .86 : .54);
          material.clearcoatRoughness=panel.w==1. ? min(.62,.087+geometryRoughness) : .215;
          if(panel.w>=9. && panel.w<=11.) {
            material.clearcoat=.84;
            material.clearcoatRoughness=.112;
          }`)
        .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          float x=abs(panel.x),y=panel.y,z=panel.z;
          vec3 lamp=glow;
          #ifdef COMMUTER_PAINT
          if(panel.w>=9. && panel.w<=11.) {
            // Moulded reflector cells sit below the smooth outer clearcoat.
            // Sum lateral and longitudinal travel around each rear corner.
            float cell=(x+z)*(panel.w==10. ? 38. : 78.);
            float visible=1.-smoothstep(.16,.64,fwidth(cell));
            float edge=abs(fract(cell)-.5);
            float core=1.-smoothstep(.13,.48,edge);
            float groove=smoothstep(.37,.5,edge);
            diffuseColor.rgb*=1.+visible*(.64*core-.56*groove-.24);
            lamp*=1.+visible*(.82*core-.48*groove-.31);
          }
          #endif
          if(panel.w==1. && z<-.76 && y<1.04) {
            vec2 corner=vec2(x-.632,.62-y);
            float seam=length(max(corner,vec2(0.)))+min(max(corner.x,corner.y),0.)-.073;
            float cut=abs(seam);
            diffuseColor.rgb*=.41+.59*smoothstep(.001,.006+min(.007,fwidth(x)),cut);
            if(y<.39) diffuseColor.rgb*=.18;
            if(abs(y-.44)<.016 && abs(x-.78)<.12) diffuseColor.rgb=vec3(.24,.002,.001);
          }
          if(panel.w==2.) {
            if(x>.72 && abs(z+.09)<.038) diffuseColor.rgb*=.07;
            if(z<-.48 && x<.72) diffuseColor.rgb*=.84+.16*smoothstep(.02,.14,fract(y*23.));
          }
          totalEmissiveRadiance+=lamp;`)
        .replace('#include <opaque_fragment>',`
          outgoingLight*=archShade;
          if(windowMask>.5 || (panel.z<-.26 && panel.y>1.055)) outgoingLight=outgoingLight/(1.+1.7*outgoingLight);
          #include <opaque_fragment>`);
  };
  const mesh=new T.InstancedMesh(g,mat,64);
  mesh.userData.wheelRadius=r;
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.frustumCulled=false;
  mesh.layers.set(1);
  if(glazing) {
    const glass=new T.MeshStandardMaterial({color:0x23313b,roughness:.135,metalness:.34,
      transparent:true,opacity:.49,depthWrite:false});
    glass.userData.courseFinish='commuterGlass';
    glass.onBeforeCompile=sh=>{
      sh.vertexShader='varying vec3 cabinPos;\n'+sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n cabinPos=position;');
      sh.fragmentShader='varying vec3 cabinPos;\n'+sh.fragmentShader.replace('#include <opaque_fragment>',`
        float grazing=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
        float rearGlass=1.-smoothstep(-.75,-.38,cabinPos.z);
        float pillar=step(.47,abs(cabinPos.x))*(1.-smoothstep(.03,.049,abs(cabinPos.z+.18)));
        float line=abs(fract(cabinPos.y*29.)-.5);
        float wire=(1.-smoothstep(.016,.062,line))*rearGlass*(1.-smoothstep(.08,.34,fwidth(cabinPos.y)*29.));
        diffuseColor.a=mix(.53+.19*rearGlass+.2*grazing*grazing+.065*wire,1.,pillar);
        diffuseColor.a=mix(diffuseColor.a,1.,smoothstep(30.,53.,length(vViewPosition)));
        outgoingLight=mix(outgoingLight/(1.+1.45*outgoingLight),vec3(.012),pillar);
        #include <opaque_fragment>`);
    };
    const windows=new T.InstancedMesh(glazing,glass,64);
    windows.instanceMatrix=mesh.instanceMatrix;
    windows.layers.set(1);
    windows.frustumCulled=false;
    windows.name='commuter-glazing';
    mesh.add(windows);
  }
  return mesh;
}

// Only the main camera needs parking detail. Camera turns can change the
// selection even when the car is stationary, so test the actual frustum.
export function parkingFleet(scene, cars, low) {
  if(!cars.length) return;
  const batches=profiles.map((_,type)=>{
    const mesh=vehicle(type,false,true);
    mesh.layers.set(2);
    mesh.castShadow=false;
    mesh.count=0;
    mesh.setColorAt(0,new T.Color());
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.instanceColor.setUsage(T.DynamicDrawUsage);
    scene.add(mesh);
    return mesh;
  });
  const clip=new T.Matrix4(),frustum=new T.Frustum(),eye=new T.Vector3();
  const visible=[],limit=low?10:28,range=low?100:195;
  const before=scene.onBeforeRender;
  scene.onBeforeRender=function(renderer,world,camera,...args) {
    before.call(this,renderer,world,camera,...args);
    if(!camera.layers.isEnabled(2)) return;
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(clip);
    eye.setFromMatrixPosition(camera.matrixWorld);
    visible.length=0;
    for(const car of cars) {
      car.distance=eye.distanceToSquared(car.bounds.center);
      if(car.distance<=range*range && frustum.intersectsSphere(car.bounds)) visible.push(car);
    }
    if(visible.length>limit) visible.sort((a,b)=>a.distance-b.distance);
    for(const mesh of batches) mesh.count=0;
    for(let i=0;i<Math.min(limit,visible.length);i++) {
      const car=visible[i],mesh=batches[car.type];
      mesh.setMatrixAt(mesh.count,car.matrix);
      mesh.setColorAt(mesh.count++,car.color);
    }
    for(const mesh of batches) {
      mesh.visible=mesh.count>0;
      if(mesh.visible) mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true;
    }
  };
}

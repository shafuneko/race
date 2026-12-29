import * as T from 'three';
import { profiles, vehicle } from './commuter-view.js';
import { Traffic } from '../sim/traffic.js';
import { Car } from '../sim/car.js';
import { buildSpec } from '../sim/carspec.js';
import { CARS } from '../sim/cars.js';
import { CarView } from './carview.js';

const palette = [0xd3d5da,0x334960,0xbab8b0,0xf1ede1,0x242731,0x677575,0xb8b6af,0x223532];

const fleet=[2,0,1,3,0,1,2,0,3,1,0,0];

export class DriveTraffic extends Traffic {
  constructor(track,scene,low=false) {
    super(track);
    this.range=low?250:440;
    this.meshes=profiles.map((_,i)=>vehicle(i,false));
    if(!low) this.meshes.push(...profiles.map((_,i)=>vehicle(i,true)));
    // An integer number of revolutions keeps the phase continuous at the lap seam.
    const turn=2*Math.PI/this.length;
    for(const m of this.meshes) m.userData.rollPerMeter=turn*Math.round(1/(turn*m.userData.wheelRadius));
    this.colors=palette.map(c=>new T.Color(c));
    this.pose=new T.Object3D();
    // All commuter shadows share one instanced ground pass.
    const shadowMat=new T.MeshBasicMaterial({color:0x080710,transparent:true,opacity:.79,
      depthWrite:false,polygonOffset:true,polygonOffsetFactor:-5,polygonOffsetUnits:-6});
    shadowMat.onBeforeCompile=sh=>{
      sh.vertexShader='varying vec2 offsetUV;\n'+sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n offsetUV=uv*2.-1.;');
      sh.fragmentShader='varying vec2 offsetUV;\n'+sh.fragmentShader.replace('#include <opaque_fragment>',
        'vec2 q=offsetUV*offsetUV; diffuseColor.a*=1.-smoothstep(.055,.87,dot(q,q));\n#include <opaque_fragment>');
    };
    this.shadows=new T.InstancedMesh(new T.PlaneGeometry(3,6.3).rotateX(-Math.PI/2),shadowMat,132);
    this.shadows.layers.set(1);
    this.shadows.frustumCulled=false;
    scene.add(...this.meshes,this.shadows);
    this.details=[];
    this.ready=Promise.resolve();
    if (!low) {
      // Two reusable render rigs only. No new physics bodies in World.
      this.details=['TOY_86','NIS_S15'].map(id=>{
        const config=CARS[id];
        const rig=new Car(buildSpec('F','RWD',null,'I6_NA',id),track);
        const view=new CarView(rig,{glb:config.model,paint:config.paint,tint:0xffffff});
        view.root.visible=view.blobRoot.visible=false;
        scene.add(view.root,view.blobRoot);
        return {view,owner:null,signal:{value:0}};
      });
      this.ready=Promise.all(this.details.map(async slot=>{
        const {view,signal}=slot;
        await view.ready;
        if(view.disposed) return;
        view.root.visible=view.blobRoot.visible=false;
        const mat=view.tailMat;
        if(!mat?.defines?.STOCK_STOP_LENS) return;
        const base=mat.onBeforeCompile;
        mat.onBeforeCompile=(sh,r)=>{
          base.call(mat,sh,r);
          sh.uniforms.trafficSignal=signal;
          sh.fragmentShader='uniform float trafficSignal;\n'+sh.fragmentShader.replace(
            '#include <opaque_fragment>',`
              if (vStopLensPosition.x*trafficSignal>.12)
                outgoingLight=mix(outgoingLight,vec3(2.2,.56,.005),cover);
              #include <opaque_fragment>`);
        };
        mat.customProgramCacheKey=()=> 'traffic-lens';
        view.root.traverse(o=>o.layers.set(1));
        view.blobRoot.traverse(o=>o.layers.set(1));
        slot.loaded=true;
      }));
    }
  }
  dispose() {
    for (const slot of this.details) slot.view.dispose();
    for (const m of [...this.meshes,this.shadows]) m.traverse(o=>o.dispose?.());
  }
  draw(s) {
    const tr=this.track, pose=this.pose;
    for(const [index,slot] of this.details.entries()) {
      if (!slot.loaded) continue;
      const old=slot.owner;
      slot.owner=null;
      let best=46;
      for(const c of this.cars) {
        if(c.id%12!==index+10) continue;
        const distance=Math.abs(this.delta(c.s,s))-(c===old?8:0);
        if(distance<best) { best=distance; slot.owner=c; }
      }
      slot.view.root.visible=slot.view.blobRoot.visible=!!slot.owner;
    }
    this.shadows.count=0;
    for(const mesh of this.meshes) mesh.count=0;
    for(const c of this.cars) {
      const at=c.s+c.v*this.acc;
      if(Math.abs(this.delta(at,s))>this.range) continue;
      const near=this.meshes.length>4 && Math.abs(this.delta(at,s))<55;
      const mesh=this.meshes[fleet[c.id%12]+(near?4:0)];
      if(mesh.count>=64) continue;
      const t=c.target===c.lane?0:Math.min(1,Math.max(0,(c.phase+this.acc-.7)/3.2));
      const drift=this.center(c.target)-this.center(c.lane);
      const d=this.center(c.lane)+drift*t*t*(3-2*t);
      const p=tr.poseAt(at,d), ahead=tr.poseAt(at+2,d), rear=tr.poseAt(at-2,d);
      pose.position.set(p.x,p.y,p.z);
      const yaw=Math.atan2(ahead.x-rear.x,ahead.z-rear.z)+Math.atan2(drift*6*t*(1-t)/3.2,Math.max(8,c.v));
      pose.rotation.set(-Math.atan2(ahead.y-rear.y,4),yaw,tr.bank[p.i],'YXZ');
      const flash=c.phase%.7<.36;
      const slot=this.details[c.id%12-10];
      if(slot?.owner===c) {
        const {view}=slot;
        const spec=view.car.spec;
        slot.signal.value=flash?Math.sign(drift):0;
        view.tailMat.userData.U.uTint.value.copy(this.colors[c.id%palette.length]);
        view.roadLight.uPaintBounce.value.copy(view.tailMat.userData.U.uTint.value);
        view.updateReplay([p.x,p.y+spec.cgHeight,p.z],pose.quaternion.toArray(),
          tr.k[p.i]*2.6,at/spec.wheelRadius,c.brake?1:0);
        continue;
      }

      const small=fleet[c.id%12]===2;
      pose.scale.set(small ? .83 : 1,1,small ? .74 : 1);
      pose.position.y+=.035;
      pose.updateMatrix();
      this.shadows.setMatrixAt(this.shadows.count++,pose.matrix);
      pose.scale.setScalar(1);
      pose.position.y=p.y;
      pose.updateMatrix();
      const i=mesh.count++;
      mesh.setMatrixAt(i,pose.matrix);
      mesh.setColorAt(i,this.colors[c.id%palette.length]);
      mesh.geometry.attributes.signals.setXYZW(i,c.brake?1.4:0,flash&&drift>0?1:0,flash&&drift<0?1:0,
        near ? at*mesh.userData.rollPerMeter : 0);
    }
    this.shadows.instanceMatrix.needsUpdate=true;
    for(const m of this.meshes) {
      for(const glass of m.children) glass.count=m.count;
      m.visible=m.count>0;
      if(!m.visible) continue;
      // Use current world poses for camera and shadow frusta. The cabin is
      // enclosed by the body, so both draws can use the same conservative bound.
      m.computeBoundingSphere();
      m.frustumCulled=true;
      for(const glass of m.children) {
        glass.boundingSphere=m.boundingSphere;
        glass.frustumCulled=true;
      }
      m.instanceMatrix.needsUpdate=m.instanceColor.needsUpdate=m.geometry.attributes.signals.needsUpdate=true;
    }
  }
}

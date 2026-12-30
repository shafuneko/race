// People of the town, walking, waiting, riding and falling. The figures come from Microsoft Rocketbox (MIT License, see
// people.txt); they are posed on the processor and bent on the graphics card, in three levels of detail.
import * as THREE from 'three';
import { BONES, Figure, Pose, joints, look, mix, ride, sample, sprawl, topple, write } from './pose.js';

export async function fetchPeople(base, signal, low = false) {
  const got = async (name) => { const r = await fetch(base + name, { signal }); if (!r.ok) throw new Error(name + ' ' + r.status); return r; };
  const [buf, sheet] = await Promise.all([got('people.bin').then((r) => r.arrayBuffer()), got('people.webp').then((r) => r.blob()).then((b) => createImageBitmap(b, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(low ? { resizeWidth: 1920, resizeHeight: 1280, resizeQuality: 'medium' } : {}) }))]); return { ...readPeople(buf), sheet };
}
// Shapes, joints and motions out of people.bin.
export function readPeople(buf) {
  const n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))); let at = 4 + n; const quats = (k) => { const a = new Int16Array(buf, at, k * BONES * 4), f = new Float32Array(a.length); for (let i = 0; i < a.length; i++) f[i] = a[i] / 32767; at += a.byteLength; return f; };
  const people = head.people.map((p) => ({ ...p, figure: new Figure(p.at, quats(1), p.grip, p.height) })), clips = {}; for (const c of head.clips) clips[c.name] = { ...c, q: quats(c.n) }; at = (at + 3) & ~3; const verts = at, index = at + head.v * 24;
  for (const p of people) {
    const first = p.levels[0][0], count = p.levels.reduce((s, l) => s + l[1], 0), view = new DataView(buf, verts + first * 24, count * 24), P = new Int16Array(count * 4), N = new Int8Array(count * 4), U = new Uint16Array(count * 2), B = new Uint8Array(count * 4), W = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) { const o = i * 24; for (let k = 0; k < 3; k++) { P[i * 4 + k] = view.getInt16(o + k * 2, true); N[i * 4 + k] = view.getInt8(o + 8 + k); } U[i * 2] = view.getUint16(o + 12, true); U[i * 2 + 1] = view.getUint16(o + 14, true); for (let k = 0; k < 4; k++) { B[i * 4 + k] = view.getUint8(o + 16 + k); W[i * 4 + k] = view.getUint8(o + 20 + k); } B[i * 4] += 32 * view.getInt8(o + 11); }
    p.shape = { P, N, U, B, W, index: p.levels.map(([v, , i, m]) => { const a = new Uint16Array(m), src = new DataView(buf, index + i * 2, m * 2); for (let k = 0; k < m; k++) a[k] = src.getUint16(k * 2, true) + v - first; return a; }) };
  }
  return { people, clips };
}

// Joints come from a texture, one row to a person. Kind (above the first joint's number): 0 clothes, 1 head, 2 loose hair.
function skin(sh, bones, flat = false) {
  sh.uniforms.uBones = { value: bones }; sh.vertexShader = `uniform highp sampler2D uBones; attribute vec4 joint; attribute vec4 load; attribute float row; attribute vec4 dress; flat varying float vKind; varying vec4 vDress; varying float vRise;
    mat4x3 pose(){ int r=int(row+.5); vec4 a=vec4(0.),b=vec4(0.),c=vec4(0.); for(int i=0;i<4;i++){ float w=load[i]; if(w<=0.) continue; int k=(int(joint[i]*255.+.5)&31)*3; a+=w*texelFetch(uBones,ivec2(k,r),0); b+=w*texelFetch(uBones,ivec2(k+1,r),0); c+=w*texelFetch(uBones,ivec2(k+2,r),0); } return mat4x3(a.x,b.x,c.x,a.y,b.y,c.y,a.z,b.z,c.z,a.w,b.w,c.w); }\n` + sh.vertexShader
    .replace('#include <beginnormal_vertex>', 'mat4x3 bent=pose(); vec3 objectNormal=normalize(mat3(bent)*normal.xyz);').replace('#include <begin_vertex>', (flat ? 'mat4x3 bent=pose(); ' : '') + 'vec3 transformed=bent*vec4(position.xyz*2.0479375,1.); vKind=floor((joint.x*255.+.5)/32.); vDress=dress; vRise=position.y*2.0479375;');
}
function material(map, bones) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: .85, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    skin(sh, bones); sh.fragmentShader = 'flat varying float vKind; varying vec4 vDress; varying float vRise; float cFace;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `vec4 texel=texture2D(map,vMapUv); cFace=0.;
        if(vKind>1.5){ vec2 px=fwidth(vMapUv)*vec2(textureSize(map,0)); float lod=log2(max(1.,max(px.x,px.y))),a=texel.a*(1.+.25*lod); diffuseColor.a=clamp((a-.4)/max(fwidth(a),.0001)+.5,0.,1.); if(diffuseColor.a<.04) discard; diffuseColor.rgb=texel.rgb; }
        else { diffuseColor.a=1.; float dye=clamp((1.-texel.a)*4.,0.,1.); if(vKind>.5){ dye=0.; cFace=1.; } float l=dot(texel.rgb,vec3(.2126,.7152,.0722)); diffuseColor.rgb=vDress.a>0.?mix(texel.rgb,vDress.rgb*pow(l*vDress.a,.85),dye):texel.rgb; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vKind>1.5?.5:mix(.88,.56,cFace);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularColor=material.specularColorBlended=vec3(mix(.022,.032,cFace));')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=mix(.55,1.,smoothstep(0.,.85,vRise));');
  };
  m.customProgramCacheKey = () => 'town-people'; return m;
}
function shadow(map, bones) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => { skin(sh, bones, true); sh.fragmentShader = 'flat varying float vKind;\n' + sh.fragmentShader.replace('#include <map_fragment>', 'if(vKind>1.5&&texture2D(map,vMapUv).a<.4) discard;'); }; m.customProgramCacheKey = () => 'town-people-shadow'; return m;
}

// Draws figures: begin(), put() for each, end().
export class People {
  constructor(data, scene, { low = false, room = 80 } = {}) {
    this.data = data; this.low = low; this.room = room; this.n = 0; const map = new THREE.Texture(data.sheet); map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.generateMipmaps = true; map.minFilter = THREE.LinearMipmapLinearFilter; map.anisotropy = low ? 2 : 6; map.needsUpdate = true; this.map = map;
    this.rows = new Float32Array(BONES * 3 * 4 * room); this.bones = new THREE.DataTexture(this.rows, BONES * 3, room, THREE.RGBAFormat, THREE.FloatType); this.bones.needsUpdate = true; this.mat = material(map, this.bones); this.depth = shadow(map, this.bones); this.group = new THREE.Group(); scene.add(this.group);
    this.sets = data.people.map((p) => {
      const s = p.shape, A = { position: new THREE.BufferAttribute(s.P, 4, true), normal: new THREE.BufferAttribute(s.N, 4, true), uv: new THREE.BufferAttribute(s.U, 2, true), joint: new THREE.BufferAttribute(s.B, 4, true), load: new THREE.BufferAttribute(s.W, 4, true) };
      return s.index.map((index) => { const g = new THREE.InstancedBufferGeometry(); for (const [k, a] of Object.entries(A)) g.setAttribute(k, a); g.setIndex(new THREE.BufferAttribute(index, 1)); const n = 16, row = new THREE.InstancedBufferAttribute(new Float32Array(n), 1), dress = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); row.setUsage(THREE.DynamicDrawUsage); dress.setUsage(THREE.DynamicDrawUsage); g.setAttribute('row', row); g.setAttribute('dress', dress); g.instanceCount = 0; const mesh = new THREE.Mesh(g, this.mat); mesh.customDepthMaterial = this.depth; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.visible = false; this.group.add(mesh); return { mesh, g, row, dress, n: 0, room: n }; });
    });
  }
  begin() { this.n = 0; for (const p of this.sets) for (const s of p) s.n = 0; }
  // One person: figure number, pose, frame in the world (three rows of four), colour of the clothes or null.
  put(who, pose, m, level, dress) {
    const s = this.sets[who][level]; if (this.n >= this.room || s.n >= s.room) return false; const r = this.n++, i = s.n++, p = this.data.people[who]; write(p.figure, pose, m, this.rows, r * BONES * 12); s.row.array[i] = r; const d = s.dress.array; if (dress && p.dress) { d[i * 4] = dress[0]; d[i * 4 + 1] = dress[1]; d[i * 4 + 2] = dress[2]; d[i * 4 + 3] = 1 / p.dress; } else d[i * 4 + 3] = 0; return true;
  }
  end() { if (this.n) this.bones.needsUpdate = true; for (const p of this.sets) for (const s of p) { s.g.instanceCount = s.n; s.mesh.visible = s.n > 0; if (s.n) s.row.needsUpdate = s.dress.needsUpdate = true; } }
  dispose() { this.map.dispose(); this.data.sheet.close?.(); this.bones.dispose(); this.mat.dispose(); this.depth.dispose(); }
}

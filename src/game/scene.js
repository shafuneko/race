import { highwayLanes } from '../sim/traffic.js';
import { parkingFleet } from './commuter-view.js';
import { cityBlocks, roofLayout, shopTenants, towerSetback } from './city-blocks.js';
import { highwayFinishes, highwayHardware, highwayLamp, lampCoverage, lampHalos, screenRuns, screenPitch } from './highway-assets.js';
import { detailPools } from './detail-pools.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cullStaticBands } from './ribbon-culling.js';
import { bands, plant, stitch, thin, tiles } from './stitch.js';
import { Quilt, sewn } from './town/quilt.js';
import { mirrorPanelsInPlace, paintPrintedPanels } from './barrier-signs.js';
import { paintWoodlandAtlas, woodlandCover, woodlandProbability, woodlandSpecies } from './sugo-woodland.js';
import { suzukaWoodland, suzukaRidge, suzukaRidgeFacet } from './suzuka-woodland.js';
import { packSugoAggregate, sugoCoverGLSL } from './sugo-ground.js';
// World rendering: sky, lights, terrain, track surface meshes, barriers, props, trees.
import * as THREE from 'three';
import { windShader } from './wind.js';
import { photoTex, bindCourseLight } from './look.js';
import { courseLight } from './course-light.js';
import { gridOf, sinkUnderBand, fitPaddock } from './ground.js';
import { pitApron, pitFacade } from './sugo-pit.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { SURF } from '../sim/track-core.js';
import { idealLap } from '../sim/laptime.js';
import { buildSpec } from '../sim/carspec.js';
import { naturalDaySky } from './day-sky.js';

function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 8;
  return t;
}
function rand(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }


// A single repeating intersection in metres, centred on the district grid.
function streetTile(size) {
  return canvasTex(size,size,ctx=>{
    ctx.translate(size/2,size/2);
    ctx.scale(size/96,size/80);
    const rect=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h);};
    rect(-48,-40,96,80,'#757576');
    for(let i=0;i<4;i++) {
      const end=i%2?48:40;
      for(const side of [-1,1]) {
        rect(6*side,6,3*side,end-6,'#a39f93');
        rect(6*side,6,.28*side,end-6,'#d1ccc0');
        for(let y=9;y<end;y+=2) rect(6.3*side,y,2.7*side,.11,'#716e67');
      }
      rect(0,0,6,end,'#45494c');
      rect(-6,0,6,end,'#45494c');
      for(const x of [-5.96,5.5]) {
        rect(x,6,.46,end-6,'#303437');
        rect(x+.15,6,.16,end-6,'#b8b7af');
      }
      for(let y=16;y<end;y+=8) rect(-.09,y,.18,Math.min(4,end-y),'#d2bb80');
      rect(-5.43,12.5,5.21,.43,'#d1cfc3');
      for(let x=-5.25;x<5.4;x+=1) rect(x,7.1,.54,3.7,'#cfcec5');
      ctx.rotate(Math.PI/2);
    }
  });
}

// ---------- shared shader pieces: world-space value-noise fbm (breaks tiling, adds natural variation) ----------
const GLSL_NOISE = `
  float rrHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float rrNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(rrHash(i), rrHash(i + vec2(1, 0)), u.x), mix(rrHash(i + vec2(0, 1)), rrHash(i + vec2(1, 1)), u.x), u.y); }
  float rrFbm(vec2 p) { float a = 0.5, s = 0.0; for (int k = 0; k < 4; k++) { s += a * rrNoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;
function withWorldPos(sh) {
  sh.vertexShader = sh.vertexShader
    .replace('void main() {', 'varying vec3 vWPos; varying vec3 vWNrm;\nvoid main() {')
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vec4 surfacePos = vec4(transformed,1.);\n#ifdef USE_INSTANCING\n surfacePos = instanceMatrix * surfacePos;\n#endif\n vWPos = (modelMatrix * surfacePos).xyz; vWNrm = inverseTransformDirection(transformedNormal, viewMatrix);');
  sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'varying vec3 vWPos; varying vec3 vWNrm;\n' + GLSL_NOISE + '\nvoid main() {');
}
// ---------- photographic circuit buildings (only with the photo look) ----------
// Weathered in-situ concrete: pores, form-tie lines and rain staining from the top edge.
function photoConcrete(hex) {
  const m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.81, normalMap: photoTex.concrete.normal });
  m.onBeforeCompile = (sh) => {
    withWorldPos(sh);
    sh.uniforms.cementColor = { value: photoTex.concrete.map };
    sh.uniforms.cementRough = { value: photoTex.concrete.rough };
    sh.fragmentShader = 'uniform sampler2D cementColor, cementRough;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float weather;
      // Project the same physical scale on instanced walls, steps and roofs.
      vec3 axis = abs(vWNrm);
      vec2 panel = axis.y > max(axis.x,axis.z) ? vWPos.xz :
        (axis.x > axis.z ? vWPos.zy : vWPos.xy);
      vec2 cementUV = panel / 3.6;
      vec3 cement = texture2D(cementColor, cementUV).rgb / vec3(.26,.225,.158);
      { vec3 wp = vWPos; vec2 a = vec2(wp.x + wp.z, wp.y), b = wp.xz;
        float n = rrNoise(b * .42);
        float stain = rrFbm(vec2((wp.x + wp.z) * 2.5, wp.y * 0.25)) * smoothstep(0.45, 0.9, rrNoise(vec2((wp.x - wp.z) * 0.6, 0.0)));
        // Cast panel joints and small recessed form ties. Fade subpixel pores.

        vec2 grid = vec2(2.4,1.2);
        vec2 edge = abs(fract(panel/grid+.5)-.5)*grid;
        float px = max(.001,length(fwidth(panel)));
        float joint = (1. - smoothstep(.002,.009+px,min(edge.x,edge.y))) * .013/(px+.013);
        vec2 tie = abs(fract(panel/vec2(1.2,.6))-.5)*vec2(1.2,.6);
        float recess = (1.-smoothstep(.012,.021+px,length(tie))) * .026/(px+.026) * (1.-abs(vWNrm.y));
        weather = .32*stain + .37*joint + .46*recess;
        diffuseColor.rgb *= mix(vec3(1.),clamp(cement,.28,1.85),.58) * (.90+.16*n) * (1.-weather); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(.19 + .78*texture2D(cementRough,cementUV).g + .16*weather,.57,.98);')
      .replace('#include <normal_fragment_maps>', `
        vec3 cementN = texture2D(normalMap,cementUV).xyz*2.-1.;
        cementN.xy *= .58*(1.-smoothstep(16.,72.,length(vViewPosition)));
        normal = normalize(getTangentFrame(-vViewPosition,normal,cementUV)*cementN);`);
  };
  m.customProgramCacheKey = () => 'photo-concrete';
  m.userData.dye = true;
  return m;
}
const steelMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.45, metalness: 0.8 });
const roofMat = new THREE.MeshStandardMaterial({ color: 0x8e9396, roughness: 0.55, metalness: 0.55 });
// spectators seated row by row: seat backs, people at ~65% occupancy, head + torso + arms, varied clothing
function crowdTex() {
  return canvasTex(2048, 128, (g, w, h) => {
    const R = rand(12);
    g.fillStyle = '#5b6066'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 18) {             // empty seat backs (blue moulded plastic)
      g.fillStyle = `hsl(${212 + R() * 8},${38 + R() * 10}%,${30 + R() * 6}%)`; g.fillRect(x + 2, 62, 14, 40);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + 2, 62, 14, 3);
    }
    const shirt = () => { const r = R(); return r < 0.25 ? `hsl(0,0%,${82 + R() * 12}%)` : r < 0.45 ? `hsl(${210 + R() * 20},${20 + R() * 30}%,${18 + R() * 25}%)` : r < 0.6 ? `hsl(0,0%,${10 + R() * 15}%)` : `hsl(${R() * 360},${18 + R() * 30}%,${32 + R() * 22}%)`; };
    for (let x = 0; x < w; x += 18) {
      if (R() < 0.35) continue;
      const cx = x + 9 + (R() - 0.5) * 4, top = 30 + R() * 10;
      g.fillStyle = shirt(); g.beginPath(); g.roundRect(cx - 8, top + 16, 16, 60, 5); g.fill();                     // torso
      g.fillRect(cx - 10, top + 22, 4, 28); g.fillRect(cx + 6, top + 22, 4, 28);                                   // arms
      g.fillStyle = `hsl(${22 + R() * 10},${30 + R() * 25}%,${38 + R() * 30}%)`; g.beginPath(); g.ellipse(cx, top + 8, 6, 8, 0, 0, 7); g.fill();  // face
      g.fillStyle = R() < 0.3 ? `hsl(${R() * 360},40%,40%)` : `hsl(25,20%,${8 + R() * 18}%)`; g.beginPath(); g.ellipse(cx, top + 3, 6.5, 5, 0, Math.PI, 0); g.fill(); // hair / cap
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(cx - 8, top + 70, 16, 6);
    }
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(0.3, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.3)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}
// pit garage block 34 x 7 x 16 m: six bays with roller shutters (two open), concrete piers,
// a glazed hospitality floor under a thin canopy, and a parapet. Local +Z faces the pit lane.
let pitAtlas = null;
function pitBlock(p, yaw, name) {
  if (!pitAtlas) pitAtlas = canvasTex(1024, 256, (g, w, h) => {
    const R = rand(5);
    for (let i = 0; i < 6; i++) {
      const x = i * w / 6, open = i === 1 || i === 4;
      if (open) { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#15171a'); gr.addColorStop(1, '#2b2e31'); g.fillStyle = gr; g.fillRect(x, 0, w / 6, h);
        g.fillStyle = '#3d4246'; g.fillRect(x + 20, 150, 60, 90); g.fillStyle = '#c33'; g.fillRect(x + 100, 170, 30, 70); }
      else { for (let y = 0; y < h; y += 6) { g.fillStyle = `rgb(${172 + R() * 8},${176 + R() * 8},${180 + R() * 8})`; g.fillRect(x, y, w / 6, 4); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y + 4, w / 6, 2); }
        const gr = g.createLinearGradient(0, h * 0.6, 0, h); gr.addColorStop(0, 'rgba(40,30,20,0)'); gr.addColorStop(1, 'rgba(40,30,20,0.35)'); g.fillStyle = gr; g.fillRect(x, 0, w / 6, h); }
      g.fillStyle = '#f1f1ea'; g.font = 'bold 26px sans-serif'; g.textAlign = 'center'; g.fillText(String(i + 1 + Math.floor(p.x * 7 % 3) * 6), x + w / 12, 30);
    }
  }, false);
  const grp = new THREE.Group(); grp.position.set(p.x, p.y, p.z); grp.rotation.y = yaw;
  const conc = photoConcrete(0xc8c8c2), dark = new THREE.MeshStandardMaterial({ color: 0x2c3034, roughness: 0.6 });
  const glassM = new THREE.MeshStandardMaterial({ color: 0x243744, roughness: 0.14, metalness: 0.55 });
  glassM.userData.courseFinish = 'glass';
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; grp.add(m); return m; };
  add(new THREE.BoxGeometry(34, 3.6, 15.2), dark, 0, 1.8, -0.6);                                     // garage interior volume
  const front = new THREE.Mesh(new THREE.PlaneGeometry(34, 3.4), new THREE.MeshStandardMaterial({ map: pitAtlas, roughness: 0.55, metalness: 0.2 }));
  front.position.set(0, 1.7, 7.02); grp.add(front);
  for (let k = 0; k <= 6; k++) add(new THREE.BoxGeometry(0.6, 3.8, 0.7), conc, -17 + k * 34 / 6, 1.9, 7.1);   // piers
  add(new THREE.BoxGeometry(34.6, 0.5, 16.4), conc, 0, 3.85, 0);                                       // first-floor slab
  add(new THREE.BoxGeometry(34, 2.6, 15), glassM, 0, 5.4, -0.6);                                       // glazed floor
  for (let k = 0; k <= 17; k++) add(new THREE.BoxGeometry(0.08, 2.6, 0.12), steelMat, -17 + k * 2, 5.4, 6.95);  // mullions
  add(new THREE.BoxGeometry(34, 0.12, 0.14), steelMat, 0, 4.9, 6.95);
  add(new THREE.BoxGeometry(35.2, 0.25, 2.4), roofMat, 0, 6.85, 7.4);                                  // canopy
  add(new THREE.BoxGeometry(34.6, 0.9, 16.4), photoConcrete(0x77797a), 0, 7.15, 0);                // roof: grey membrane, parapet
  return grp;
}
// ---------- photographic road furniture (only with the photo look) ----------
// Road paint: thermoplastic over the photographed asphalt. The aggregate shows through,
// the paint is worn in patches and where tyres run, and it is greyer than new.
function photoPaintMaterial(hex, asph = photoTex.asphalt, meanR = photoTex.asphaltMeanR, gain = 1, tile = 6.45) {
  const mat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.onBeforeCompile = (sh) => {
    withWorldPos(sh);
    sh.uniforms.pgAsph = { value: asph.map };
    sh.fragmentShader = 'uniform sampler2D pgAsph;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float paintCover;
      {
        vec2 wp = vWPos.xz;
        vec3 asph = texture2D(pgAsph, wp / ${tile.toFixed(2)}).rgb * ${gain.toFixed(3)};
        float grain = dot(asph, vec3(0.33)) / ${(meanR * gain).toFixed(4)};
        float wear = rrFbm(wp * 1.7) * 0.55 + rrFbm(wp / 6.0 + 4.0) * 0.45;
        float cover = smoothstep(0.24, 0.5, wear) * (0.78 + 0.22 * rrNoise(wp * 22.0));
        vec3 paint = diffuseColor.rgb * (0.72 + 0.28 * clamp(grain, 0.4, 1.6)) * (0.9 + 0.1 * rrFbm(wp / 3.0));
        paintCover = cover * (.84 + .16 * clamp(grain, .0, 1.));
        diffuseColor.rgb = mix(asph, paint, cover);
      }`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(.80, .37, paintCover);');
  };
  mat.userData.courseFinish = 'paint';
  mat.customProgramCacheKey = () => 'photo-paint' + tile + gain;
  return mat;
}
// Highway markings use ribbon UVs: across the stripe and metres from its start.
// Keep distant stripes legible as the chips become smaller than a pixel.
function highwayPaint(dashLength=0) {
  const mat=new THREE.MeshStandardMaterial({
    color:dashLength?0xe1e0d8:0xd8d8d0,roughness:.59,
    polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2
  });
  mat.userData.courseFinish='paint';
  mat.customProgramCacheKey=()=> 'highway-paint-'+dashLength;
  mat.onBeforeCompile=sh=>{
    withWorldPos(sh);
    sh.uniforms.paintAggregate={value:photoTex.asphalt.map};
    sh.vertexShader='varying vec2 stripeUV;\n'+sh.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\n stripeUV=uv;');
    sh.fragmentShader='uniform sampler2D paintAggregate; varying vec2 stripeUV;\n'+sh.fragmentShader
      .replace('#include <map_fragment>',`#include <map_fragment>
        vec2 paintXZ=vWPos.xz;
        vec3 substrate=texture2D(paintAggregate,paintXZ/6.45).rgb;
        float stoneTint=clamp(dot(substrate,vec3(.30,.59,.11)) / ${photoTex.asphaltMeanR.toFixed(5)},.3,1.65);
        float paintDetail=1.-smoothstep(.009,.069,max(fwidth(stripeUV.x)*.15,fwidth(stripeUV.y)));
        float edgeMetres=min(stripeUV.x,1.-stripeUV.x)*${dashLength?'.14':'.15'};
        ${dashLength?`edgeMetres=min(edgeMetres,min(stripeUV.y,${dashLength.toFixed(4)}-stripeUV.y));`:''}
        float flake=rrNoise(paintXZ*24.);
        float age=.57*rrNoise(paintXZ*.47)+.43*rrNoise(paintXZ*3.6);
        float erosion=smoothstep(.42,.8,age);
        float chip=smoothstep(.44,.81,.56*flake+.44*erosion);
        float intact=smoothstep(-.004,.006,edgeMetres-.022*chip);
        float coverage=mix(.91,intact*(1.-.65*chip*erosion),paintDetail);
        vec3 pigment=diffuseColor.rgb*(.78+.22*stoneTint)*(1.-.19*erosion);
        diffuseColor.rgb=mix(substrate,pigment,coverage);`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=mix(.81,.43+.15*erosion,coverage);`);
  };
  return mat;
}

// Painted steel (guardrail beam, posts): factory white with road grime splashed from below,
// rain streaks, and pin-point rust where the paint is chipped.
function photoSteelMaterial(hex, { galvanised = false, rail = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: hex, roughness: galvanised ? 0.34 : 0.39, metalness: galvanised ? 0.78 : rail ? 0.36 : 0.04 });
  mat.onBeforeCompile = (sh) => {
    withWorldPos(sh);
    // rail: uv.y runs 0..1 up the W-beam profile; posts: height from the instance base, carried along once they are sewn together
    sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying float vProf;\n#ifdef RISE\nattribute float rise;\n#define PROFILE rise\n#else\n#define PROFILE '
      + (rail ? 'uv.y' : 'position.y') + '\n#endif\nvoid main() {\n vProf = PROFILE;');
    sh.fragmentShader = 'varying float vProf;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float steelDirt, steelGrain;
      {
        vec3 wp = vWPos;
        float along = wp.x * 0.7 + wp.z * 0.7;
        float hgt = clamp(vProf, 0.0, 1.0);
        ${rail ? `// the troughs of the W-beam see less sky and hold the dirt
        float ridge = sin(hgt * 6.2832); ridge *= ridge;
        diffuseColor.rgb *= mix(0.62, 1.0, ridge) * mix(0.8, 1.0, smoothstep(0.0, 0.25, hgt));` : ''}
        float n = rrFbm(vec2(along * 0.6, wp.y * 2.0)), streak = rrNoise(vec2(along * 9.0, 0.5)) * rrFbm(vec2(along * 1.3, wp.y * 0.6 + 2.0));
        float grime = ${galvanised ? '0.15' : '0.32'} * (1.0 - smoothstep(0.0, 0.55, hgt)) * (0.5 + n) + 0.18 * streak;
        diffuseColor.rgb *= (1.0 - grime) * mix(vec3(1.0), vec3(0.93, 0.92, 0.88), n);
        float rust = step(0.992, rrHash(floor(vec2(along, wp.y) * 40.0))) * ${galvanised ? '0.0' : '1.0'};
        rust *= 1. - smoothstep(.009,.035,length(fwidth(wp)));
        steelDirt = saturate(grime*1.6 + rust);
        steelGrain = n - .5 + .27*(streak-.25);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.16,.07,.03), rust*.85);
      }`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + .24*steelGrain + .38*steelDirt, .23, .92);
        ${rail ? 'roughnessFactor -= .065 * smoothstep(.15,.95,abs(sin(vProf*6.2832)));' : ''}`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor *= 1. - .89*steelDirt;`);
  };
  if (rail) mat.userData.courseFinish = 'rail'; else mat.userData.rise = true;
  if (galvanised) mat.userData.dye = true; // no rust, so nothing is mixed into the colour
  mat.customProgramCacheKey = () => galvanised ? 'photo-galv' : rail ? 'photo-rail' : 'photo-steel';
  return mat;
}
// natural ground: vertex colour = surface type; detail = grass-blade texture sampled at two world scales;
// macro = dry/lush patches and brightness drift; steep slopes turn to earth. Optional mown stripes.
// photo ground: grass, needle litter and rock photographs in world space, two scales each, blended by
// the DEM surface hint (vertex colour), slope and large noise. Colour comes from the photographs.
function photoGroundMaterial(forest = false, field = false) {
  const T = photoTex, mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, normalMap: T.grass.normal, normalScale: new THREE.Vector2(0.7, 0.7) });
  mat.onBeforeCompile = (sh) => {
    withWorldPos(sh);
    if (field === 'groves') {
      sh.vertexShader = 'attribute float drift; varying float vDrift;\n' +
        sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vDrift = drift;');
      sh.fragmentShader = 'varying float vDrift;\n' + sh.fragmentShader;
    }
    Object.assign(sh.uniforms, { pgGrass: { value: T.grass.map }, pgLitter: { value: T.litter.map }, pgRock: { value: T.rock.map }, pgLitterN: { value: T.litter.normal }, pgRockN: { value: T.rock.normal } });
    sh.fragmentShader = 'uniform sampler2D pgGrass, pgLitter, pgRock, pgLitterN, pgRockN;\nvarying float vPgLitter; varying float vPgRock;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
      float vPgL = 0.0, vPgR = 0.0;
      ${field === 'groves' ? 'float hummock, straw;' : ''}
      {
        vec2 wp = vWPos.xz; float camD = length(vWPos - cameraPosition);
        mat2 Rm = mat2(0.8, -0.6, 0.6, 0.8);
        float n0 = rrFbm(wp / 170.0 + 3.0), n1 = rrFbm(wp / 37.0), n2 = rrFbm(wp / 9.0 + 7.0);
        vec3 gA = texture2D(pgGrass, wp / 3.3).rgb, gB = texture2D(pgGrass, Rm * wp / 10.7 + 0.31).rgb;
        vec3 lA = texture2D(pgLitter, wp / 2.9).rgb, lB = texture2D(pgLitter, Rm * wp / 8.3 + 0.17).rgb;
        vec3 rA = texture2D(pgRock, wp / 4.6).rgb, rB = texture2D(pgRock, Rm * wp / 13.0 + 0.5).rgb;
        // summer: the photographed meadow is late-season, push it toward fresh green
        vec3 grass = mix(gA, gB, 0.42) * vec3(0.34, 0.6, 0.38);
        vec3 litter = mix(lA, lB, 0.4); litter = mix(vec3(dot(litter, vec3(0.3, 0.59, 0.11))), litter, 0.42) * vec3(0.5, 0.56, 0.42);
        vec3 rock = mix(rA, rB, 0.4) * vec3(1.25, 1.2, 1.9);
        float isGrass = step(vColor.r * 1.2, vColor.g);
        vPgL = smoothstep(0.34, 0.56, n1 * 0.65 + n0 * 0.35);
        ${forest ? 'vPgL = max(vPgL, 0.55 + 0.45 * smoothstep(0.3, 0.6, n2));' : ''}
        ${field ? 'vPgL *= 0.25; grass *= mix(vec3(.71,.85,.79), vec3(1.31,1.13,.87), smoothstep(.27,.74,n1)) * (.78 + .44 * rrFbm(wp / 3.0));' : ''}
        vPgR = clamp(max(1.0 - smoothstep(0.62, 0.82, vWNrm.y), (1.0 - isGrass) * 0.9), 0.0, 1.0);
        vec3 alb = mix(grass, litter, vPgL);
        alb = mix(alb, rock, vPgR);
        alb *= (0.84 + 0.32 * n2) * (0.9 + 0.2 * n0);
        // from a distance the mountainside reads as closed canopy, not the floor under it
        ${forest ? 'alb *= 0.72;' : ''}
        float canopy = smoothstep(${forest ? '70.0, 380.0' : '140.0, 520.0'}, camD) * (1.0 - vPgR * 0.7);
        vec3 crowns = vec3(0.035, 0.06, 0.03) * (0.7 + 0.6 * rrFbm(wp / 23.0)) * (0.85 + 0.3 * n0);
        ${field === 'groves' ? `
        // Reuse both prefiltered meadow samples. Keep fine dry stems near
        // the camera and larger clumps on the slopes beyond the embankment.
        float woods = smoothstep(.15,.74,vColor.b + .42*(n1-.5));
        // Broken turf gives way to ochre subsoil and exposed stone on banks.
        // Use the existing filtered rock and litter samples, including normals.
        float bank = 1.-smoothstep(.78,.987,normalize(vWNrm).y);
        float cut = smoothstep(.49,.71,.42*n1+.58*n2+.22*bank);
        float bare = bank*cut*(1.-.82*woods);
        float ledge = bare*smoothstep(.33,.85,bank+.32*(n2-.5));
        vec3 earth = mix(litter,rock,.32)*vec3(1.04,.76,.52);
        alb = mix(alb,earth,bare*.83);
        alb = mix(alb,rock*vec3(.83,.79,.74),ledge);
        vPgL = mix(vPgL,1.,bare*.63);
        vPgR = max(vPgR,ledge);
        float tuft = smoothstep(.27,.69,.64*n2+.36*n1);
        // Feather the tree line with patches of litter and taller, cooler grass.
        float fringe = 4.*woods*(1.-woods)*(1.-vPgR);
        float mulch = fringe*(.14+.46*tuft);
        alb = mix(alb,litter*vec3(.72,.84,.68),mulch);
        vPgL = mix(vPgL,1.,mulch);
        alb *= mix(vec3(1.),vec3(.69,.88,.73),fringe*(1.-tuft));
        // Use the existing metre-scale noise for hummocks and dry seed beds.
        float openGrass = (1.-woods)*(1.-vPgR);
        float coverNoise = .54*n2 + .31*n1 + .15*n0;
        straw = openGrass * smoothstep(.49,.65,coverNoise);
        float blades = smoothstep(.06,.31,gA.r + .35*gB.r);
        alb = mix(alb,vec3(.215,.164,.07)*(.63+.62*blades),straw*.38);
        alb *= 1. + openGrass*.23*(tuft-.5);
        // Keep the broad footprint of each drift as the individual stems recede.
        alb *= 1. + vec3(.21,.09,-.045)*vDrift*openGrass*(.4+.6*tuft);
        hummock = (.38*n2 + .12*n1 + .027*blades);
        float seedHeads = smoothstep(.035,.21,gA.g - .66*gB.g);
        float meadow = (1. - vPgR) * (1. - smoothstep(75.,260.,camD));
        alb *= mix(vec3(1.),mix(vec3(.69,.8,.72),vec3(1.26,1.13,.91),tuft),meadow);
        alb += vec3(.063,.043,.013) * seedHeads * meadow * tuft;
        alb *= mix(vec3(1.16,1.04,.88),vec3(.89,.98,.92),smoothstep(.26,.68,n0));
        canopy = max(woods * .91, canopy * (.14 + .86*woods));
        crowns *= mix(.64,1.32,smoothstep(.28,.67,n2));
        // Red below the meadow's minimum encodes baked woodland shade.
        float shade = 1. - smoothstep(.025,.18,vColor.r);
        alb *= mix(vec3(1.),vec3(.43,.53,.62),shade);
        crowns *= 1. - .45 * shade;
        ` : ''}
        alb = mix(alb, crowns, canopy * 0.85);
        diffuseColor.rgb = alb;
      }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(.85 - .19*smoothstep(.035,.17,diffuseColor.g), .89, vPgL), .67, vPgR);')
      .replace('#include <color_fragment>', '')
      .replace('#include <normal_fragment_maps>', `
        {
          vec2 wpn = vWPos.xz;
          vec3 nG = texture2D(normalMap, wpn / 3.3).xyz, nL = texture2D(pgLitterN, wpn / 2.9).xyz, nR = texture2D(pgRockN, wpn / 4.6).xyz;
          vec3 mapN = mix(mix(nG, nL, vPgL), nR, vPgR) * 2.0 - 1.0;
          mapN.xy *= normalScale * (1.0 - smoothstep(30.0, 120.0, length(vWPos - cameraPosition)));
          ${field === 'groves' ? `
          // Convert screen derivatives to metres along X/Z. Damp grazing angles
          // and subpixel detail; never displace the track or collision surface.
          vec2 dx = dFdx(wpn), dy = dFdy(wpn);
          float det = dx.x*dy.y - dx.y*dy.x;
          vec2 slope = vec2(dy.y,-dy.x)*dFdx(hummock) + vec2(-dx.y,dx.x)*dFdy(hummock);
          slope *= sign(det)/max(abs(det),.00001);
          mapN.xy -= clamp(slope,vec2(-.18),vec2(.18))*(1.-vPgR)*
            (1.-smoothstep(.28,2.4,max(length(dx),length(dy))))*(1.-smoothstep(.3,.65,vColor.b));
          roughnessFactor = mix(roughnessFactor,.91,straw);
          ` : ''}
          normal = normalize(tbnW * mapN);
        }`);
    // the tangent frame for world-space UVs on (mostly) horizontal ground: x east, y north
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      vec3 tWorldX = vec3(1.0, 0.0, 0.0), tWorldZ = vec3(0.0, 0.0, 1.0);
      vec3 nW = normalize(vWNrm);
      vec3 tA = normalize(tWorldX - nW * dot(nW, tWorldX)), tB = normalize(cross(tA, nW));
      mat3 tbnW = mat3((viewMatrix * vec4(tA, 0.0)).xyz, (viewMatrix * vec4(tB, 0.0)).xyz, normal);`)
      .replace('uniform sampler2D pgGrass, pgLitter, pgRock, pgLitterN, pgRockN;\nvarying float vPgLitter; varying float vPgRock;\n', 'uniform sampler2D pgGrass, pgLitter, pgRock, pgLitterN, pgRockN;\n');
  };
  mat.customProgramCacheKey = () => 'photo-ground' + (forest ? '-forest' : '') + (field === 'groves' ? '-groves' : field ? '-field' : '');
  return mat;
}
function groundMaterial(detail, stripes, sugo = false, forest = false, field = false) {
  if (photoTex.ready && !sugo && !stripes) return photoGroundMaterial(forest, field);
  const mat = new THREE.MeshStandardMaterial({ map: detail, vertexColors: true, roughness: 0.81 });
  mat.onBeforeCompile = (sh) => {
    withWorldPos(sh);
    if (stripes) sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vStripeU = uv.x;').replace('void main() {', 'varying float vStripeU;\nvoid main() {');
    sh.fragmentShader = (stripes ? 'varying float vStripeU;\n' : '') + sh.fragmentShader.replace('#include <map_fragment>', `
      {
        vec2 wp = vWPos.xz;
        float camD = length(vWPos - cameraPosition);
        float d1 = texture2D(map, wp / 1.9).r, d2 = texture2D(map, wp / 7.7 + 0.37).r;
        float det = mix(d1 * d2 * ${(1 / (detail.userData.mean * detail.userData.mean)).toFixed(3)}, 1.0, smoothstep(40.0, 260.0, camD));
        float n1 = rrFbm(wp / 48.0), n2 = rrFbm(wp / 11.0 + 7.0), n3 = rrNoise(wp / 2.3), n0 = rrFbm(wp / 160.0 + 3.0);
        float grass = step(vColor.r * 1.2, vColor.g);
        vec3 tint = mix(vec3(1.2, 1.04, 0.72), vec3(0.8, 1.0, 0.96), smoothstep(0.25, 0.75, n1 * 0.6 + n0 * 0.4));
        tint = mix(vec3(1.0), tint, grass);
        float bright = (0.72 + 0.5 * n2) * (0.8 + 0.4 * n0) + 0.1 * (n3 - 0.5);
        vec3 earth = vec3(0.36, 0.30, 0.22);
        float slope = (1.0 - smoothstep(0.7, 0.86, vWNrm.y)) * grass;
        vec3 base = mix(vColor.rgb * tint * bright, earth * (0.8 + 0.4 * n2), slope * 0.8);
        ${sugo ? sugoCoverGLSL(stripes) : `vec3 gcol = base * det * 0.56; float gl = dot(gcol, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb *= mix(vec3(gl), gcol, 0.8);`}
      }`).replace('#include <color_fragment>', stripes && !sugo ? `
      { float dd = abs(vStripeU) * 4.0; float w = fwidth(dd);
        float st = smoothstep(0.5 - w / 6.4, 0.5 + w / 6.4, abs(fract(dd / 6.4) - 0.5) * 2.0);
        float grassS = step(vColor.r * 1.2, vColor.g);
        diffuseColor.rgb *= mix(1.0, mix(0.9, 1.1, st), grassS); }` : '');
  };
  mat.customProgramCacheKey = () => 'ground' + (stripes ? 's' : '') + (sugo ? ':sugo' : '');
  return mat;
}

function makeTextures(venue = 'KIRISHIMA RING', sugo = false, printed = false) {
  const R = rand(7);
  // asphalt: fine, even aggregate (it should read as one dark grey at distance, like a real track),
  // only a few long sealing seams for scale; large-scale variation comes from vertex colours (rubber, dust)
  const asphalt = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#35363a'; g.fillRect(0, 0, w, h);
    const id = g.getImageData(0, 0, w, h); const d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = R(); const n = (r - 0.5) * 16 + (r > 0.985 ? 26 : 0) - (r < 0.02 ? 14 : 0);
      d[i] += n; d[i + 1] += n; d[i + 2] += n + 1;
    }
    g.putImageData(id, 0, 0);
    g.strokeStyle = 'rgba(14,14,16,.35)'; g.lineWidth = 1.2;
    for (let k = 0; k < 3; k++) { g.beginPath(); let x = R() * w; g.moveTo(x, 0); for (let y = 0; y <= h; y += 16) { x += (R() - 0.5) * 3; g.lineTo(x, y); } g.stroke(); }
  });
  asphalt.repeat.set(1, 1);
  const noiseGray = canvasTex(256, 256, (g, w, h) => {
    const id = g.createImageData(w, h); const d = id.data;
    for (let i = 0; i < d.length; i += 4) { const n = 200 + (R() - 0.5) * 90; d[i] = d[i + 1] = d[i + 2] = n; d[i + 3] = 255; }
    g.putImageData(id, 0, 0);
    for (let k = 0; k < 400; k++) { g.fillStyle = `rgba(255,255,255,${R() * 0.15})`; g.fillRect(R() * w, R() * h, 2 + R() * 6, 1 + R() * 3); }
  });
  const curb = canvasTex(64, 256, (g, w, h) => {
    // Painted concrete: dedicate a seed so the other atlases remain unchanged.
    const R = rand(212), image = g.createImageData(w, h), data = image.data;
    const scuff = Array.from({ length: h }, () => 0.6 + 0.4 * R());
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4, t = x / (w - 1);
      const paint = y < h / 2 ? [207, 39, 36] : [235, 232, 222];
      const exposed = R() < 0.019 + 0.025 * Math.pow(Math.abs(t - 0.5) * 2, 4);
      const grain = (R() - 0.5) * 26 + 6 * Math.sin(2 * Math.PI * (3 * y / h + t));
      const bevel = 1 - 0.21 * Math.pow(1 - t, 19) - 0.23 * Math.pow(t, 17);
      const scuffMask = 1 - 0.09 * Math.exp(-Math.pow((t - 0.32) / 0.21, 2)) * scuff[y];
      const joint = y % (h / 2);
      const mortar = joint < 2 ? 0.63 : joint === 2 ? 0.82 : joint === h / 2 - 1 ? 1.08 : 1;
      for (let c = 0; c < 3; c++) data[p + c] =
        ((exposed ? 139 - 5 * c : paint[c]) + grain) * bevel * scuffMask * mortar;
      data[p + 3] = 255;
    }
    g.putImageData(image, 0, 0);
    for (let i = 0; i < 118; i++) {
      const x = R() * w, y = R() * h, edge = Math.abs(x / w - 0.5) * 2;
      if (R() > 0.23 + 0.7 * edge) continue;
      g.globalAlpha = 0.25 + R() * 0.5;
      g.fillStyle = '#807a70';
      g.fillRect(x, y, 0.6 + R() * 2.5, 0.7 + R() * 2.2);
    }
    g.globalAlpha = 1;
  });
  // trackside boards: printed vinyl panels for fictional sponsors, each with its own layout
  const panelCount = 8;
  const barrier = canvasTex(4096, 128, (g, w, h) => {
    const P = [
      { bg: '#0f2a55', fg: '#ffffff', t: venue, st: 'bar' },
      { bg: '#f2c200', fg: '#111111', t: 'TAKANE TYRES', st: 'slash' },
      { bg: '#ffffff', fg: '#d6261e', t: 'KAZE MOTORS', st: 'plain' },
      { bg: '#1a1a1a', fg: '#ff6a00', t: 'SHIRAKAWA OIL', st: 'bar' },
      { bg: '#d6261e', fg: '#ffffff', t: 'REAL RACING', st: 'slash' },
      { bg: '#e9edf2', fg: '#0f2a55', t: 'MINAMI BRAKES', st: 'plain' },
      { bg: '#0b5d3b', fg: '#ffffff', t: 'KUROSHIO', st: 'bar' },
      { bg: '#222833', fg: '#7fd3ff', t: 'HAYATE ENERGY', st: 'slash' },
    ];
    if (printed) { paintPrintedPanels(g, w, h, P, rand); return; }
    const pw = w / P.length;
    P.forEach((p, k) => {
      const x0 = k * pw;
      g.fillStyle = p.bg; g.fillRect(x0, 0, pw, h);
      if (p.st === 'bar') { g.fillStyle = p.fg; g.globalAlpha = 0.9; g.fillRect(x0, h - 14, pw, 6); g.globalAlpha = 1; }
      if (p.st === 'slash') { g.fillStyle = 'rgba(255,255,255,.14)'; g.beginPath(); g.moveTo(x0 + pw * 0.72, 0); g.lineTo(x0 + pw, 0); g.lineTo(x0 + pw, h); g.lineTo(x0 + pw * 0.62, h); g.fill(); }
      g.fillStyle = p.fg; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `italic 900 ${p.t.length > 12 ? 50 : 58}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
      g.save(); g.translate(x0 + pw / 2, h * 0.47); g.scale(0.92, 1); g.fillText(p.t, 0, 0); g.restore();
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x0 + pw - 2, 0, 2, h); // panel joint
    });
    // weathering: dust toward the bottom, faint grime streaks
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.75, 'rgba(60,50,40,0.05)'); gr.addColorStop(1, 'rgba(60,50,40,0.35)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const R2 = rand(9); for (let k = 0; k < 160; k++) { g.fillStyle = `rgba(40,34,28,${R2() * 0.06})`; g.fillRect(R2() * w, h * (0.3 + R2() * 0.5), 1 + R2() * 3, h); }
  });
  const barrierRight = (printed || sugo) ? canvasTex(barrier.image.width, barrier.image.height,
    (g, w, h) => mirrorPanelsInPlace(g, barrier.image, w, h, panelCount)) : null;
  const checker = canvasTex(256, 64, (g, w, h) => {
    const n = 16;
    for (let x = 0; x < n; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4'; g.fillRect(x * w / n, y * h / 4, w / n, h / 4); }
  }, false);
  // asphalt micro-relief: aggregate height field -> tangent-space normal map + roughness map
  const NS = 512;
  const hgt = new Float32Array(NS * NS);
  for (let i = 0; i < hgt.length; i++) hgt[i] = R();
  for (let k = 0; k < 2; k++) { // small blur -> stone-like bumps
    const c = Float32Array.from(hgt);
    for (let y = 0; y < NS; y++) for (let x = 0; x < NS; x++) {
      let a = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) a += c[((y + dy + NS) % NS) * NS + ((x + dx + NS) % NS)];
      hgt[y * NS + x] = a / 9;
    }
  }
  const mkNormal = (h, n, strength) => canvasTex(n, n, (g) => {
    const id = g.createImageData(n, n); const d = id.data;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const hx = h[y * n + (x + 1) % n] - h[y * n + (x - 1 + n) % n];
      const hy = h[((y + 1) % n) * n + x] - h[((y - 1 + n) % n) * n + x];
      let nx = -hx * strength, ny = -hy * strength, nz = 1; const l = Math.hypot(nx, ny, nz);
      const o = (y * n + x) * 4; d[o] = (nx / l * 0.5 + 0.5) * 255; d[o + 1] = (ny / l * 0.5 + 0.5) * 255; d[o + 2] = (nz / l * 0.5 + 0.5) * 255; d[o + 3] = 255;
    }
    g.putImageData(id, 0, 0);
  });
  const asphaltN = mkNormal(hgt, NS, 9); asphaltN.colorSpace = THREE.NoColorSpace;
  const asphaltR = canvasTex(NS, NS, (g) => {
    const id = g.createImageData(NS, NS); const d = id.data;
    for (let i = 0; i < NS * NS; i++) { const v = 218 + (hgt[i] - 0.5) * 70; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
    g.putImageData(id, 0, 0);
  });
  asphaltR.colorSpace = THREE.NoColorSpace;
  // grass blades atlas (alpha)
  const blades = canvasTex(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let k = 0; k < 90; k++) {
      const x = 10 + R() * (w - 20), lean = (R() - 0.5) * 50, hh = h * (0.35 + R() * 0.62);
      const c = 50 + R() * 70;
      g.strokeStyle = `rgb(${c * 0.62 | 0},${c + 22 | 0},${c * 0.34 | 0})`; g.lineWidth = 1.2 + R() * 1.6;
      g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x + lean * 0.2, h - hh * 0.6, x + lean, h - hh); g.stroke();
    }
  }, false);
  // tileable grass detail: thousands of short blades, grayscale (hue comes from vertex colour)
  const grassDet = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = 'rgb(170,170,170)'; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 9000; k++) {
      const x = R() * w, y = R() * h, len = 4 + R() * 10, a = -Math.PI / 2 + (R() - 0.5) * 1.1;
      const v = 95 + R() * 150 | 0;
      g.strokeStyle = `rgba(${v},${v},${v},0.85)`; g.lineWidth = 0.8 + R() * 1.2;
      for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
        if (x + ox < -20 || x + ox > w + 20 || y + oy < -20 || y + oy > h + 20) continue;
        g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * len, y + oy + Math.sin(a) * len); g.stroke();
      }
    }
  });
  if (sugo) packSugoAggregate(grassDet.image, rand(487));
  grassDet.anisotropy = 8; grassDet.colorSpace = THREE.NoColorSpace;
  const meanOf = (t) => { const c = t.image, d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let a = 0; for (let i = 0; i < d.length; i += 4) a += d[i]; return a / (d.length / 4) / 255; };
  grassDet.userData.mean = meanOf(grassDet);
  asphalt.userData.meanLin = Math.pow(meanOf(asphalt), 2.2);
  return { asphalt, noiseGray, curb, barrier, barrierRight, checker, asphaltN, asphaltR, blades, grassDet };
}

export function makeGrandstandStep(crowdMat, standMat) {
  const geometry = new THREE.BoxGeometry(56, 0.9, 1.6);
  const faces = geometry.groups;
  // Box faces are ordered +X/-X, +Y/-Y, +Z/-Z. Join just the
  // adjacent index ranges that already share a material on this mesh.
  geometry.groups = [0, 2, 4].map((i, pair) => ({
    start: faces[i].start,
    count: faces[i].count + faces[i + 1].count,
    materialIndex: pair === 1 ? 1 : 0,
  }));
  return new THREE.Mesh(geometry, [crowdMat, standMat]);
}

export function buildWorld(scene, track, quality, terrain, freeDrive = false) {
  const lightField = scene.userData.look && quality.level !== 'low'
    ? courseLight(track, scene.userData.look.sunDir, quality.level === 'high' ? 512 : 256) : null;
  if (lightField) bindCourseLight(lightField);
  const sugoGround = track.layout.id === 'sugo';
  const suzukaFull = track.layout.id === 'suzuka';
  const printedBoards = !sugoGround && track.layout.theme !== 'highway' && track.layout.theme !== 'touge' && !track.layout.city;
  const tex = makeTextures(track.layout.name && track.layout.id !== 'kirishima' ? track.layout.name : 'KIRISHIMA RING', sugoGround, printedBoards);
  const N = track.N, ds = track.ds;
  const hwy = track.layout.theme === 'highway', touge = track.layout.theme === 'touge';
  const hid = track.hiddenI;   // sprint: the hidden connector (never drawn)
  const cityBg = !!track.layout.city, night = !!track.layout.night || !!scene.userData.night;
  const H = (i, d) => track._heightAt(i, 0, d, i * ds, null);

  // ---------- generic ribbon builder ----------
  function ribbon(ranges, cols, dAt, opts) {
    const pos = [], uv = [], col = [], idx = [];
    for (const [a, b] of ranges) {
      const base = pos.length / 3;
      let vacc = 0;
      for (let ii = a; ii <= b; ii++) {
        const i = ((ii % N) + N) % N;
        for (let c = 0; c <= cols; c++) {
          const d = dAt(i, c / cols);
          const x = track.x[i] + track.lx[i] * d, z = track.z[i] + track.lz[i] * d;
          const y = (opts.yAt ? opts.yAt(i, d, c / cols) : H(i, d)) + (opts.lift || 0);
          pos.push(x, y, z);
          uv.push(opts.u ? opts.u(i, d, c / cols) : c / cols, opts.v ? opts.v(i, vacc) : vacc);
          if (opts.color) { const cc = opts.color(i, d, c / cols); col.push(cc[0], cc[1], cc[2]); }
        }
        vacc += ds;
      }
      const rows = b - a + 1;
      for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols; c++) {
        const p = base + r * (cols + 1) + c, q = p + cols + 1;
        if (opts.flip) idx.push(p, p + 1, q, p + 1, q + 1, q); else idx.push(p, q, p + 1, p + 1, q, q + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (opts.color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  // Ribbons of one material as a single mesh that draws only the lengths in view. See stitch.js.
  const shade = sewn(new THREE.MeshDepthMaterial());
  const lay = (ribbons, material, { cast = false, ...how } = {}) => {
    const { geometry, lists } = bands(ribbons), patches = lists.flat();
    if (patches.length) scene.add(new Quilt(geometry, patches, sewn(material), { depth: cast ? shade : null, ...how }));
  };
  // drawn ranges: the whole loop, or for a pass everything except the hidden connector
  const full = [];
  { let a = -1; for (let i = 0; i <= N; i++) { const on = i < N && !hid[i]; if (on && a < 0) a = i; if (!on && a >= 0) { full.push([a, i === N && !track.sprint ? N : i - 1]); a = -1; } } }
  // coarse nearest-sample lookup for scenery placement (brute force over 8 m samples)
  const cIdx = []; for (let i = 0; i < N; i += 8) if (!hid[i]) cIdx.push(i);
  // does the layout cross itself (overpass)?
  let crossing = false;
  for (let a = 0; a < cIdx.length && !crossing; a++) for (let b = a + 20; b < cIdx.length; b++) {
    const i = cIdx[a], j = cIdx[b]; if (Math.min(j - i, N - j + i) < 150) continue;
    if (Math.hypot(track.x[i] - track.x[j], track.z[i] - track.z[j]) < 25 && Math.abs(track.y[i] - track.y[j]) > 3) { crossing = true; break; }
  }
  const nearest = (x, z) => {
    let best = 0, bd = 1e30;
    for (const i of cIdx) { const dx = x - track.x[i], dz = z - track.z[i]; const d = dx * dx + dz * dz; if (d < bd) { bd = d; best = i; } }
    // local refine
    for (let k = -6; k <= 6; k++) { const i = (best + k + N) % N; if (hid[i]) continue; const dx = x - track.x[i], dz = z - track.z[i]; const d = dx * dx + dz * dz; if (d < bd) { bd = d; best = i; } }
    let i = best;
    if (crossing) {
      const r2 = bd + 400;
      for (const j of cIdx) {
        const dj = Math.abs(j - best); if (Math.min(dj, N - dj) < 150) continue;
        const dx = x - track.x[j], dz = z - track.z[j]; if (dx * dx + dz * dz < r2 && track.y[j] < track.y[i] - 2) i = j;
      }
    }
    return { i, d: (x - track.x[i]) * track.lx[i] + (z - track.z[i]) * track.lz[i], s: i * ds };
  };

  // ---------- road ----------
  const rl = track.racingLine();
  // public roads keep the worn, cracked asphalt; circuits get fine, dark track asphalt
  const roadLike = track.layout.theme === 'touge' || track.layout.theme === 'highway' || track.layout.city;
  const PA = photoTex.ready ? (roadLike ? photoTex.asphalt : photoTex.track) : null;
  const PAmean = PA ? (roadLike ? photoTex.asphaltMeanR : photoTex.trackMeanR) : 0, PAgain = PA && !roadLike ? photoTex.trackGain : 1;
  const PAtile = roadLike ? 0.62 : 4 / 2.1;
  const lanePitch=hwy ? 2*track.hw[0]/highwayLanes(track.hw[0]) : 0;
  if (PA) for (const t of [PA.map, PA.normal, PA.rough]) t.repeat.set(PAtile, PAtile);
  const litRoad=night && hwy && !track.layout.tunnels?.length;
  const roadMat = new THREE.MeshStandardMaterial({
    map: PA ? PA.map : tex.asphalt, roughness: 1, roughnessMap: PA ? PA.rough : tex.asphaltR, normalMap: PA ? PA.normal : tex.asphaltN, normalScale: PA ? new THREE.Vector2(0.55, 0.55) : new THREE.Vector2(0.12, 0.12),
    metalness: 0, color: PA && !roadLike ? new THREE.Color(PAgain * .98, PAgain, PAgain * 1.01) : new THREE.Color(1, 1, 1), vertexColors: true,
  });
  roadMat.userData.courseFinish = 'asphalt';
  tex.asphaltN.repeat.set(1, 1);
  roadMat.onBeforeCompile = (sh) => {
    withWorldPos(sh);
    if(litRoad) {
      sh.vertexShader='attribute float lampFill; varying float vLampFill;\n'+sh.vertexShader.replace(
        '#include <begin_vertex>','#include <begin_vertex>\n vLampFill=lampFill;');
      sh.fragmentShader='varying float vLampFill;\n'+sh.fragmentShader.replace(
        '#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          totalEmissiveRadiance+=vLampFill*vec3(.72,.48,.27)*diffuseColor.rgb;`);
    }
    if(hwy && PA) {
      // Offset all three scans together, preserving unwarped road coordinates
      // for paint, repair edges and wheel tracks. Continuous across lane lines.
      sh.vertexShader='varying vec2 pavementMetres;\n'+sh.vertexShader.replace('#include <uv_vertex>',`
        #include <uv_vertex>
        pavementMetres=uv*4.;
        float acrossRoad=pavementMetres.x/${lanePitch.toFixed(6)};
        float phase=.23*sin(2.4*acrossRoad)+.13*sin(4.2*acrossRoad);
        vec2 shift=vec2(.17*sin(.031*pavementMetres.y+acrossRoad),phase);
        vMapUv+=shift;
        vNormalMapUv+=shift;
        vRoughnessMapUv+=shift;`);
      sh.fragmentShader='varying vec2 pavementMetres;\n'+sh.fragmentShader;
    }
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float stone = 0., facet = 0., resolved = 0.;
      ${PA && !roadLike ? `{
        // Keep the main scan registered with its normal and roughness maps.
        // A second size of crushed stone breaks up the repeated fine grain.
        float fine = dot(diffuseColor.rgb,vec3(.30,.59,.11)) / max(.025,.096*vColor.g);
        vec2 coarseUV = vMapUv*.38 + vec2(.31,.67);
        float coarse = texture2D(map,coarseUV).g/.064;
        float footprint = max(length(dFdx(vMapUv)),length(dFdy(vMapUv)))*2.1;
        resolved = 1.-smoothstep(.013,.095,footprint);
        float blend = .42 + .35*rrNoise(vWPos.xz*.52);
        stone = clamp(mix(fine-1.,coarse-1.,blend),-.65,.92)*resolved;
        diffuseColor.rgb *= 1.+.48*stone;
      }` : PA ? `{ // Break up the longer repeating cracks on public roads.
        float sw = smoothstep(0.38, 0.62, rrFbm(vWPos.xz / 15.0));
        vec3 alt = texture2D(map, vMapUv * vec2(1.0, 0.43) + vec2(0.5, 0.23)).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, alt * diffuse * vColor.rgb, sw); }` : ''}
      float repair = 0., weathering = 0., binder = 0.;
      float trafficPolish = 0.;
      {
        vec2 wp = vWPos.xz;
        float m1 = rrFbm(wp / 26.0), m2 = rrFbm(wp / 5.5 + 3.0);
        float d2 = texture2D(map, wp / 17.0 + 0.5).r / ${(PA ? PAmean : tex.asphalt.userData.meanLin).toFixed(4)};
        diffuseColor.rgb *= (0.82 + 0.34 * m1) * (0.89 + 0.22 * m2) * mix(1.0, d2, 0.35);
        // Track-space metres keep cut edges aligned around bends. Stagger
        // neighbouring strips and reuse filtered aggregate for chipped seams.
        vec2 road = ${hwy && PA ? 'pavementMetres' : 'vMapUv * '+(PA ? 4 / PAtile : 4).toFixed(6)};
        // Longitudinal roller passes, exposed aggregate and faded binder.
        vec2 strip = vec2(road.x + .19*(m2-.5),road.y);
        float roller = rrNoise(strip * vec2(1.23,.073)) - .5;
        float grit = clamp(d2 - 1.,-.55,.75);
        float chalk = smoothstep(.34,.69,.54*m2+.46*m1+.21*roller);
        diffuseColor.rgb *= (1. + .19*roller + .17*grit) *
          mix(vec3(.925,.94,.96),vec3(1.12,1.09,1.045),chalk);
        ${hwy ? `
        // Fixed wear in lane coordinates; no traffic queries during rendering.
        const float lanePitch=${lanePitch.toFixed(6)};
        road.x+=${track.hw[0].toFixed(6)};
        float laneId=floor(road.x/lanePitch);
        float laneOffset=road.x-(laneId+.5)*lanePitch;
        float drift=.16*(m1-.5)+.08*roller;
        float wheelGap=abs(abs(laneOffset+drift)-.79);
        float blur=min(.44,fwidth(road.x));
        float tracks=1.-smoothstep(.055,.55+.23*m2+blur,wheelGap);
        float shoulder=smoothstep(1.04,1.66,abs(laneOffset));
        trafficPolish=tracks*(.57+.33*m1+.1*roller)*(1.-.8*blur);
        float passTone=rrNoise(vec2(laneId*7.,road.y*.014));
        diffuseColor.rgb*=.82+.13*passTone+.08*shoulder-.21*trafficPolish;
        diffuseColor.rgb*=1.-.16*(1.-smoothstep(.005,.031+blur,lanePitch*.5-abs(laneOffset)));
        road.y+=11.*laneId;
        vec2 tile=vec2(lanePitch,23.);` : `
        road.y += 11. * floor(road.x / 3.6);
        vec2 tile = vec2(3.6, 23.);`}
        vec2 id = floor(road / tile);
        float seed = rrHash(id);
        float shape = rrHash(id + 7.);
        vec2 center = vec2(.5 + .16 * (shape - .5), .32 + .36 * seed);
        vec2 delta = abs((fract(road / tile) - center) * tile);
        vec2 edge = delta - vec2(.48 + .91 * seed, .82 + 3.9 * shape);
        float seam = max(edge.x, edge.y) + .095 * (m2 - .5) + .022 * clamp(d2 - 1., -1., 1.);
        float aa = .014 + min(.28, fwidth(seam));
        float activePatch = step(.73, seed) * (1. - smoothstep(42., 98., length(vViewPosition)));
        repair = activePatch * (1. - smoothstep(-aa, aa, seam));
        binder = (.11*roller + .09*grit + .085*(chalk-.5))*(1.-repair);
        float tar = activePatch * (1. - smoothstep(.012, .03 + aa, abs(seam))) * .025 / (.025 + aa);
        weathering = smoothstep(.31,.7,.64*m1 + .36*m2) * (1. - repair);
        diffuseColor.rgb *= mix(vec3(.97), vec3(1.13,1.09,1.025), weathering);
        diffuseColor.rgb *= 1. - (.12 + .14 * shape) * repair - .38 * tar;
      }`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        // The existing asphalt vertex tint encodes rubber deposits and dusty
        // shoulders. Keep the albedo, grain normal and shadows; polish only
        // the tyre path so diffuse pavement still reads as dry.
        float roadRun = 1.0 - exp(-6.0 * max(0.0, 1.0 - vColor.r));
        ${hwy ? 'roadRun=max(roadRun,trafficPolish*(1.-.52*repair));' : ''}
        // The existing grain and roughness textures supply the aggregate.
        // Keep a dry floor on roughness, even on the polished racing line.
        float aggregate = smoothstep(.055,.24,dot(diffuseColor.rgb,vec3(.299,.587,.114)));
        float polish = mix(.98,.72,roadRun) + .08 * weathering;
        roughnessFactor = clamp((roughnessFactor + ${PA && !roadLike ? '.14' : '0.'}) * polish + binder - .115 * aggregate + .04 * weathering - .065 * repair, .45, .94);
        ${PA && !roadLike ? `
        // Exposed stone faces polish first. Dark binder between them stays matte.
        facet = smoothstep(.035,.52,stone)*(1.-.65*repair);
        roughnessFactor = clamp(roughnessFactor - facet*(.135+.065*roadRun)
          + .12*max(-stone,0.),.34,.94);` : ''}
      `).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        // Derive a fine height gradient from the same aggregate as the albedo.
        // Fade before individual stones become subpixel at travelling speed.
        float grainHeight = dot(diffuseColor.rgb, vec3(.30, .59, .11));
        vec2 slope = vec2(dFdx(grainHeight), dFdy(grainHeight));
        float nearby = 1. - smoothstep(4., 22., length(vViewPosition));
        ${PA && !roadLike ? `
        // Surface gradient in view space. A millimetre-scale relief stays
        // attached to the pavement when the camera rolls or changes height.
        vec3 dxRoad = -dFdx(vViewPosition), dyRoad = -dFdy(vViewPosition);
        vec3 sxRoad = cross(dyRoad,nonPerturbedNormal);
        vec3 syRoad = cross(nonPerturbedNormal,dxRoad);
        float areaRoad = dot(dxRoad,sxRoad);
        vec3 tilt = (sxRoad*dFdx(stone)+syRoad*dFdy(stone))*sign(areaRoad);
        tilt *= .00135/max(abs(areaRoad),.000002);
        normal = normalize(normal - tilt/(1.+4.*length(tilt)));
        ` : 'normal = normalize(normal + vec3(-slope.x, -slope.y, 0.) * nearby * 1.72);'}
        diffuseColor.rgb *= 1. + nearby * clamp((grainHeight - .14) * .82, -.094, .12);
      `).replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          // Reuse the existing prefiltered sky sample at every quality level.
          // Lift its broad grazing lobe, not diffuse fill or scene exposure.
          float roadNoV = saturate(dot(geometryNormal, geometryViewDir));
          float roadGrazing = 1.0 - roadNoV;
          radiance += iblRadiance * (roadGrazing * roadGrazing * mix(1.22, 2.10, roadRun));
        #endif
      `).replace('#include <aomap_fragment>', `#include <aomap_fragment>
        #if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
          // Broad sky sheen from smooth aggregate at grazing incidence.
          // Use the filtered radiance above. Fade over dusty margins and
          // limit the bright-sky contribution so the dry texture survives.
          float shallow = 1. - saturate(dot(nonPerturbedNormal, geometryViewDir));
          float wear = mix(.024, .057, roadRun) * (1. - smoothstep(.70, .94, material.roughness));
          float skyWeight = shallow * shallow * wear * (1. - smoothstep(1., 1.08, vColor.r));
          reflectedLight.indirectSpecular += min(radiance, vec3(1.2)) * skyWeight;
          ${PA && !roadLike ? `
          // Modulate already shadowed light, without adding a reflection pass.
          float mineral = facet*(.55+.45*shallow);
          reflectedLight.directSpecular *= 1.+.58*mineral;
          reflectedLight.indirectSpecular *= 1.+.29*mineral-.09*resolved;` : ''}
        #endif
      `);
  };
  roadMat.customProgramCacheKey = () => (PA ? 'asphalt-photo' + (roadLike ? '' : '-track') : 'asphalt-dry-grazing')
    + (hwy ? '-lanes-'+lanePitch+'-'+track.hw[0] : '') + (litRoad?'-lit':'');
  const road = ribbon(full, hwy ? 16 : 26, (i, f) => -track.hw[i] + 2 * track.hw[i] * f, {
    u: (i, d) => d / 4, v: (i, v) => v / 4,
    color: (i, d) => {
      // rubbered racing line: darker & smoother where cars run; extra deposit in braking zones
      const off = d - rl[i];
      const k = Math.abs(track.k[i]);
      // Overlapping tyre paths, with a broader deposit in the braking zone.
      const lane = Math.abs(off) - .82;
      const braking = Math.min(1, Math.abs(track.k[(i + Math.round(24 / ds)) % N]) * 50);
      const r = Math.exp(-lane * lane / (.52 + .24 * braking)) * (.26 + .09 * braking)
        + Math.exp(-off * off / 4.2) * (.11 + Math.min(.14, k * 7));
      const edge = Math.max(0, Math.abs(d) - track.hw[i] + 1.2) * 0.08; // dusty edges
      const c = 1 - r * (hwy ? .12 : .55) + edge;
      return [c, c, c * 1.01];
    },
  });
  if(litRoad) road.setAttribute('lampFill',lampCoverage(track,16));
  lay([{ geometry: road, cols: hwy ? 16 : 26, steps: [[2, 1, .5], [2, 4, 1]] }], roadMat, { order: 4 });
  // rubbered racing groove (subtle darker band), edge lines
  const lineMat = photoTex.ready ? (hwy ? highwayPaint() : roadLike ? photoPaintMaterial(0xd8d8d0) : photoPaintMaterial(0xe2e2dc, photoTex.track, photoTex.trackMeanR, photoTex.trackGain, 2.1)) : new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  lay([1, -1].map((side) => ({ geometry: ribbon(full, 1, (i, f) => side * (track.hw[i] - 0.17 + 0.15 * f), { lift: 0.003, flip: side < 0 }), cols: 1, steps: [[1, 4, .5]] })), lineMat);
  // start line (checker) & sector stripes
  if (!freeDrive) {
    const si = Math.round(track.layout.startS / ds);
    const g = ribbon([[si, si + 2]], 8, (i, f) => -track.hw[i] + 2 * track.hw[i] * f, { lift: 0.004, u: (i, d, f) => f * 3, v: (i, v) => v / 2 });
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex.checker, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3 }));
    m.receiveShadow = true; scene.add(m);
  }

  // ---------- pre-baked rubber: braking-zone skid streaks & corner-exit wheelspin marks along the racing line ----------
  if (!touge) {
    const { v } = idealLap(track, buildSpec('F', 'RWD'));
    const R = rand(404);
    const P = [], A = [], I = [];
    const strand = (off, width, alphaFn) => {
      let open = false, base = 0;
      for (let i = 0; i < N; i++) {
        const a = alphaFn(i);
        if (a < 0.02) { open = false; continue; }
        const d = rl[i] + off;
        if (Math.abs(d) > track.hw[i] - 0.2) { open = false; continue; }
        const y = H(i, d) + 0.006;
        for (const o of [-width / 2, width / 2]) { P.push(track.x[i] + track.lx[i] * (d + o), y, track.z[i] + track.lz[i] * (d + o)); A.push(a); }
        const cur = P.length / 3 - 2;
        if (open) I.push(base, cur, base + 1, base + 1, cur, cur + 1);
        base = cur; open = true;
      }
    };
    const decel = (i) => { const n = (i + 4) % N; return (v[i] * v[i] - v[n] * v[n]) / (8 * ds); };
    const accel = (i) => -decel(i);
    for (const wheel of [-0.78, 0.78]) {
      for (let k = 0; k < 4; k++) {
        const jitter = (R() - 0.5) * 0.5, phase = R() * 100, w = 0.12 + R() * 0.1;
        // braking: heavy deposit, strongest just before the turn-in
        strand(wheel + jitter, w, (i) => { const dcl = decel(i); if (dcl < 4) return 0; const n = Math.sin(i * 0.07 + phase) * 0.5 + 0.5; return Math.min(0.32, (dcl - 4) * 0.035) * (0.35 + 0.65 * n); });
        // traction zones out of slow corners (rear tracks only matter visually)
        strand(wheel * 0.95 + jitter, w * 0.8, (i) => { const a = accel(i); if (a < 2.5 || v[i] > 28) return 0; const n = Math.sin(i * 0.11 + phase) * 0.5 + 0.5; return Math.min(0.2, (a - 2.5) * 0.05) * n; });
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('alpha', new THREE.Float32BufferAttribute(A, 1)); g.setIndex(I);
    lay([{ geometry: g, cols: 1 }], new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      vertexShader: 'attribute float alpha; varying float va; void main(){ va = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying float va; void main(){ gl_FragColor = vec4(0.035,0.035,0.04, va); }',
    }), { receive: false, sort: false });
  }

  // ---------- curbs ----------
  const curbMat = new THREE.MeshStandardMaterial({ map: tex.curb, roughness: photoTex.ready ? 0.55 : 0.83 });
  if (photoTex.ready) {
    // painted concrete kerb: aggregate shows through, tyre rubber and brake dust build up toward the track side
    curbMat.userData.courseFinish = 'paint';
    curbMat.normalMap = photoTex.track.normal; curbMat.normalScale = new THREE.Vector2(0.8, 0.8);
    curbMat.onBeforeCompile = (sh) => {
      withWorldPos(sh);
      sh.uniforms.pgTrack = { value: photoTex.track.map };
      sh.fragmentShader = 'uniform sampler2D pgTrack;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        float curbWear;
        { vec2 wp = vWPos.xz; float g = dot(texture2D(pgTrack, wp / 1.4).rgb, vec3(0.33)) / ${photoTex.trackMeanR.toFixed(4)};
          float rub = rrFbm(wp * 0.9) * smoothstep(0.35, 0.8, rrFbm(wp / 5.0 + 2.0));
          curbWear = clamp(abs(g - 1.) * .43 + rub, 0., 1.);
          diffuseColor.rgb *= (0.8 + 0.22 * clamp(g, 0.3, 1.8)) * (1.0 - 0.55 * rub) * vec3(0.93, 0.92, 0.9); }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.39, .78, curbWear);');
    };
    curbMat.customProgramCacheKey = () => 'photo-curb';
  }
  lay([[track.curbL, 1], [track.curbR, -1]].map(([arr, side]) => {
    const ranges = [];
    let st = -1;
    for (let i = 0; i <= N; i++) {
      const on = i < N && arr[i] > 0.05;
      if (on && st < 0) st = i;
      if (!on && st >= 0) { ranges.push([Math.max(0, st - 1), i]); st = -1; }
    }
    const g = ribbon(ranges, 6, (i, f) => side * (track.hw[i] + (arr[i] > 0.05 ? arr[i] : 0.0) * f), {
      u: (i, d, f) => f, v: (i, v) => v / 3, lift: 0.002, flip: side < 0,
    });
    return { geometry: g, cols: 6 };
  }), curbMat);

  // ---------- runoff (grass / gravel / paved) ----------
  const runColor = (t) => t === SURF.GRAVEL ? [0.74, 0.67, 0.53] : t === SURF.PAVED ? [0.33, 0.34, 0.36] : [0.29, 0.44, 0.17];
  const allPaved = () => { for (const r of [track.runL, track.runR]) for (let i = 0; i < N; i++) if (r[i] !== SURF.PAVED) return false; return true; };
  let runMat;
  if (photoTex.ready && allPaved()) {
    // paved shoulder: the same photographed asphalt, dustier and without the rubbered line
    runMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.79, normalMap: photoTex.asphalt.normal, normalScale: new THREE.Vector2(0.5, 0.5) });
    runMat.onBeforeCompile = (sh) => {
      withWorldPos(sh);
      sh.uniforms.pgAsph = { value: photoTex.asphalt.map };
      sh.fragmentShader = 'uniform sampler2D pgAsph;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
        { vec2 wp = vWPos.xz; vec3 a = texture2D(pgAsph, wp / 6.45).rgb, b = texture2D(pgAsph, wp / 15.0 + 0.4).rgb;
          float dust = rrFbm(wp / 4.0);
          diffuseColor.rgb = mix(a, b, 0.35) * mix(vec3(1.0), vec3(1.18, 1.12, 1.0), dust * 0.6) / 0.33; }`);
    };
    runMat.customProgramCacheKey = () => 'photo-shoulder';
  } else if (photoTex.ready && !sugoGround) {
    // circuit run-off: mown turf (stripes follow the track), gravel traps and paved run-off from photographs,
    // chosen per vertex by the surface colour the course data already writes
    const T = photoTex;
    runMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, normalMap: T.grass.normal, normalScale: new THREE.Vector2(0.6, 0.6) });
    runMat.onBeforeCompile = (sh) => {
      withWorldPos(sh);
      Object.assign(sh.uniforms, { pgGrass: { value: T.grass.map }, pgGravel: { value: T.gravel.map }, pgTrack: { value: T.track.map }, pgGravelN: { value: T.gravel.normal }, pgGravelR: { value: T.gravel.rough }, pgGrassR: { value: T.grass.rough } });
      sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vStripeU = uv.x;').replace('void main() {', 'varying float vStripeU;\nvoid main() {');
      sh.fragmentShader = 'uniform sampler2D pgGrass, pgGravel, pgTrack, pgGravelN, pgGravelR, pgGrassR;\nvarying float vStripeU;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', `
        float wGravel = 0.0, wPaved = 0.0, groundRoughness, bladeLean;
        {
          vec2 wp = vWPos.xz; mat2 Rm = mat2(0.8, -0.6, 0.6, 0.8);
          float n0 = rrFbm(wp / 60.0), n2 = rrFbm(wp / 7.0 + 3.0);
          // course surface from the vertex colour: grass green, gravel warm and light, paved grey
          wGravel = smoothstep(0.5, 0.62, vColor.r); wPaved = (1.0 - wGravel) * (1.0 - step(vColor.r * 1.2, vColor.g));
          vec3 g = mix(texture2D(pgGrass, wp / 2.6).rgb, texture2D(pgGrass, Rm * wp / 8.0 + 0.3).rgb, 0.45);
          g = mix(vec3(dot(g, vec3(0.3, 0.59, 0.11))), g, 0.55) * vec3(0.36, 0.66, 0.3) * (0.86 + 0.28 * n0);
          // mowing stripes 6.4 m wide, across the distance from the track edge
          float dd = abs(vStripeU) * 4.0, w = fwidth(dd);
          float st = smoothstep(0.5 - w / 6.4, 0.5 + w / 6.4, abs(fract(dd / 6.4) - 0.5) * 2.0);
          // Vary the cut and dry tips using the same two noise bands.
          float dry = smoothstep(.29,.69,.65*n2 + .35*n0);
          g *= mix(vec3(.73,.85,.81),vec3(1.32,1.12,.84),dry);
          g *= mix(.94, 1.06, st) * (.88 + .24 * smoothstep(.04,.23,g.g));
          vec3 gr = mix(texture2D(pgGravel, wp / 2.2).rgb, texture2D(pgGravel, Rm * wp / 7.0).rgb, 0.4) * vec3(0.72, 0.7, 0.64) * (0.9 + 0.2 * n2);
          vec3 pv = texture2D(pgTrack, wp / 2.5).rgb * vec3(1.82, 1.85, 1.88) * (0.92 + 0.16 * n2);
          // Freshly cut turf reflects along the mowing direction. Bright
          // gravel facets catch the sky while recessed grains stay matte.
          float stone = smoothstep(.08, .39, dot(gr, vec3(.30,.59,.11)));
          bladeLean = (st-.5) * (1.-wGravel) * (1.-wPaved) * (.21-.09*dry);
          float turfR = texture2D(pgGrassR, wp / 2.6).g;
          float gravelR = texture2D(pgGravelR, wp / 2.2).g;
          groundRoughness = mix(mix(.45 + .5*turfR + .085*dry - .09*st,
            .57 + .55*gravelR - .21*stone, wGravel), .73, wPaved);
          groundRoughness = clamp(groundRoughness,.46,.98);
          diffuseColor.rgb = mix(mix(g, gr, wGravel), pv, wPaved);
          // the contact shadow the course data writes into the colour at the barrier base
          diffuseColor.rgb *= clamp(dot(vColor.rgb, vec3(1.0)) / dot(${'vec3(0.29, 0.44, 0.17)'}, vec3(1.0)), 0.6, 1.0) * mix(1.0, 1.0, wPaved);
        }`)
        .replace('#include <color_fragment>', '')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = groundRoughness;')
        .replace('#include <normal_fragment_maps>', `
          { vec2 wpn = vWPos.xz; vec3 nG = texture2D(normalMap, wpn / 2.6).xyz, nR = texture2D(pgGravelN, wpn / 2.2).xyz;
            vec3 mapN = mix(mix(nG, nR, wGravel), vec3(0.5, 0.5, 1.0), wPaved) * 2.0 - 1.0;
            // Lean cut grass across the racing direction on each mowing pass.
            vec2 stripeGrad = vec2(dFdx(vStripeU), dFdy(vStripeU));
            vec2 dx = dFdx(wpn), dy = dFdy(wpn);
            vec2 across = vec2(dy.y,-dy.x)*stripeGrad.x + vec2(-dx.y,dx.x)*stripeGrad.y;
            across *= sign(dx.x*dy.y-dx.y*dy.x);
            mapN.xy += bladeLean * across / max(.000001,length(across));
            mapN.xy *= normalScale * (1.0 - smoothstep(25.0, 100.0, length(vWPos - cameraPosition)));
            normal = normalize(tbnW * mapN); }`)
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          vec3 nW = normalize(vWNrm), tA = normalize(vec3(1.0, 0.0, 0.0) - nW * nW.x), tB = normalize(cross(tA, nW));
          mat3 tbnW = mat3((viewMatrix * vec4(tA, 0.0)).xyz, (viewMatrix * vec4(tB, 0.0)).xyz, normal);`);
    };
    runMat.customProgramCacheKey = () => 'photo-runoff';
  } else runMat = groundMaterial(tex.grassDet, true, sugoGround);
  lay([1, -1].map((side) => {
    const curb = side > 0 ? track.curbL : track.curbR, wall = side > 0 ? track.wallL : track.wallR, run = side > 0 ? track.runL : track.runR;
    const g = ribbon(full, 8, (i, f) => side * (track.hw[i] + curb[i] + (wall[i] + 1.5 - track.hw[i] - curb[i]) * f), {
      u: (i, d) => (sugoGround ? Math.max(0, Math.abs(d) - track.hw[i] - curb[i]) : d) / 4, v: (i, v) => v / 4, flip: side < 0,
      color: (i, d, f) => {
        const c = runColor(run[i]);
        let k = 0.93 + 0.1 * Math.sin(i * 0.013 + f * 3);
        k *= 1 - 0.32 * Math.pow(f, 10); // contact shadow at the barrier base

        return [c[0] * k, c[1] * k, c[2] * k];
      },
    });
    return { geometry: g, cols: 8 };
  }), runMat, { order: 5 });

  // photo look: stacks of five used car tyres (two rows) bolted behind a conveyor belt, red and white belt panels
  function buildTyreWalls() {
    const TR = 0.31, TH = 0.24, NT = 5, ROW = 0.62, Y0 = -0.36;
    const seg = quality.level === 'low' ? 8 : 10;
    // lathe profile of the stack: bead joints between tyres, bulging sidewalls, the bead ring and the dark hole on top
    const pts = [new THREE.Vector2(0.17, Y0 + 0.02)];
    for (let k = 0; k < NT; k++) {
      const y = Y0 + k * TH;
      pts.push(new THREE.Vector2(0.272, y + 0.004), new THREE.Vector2(0.307, y + 0.06), new THREE.Vector2(TR, y + 0.18));
    }
    const top = Y0 + NT * TH;
    pts.push(new THREE.Vector2(0.272, top - 0.004), new THREE.Vector2(0.24, top), new THREE.Vector2(0.19, top - 0.012), new THREE.Vector2(0.168, top - 0.05), new THREE.Vector2(0.162, top - 0.22));
    // From afar the joints between the tyres are the shader's alone.
    const plain = [[0.307, Y0], [0.307, top - 0.06], [0.3, top - 0.01], [0.24, top], [0.168, top - 0.04], [0.162, top - 0.22]].map(([r, y]) => new THREE.Vector2(r, y));
    const slim = thin(new THREE.LatheGeometry(pts, seg), [{ geometry: new THREE.LatheGeometry(plain, seg), err: .04 }]);
    const stackMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, metalness: 0 });
    stackMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec3 vLoc; varying vec3 vTW; varying vec2 vTU;\nvoid main() {\n vLoc = position; vTU = uv;')
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
          vec4 tw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            tw = instanceMatrix * tw;
          #endif
          vTW = (modelMatrix * tw).xyz;`);
      sh.fragmentShader = 'varying vec3 vLoc; varying vec3 vTW; varying vec2 vTU;\n' + GLSL_NOISE + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        float tireWear;
        {
          float y = vLoc.y - (${Y0.toFixed(3)}), t = fract(y / ${TH.toFixed(3)});
          float r = length(vLoc.xz);
          // tread blocks on the outer band of each tyre, darker bead joints, a lighter worn shoulder
          float band = smoothstep(0.2, 0.32, t) * (1.0 - smoothstep(0.68, 0.8, t));
          float tread = step(0.5, fract(vTU.x * 46.0 + step(0.5, t) * 0.5)) * band * step(0.29, r);
          float joint = 1.0 - smoothstep(0.0, 0.1, min(t, 1.0 - t));
          vec3 rub = vec3(0.034, 0.034, 0.036) * (1.0 - 0.35 * tread) * (1.0 - 0.45 * joint);
          rub *= 1.0 + 0.5 * smoothstep(0.38, 0.5, t) * (1.0 - smoothstep(0.5, 0.62, t));
          // sun-greyed rubber, dust settling on the top face and dirt splashed up from the gravel
          float n = rrFbm(vTW.xz * 3.1 + vTW.y * 2.0);
          float topFace = smoothstep(${(top - 0.03).toFixed(3)}, ${(top - 0.005).toFixed(3)}, vLoc.y) * step(0.17, r);
          rub = mix(rub, vec3(0.16, 0.15, 0.13), clamp(0.18 * n + 0.55 * topFace * n, 0.0, 0.8));
          float splash = (1.0 - smoothstep(0.0, 0.45, y)) * (0.4 + 0.6 * rrNoise(vTW.xz * 9.0 + y * 5.0));
          rub = mix(rub, vec3(0.2, 0.17, 0.13), 0.55 * splash);
          float hole = 1.0 - step(0.175, r);
          tireWear = clamp(.64 * band - .25 * tread - joint - hole - splash, 0., 1.);
          diffuseColor.rgb = rub * (1.0 - 0.8 * hole);   // the instance colour (rubber age) multiplies in after this
        }`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = .86 - .38 * tireWear;');
    };
    stackMat.customProgramCacheKey = () => 'photo-tyres';
    // conveyor belt: painted panels 2.48 m long, bolt heads per stack, a bulge where each stack presses behind it
    const beltMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0, side: THREE.DoubleSide });
    beltMat.onBeforeCompile = (sh) => {
      withWorldPos(sh);
      sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec2 vBU;\nvoid main() {\n vBU = uv;');
      sh.fragmentShader = 'varying vec2 vBU;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        {
          float a = vBU.y, h = vBU.x;           // a: metres along, h: 0 at the foot .. 1 at the top edge
          float blk = mod(floor(a / 2.48), 2.0);
          vec3 paint = blk < 0.5 ? vec3(0.56, 0.055, 0.045) : vec3(0.74, 0.74, 0.71);
          float n = rrFbm(vWPos.xz * 1.7 + vec2(0.0, vWPos.y * 3.0)), fine = rrNoise(vWPos.xz * 23.0 + vWPos.y * 31.0);
          // paint scuffed off to the black rubber where cars and recovery straps rubbed it
          float big = rrFbm(vec2(a * 0.45, h * 1.2) + vWPos.xz * 0.05);
          float scuff = smoothstep(0.66, 0.8, big + 0.06 * fine) * smoothstep(0.08, 0.3, h) * (1.0 - smoothstep(0.75, 0.95, h));
          vec3 c = mix(paint * (0.9 + 0.12 * n), paint * 0.35 + 0.02, 0.7 * scuff);
          float seam = 1.0 - smoothstep(0.0, 0.025, abs(fract(a / 2.48 + 0.5) - 0.5) * 2.48);
          c *= 1.0 - 0.6 * seam;
          // tyre marks: black streaks along the belt at bumper height
          float mark = smoothstep(0.72, 0.92, rrNoise(vec2(a * 0.11, h * 2.6 + 3.0))) * smoothstep(0.18, 0.3, h) * (1.0 - smoothstep(0.5, 0.62, h));
          c = mix(c, vec3(0.05), 0.5 * mark);
          // bolt heads with washers, one column per stack
          vec2 bq = vec2((fract(a / ${ROW.toFixed(2)}) - 0.5) * ${ROW.toFixed(2)}, (fract(h * 2.0) - 0.5) * 0.59);
          float bolt = 1.0 - smoothstep(0.022, 0.03, length(bq));
          c = mix(c, vec3(0.32, 0.3, 0.28), bolt);
          // gravel dust at the foot, rain streaks under the top edge
          c = mix(c, vec3(0.3, 0.27, 0.22), (1.0 - smoothstep(0.0, 0.28, h)) * (0.45 + 0.4 * n));
          c *= 1.0 - 0.18 * smoothstep(0.7, 1.0, h) * rrNoise(vec2(a * 6.0, 0.0));
          diffuseColor.rgb = c;
        }`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // the belt bows out over each round stack: tilt the normal along the belt
          vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(vBU), s1 = dFdy(vBU);
          vec3 T = q0 * s1.x - q1 * s0.x;   // direction of increasing "along"
          T = normalize(cross(normal, cross(T, normal)) + 1e-6);
          float ph = fract(vBU.y / ${ROW.toFixed(2)}) * 6.2832;
          normal = normalize(normal + T * 0.3 * sin(ph) * (0.6 + 0.4 * sin(vBU.x * 3.1416)));
        }`);
    };
    beltMat.userData.courseFinish = 'board';
    beltMat.customProgramCacheKey = () => 'photo-belt';
    const pos = [], beltRanges = [];
    for (const side of [1, -1]) {
      const wall = side > 0 ? track.wallL : track.wallR, o = tyreOff[side];
      const rangesS = [];
      let a = -1;
      for (let i = 0; i <= N; i++) {
        const on = i < N && o[i] >= ROW + 0.06;
        if (on && a < 0) a = i;
        if (!on && a >= 0) { rangesS.push([a, i - 1]); a = -1; }
      }
      // join a piece that runs over the loop seam
      if (rangesS.length > 1 && rangesS[0][0] === 0 && rangesS[rangesS.length - 1][1] === N - 1) { const l = rangesS.pop(); rangesS[0] = [l[0], N + rangesS[0][1]]; }
      for (const [ra, rb] of rangesS) {
        beltRanges.push({ side, r: [ra, rb] });
        let acc = ROW;
        for (let ii = ra; ii <= rb; ii++) {
          const i = ii % N; acc += ds; if (acc < ROW) continue; acc -= ROW;
          for (let row = 0; row < 2; row++) {
            if (o[i] < 0.04 + ROW * (row + 1)) continue;
            if (row === 1 && quality.level === 'low') continue;
            const d = side * (wall[i] + 0.04 + TR + row * ROW);
            pos.push([track.x[i] + track.lx[i] * d, H(i, side * wall[i]), track.z[i] + track.lz[i] * d, Math.floor(i * ds / 50) * 2 + (side > 0 ? 0 : 1)]);
          }
        }
      }
    }
    // chunked along the track (50 m a side) so the frustum culls the stacks out of view
    const chunks = new Map();
    for (const p of pos) { if (!chunks.has(p[3])) chunks.set(p[3], []); chunks.get(p[3]).push(p); }
    const m4 = new THREE.Matrix4(), col = new THREE.Color(), RR = rand(4417);
    for (const list of chunks.values()) {
      const im = slim(new THREE.InstancedMesh(null, stackMat, list.length));
      list.forEach((p, k) => {
        m4.makeRotationY(RR() * 6.283); m4.setPosition(p[0], p[1], p[2]); im.setMatrixAt(k, m4);
        const g = 0.85 + RR() * 0.35; im.setColorAt(k, col.setRGB(g, g, g * (0.97 + RR() * 0.06)));
      });
      im.castShadow = quality.level === 'high'; im.receiveShadow = true; im.computeBoundingSphere();
      scene.add(im);
    }
    if (beltRanges.length) lay(beltRanges.map(({ side, r }) => {
      const wall = side > 0 ? track.wallL : track.wallR;
      const g = ribbon([r], 1, (i) => side * (wall[i] + 0.012), {
        yAt: (i, d, f) => H(i, side * wall[i]) + Y0 + 0.04 + f * (NT * TH - 0.1), u: (i, d, f) => f, v: (i, v) => v, flip: side < 0,
      });
      return { geometry: g, cols: 1 };
    }), beltMat, { cast: quality.level === 'high' });
  }
  // ---------- tyre-wall depth (photo circuits) ----------
  // At the gravel traps a stack of old tyres stands in front of the barrier. The tyre face stays on the collision
  // line, so the board, the catch fence and its posts move back by the stack depth there (ramped over 3 m).
  const TYRE_D = 1.32;
  const tyreOff = { 1: new Float32Array(N), '-1': new Float32Array(N) };
  const tyreWalls = photoTex.ready && !hwy && !touge && !cityBg && !!track.runL;
  if (tyreWalls) for (const side of [1, -1]) {
    const run = side > 0 ? track.runL : track.runR, o = tyreOff[side];
    const raw = new Uint8Array(N); for (let i = 0; i < N; i++) raw[i] = run[i] === SURF.GRAVEL && !hid[i] ? 1 : 0;
    // drop gravel pieces shorter than 10 m: a lone stack looks like litter
    for (let i = 0; i < N; i++) if (raw[i] && !raw[(i - 1 + N) % N]) {
      let n = 0; while (n < N && raw[(i + n) % N]) n++;
      if (n * ds < 10) for (let k = 0; k < n; k++) raw[(i + k) % N] = 0;
    }
    const R = Math.max(1, Math.round(3 / ds));
    for (let i = 0; i < N; i++) {
      let v = 0;
      for (let j = -R; j <= R; j++) if (raw[(i + j + N) % N]) v = Math.max(v, 1 - Math.abs(j) / (R + 1));
      o[i] = v * TYRE_D;
    }
  }
  const tOff = (side, i) => tyreOff[side][i];
  // ---------- barriers ----------
  const highway = hwy && photoTex.ready ? highwayFinishes(quality.low,photoTex.concrete,night) : null;
  const concTex = hwy && !highway ? canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = '#b9b7b0'; g.fillRect(0, 0, w, h);
    const R = rand(31); for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(${R() < 0.5 ? '60,60,60' : '255,255,255'},${R() * 0.06})`; g.fillRect(R() * w, R() * h, 2, 2); }
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, h - 6, w, 6); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(w - 2, 0, 2, h);   // dirt line + joint
    g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(0, 8, w, 3);                                                            // reflector stripe
  }) : null;
  const barMat = highway?.concrete ?? (hwy ? new THREE.MeshStandardMaterial({ map: concTex, roughness: 0.85, metalness: 0 }) : new THREE.MeshStandardMaterial({ map: tex.barrier, roughness: printedBoards ? 0.76 : 0.42, metalness: 0 }));
  const rightBoardMat = (printedBoards || sugoGround) ? new THREE.MeshStandardMaterial({ map: tex.barrierRight, roughness: barMat.roughness, metalness: 0 }) : barMat;
  if (photoTex.ready && !hwy) for (const m of new Set([barMat, rightBoardMat])) {
    // printed PVC banners on the barrier: panel joints every 2 m, sun-faded patches, tyre dust and spray at the foot
    m.userData.courseFinish = 'board';
    m.roughness = 0.42;
    m.onBeforeCompile = (sh) => {
      withWorldPos(sh);
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        float boardDust;
        { vec2 wp = vWPos.xz; float along = dot(wp, vec2(0.7071));
          float fade = smoothstep(0.45, 0.8, rrFbm(wp / 22.0));
          vec3 c = diffuseColor.rgb; float l = dot(c, vec3(0.3, 0.59, 0.11));
          c = mix(c, mix(vec3(l), c, 0.55) * 1.08 + 0.03, fade * 0.55);
          float foot = 1.0 - smoothstep(0.0, 0.42, vMapUv.y);
          float dust = foot * (0.35 + 0.4 * rrFbm(vec2(along * 1.3, vMapUv.y * 4.0)));
          c = mix(c, vec3(0.16, 0.14, 0.12), dust * 0.55);
          float seam = 1.0 - smoothstep(0.0, 0.02, abs(fract(length(wp) * 0.0 + along / 2.0) - 0.5) - 0.48);
          c *= 1.0 - 0.25 * seam;
          boardDust = clamp(dust + .23 * seam + .10 * fade, 0., 1.);
          c *= 1. - .18 * foot;
          diffuseColor.rgb = c; }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.39, .81, boardDust);');
    };
    m.customProgramCacheKey = () => 'photo-board';
  }
  if (touge) {
    // galvanised W-beam guardrail on white posts every 4 m (the collision line is the rail face)
    const railTex = canvasTex(64, 64, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#d9dcd8'); gr.addColorStop(0.3, '#f4f5f2'); gr.addColorStop(0.5, '#9fa39f'); gr.addColorStop(0.7, '#eef0ec'); gr.addColorStop(1, '#a7aba6');
      g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(120,90,60,0.12)'; g.fillRect(0, h - 10, w, 10);
    });
    const PH = photoTex.ready;
    const railMat = PH ? photoSteelMaterial(0xbdbdb5, { rail: true }) : new THREE.MeshStandardMaterial({ map: railTex, roughness: 0.38, metalness: 0.55, side: THREE.DoubleSide });
    if (PH) railMat.side = THREE.DoubleSide;
    lay([1, -1].map((side) => {
      const wall = side > 0 ? track.wallL : track.wallR;
      // W-beam: two rounded ridges toward the road, 0.31 m tall, ~8 cm deep
      const wb = (f) => 0.085 - 0.075 * Math.pow(Math.sin(f * Math.PI * 2), 2);
      const g = PH ? ribbon(full, 16, (i, f) => side * (wall[i] + wb(f)), { yAt: (i, d, f) => H(i, side * wall[i]) + 0.48 + f * 0.31, u: (i, d, f) => 0, v: (i, v) => v / 4, flip: side < 0 })
        : ribbon(full, 2, (i, f) => side * (wall[i] + 0.06 * Math.sin(f * Math.PI)), { yAt: (i, d, f) => H(i, side * wall[i]) + 0.48 + f * 0.32, u: (i, d, f) => 0, v: (i, v) => v / 4, flip: side < 0 });
      const uvA = g.getAttribute('uv'), cols = PH ? 16 : 2; for (let k = 0; k < uvA.count; k++) uvA.setXY(k, uvA.getY(k), (k % (cols + 1)) / cols);
      return { geometry: g, cols, steps: PH ? [[2, 1, .03], [2, 2, .06], [4, 4, .16]] : [] };
    }), railMat, { cast: true });
    const postGeo = PH ? new THREE.CylinderGeometry(0.07, 0.07, 1, 14) : new THREE.BoxGeometry(0.12, 1, 0.12); postGeo.translate(0, 0.5, 0);
    const P = [];
    for (const [a, b] of full) for (let i = a; i < b; i += Math.max(1, Math.round(4 / ds))) for (const side of [1, -1]) {
      const wall = side > 0 ? track.wallL[i] : track.wallR[i], d = side * (wall + 0.16);
      P.push([track.x[i] + track.lx[i] * d, H(i, side * wall) - 0.3, track.z[i] + track.lz[i] * d]);
    }
    const posts = new THREE.InstancedMesh(postGeo, PH ? photoSteelMaterial(0xb8b8b0) : new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.6 }), P.length);
    const m4 = new THREE.Matrix4(); P.forEach((p, k) => { m4.makeScale(1, 1.08, 1).setPosition(p[0], p[1], p[2]); posts.setMatrixAt(k, m4); });
    posts.castShadow = quality.level === 'high'; posts.receiveShadow = true;
    const slim = (sides, open) => new THREE.CylinderGeometry(0.07, 0.07, 1, sides, 1, open).translate(0, 0.5, 0);
    scene.add(plant([posts], { sway: 0, light: PH ? [{ geometry: slim(6, false), err: .012 }, { geometry: slim(4, true), err: .06 }] : [] }));
    // centre line (solid yellow: no overtaking on a mountain road)
    const yel = photoTex.ready ? photoPaintMaterial(0xd49a12) : new THREE.MeshStandardMaterial({ color: 0xe8b21c, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    lay([-0.12, 0.12].map((o) => ({ geometry: ribbon(full, 1, (i, f) => o - 0.06 + 0.12 * f, { lift: 0.003 }), cols: 1, steps: [[1, 4, .5]] })), yel);
  }
  const boards = (touge ? [] : [1, -1]).map((side) => {
    const wall = side > 0 ? track.wallL : track.wallR;
    const yb = (i) => H(i, side * wall[i]);
    const g = ribbon(full, 1, (i, f) => side * (wall[i] + tOff(side, i)), {
      yAt: (i, d, f) => yb(i) - 0.3 + f * 1.35, u: (i, v) => 0, v: (i, v) => v / (hwy ? 4 : 48), flip: side < 0,
    });
    // remap uv: u along, v height -> swap
    const uvA = g.getAttribute('uv');
    for (let k = 0; k < uvA.count; k++) { const u = uvA.getX(k), v = uvA.getY(k); uvA.setXY(k, v, 1 - u); }
    // fix u for column (0 bottom, 1 top)
    for (let k = 0; k < uvA.count; k++) uvA.setY(k, k%2 ? (highway ? 1.35/4 : 1) : 0);
    return { geometry: g, cols: 1 };
  });
  if (boards.length) {
    // both faces and both sides of the road share one set of vertices
    const { geometry, lists } = bands(boards), how = { depth: shade };
    if (rightBoardMat === barMat) scene.add(new Quilt(geometry, lists.flat(), sewn(barMat), how));
    else scene.add(new Quilt(geometry, lists[0], sewn(barMat), how), new Quilt(geometry, lists[1], sewn(rightBoardMat), how));
    if (!highway) scene.add(new Quilt(geometry, lists.flat(), sewn(new THREE.MeshStandardMaterial({ color: 0x9a9a94, roughness: 0.9, side: THREE.BackSide })), { receive: false }));
  }

  // ---------- expressway: sound walls, lane lines, lights, city ----------
  if (hwy) {
    const R = rand(77);
    // sound wall panels above the concrete (ribbed panels with posts: the fast-passing verticals sell the speed)
    highwayHardware(scene,track,quality.low);
    const stride=Math.round(34/ds);
    const piers=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({
      color:0x868586,roughness:.91
    }),Math.ceil(N/stride)*2);
    const pier=new THREE.Object3D();
    piers.count=0;
    for(let i=0;i<N;i+=stride) {
      const top=Math.min(H(i,-7),H(i,0),H(i,7))-.18;
      pier.rotation.y=Math.atan2(track.tx[i],track.tz[i]);
      pier.position.set(track.x[i],(top-8.5)/2,track.z[i]);
      pier.scale.set(3.4,top+8.5,2.3);
      pier.updateMatrix(); piers.setMatrixAt(piers.count++,pier.matrix);
      pier.position.y=top-.79;
      pier.scale.set(13.8,1.45,2.8);
      pier.updateMatrix(); piers.setMatrixAt(piers.count++,pier.matrix);
    }
    scene.add(piers);
    const board = canvasTex(1024,256,(g,w,h)=>{
      const film=g.createLinearGradient(0,0,0,h);
      film.addColorStop(0,'#006745'); film.addColorStop(.48,'#087950'); film.addColorStop(1,'#005a41');
      g.fillStyle=film; g.fillRect(0,0,w,h);
      g.strokeStyle=g.fillStyle='#f3fff7'; g.lineWidth=7;
      g.strokeRect(10,10,w-20,h-20);
      g.textAlign='center'; g.textBaseline='middle';
      g.font='bold 104px sans-serif'; g.fillText('湾 岸 線',550,93);
      g.font='bold 46px sans-serif'; g.fillText('Bayshore Route',550,190);
      g.beginPath(); g.arc(233,128,69,0,2*Math.PI); g.stroke();
      g.font='bold 90px sans-serif'; g.fillText('B',233,134);
      for(const x of [89,934]) {
        g.beginPath();
        g.moveTo(x,45); g.lineTo(x+50,109); g.lineTo(x+14,96);
        g.lineTo(x+14,206); g.lineTo(x-14,206); g.lineTo(x-14,96);
        g.lineTo(x-50,109); g.closePath(); g.fill();
      }
      for(let x=128;x<w;x+=128) {
        g.fillStyle='rgba(0,24,25,.24)'; g.fillRect(x,0,1,h);
        g.fillStyle='rgba(255,255,255,.12)'; g.fillRect(x+1,0,1,h);
      }
    },false);
    const sites=[];
    for(let s=375;s<track.N*ds;s+=760) sites.push(track.poseAt(s,0));
    const signFace=new THREE.MeshStandardMaterial({map:board,roughness:.48,emissiveMap:board,
      emissive:0xffffff,emissiveIntensity:.12});
    signFace.userData.courseFinish='board';
    const signs=new THREE.InstancedMesh(new THREE.PlaneGeometry(10,2.5),signFace,sites.length);
    // One shared gantry including the reverse face, channels and diagonal web.
    const members=[];
    function beam(x,y,z,w,h,d,angle=0) {
      members.push(new THREE.BoxGeometry(w,h,d).rotateZ(angle).translate(x,y,z));
    }
    beam(0,7,.32,10.09,2.59,.14);
    for(const side of [-1,1]) {
      beam(side*7.6,3.65,0,.36,7.6,.44);
      beam(side*7.6,6.95,0,.49,1.22,.56);
      beam(0,7+side*.42,0,15.65,.16,.45);
      beam(0,7+side*.99,.21,10.03,.09,.13);
    }
    if(!quality.low) {
      const span=15.2/16;
      for(let j=0;j<16;j++)
        beam(-7.6+(j+.5)*span,7,0,Math.hypot(span,.84),.105,.16,
          (j%2?1:-1)*Math.atan2(.84,span));
      for(let j=-3;j<=3;j++) beam(j*1.48,7,.12,.095,2.42,.18);
    }
    const frames=new THREE.InstancedMesh(mergeGeometries(members),
      new THREE.MeshStandardMaterial({color:0x899298,metalness:.48,roughness:.45}),sites.length);
    const frame=new THREE.Object3D();
    sites.forEach((p,i)=>{
      frame.rotation.y=p.yaw+Math.PI;
      frame.position.set(p.x,p.y,p.z);
      frame.updateMatrix(); frames.setMatrixAt(i,frame.matrix);
      frame.translateZ(.408); frame.position.y+=7;
      frame.updateMatrix(); signs.setMatrixAt(i,frame.matrix);
    });
    frames.castShadow=signs.castShadow=true;
    scene.add(signs,frames);
    const panelTex = highway ? null : canvasTex(128, 128, (g, w, h) => {
      g.fillStyle = '#8d979c'; g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 8) { g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(0, y, w, 3); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, y + 5, w, 2); }
      g.fillStyle = '#5d6569'; g.fillRect(0, 0, 6, h);   // H-post
    });
    const panelMat = highway?.panel ?? new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.7, metalness: 0.2, side: THREE.DoubleSide });
    for (const side of [1, -1]) {
      const wall = side > 0 ? track.wallL : track.wallR;
      const {metal,clear}=highway ? screenRuns(track,full,side,quality.low) : {metal:full,clear:[]};
      function screenGeometry(runs,base,height) {
        const period=base>1.05 ? screenPitch(track,quality.low)*track.ds : 4;
        return ribbon(runs,1,i=>side*(wall[i]+.15),{
          yAt:(i,d,f)=>H(i,side*wall[i])+base+height*f,
          u:(i,d,f)=>base>1.05 ? f : f*height/3.2,
          // Local distance stays continuous across the last segment of the loop.
          v:(i,distance)=>distance/period,flip:side<0
        });
      }
      function addScreen(g,mat) {
        const m=new THREE.Mesh(g,mat);
        m.castShadow=!mat.transparent;
        m.receiveShadow=!mat.transparent;
        scene.add(cullStaticBands(m,128));
      }
      const steel=screenGeometry(metal,1.05,3.2);
      if(clear.length) {
        const sill=screenGeometry(clear,1.05,.8);
        addScreen(mergeGeometries([steel,sill]),panelMat);
        addScreen(screenGeometry(clear,1.85,2.4),highway.acrylic);
      } else addScreen(steel,panelMat);
    }
    // dashed lane dividers (same spacing as civilian traffic)
    const dashSteps=Math.round(8/ds);
    const dashMat=photoTex.ready ? highwayPaint(dashSteps*ds) : lineMat;
    const ranges = []; for (let i = 0; i < N; i += Math.round(20 / ds)) ranges.push([i, Math.min(N, i + dashSteps)]);
    const hw0 = track.hw[0], lanes = highwayLanes(hw0);
    for (let li = 1; li < lanes; li++) {
      const off = -hw0 + li * lanePitch;
      const m = new THREE.Mesh(ribbon(ranges, 1, (i, f) => off - 0.07 + 0.14 * f, { lift: 0.003 }), dashMat);
      m.receiveShadow = true; scene.add(cullStaticBands(m, 64));
    }
    const lamp=highwayLamp(night,quality.low);
    const L = [];
    let k = 0;
    for (let i = 0; i < N; i += Math.round(46 / ds), k++) {
      const side = k % 2 ? 1 : -1, wall = side > 0 ? track.wallL[i] : track.wallR[i];
      const d = side * (wall + 0.35), x = track.x[i] + track.lx[i] * d, z = track.z[i] + track.lz[i] * d;
      L.push([x, H(i, side * wall), z, Math.atan2(-track.lx[i] * side, -track.lz[i] * side)]);
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), pv = new THREE.Vector3();
    // lamp heads (world positions) for the dynamic lights that follow the car at night
    scene.userData.lamps = (scene.userData.lamps || []).concat(L.map((p) => [p[0] + Math.sin(p[3]) * 2.4, p[1] + 9.6, p[2] + Math.cos(p[3]) * 2.4]));
    if(litRoad && !quality.low) scene.add(lampHalos(scene.userData.lamps));
    for (const [geo, mat, shadow] of [[lamp.pole,lamp.metal,true],[lamp.fixture,lamp.metal,false],[lamp.glass,lamp.lens,false]]) {
      const im = new THREE.InstancedMesh(geo, mat, L.length);
      L.forEach((p, j) => { q.setFromAxisAngle(up, p[3]); m4.compose(pv.set(p[0], p[1], p[2]), q, one); im.setMatrixAt(j, m4); });
      im.castShadow = shadow && quality.level === 'high'; im.computeBoundingSphere(); scene.add(im);
    }
  }
  // ---------- real expressway structures: viaduct (girders + piers) and tunnels ----------
  if (hwy && track.layout.ground) {
    const G = track.layout.ground, gAt = (s) => { let lo = 0, hi = G.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (G[m][0] <= s) lo = m; else hi = m; } const a = G[lo], b = G[Math.min(hi, G.length - 1)]; return b[0] > a[0] ? a[1] + (b[1] - a[1]) * (s - a[0]) / (b[0] - a[0]) : a[1]; };
    const tun = track.layout.tunnels || [], inTun = (s) => tun.some(([a, b]) => s >= a - 2 && s <= b + 2);
    const elevated = (i) => H(i, 0) - gAt(i * ds) > 3.2 && !inTun(i * ds);
    const runs = []; { let a = -1; for (let i = 0; i <= N; i++) { const e = i < N && elevated(i); if (e && a < 0) a = i; if (!e && a >= 0) { if (i - a > 6) runs.push([a, i]); a = -1; } } }
    const girder = new THREE.MeshStandardMaterial({ color: 0x6f7479, roughness: 0.85, metalness: 0.1, side: THREE.DoubleSide });
    const deck = 1.7;
    for (const side of [1, -1]) {
      const wall = side > 0 ? track.wallL : track.wallR;
      const g = ribbon(runs, 1, (i) => side * (wall[i] + 0.4), { yAt: (i, d, f) => H(i, side * wall[i]) - 0.25 - (1 - f) * deck, u: (i, d, f) => f, v: (i, v) => v / 8, flip: side > 0 });
      const m = new THREE.Mesh(g, girder); m.receiveShadow = true; scene.add(m);
    }
    { const g = ribbon(runs, 1, (i, f) => (f * 2 - 1) * (track.wallL[i] + 0.4), { yAt: (i, d) => H(i, 0) - 0.25 - deck, u: (i, d, f) => f, v: (i, v) => v / 8, flip: true }); const m = new THREE.Mesh(g, girder); scene.add(m); }
    // piers every ~32 m: a column and a cap beam
    const P = [];
    for (const [a, b] of runs) for (let i = a + 8; i < b - 4; i += Math.round(32 / ds)) { const y0 = gAt(i * ds) - 1, y1 = H(i, 0) - 0.25 - deck; if (y1 - y0 > 1.5) P.push([track.x[i], y0, track.z[i], y1 - y0, Math.atan2(track.tx[i], track.tz[i]), track.hw[i]]); }
    const colGeo = new THREE.BoxGeometry(2.2, 1, 1.8); colGeo.translate(0, 0.5, 0);
    const capGeo = new THREE.BoxGeometry(1, 1.2, 1.8); capGeo.translate(0, -0.6, 0);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pv = new THREE.Vector3(), sv = new THREE.Vector3();
    const cols = new THREE.InstancedMesh(colGeo, girder, P.length), caps = new THREE.InstancedMesh(capGeo, girder, P.length);
    P.forEach((p, j) => { q.setFromAxisAngle(up, p[4]); m4.compose(pv.set(p[0], p[1], p[2]), q, sv.set(1, p[3], 1)); cols.setMatrixAt(j, m4); m4.compose(pv.set(p[0], p[1] + p[3], p[2]), q, sv.set(p[5] * 2 + 1.6, 1, 1)); caps.setMatrixAt(j, m4); });
    for (const im of [cols, caps]) { im.computeBoundingSphere(); im.castShadow = quality.level === 'high'; im.receiveShadow = true; scene.add(im); }
    // tunnels: walls, ceiling, a continuous light line
    if (tun.length) {
      const tr = tun.map(([a, b]) => [Math.round(a / ds) - 3, Math.round(b / ds) + 3]);
      const tmat = new THREE.MeshStandardMaterial({ color: 0xb9b6ad, roughness: 0.8, side: THREE.DoubleSide });
      const th = 5.4;
      for (const side of [1, -1]) {
        const wall = side > 0 ? track.wallL : track.wallR;
        const g = ribbon(tr, 1, (i) => side * (wall[i] + 0.7), { yAt: (i, d, f) => H(i, side * wall[i]) + f * th, u: (i, d, f) => f, v: (i, v) => v / 4, flip: side < 0 });
        scene.add(new THREE.Mesh(g, tmat));
      }
      { const g = ribbon(tr, 4, (i, f) => (f * 2 - 1) * (track.wallL[i] + 0.7), { yAt: (i, d, f) => H(i, 0) + th + Math.sin(f * Math.PI) * 0.6, u: (i, d, f) => f, v: (i, v) => v / 4, flip: false }); scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x55534e, roughness: 0.9, side: THREE.DoubleSide }))); }
      const lampMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffd59a, emissiveIntensity: 2.2 });
      for (const [a, b] of tr) for (let i = a; i < b; i += Math.round(12 / ds)) { const j = ((i % N) + N) % N; (scene.userData.lamps = scene.userData.lamps || []).push([track.x[j], H(j, 0) + th - 0.2, track.z[j]]); }
      for (const off of [-1.2, 1.2]) {
        const rs = []; for (const [a, b] of tr) for (let i = a; i < b; i += Math.round(4 / ds)) rs.push([i, i + Math.max(1, Math.round(1.4 / ds))]);
        const g = ribbon(rs, 1, (i, f) => off - 0.12 + 0.24 * f, { yAt: () => 0, lift: 0 });
        const pa = g.getAttribute('position'); for (let k = 0; k < pa.count; k++) { const q2 = nearest(pa.getX(k), pa.getZ(k)); pa.setY(k, H(q2.i, 0) + th + 0.45); }
        g.computeVertexNormals(); scene.add(new THREE.Mesh(g, lampMat));
      }
    }
  }
  // ---------- night: pools of light on the road under the lamps ----------
  if (night && !litRoad) {
    const poolTex = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,214,150,0.9)'); gr.addColorStop(0.45, 'rgba(255,190,120,0.35)'); gr.addColorStop(1, 'rgba(255,170,100,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, false);
    const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, opacity:.14, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, fog: true });
    const tun = track.layout.tunnels || [];
    const pts = [];
    for (let i=0,k=0;i<N;i+=Math.round(46/ds),k++) {
      const inside=tun.some(([a,b])=>i*ds>=a && i*ds<=b);
      const side=k%2?1:-1;
      const wall=side>0?track.wallL[i]:track.wallR[i];
      pts.push([i,inside?0:side*(wall+.35-2.4),inside?9:17]);
    }
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const im = new THREE.InstancedMesh(geo, poolMat, pts.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    pts.forEach(([i, d, sz], j) => { q.setFromAxisAngle(up, Math.atan2(track.tx[i], track.tz[i])); m4.compose(pv.set(track.x[i] + track.lx[i] * d, H(i, d) + 0.04, track.z[i] + track.lz[i] * d), q, sv.set(sz * 0.8, 1, sz)); im.setMatrixAt(j, m4); });
    im.computeBoundingSphere(); im.renderOrder = 2; scene.add(im);
  }
  // ---------- catch fencing: posts every 3.2 m + diamond mesh on top of the barrier ----------
  // (close, high-frequency verticals passing the camera are the strongest cue for speed)
  if (!hwy && !touge) {
    const meshTex = canvasTex(64, 64, (g, w, h) => {
      g.clearRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 3;
      for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(k * w, 0); g.lineTo(k * w + w, h); g.stroke(); g.beginPath(); g.moveTo(k * w + w, 0); g.lineTo(k * w, h); g.stroke(); }
    });
    meshTex.anisotropy = 4;
    const PH = photoTex.ready;
    // photo look: galvanised steel (light, dull) - a dark fence reads as a painted line, real mesh reads as a grey veil
    const fenceMat = new THREE.MeshStandardMaterial({ color: PH ? 0x9ea4a8 : 0x4a4e54, alphaMap: meshTex, transparent: true, forceSinglePass: true, depthWrite: false, side: THREE.DoubleSide, roughness: PH ? 0.33 : 0.5, metalness: PH ? 0.77 : 0.5 });
    if (PH) fenceMat.opacity = 0.9;
    const railMat = PH ? photoSteelMaterial(0xa9aeb1, { galvanised: true }) : new THREE.MeshStandardMaterial({ color: 0x5a5f66, roughness: 0.5, metalness: 0.6 });
    const postGeo = PH ? new THREE.CylinderGeometry(0.045, 0.05, 3.9, 10) : new THREE.BoxGeometry(0.09, 3.9, 0.09); postGeo.translate(0, 1.95, 0);
    const slim = PH ? [{ geometry: new THREE.CylinderGeometry(0.045, 0.05, 3.9, 5, 1, true).translate(0, 1.95, 0), err: .03 }] : [];
    const nets = [], rails = [], P = [];
    for (const side of [1, -1]) {
      const wall = side > 0 ? track.wallL : track.wallR;
      const dF = (i) => side * (wall[i] + tOff(side, i) + 0.14);
      const g = ribbon(full, 1, (i) => dF(i), {
        yAt: (i, d, f) => H(i, side * wall[i]) + 1.05 + f * 2.5, u: (i, d, f) => f * 2.5 / 0.14, v: (i, v) => v / 0.14, flip: side < 0,
      });
      nets.push({ geometry: g, cols: 1 });
      // top and mid rails
      for (const hgt of [3.55, 1.08]) {
        const rg = ribbon(full, 1, (i) => dF(i), { yAt: (i, d, f) => H(i, side * wall[i]) + hgt + f * 0.06, flip: side < 0 });
        rails.push({ geometry: rg, cols: 1 });
      }
      let acc = 0;
      for (let i = 0; i < N; i++) {
        acc += ds; if (acc < 3.2) continue; acc = 0;
        const d = dF(i);
        P.push([track.x[i] + track.lx[i] * d, H(i, side * wall[i]) - 0.3, track.z[i] + track.lz[i] * d]);
      }
    }
    const posts = new THREE.InstancedMesh(postGeo, railMat, P.length), m4 = new THREE.Matrix4();
    P.forEach((p, k) => posts.setMatrixAt(k, m4.makeTranslation(...p))); posts.castShadow = quality.level === 'high';
    lay(nets, fenceMat, { order: 2, receive: false, sort: 'far' });
    lay(rails, railMat, { receive: false });
    scene.add(plant([posts], { light: slim, sway: 0 }));
  }

  // coast theme: the land slopes down to a beach and the sea on the +z side of the circuit
  const coast = track.layout.theme === 'coast';
  let seaZ = Infinity;
  // sea on the -z side: left of the pit straight, behind the outside barrier
  if (coast) { let mz = 1e9; for (let i = 0; i < N; i++) mz = Math.min(mz, track.z[i] - Math.max(track.wallL[i], track.wallR[i])); seaZ = mz - 45; }
  const seaK = (z) => (coast ? Math.min(1, Math.max(0, (seaZ - z + 60) / 140)) : 0);   // 0 inland -> 1 under water
  // Preserve surveyed terrain, coastlines and the road/prop corridor.
  const foothills = photoTex.ready && !cityBg && !coast && !touge && !hwy && !sugoGround && !suzukaFull;
  const groveSites = [], meadowSites = [];
  const hillsAt0 = (x, z) => (Math.sin(x * 0.006) * Math.cos(z * 0.005) * 0.5 + 0.5) * 28 + Math.sin(x * 0.017 + z * 0.011) * 4;
  const hillsAt = (x, z) => hillsAt0(x, z) * (1 - seaK(z)) - seaK(z) * 14;
  // ---------- spectator banks (photo circuits): earth banks outside the tightest corners ----------
  // Picked from the curvature: the turn over +-25 m, peaks at least 350 m apart, away from the start straight.
  const banks = [];
  if (photoTex.ready && !hwy && !touge && !cityBg && !hid.some((h) => h)) {
    const L = N * ds, w = Math.round(25 / ds), turn = new Float32Array(N);
    for (let i = 0; i < N; i++) { let a = 0; for (let j = -w; j <= w; j++) a += track.k[(i + j + N) % N] * ds; turn[i] = a; }
    const order = Array.from({ length: N }, (_, i) => i).sort((a, b) => Math.abs(turn[b]) - Math.abs(turn[a]));
    const s0 = track.layout.startS || 0, cyc = (a) => Math.min(Math.abs(a), L - Math.abs(a));
    for (const i of order) {
      if (banks.length >= 3 || Math.abs(turn[i]) < 0.6) break;
      const sc = i * ds;
      const rel = ((sc - s0) % L + L) % L;
      if (rel < 200 || rel > L - 260) continue;   // keep the start straight and its stands clear
      if (banks.some((b) => cyc(b.sc - sc) < 350)) continue;
      banks.push({ sc, i, side: turn[i] > 0 ? -1 : 1, half: 70 });   // the outside of the bend
    }
  }
  // height of a bank at track sample i, side, e metres beyond the (moved-back) barrier
  const bermAt = (i, side, e) => {
    let h = 0;
    for (const b of banks) {
      if (b.side !== side) continue;
      let ds2 = Math.abs(i * ds - b.sc); ds2 = Math.min(ds2, N * ds - ds2);
      const along = 1 - Math.min(1, Math.max(0, (ds2 - b.half) / 35));
      if (along <= 0) continue;
      const sm = (a, c, x) => { const t = Math.min(1, Math.max(0, (x - a) / (c - a))); return t * t * (3 - 2 * t); };
      h = Math.max(h, 3.2 * along * sm(5, 20, e) * (1 - sm(32, 52, e)));
    }
    return h;
  };
  const terrainY = (x, z, q) => {
    if (hwy) return -8;
    const side = q.d >= 0 ? 1 : -1; const i = q.i;
    const wall = side > 0 ? track.wallL[i] : track.wallR[i];
    const ad = Math.abs(q.d);
    const base = H(i, side * Math.min(ad, wall));
    const beyond = Math.max(0, ad - wall - 3);
    if (ad < wall + 2) return base - 0.4;
    return base - 0.25 + Math.min(1, beyond / 120) * hillsAt(x, z) + Math.min(beyond, 60) * 0.06 + (banks.length ? bermAt(i, side, ad - wall - tOff(side, i)) : 0);
  };
  // ---------- tyre walls in front of the barrier at the gravel traps (centres behind the collision line) ----------
  if (tyreWalls) buildTyreWalls();
  else {
    const tyreTex = canvasTex(64, 128, (g, w, h) => {
      g.fillStyle = '#141414'; g.fillRect(0, 0, w, h);
      for (let k = 0; k < 3; k++) {
        const y0 = k * h / 3; g.fillStyle = '#222'; g.fillRect(0, y0 + 4, w, h / 3 - 8);
        g.fillStyle = 'rgba(255,255,255,0.05)'; for (let x = 0; x < w; x += 6) g.fillRect(x, y0 + 8, 2, h / 3 - 16);
        g.fillStyle = '#050505'; g.fillRect(0, y0, w, 3);
      }
      g.fillStyle = '#fff'; g.fillRect(0, h * 0.02, w, 10); // belt band (tinted per instance)
    });
    const geo = new THREE.CylinderGeometry(0.34, 0.34, 0.78, 12, 1, true); geo.translate(0, 0.39, 0);
    const mat = new THREE.MeshStandardMaterial({ map: tyreTex, roughness: 0.74 });
    const pos = [];
    for (const side of [1, -1]) {
      const run = side > 0 ? track.runL : track.runR, wall = side > 0 ? track.wallL : track.wallR;
      let acc = 0;
      for (let i = 0; i < N; i++) {
        if (run[i] !== SURF.GRAVEL) { acc = 0; continue; }
        acc += ds; if (acc < 0.68) continue; acc = 0;
        const d = side * (wall[i] + 0.36);
        pos.push([track.x[i] + track.lx[i] * d, H(i, side * wall[i]) - 0.3, track.z[i] + track.lz[i] * d]);
      }
    }
    if (pos.length) {
      const im = new THREE.InstancedMesh(geo, mat, pos.length);
      const m4 = new THREE.Matrix4(), col = new THREE.Color();
      pos.forEach((p, k) => { m4.makeTranslation(p[0], p[1], p[2]); im.setMatrixAt(k, m4); im.setColorAt(k, col.set(k % 6 < 3 ? 0xd42020 : 0xf0f0f0)); });
      im.castShadow = quality.level === 'high'; im.receiveShadow = true; im.computeBoundingSphere();
      scene.add(im);
    }
  }
  // ---------- terrain ----------
  // groundAt(x, z): height of the drawn ground mesh (props and trees stand on this, not on the analytic terrainY)
  let groundAt = null, groundGrid = null, groundGeo = null, groundMesh = null;
  if (!(touge && track.layout.dem) && !cityBg) {
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for (let i = 0; i < N; i++) { minx = Math.min(minx, track.x[i]); maxx = Math.max(maxx, track.x[i]); minz = Math.min(minz, track.z[i]); maxz = Math.max(maxz, track.z[i]); }
    const pad = 900;
    const W = maxx - minx + pad * 2, D = maxz - minz + pad * 2;
    const res = hwy ? 42 : quality.level === 'low' ? 9 : 6;
    const nx = Math.ceil(W / (res * 2)), nz = Math.ceil(D / (res * 2));
    const g = new THREE.PlaneGeometry(W, D, nx, nz);
    g.rotateX(-Math.PI / 2);
    g.translate((minx + maxx) / 2, 0, (minz + maxz) / 2);
    const p = g.getAttribute('position');
    const colors = new Float32Array(p.count * 3);
    const hint = { i: -1 }, pr = {};
    const R = rand(99);
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k), z = p.getZ(k);
      const q = nearest(x, z);
      let y = terrainY(x, z, q);
      let cover = 0;
      if (foothills) {
        const setback = Math.abs(q.d) - (q.d > 0 ? track.wallL[q.i] : track.wallR[q.i]);
        const u = Math.min(1, Math.max(0, (setback - 85) / 310));
        const rise = u*u*(3-2*u);
        const fold = Math.sin(.012*x + 1.6*Math.sin(.008*z)) * Math.cos(.009*z-.003*x);
        const ridge = Math.sin(.025*z + .018*x + 1.7*fold);
        const detail = Math.cos(.067*x-.034*z) * Math.sin(.048*z+.2*ridge);
        y += rise * (35 + 29*fold + 9*ridge + 3*detail);
        cover = Math.min(1, Math.max(0, .5 + .86*fold + .5*ridge + .28*detail))
          * Math.min(1, Math.max(0, (setback-85)/90));
        const col = k % (nx + 1), row = Math.floor(k / (nx + 1));
        if (cover > .52 && setback < 590 && col > 1 && col < nx-1 && row > 1 && row < nz-1)
          groveSites.push(k);
        if (quality.level !== 'low' && cover < .42 && setback > 55 && setback < 330)
          meadowSites.push(k);
      }
      p.setY(k, y);
      // meadow colour variation: patches of drier / lusher grass
      const v1 = Math.sin(x * 0.021 + Math.cos(z * 0.017) * 2) * 0.5 + 0.5, v2 = Math.sin(z * 0.043 - x * 0.012) * 0.5 + 0.5;
      const gcol = 0.88 + R() * 0.12;
      colors[k * 3] = (0.21 + 0.09 * v1) * gcol; colors[k * 3 + 1] = (0.35 + 0.05 * v2) * gcol; colors[k * 3 + 2] = (0.12 + 0.03 * v1) * gcol;
      // Blue is unused by the photo field surface classifier.
      if (foothills) colors[k * 3 + 2] = cover;
      if (hwy) { const c2 = 0.32 + 0.08 * v1; colors[k * 3] = c2 * gcol; colors[k * 3 + 1] = c2 * gcol; colors[k * 3 + 2] = (c2 + 0.02) * gcol; }
      if (coast) {   // dune grass -> sand toward the water
        const sk = Math.min(1, Math.max(0, (seaZ - z + 20) / 60));
        colors[k * 3] += (0.76 * gcol - colors[k * 3]) * sk; colors[k * 3 + 1] += (0.68 * gcol - colors[k * 3 + 1]) * sk; colors[k * 3 + 2] += (0.5 * gcol - colors[k * 3 + 2]) * sk;
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (foothills) g.setAttribute('drift', new THREE.BufferAttribute(new Int8Array(p.count),1,true));
    // the 12 m grid only interpolates terrainY: keep it 0.4 m under the road, runoff and barrier base everywhere
    const grid = gridOf(p.array, nx, nz);
    sinkUnderBand(grid, track, hid, (i, side) => (side > 0 ? track.wallL[i] : track.wallR[i]) + 1.5, H, 0.4);
    groundAt = grid.at; groundGrid = grid; groundGeo = g;
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, hwy ? new THREE.MeshStandardMaterial({roughness:.88})
      : groundMaterial(tex.grassDet, false, sugoGround, false, foothills ? 'groves' : true));
    m.receiveShadow = true; m.castShadow = quality.level !== 'low';
    groundMesh = m; scene.add(m);
    if (coast) {
      // the sea: a calm, glossy plane to the horizon (reflects the sky environment), gently rolling normals
      const sea = new THREE.Mesh(new THREE.PlaneGeometry(30000, 15000), new THREE.MeshStandardMaterial({ color: 0x0d3c55, roughness: 0.12, metalness: 0.0, envMapIntensity: 1.2 }));
      sea.rotation.x = -Math.PI / 2; sea.position.set((minx + maxx) / 2, -1.6, seaZ - 7480); sea.receiveShadow = false;
      sea.material.onBeforeCompile = (sh) => {
        withWorldPos(sh);
        sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { vec2 p = vWPos.xz;
            vec2 gsum = vec2(cos(p.x * 0.11 + p.y * 0.05), cos(p.y * 0.13 - p.x * 0.03)) * 0.035 + vec2(cos(p.x * 0.37 - p.y * 0.21), cos(p.y * 0.29 + p.x * 0.17)) * 0.018;
            normal = normalize(normal + (viewMatrix * vec4(gsum.x, 0.0, gsum.y, 0.0)).xyz); }`);
      };
      scene.add(sea);
    }
  }

  // ---------- expressway: city around the loop ----------
  if (hwy && !cityBg) {
    const R = rand(78), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pv = new THREE.Vector3();
    // city: blocks of offices and towers beyond the walls (lit windows on a dark facade)
    const winTex = highway ? null : canvasTex(64, 128, (g, w, h) => {
      g.fillStyle = '#2b3139'; g.fillRect(0, 0, w, h);
      const r2 = rand(5); for (let y = 4; y < h; y += 8) for (let x = 3; x < w; x += 8) { const on = r2() < 0.35; g.fillStyle = on ? `rgba(255,${220 + r2() * 30 | 0},${160 + r2() * 60 | 0},${0.5 + r2() * 0.4})` : 'rgba(120,150,180,0.25)'; g.fillRect(x, y, 5, 5); }
    });
    const bGeo = new THREE.BoxGeometry(1, 1, 1); bGeo.translate(0, 0.5, 0);
    const bMat = highway?.facade ?? new THREE.MeshStandardMaterial({ map: winTex, emissiveMap: winTex, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.45, metalness: 0.26 });
    bMat.userData.courseFinish = highway ? 'facade' : 'glass';
    const B = [], parcels=cityBlocks();
    for (let tries = 0; B.length < (quality.level === 'low' ? 220 : 480) && tries < 6000; tries++) {
      const i = Math.floor(R() * N), side = R() < 0.5 ? 1 : -1, wall = side > 0 ? track.wallL[i] : track.wallR[i];
      const d = side * (wall + 22 + Math.pow(R(), 1.3) * 420);
      const x = track.x[i] + track.lx[i] * d, z = track.z[i] + track.lz[i] * d;
      const q2 = nearest(x, z); if (Math.abs(q2.d) < (q2.d >= 0 ? track.wallL[q2.i] : track.wallR[q2.i]) + 18) continue;
      const w = 14 + R() * 30, dpt = 14 + R() * 30, h = 12 + Math.pow(R(), 2.2) * 110;
      if (Math.abs(q2.d) < 11 + Math.hypot(w,dpt)*.5) continue;
      const yaw=Math.atan2(track.tx[i],track.tz[i]) + (R()-.5)*.19;
      if(!parcels.reserve(x,z,w+3,dpt+3,yaw)) continue;
      B.push([x, groundAt(x,z)-.5, z, w, h, dpt, yaw, Math.abs(q2.d)]);
    }
    const towerCount=B.length;
    // Fill vacant blocks with low-rise shops and apartments. Keep footprints
    // clear of both the expressway and the existing towers.
    groundGeo.computeBoundingBox();
    const {min,max}=groundGeo.boundingBox;
    const town=rand(327),size=quality.low?1024:2048,parking=[];
    groundMesh.material.map=canvasTex(size,size,ctx=>{
      ctx.scale(size/(max.x-min.x),size/(max.z-min.z));
      ctx.translate(-min.x,-min.z);
      ctx.fillStyle='#53575a';
      ctx.fillRect(min.x,min.z,max.x-min.x,max.z-min.z);
      for(let x=Math.floor(min.x/96)*96;x<max.x;x+=96) {
        for(let z=Math.floor(min.z/80)*80;z<max.z;z+=80) {
          ctx.fillStyle='#989792'; ctx.fillRect(x+6,z+6,84,68);
          ctx.fillStyle=town()<.11?'#667252':'#747476'; ctx.fillRect(x+9,z+9,78,62);
          ctx.fillStyle='#b6b5ac';
          for(let j=0;j<6;j++) ctx.fillRect(x+12+j*12,z,5,.55);
          if(Math.abs(nearest(x+48,z+19).d)<40) parking.push([x+48,z+19]);
          if(Math.abs(nearest(x+48,z+61).d)<40) parking.push([x+48,z+61]);
          for(let j=0;j<2;j++) {
            const bx=x+28+40*j,bz=z+38+(town()-.5)*13;
            const dist=Math.abs(nearest(bx,bz).d);
            if(dist<36 || dist>(quality.low?115:215) || town()<.19) {
              if(dist<90 && dist>15) parking.push([bx,bz]);
              continue;
            }
            const w=16+town()*14,d=17+town()*17;
            if(!parcels.reserve(bx,bz,w+3,d+3)) continue;
            B.push([bx,groundAt(bx,bz)-.5,bz,w,6+town()**2*17,d,0,dist]);
          }
        }
      }
      const lotsRandom=rand(219);
      for(let j=parking.length-1;j>=0;j--) {
        const [x,z]=parking[j];
        if(Math.abs(nearest(x,z).d)<22 || !parcels.reserve(x,z,28,15)) parking.splice(j,1);
      }
      // Narrow, subdivided lots flanking the viaduct. Preserve access streets.
      for(let x=Math.floor(min.x/96)*96;x<max.x;x+=96) {
        for(let z=Math.floor(min.z/80)*80;z<max.z;z+=80) {
          if(Math.abs(nearest(x+48,z+40).d)>(quality.low?80:150)) continue;
          for(const dx of [21,48,75]) for(const dz of [22,42,61]) {
            const bx=x+dx,bz=z+dz,w=11+lotsRandom()*10,d=10+lotsRandom()*6;
            const distance=Math.abs(nearest(bx,bz).d);
            if(distance<12+Math.hypot(w,d)/2 || lotsRandom()<.22) continue;
            if(!parcels.reserve(bx,bz,w+3,d+3)) continue;
            const floors=2+Math.floor(lotsRandom()**2*4);
            B.push([bx,groundAt(bx,bz)-.5,bz,w,floors*3.35+.5,d,0,distance]);
          }
        }
      }
      for(const [x,,z,w,,d,yaw] of B) {
        ctx.save(); ctx.translate(x,z); ctx.rotate(-yaw);
        ctx.fillStyle='#848484'; ctx.fillRect(-w/2-4,-d/2-4,w+8,d+8);
        ctx.fillStyle='#444649'; ctx.fillRect(-w/2-2,-d/2-2,w+4,d+4);
        ctx.restore();
      }
      // Project static towers onto the district map once. A single mask
      // avoids darkening the same pavement twice under overlapping towers.
      const sun=scene.children.find(o=>o.isDirectionalLight && o.castShadow);
      if(sun && sun.position.y>0 && highway) {
        ctx.beginPath();
        for(const [x,,z,w,h,d,yaw] of B) {
          const dx=-h*sun.position.x/sun.position.y,dz=-h*sun.position.z/sun.position.y;
          const c=Math.cos(yaw),s=Math.sin(yaw);
          const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>
            [x+.5*(a*w*c+b*d*s),z+.5*(b*d*c-a*w*s)]);
          const line=(i,t)=>ctx.lineTo(corners[i][0]+t*dx,corners[i][1]+t*dz);
          for(let j=0;j<4;j++) {
            const next=(j+1)%4;
            const cross=(corners[next][0]-corners[j][0])*dz-(corners[next][1]-corners[j][1])*dx;
            if(cross>=0) continue;
            ctx.moveTo(...corners[j]);
            line(j,1); line(next,1); line(next,0); ctx.closePath();
          }
        }
        ctx.fillStyle='rgba(12,21,35,.42)'; ctx.fill();
      }
      ctx.beginPath();
      for(let i=0;i<N;i+=6) ctx.lineTo(track.x[i],track.z[i]);
      ctx.closePath(); ctx.strokeStyle='rgba(19,24,30,.56)'; ctx.lineWidth=18; ctx.stroke();
    },false);
    if(highway) {
      const tile=streetTile(quality.low?512:1024);
      groundMesh.material.addEventListener('dispose',()=>tile.dispose());
      groundMesh.material.onBeforeCompile=sh=>{
      sh.uniforms.cityStreet={value:tile};
      sh.uniforms.cityAggregate={value:photoTex.asphalt.map};
      sh.fragmentShader='uniform sampler2D cityStreet, cityAggregate;\n'+sh.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        vec2 cityXZ=vec2(${min.x.toFixed(3)},${max.z.toFixed(3)})+vMapUv*vec2(${(max.x-min.x).toFixed(3)},${(min.z-max.z).toFixed(3)});
        vec3 cityPaving=texture2D(cityStreet,cityXZ/vec2(96.,-80.)+.5).rgb;
        vec2 axisDist=abs(mod(cityXZ+vec2(48.,40.),vec2(96.,80.))-vec2(48.,40.));
        float roadMask=1.-smoothstep(8.8,9.2,min(axisDist.x,axisDist.y));
        diffuseColor.rgb=mix(diffuseColor.rgb,cityPaving*clamp(diffuseColor.rgb*8.,vec3(.26),vec3(1.)),roadMask);
        vec3 asphalt=texture2D(cityAggregate,vMapUv*vec2(${((max.x-min.x)/17).toFixed(2)},${((max.z-min.z)/17).toFixed(2)})).rgb;
        diffuseColor.rgb*=clamp(.38+asphalt*5.,vec3(.49),vec3(1.3));`);
      };
    }
    const lots=rand(916),cars=[],plantings=[],green=rand(361),sites=[];
    const lamps=[];
    if(highway && !quality.low) {
      for(let x=Math.floor(min.x/96)*96;x<max.x;x+=96) {
        for(let z=Math.floor(min.z/80)*80;z<max.z;z+=80) {
          for(const side of [-1,1]) {
            const lx=x+side*7.2,lz=z+side*15;
            const distance=Math.abs(nearest(lx,lz).d);
            if(distance<17 || distance>105) continue;
            if(B.some(([bx,,bz,w,,d])=>Math.hypot(lx-bx,lz-bz)<Math.hypot(w,d)*.5+1)) continue;
            lamps.push([lx,groundAt(lx,lz),lz,side]);
          }
        }
      }
    }
    const planters=[],litFronts=[];
    let plantedBlock=-1;
    const tenants=highway && !quality.low ? shopTenants(B,(i,x,z,px,pz,nx,nz,id)=>{
      if(night && B[i][7]<180) litFronts.push([px,pz,nx,nz,id]);
      if(i===plantedBlock || B[i][7]>64 || !photoTex.trees) return;
      if(Math.abs(x-Math.round(x/96)*96)<7 || Math.abs(z-Math.round(z/80)*80)<7) return;
      if(lamps.some(([a,,b])=>(a-x)**2+(b-z)**2<4)) return;
      planters.push([x,groundAt(x,z),z]);
      plantedBlock=i;
    }) : null;
    if(night && tenants) {
      // Bake the stationary light pools once in the district map's UV frame.
      const glow=canvasTex(1024,1024,ctx=>{
        ctx.fillStyle='#000'; ctx.fillRect(0,0,1024,1024);
        ctx.scale(1024/(max.x-min.x),1024/(max.z-min.z));
        ctx.translate(-min.x,-min.z);
        ctx.globalCompositeOperation='lighter';
        function pool(x,z,angle,w,d,color) {
          ctx.save();
          ctx.translate(x,z); ctx.rotate(angle); ctx.scale(w,d);
          const gradient=ctx.createRadialGradient(0,0,0,0,0,1);
          gradient.addColorStop(0,color); gradient.addColorStop(1,'#000');
          ctx.fillStyle=gradient; ctx.fillRect(-1,-1,2,2);
          ctx.restore();
        }
        for(const [x,z,nx,nz,id] of litFronts)
          pool(x+nx,z+nz,Math.atan2(-nx,nz),9,6,id%2?'#495357':'#68503a');
        for(const [x,,z,side] of lamps) pool(x-side*2,z,0,10,13,'#896844');
      },false);
      groundMesh.material.emissiveMap=glow;
      groundMesh.material.emissive.setHex(0xffffff);
      groundMesh.material.addEventListener('dispose',()=>glow.dispose());
      const compileGround=groundMesh.material.onBeforeCompile;
      groundMesh.material.onBeforeCompile=sh=>{
        compileGround(sh);
        sh.fragmentShader=sh.fragmentShader.replace('#include <emissivemap_fragment>',`
          #include <emissivemap_fragment>
          totalEmissiveRadiance*=clamp(diffuseColor.rgb*5.,vec3(.12),vec3(1.));`);
      };
    }
    const parked=new THREE.InstancedMesh(bGeo,new THREE.MeshStandardMaterial({roughness:.43}),
      parking.length*18+lamps.length*4+planters.length*2);
    parked.count=0;
    const slotColor=new THREE.Color(),slot=new THREE.Object3D();
    function lotPart(x,y,z,w,h,d,color) {
      slot.position.set(x,y,z);
      slot.scale.set(w,h,d);
      slot.updateMatrix();
      parked.setMatrixAt(parked.count,slot.matrix);
      parked.setColorAt(parked.count++,slotColor.setHex(color));
    }
    for(const [x,z] of parking) {
      sites.push([x,z]);
      const y=groundAt(x,z)+.03;
      lotPart(x,y,z,25,.04,12,0x555558);
      lotPart(x,y+.04,z-5.45,25,.17,1.1,0x838482);
      lotPart(x,y+.21,z-5.45,24,.08,.92,0x475039);
      for(let k=-1;k<=1;k++) plantings.push([x+k*9,y+.21,z-5.45,4.7+green()*2.8]);
      for(let j=0;j<=7;j++) {
        const sx=x+(j-3.5)*3;
        lotPart(sx,y+.04,z-1.85,.11,.025,5.8,0xcbc8ba);
        if(j===7 || lots()<.31) continue;
        const cx=sx+1.5,cz=z-1.85+(lots()-.5)*.4;
        lotPart(cx,y+.04,z-4.45,1.55,.13,.2,0x959389);
        const type=Math.floor(lots()*4);
        const color=new THREE.Color([0xb8b3a9,0x435770,0x712521,0xe2e1dd,0x303336][Math.floor(lots()*5)]);
        const matrix=new THREE.Matrix4().makeRotationY((lots()<.66?0:Math.PI)+.04*(lots()-.5));
        matrix.setPosition(cx,y+.05,cz);
        cars.push({type,color,matrix,bounds:new THREE.Sphere(new THREE.Vector3(cx,y+.8,cz),2.85)});
      }
    }
    for(const [x,y,z,side] of lamps) {
      lotPart(x,y-.15,z,.31,.92,.31,0x454c50);
      lotPart(x,y,z,.14,7.6,.14,0x596369);
      lotPart(x-side*.97,y+7.45,z,2.08,.15,.16,0x596369);
      lotPart(x-side*1.87,y+7.33,z,.94,.19,.42,0x969d9c);
    }
    for(const [x,y,z] of planters) {
      lotPart(x,y-.09,z,1.12,.64,1.12,0x938d81);
      lotPart(x,y+.55,z,.97,.03,.97,0x433c31);
      plantings.push([x,y+.58,z,3.3+1.6*Math.abs(Math.sin(x+z))]);
    }
    if(parked.count) scene.add(parked);
    parkingFleet(scene,cars,quality.low);
    if(photoTex.trees && plantings.length) {
      // Keep planting strips on the pavement inside each city block. Bake
      // their footprints into the existing district texture before upload.
      const ctx=groundMesh.material.map.image.getContext('2d');
      const avenue=rand(714);
      for(let x=Math.floor(min.x/96)*96;x<max.x;x+=96) {
        for(let z=Math.floor(min.z/80)*80;z<max.z;z+=80) {
          if(Math.abs(nearest(x+48,z+40).d)>(quality.low?115:200)) continue;
          for(const edge of [10,70]) {
            if(avenue()<.26) continue;
            for(let j=0;j<6;j++) {
              const tx=x+17+12*j+avenue()*2,tz=z+edge;
              if(Math.abs(nearest(tx,tz).d)<13 || sites.some(([a,b])=>Math.abs(a-tx)<16 && Math.abs(b-tz)<9)) continue;
              if(B.some(([a,,b,w,,d])=>Math.abs(a-tx)<Math.hypot(w,d)/2+1 &&
                Math.abs(b-tz)<Math.hypot(w,d)/2+1)) continue;
              const h=5+avenue()*5;
              ctx.fillStyle='#495442';
              ctx.fillRect(tx-4,tz-2,8,4);
              plantings.push([tx,groundAt(tx,tz),tz,h]);
            }
          }
        }
      }
      ctx.fillStyle='rgba(15,21,25,.43)';
      for(const [x,,z,h] of plantings) {
        ctx.beginPath();
        ctx.ellipse(x,z,.44*h,.34*h,0,0,2*Math.PI);
        ctx.fill();
      }
      const card=new THREE.PlaneGeometry(.93,1).translate(0,.5,0);
      const uv=card.attributes.uv;
      for(let i=0;i<uv.count;i++) uv.setX(i,.501+uv.getX(i)*.248);
      const foliage=mergeGeometries([card,card.clone().rotateY(Math.PI/2)]);
      const leaves=new THREE.MeshStandardMaterial({map:photoTex.trees.map,alphaTest:.53,
        side:THREE.DoubleSide,roughness:.86,alphaToCoverage:quality.level==='high'});
      const trees=new THREE.InstancedMesh(foliage,leaves,plantings.length);
      plantings.forEach(([x,y,z,h],i)=>{
        slot.position.set(x,y,z);
        slot.rotation.y=green()*Math.PI;
        slot.scale.set(h*.81,h,h*.81);
        slot.updateMatrix();
        trees.setMatrixAt(i,slot.matrix);
        trees.setColorAt(i,slotColor.setHSL(.23+green()*.055,.24,.59+green()*.13));
      });
      scene.add(trees);
    }
    const tiers=B.map((b,i)=>tenants && towerSetback(b[3],b[4],b[5],i));
    const count=B.length+tiers.filter(Boolean).length;
    const im = new THREE.InstancedMesh(bGeo, bMat, count), col = new THREE.Color(), sv = new THREE.Vector3();
    if(tenants) {
      im.geometry=bGeo.clone();
      const codes=new Float32Array(count*4).fill(0x8888);
      codes.set(tenants);
      im.geometry.setAttribute('tenants',new THREE.InstancedBufferAttribute(codes,4));
    }
    let nextTier=B.length;
    B.forEach(([x,y,z,w,h,d,yaw],j)=>{
      const tier=tiers[j];
      q.setFromAxisAngle(up,yaw);
      im.setMatrixAt(j,m4.compose(pv.set(x,y,z),q,sv.set(w,tier?.base??h,d)));
      im.setColorAt(j,col.setHSL(.58,.05+R()*.08,.5+R()*.35));
      if(tier) {
        im.setMatrixAt(nextTier,m4.compose(pv.set(x,y+tier.base,z),q,sv.set(tier.w,h-tier.base,tier.d)));
        im.setColorAt(nextTier++,col.multiplyScalar(1.08));
      }
    });
    im.castShadow = false; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im);
    if (highway) {
      // Let opaque road furniture and vehicles reject hidden facade pixels first.
      im.renderOrder = 1;
      const reach=quality.low ? 65 : 136;
      const roofRandom=rand(405);
      // Limit secondary streets to one row of detailed roofs near the road.
      const detailed=B.map((b,i)=>b[7]<(i>=towerCount ? (quality.low?30:59) : reach));
      const extras=detailed.reduce((n,on,i)=>n+(on ? (i<towerCount ? 34 : 24)+(tiers[i]?6:0) : 0),0);
      const plant = new THREE.InstancedMesh(bGeo,new THREE.MeshStandardMaterial({roughness:.58}),B.length+extras);
      plant.count=0;
      B.forEach(([x,y,z,w,h,d,yaw,distance],i)=>{
        q.setFromAxisAngle(up,yaw);
        function block(dx,dy,dz,width,height,depth,color) {
          pv.set(dx,dy,dz).applyQuaternion(q);
          pv.x+=x; pv.y+=y; pv.z+=z;
          sv.set(width,height,depth);
          plant.setMatrixAt(plant.count,m4.compose(pv,q,sv));
          plant.setColorAt(plant.count++,col.setHex(color));
        }
        const tier=tiers[i];
        const base=tier?.base??0;
        if(tier) {
          if(detailed[i]) {
            block(0,base-.24,0,w+.48,.31,d+.48,0x65686b);
            for(const side of [-1,1]) {
              block(side*(w-.18)*.5,base,0,.21,.61,d,0x999b98);
              block(0,base,side*(d-.18)*.5,w-.39,.61,.21,0x999b98);
            }
            block(0,base+.012,0,tier.w+.52,.12,tier.d+.52,0x373c40);
          }
          w=tier.w;
          d=tier.d;
        }
        const roof=roofLayout(w,d,h,roofRandom);
        if(detailed[i] || h>12 || i%3===0)
          block(roof.x,h,roof.z,roof.w,roof.h,roof.d,0x878782);
        if(!detailed[i]) return;
        block(roof.x,h+.01,roof.z,roof.w+.71,.09,roof.d+.71,0x373b3d);
        block(roof.x,h+roof.h,roof.z,roof.w+.38,.19,roof.d+.38,0x555958);
        const units=i>=towerCount || quality.low ? 1 : roof.units;
        for(let j=0;j<units;j++) {
          const ax=-roof.side*w*.26,az=(j-(units-1)/2)*d*.21;
          block(ax,h+.01,az,3.45,.09,2.55,0x343c40);
          block(ax,h,az,2.9,1.28,2.1,0xa1a7a4);
          block(ax,h+1.28,az,2.5,.08,1.76,0x363d41);
        }
        if(!quality.low && distance<65) {
          // Louvered service room and raised insulated duct on the plant side.
          const face=roof.x-roof.side*roof.w*.5;
          block(face,h+roof.h*.28,roof.z,.12,roof.h*.46,roof.d*.72,0x343d41);
          for(const t of [.41,.56,.71])
            block(face,h+roof.h*t,roof.z,.24,.055,roof.d*.76,0x909799);
          const run=Math.abs(face)+w*.26;
          block(face-roof.side*run*.5,h+.18,0,run,.39,.68,0x939795);
          block(face,h+.18,roof.z*.5,.64,.39,Math.abs(roof.z)+.68,0x939795);
        }
        const floors=Math.max(1,Math.floor((h-base)/3.35));
        const trim=[0xaca99f,0x667888,0x868784,0xb9b7ae][i%4];
        // A hollow parapet leaves the textured roof and service bases visible.
        for(const side of [-1,1]) {
          block(side*(w*.5+.12),h-.19,0,.48,.84,d+.72,trim);
          block(0,h-.19,side*(d*.5+.12),w-.24,.84,.48,trim);
        }
        block(0,h-.57,0,w+.57,.39,d+.57,0x394049);
        if(i>=towerCount) {
          block(0,(base||h)/Math.max(1,Math.floor((base||h)/3.35))-.15,0,B[i][3]+1.1,.29,B[i][5]+1.1,trim);
        } else if(i%3===0) {
          // Group office bays with projecting vertical piers.
          for(const side of [-1,1]) for(let j=-2;j<=2;j++)
            block(side*w*.5,base,j*d*.24,.94,h-base-.57,.65,trim);
        } else {
          const stride=Math.max(i%3===1?1:3,Math.ceil(floors/10));
          for(let j=stride;j<floors;j+=stride)
            block(0,base+(h-base)*j/floors-.12,0,w+1.56,.25,d+1.56,trim);
        }
        if(h>54 && i%2===0) {
          block(roof.x,h+roof.h,roof.z,.17,9,.17,0x62666b);
          block(roof.x,h+roof.h+7,roof.z,2.7,.12,.12,0x74747a);
        }
      });
      scene.add(plant);
    }
  }
  // ---------- grass tufts (instanced crossed quads, wind-animated) ----------
  {
    const count = quality.level === 'high' ? 16000 : quality.level === 'mid' ? 8000 : 2500;
    const g = new THREE.PlaneGeometry(1, 1); g.translate(0, 0.5, 0);
    const g2 = g.clone(); g2.rotateY(Math.PI / 2);
    const merged = new THREE.BufferGeometry();
    const pa = [...g.getAttribute('position').array, ...g2.getAttribute('position').array];
    const ua = [...g.getAttribute('uv').array, ...g2.getAttribute('uv').array];
    merged.setAttribute('position', new THREE.Float32BufferAttribute(pa, 3));
    merged.setAttribute('uv', new THREE.Float32BufferAttribute(ua, 2));
    merged.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pa.length).fill(0).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
    merged.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);
    const mat = new THREE.MeshStandardMaterial({ map: tex.blades, alphaTest: 0.4, alphaToCoverage: quality.level === 'high', side: THREE.DoubleSide, roughness: .73, color: 0xb8c8a0 });
    mat.onBeforeCompile = (sh) => {
      windShader(sh, true);
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb *= mix(.63, 1.04, smoothstep(.0, .77, vMapUv.y));`)
        // The crossed blades share upward normals on both faces.
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          normal *= faceDirection;
          nonPerturbedNormal = normal;`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
            // The course sun is the last direct light evaluated by Three.
            // Reuse its shadowed radiance for transmission through foliage.
            float throughBlade = saturate(dot(-geometryViewDir, directionalLights[0].direction));
            reflectedLight.directDiffuse += diffuseColor.rgb * directLight.color * (.19 * throughBlade * throughBlade * vMapUv.y);
          #endif`);
    };
    const R = rand(31);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const CH = 120; // track samples per chunk -> per-chunk frustum culling
    const chunks = Array.from({ length: Math.ceil(N / CH) }, () => []);
    let n = 0, tries = 0;
    while (n < count && tries < count * 4) {
      tries++;
      const i = Math.floor(R() * N);
      const side = R() < 0.5 ? 1 : -1;
      const run = side > 0 ? track.runL[i] : track.runR[i];
      if (run !== SURF.GRASS) continue;
      const curb = side > 0 ? track.curbL[i] : track.curbR[i];
      const wall = side > 0 ? track.wallL[i] : track.wallR[i];
      const e0 = track.hw[i] + curb + 0.8;
      if (wall - e0 < 2.5) continue;
      // Reuse part of the barrier tuft budget for short grass near the kerb.
      const short = n % 3 === 0;
      const dd = side * (short ? e0 - .36 + R() * (wall - e0 - .5) : wall - .15 - R() ** 2 * 1.6);
      const x = track.x[i] + track.lx[i] * dd + (R() - 0.5) * 0.6, z = track.z[i] + track.lz[i] * dd + (R() - 0.5) * 0.6;
      const y = H(i, dd);
      const s = 0.22 + R() * 0.3;
      pos.set(x, y - (short ? .014 : .03), z);
      q.setFromAxisAngle(up, R() * 6.28);
      sc.set(s * (.8 + R() * .6), short ? .28 * s : s, s);
      m4.compose(pos, q, sc); chunks[Math.floor(i / CH)].push(m4.clone()); n++;
    }
    if (foothills && quality.level !== 'low') {
      // Reuse the wind shader and existing track chunks for meadow tufts.
      const grass = rand(741), clusters = quality.level === 'high' ? 96 : 42;
      for (const bank of banks) for (let j=0; j<clusters; j++) {
        const i = (bank.i + Math.round((grass()-.5)*bank.half*2/ds) + N) % N;
        const wall = bank.side > 0 ? track.wallL[i] : track.wallR[i];
        const d = bank.side * (wall + tOff(bank.side,i) + 1.6 + grass()**2*6);
        const x = track.x[i] + track.lx[i]*d, z = track.z[i] + track.lz[i]*d;
        for (let k=0; k<5; k++) {
          const a = x + grass()-.5, b = z + grass()-.5;
          pos.set(a,groundAt(a,b)-.025,b);
          q.setFromAxisAngle(up,grass()*Math.PI);
          sc.set(.32+grass()*.34,.11+grass()*.19,.39);
          chunks[Math.floor(i / CH)].push(new THREE.Matrix4().compose(pos,q,sc));
        }
      }
    }
    const list = chunks.flat();
    if (list.length) {
      const im = new THREE.InstancedMesh(merged, mat, list.length);
      list.forEach((m, k) => im.setMatrixAt(k, m));
      im.receiveShadow = quality.level !== 'low';
      im.layers.set(2); // main view only (kept out of the reflection probe)
      scene.add(plant([im], { reach: 40 }));
    }
  }

  // ---------- props ----------
  const addDetail = detailPools(scene, quality.level);
  const props = new THREE.Group(); scene.add(props);
  const poseFrame = (s, d) => {
    const p = track.poseAt(s, d);
    return p;
  };
  // start gantry
  {
    const s0 = track.layout.startS;
    const i = Math.round(s0 / ds);
    const hw = track.hw[i];
    const PH = photoTex.ready;
    const mat = PH ? photoSteelMaterial(0xb4b8ba, { galvanised: true }) : new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5, metalness: 0.6 });
    const support=hwy ? track.wallL[i]+.14 : hw+4;
    const pl = poseFrame(s0, support), pr2 = poseFrame(s0, -support);
    for (const p of [pl, pr2]) {
      // a sign gantry stands on two galvanised round columns with a concrete footing
      const m = new THREE.Mesh(PH ? new THREE.CylinderGeometry(0.2, 0.24, 8, 20) : new THREE.BoxGeometry(0.6, 8, 0.6), mat);
      m.position.set(p.x, p.y + 4, p.z); m.castShadow = true; props.add(m);
      if (PH) { const f = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 0.5, 20), new THREE.MeshStandardMaterial({ color: 0x9c9a94, roughness: 0.92 })); f.position.set(p.x, p.y + 0.1, p.z); f.receiveShadow = true; props.add(f); }
    }
    const span = Math.hypot(pl.x - pr2.x, pl.z - pr2.z);
    const sign = canvasTex(1024, 128, (g, w, h) => {
      if (PH) {
        // road-sign style: green reflective sheeting, white border and lettering, a little weathering
        g.fillStyle = '#0f5a3c'; g.fillRect(0, 0, w, h);
        const R = rand(31); for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,255,255'},${0.02 + R() * 0.04})`; g.fillRect(R() * w, R() * h, 1 + R() * 3, 1 + R() * 3); }
        g.strokeStyle = '#f2f2ee'; g.lineWidth = 6; g.strokeRect(10, 10, w - 20, h - 20);
        g.fillStyle = '#f2f2ee'; g.font = 'bold 64px "Noto Sans JP", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(track.layout.name || 'KIRISHIMA RING', w / 2, h / 2 + 3);
        const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(40,30,20,0.18)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
        return;
      }
      g.fillStyle = '#0d1117'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff'; g.font = 'bold 72px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(track.layout.name || 'KIRISHIMA RING', w / 2, h / 2 + 4);
      g.fillStyle = '#e11'; g.fillRect(0, 0, w, 8); g.fillRect(0, h - 8, w, 8);
    }, false);
    const face = PH ? new THREE.MeshStandardMaterial({ map: sign, roughness: 0.48, metalness: 0 }) : null;
    if (face) face.userData.courseFinish = 'board';
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 1.6, 0.8), PH ? [mat, mat, mat, mat, face, face] : [mat, mat, mat, mat, new THREE.MeshStandardMaterial({ map: sign, emissive: 0x222222, emissiveMap: sign }), new THREE.MeshStandardMaterial({ map: sign })]);
    beam.position.set((pl.x + pr2.x) / 2, (pl.y + pr2.y) / 2 + 7.5, (pl.z + pr2.z) / 2);
    beam.rotation.y = Math.atan2(pl.x - pr2.x, pl.z - pr2.z) - Math.PI / 2;
    beam.castShadow = true;
    props.add(beam);
  }
  // main straight: grandstands on one side, pit building on the other.
  // Fictional layouts keep their hand-placed spots (s 40..460, pits left). Real circuits are built from the
  // straight at the start line (= the real pit straight; on Suzuka the line sits at the end of a bend, so look
  // a little past it), with the pit building on the side the real pit lane is on (pipeline/courses/pits.json).
  const PIT_SIDE = { suzuka: -1, suzuka_east: -1, fuji: -1, motegi: -1, sugo: -1 };   // +1 left, -1 right of the driving direction (from pits.json)
  // a building footprint (local x +-hw, z from z0 to z1, rotated by yaw) must not reach any part of the road
  const clearOfRoad = (x, z, yaw, hw, z0, z1) => {
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    for (const u of [-hw, 0, hw]) for (const v of [z0, z1]) {
      const q = nearest(x + c * u + sn * v, z - sn * u + c * v);
      if (Math.abs(q.d) < (q.d >= 0 ? track.wallL[q.i] : track.wallR[q.i]) + 1) return false;
    }
    return true;
  };
  const paddock = (() => {
    if (!track.layout.real) return { a: 0, b: 480, pitSide: 1 };
    const L = track.length, s0 = track.layout.startS;
    const idx = (s) => ((Math.round(s / ds) % N) + N) % N;
    const flat = (s) => { for (let e = -30; e <= 30; e += 6) if (Math.abs(track.k[idx(s + e)]) > 1 / 350) return false; return true; };
    // longest straight stretch from 300 m before to 450 m after the line
    let a = s0, b = s0;
    for (let s = s0 - 300, run = -1; s <= s0 + 450; s += 6) {
      if (!flat(s)) { run = -1; continue; }
      if (run < 0) run = s;
      if (s - run > b - a) { a = run; b = s; }
    }
    let pitSide = PIT_SIDE[track.layout.id];
    if (!pitSide) {   // no pit-lane data: grandstands go on the side with room for them
      const fits = (side) => { let n = 0; for (let s = a + 30; s < b - 28; s += 60) { const i = idx(s), p = track.poseAt(s, side * ((side > 0 ? track.wallL[i] : track.wallR[i]) + 6)); if (clearOfRoad(p.x, p.z, p.yaw - side * Math.PI / 2, 29, -14, 2)) n++; } return n; };
      pitSide = fits(-1) >= fits(1) ? 1 : -1;
    }
    return { a, b, pitSide };
  })();
  const inPaddock = (s, pad = 0) => { if (!track.layout.real) return s < 460; const L = track.length; const r = ((s - paddock.a + pad) % L + L) % L; return r <= paddock.b - paddock.a + 2 * pad; };
  // grandstand and pit building along the main straight
  if (!hwy && !touge) {
    const PH = photoTex.ready;
    const standMat = PH ? photoConcrete(0x9a9a94) : new THREE.MeshStandardMaterial({ color: 0x8a9099, roughness: 0.8 });
    const crowd = PH ? crowdTex() : canvasTex(512, 32, (g, w, h) => {
      const R = rand(12); g.fillStyle = '#3a3f48'; g.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 5) {
        if (R() < 0.18) continue;
        const hue = Math.floor(R() * 360), l = 35 + R() * 40;
        g.fillStyle = `hsl(${hue},${30 + R() * 50}%,${l}%)`; g.fillRect(x, 10 + R() * 4, 4, 18);
        g.fillStyle = `hsl(25,${30 + R() * 30}%,${45 + R() * 35}%)`; g.beginPath(); g.arc(x + 2, 8 + R() * 3, 2.2, 0, 7); g.fill();
      }
    });
    crowd.repeat.set(PH ? 1 : 6, 1);
    const crowdMat = new THREE.MeshStandardMaterial({ map: crowd, roughness: 0.9 });
    const pads = [];
    const real = !!track.layout.real, stSide = -paddock.pitSide;
    for (let s = real ? paddock.a + 30 : 60; s < (real ? paddock.b - 28 : 420); s += 60) {
      const i = ((Math.round(s / ds) % N) + N) % N;
      const d = stSide * ((stSide > 0 ? track.wallL[i] : track.wallR[i]) + 6);
      const p = poseFrame(s, d);
      if (real && !clearOfRoad(p.x, p.z, p.yaw - stSide * Math.PI / 2, 29, -14, 2)) continue;
      const grp = new THREE.Group();
      for (let k = 0; k < 8; k++) {
        const step = makeGrandstandStep(crowdMat, standMat);
        step.position.set(0, 0.45 + k * 0.9, -k * 1.6);
        step.castShadow = k === 7; step.receiveShadow = true;
        grp.add(step);
      }
      const back = new THREE.Mesh(new THREE.BoxGeometry(56, 10, 1), standMat); back.position.set(0, 5, -13.5); grp.add(back);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(58, 0.4, 16), PH ? roofMat : new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.4, metalness: 0.3 }));
      roof.position.set(0, 11, -6); roof.rotation.x = -0.08; roof.castShadow = true; grp.add(roof);
      if (PH) {
        // cantilever roof: steel columns behind the top row, raked girders, a fascia and the stair aisles
        for (let x = -24; x <= 24; x += 12) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 11.4, 12), steelMat); col.position.set(x, 5.7, -13); col.castShadow = true; grp.add(col);
          const gird = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.7, 16.4), steelMat); gird.position.set(x, 10.55, -6); gird.rotation.x = -0.08; grp.add(gird);
        }
        const fascia = new THREE.Mesh(new THREE.BoxGeometry(58.4, 0.9, 0.25), steelMat); fascia.position.set(0, 10.55, 1.95); fascia.rotation.x = -0.08; grp.add(fascia);
        for (const x of [-19, 0, 19]) { const aisle = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 12.8), standMat); aisle.position.set(x, 3.6, -5.6); aisle.rotation.x = Math.atan2(7.2, 12.8); grp.add(aisle); }
        const rail = new THREE.Mesh(new THREE.BoxGeometry(56, 0.06, 0.06), steelMat); rail.position.set(0, 1.0, 0.85); grp.add(rail);
      }
      grp.position.set(p.x, p.y, p.z);
      grp.rotation.y = p.yaw - stSide * Math.PI / 2; // local +Z faces the track
      props.add(grp);
      // The seats and rear wall span local z = -14..0.8; centre their footing behind the front row.
      const yaw = grp.rotation.y;
      pads.push({ x: p.x - 6.6 * Math.sin(yaw), y: p.y, z: p.z - 6.6 * Math.cos(yaw), yaw, width: 56.2, depth: 15 });
    }
    // pit building
    const pitMat = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.6 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x223344, roughness: 0.15, metalness: 0.58 });
    glass.userData.courseFinish = 'glass';
    let sugoSample = null;
    for (let s = real ? paddock.a + 17 : 40; s < (real ? paddock.b - 17 : 460); s += 35) {
      const i = ((Math.round(s / ds) % N) + N) % N;
      const d = paddock.pitSide * ((paddock.pitSide > 0 ? track.wallL[i] : track.wallR[i]) + 14);
      const p = poseFrame(s, d);
      if (real && !clearOfRoad(p.x, p.z, p.yaw + Math.PI / 2, 17, -8, 8)) continue;
      if (!sugoSample && groundGrid && track.layout.id === 'sugo' && s >= paddock.a + 50) {
        const yaw = p.yaw + Math.PI / 2;
        const pad = { x: p.x, y: p.y, z: p.z, yaw, width: 34.2, depth: 16.2 };
        if (clearOfRoad(p.x, p.z, yaw, 17, 7.8, 11.9)) {
          sugoSample = pad;
          pads.push(pad);
          props.add(pitFacade(pad));
          continue;
        }
      }
      if (PH) { props.add(pitBlock(p, p.yaw + Math.PI / 2, track.layout.name)); pads.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw + Math.PI / 2, width: 34.2, depth: 16.2 }); continue; }
      const b = new THREE.Mesh(new THREE.BoxGeometry(34, 7, 16), pitMat);
      b.position.set(p.x, p.y + 3.5, p.z); b.rotation.y = p.yaw + Math.PI / 2; b.castShadow = true; b.receiveShadow = true;
      props.add(b);
      const w2 = new THREE.Mesh(new THREE.BoxGeometry(33.5, 2.2, 16.2), glass);
      w2.position.set(p.x, p.y + 5.5, p.z); w2.rotation.y = p.yaw + Math.PI / 2; props.add(w2);
      pads.push({ x: p.x, y: p.y, z: p.z, yaw: b.rotation.y, width: 34.2, depth: 16.2 });
    }
    if (groundGrid && pads.length) {
      const bottoms = fitPaddock(groundGrid, pads);
      // the paddock under the stands and garages is asphalt, not a white plinth
      const bases = new THREE.InstancedMesh(new THREE.BoxGeometry(), PH ? photoConcrete(0x4f5254) : standMat, pads.length);
      const matrix = new THREE.Matrix4(), scale = new THREE.Vector3();
      pads.forEach((p, i) => {
        matrix.makeRotationY(p.yaw).scale(scale.set(p.width, p.y - bottoms[i], p.depth));
        matrix.setPosition(p.x, (p.y + bottoms[i]) / 2, p.z);
        bases.setMatrixAt(i, matrix);
      });
      bases.receiveShadow = true;
      props.add(bases);
      groundGeo.getAttribute('position').needsUpdate = true;
      groundGeo.computeVertexNormals();
    }
    if (sugoSample) {
      const apron = pitApron(sugoSample, groundAt, (x, z) => {
        const q = nearest(x, z);
        return Math.abs(q.d) >= (q.d >= 0 ? track.wallL[q.i] : track.wallR[q.i]) + 1;
      });
      if (apron) props.add(apron);
    }
  }
  // ---------- marshal posts (photo circuits): numbered booths behind the fence, two marshals in orange ----------
  const propKeepOut = [];
  const nearProp = (x, z) => { for (const k of propKeepOut) if ((x - k.x) ** 2 + (z - k.z) ** 2 < k.r * k.r) return true; return false; };
  if (photoTex.ready && !hwy && !touge && !cityBg) {
    const L = track.length || N * ds, idx = (s) => ((Math.round(s / ds) % N) + N) % N;
    const white = photoConcrete(0xd4d6d2), slab = photoConcrete(0x8d8c86);
    const darkGlass = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.25, metalness: 0.2 });
    const suit = new THREE.MeshStandardMaterial({ color: 0xe0581a, roughness: 0.78 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xb98a6c, roughness: 0.7 });
    const helmet = new THREE.MeshStandardMaterial({ color: 0xf0efe8, roughness: 0.35 });
    const boots = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 });
    const red = new THREE.MeshStandardMaterial({ color: 0xb51410, roughness: 0.4 });
    const flagY = new THREE.MeshStandardMaterial({ color: 0xf2c400, roughness: 0.85, side: THREE.DoubleSide });
    const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const limb = new THREE.CapsuleGeometry(0.075, 0.62, 4, 8), arm = new THREE.CapsuleGeometry(0.06, 0.5, 4, 8);
    const torso = new THREE.CapsuleGeometry(0.17, 0.42, 4, 10), head = new THREE.SphereGeometry(0.115, 12, 10);
    const marshal = (x, z, yaw, flag, R) => {
      const g = new THREE.Group();
      for (const sx of [-0.1, 0.1]) { const l = new THREE.Mesh(limb, suit); l.position.set(sx, 0.43, 0); g.add(l); const b = new THREE.Mesh(B(0.12, 0.08, 0.24), boots); b.position.set(sx, 0.04, 0.04); g.add(b); }
      const t = new THREE.Mesh(torso, suit); t.position.y = 1.16; t.scale.set(1, 1, 0.68); g.add(t);
      const h = new THREE.Mesh(head, skin); h.position.y = 1.6; g.add(h);
      const hm = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 8, 0, 6.283, 0, 1.5), helmet); hm.position.y = 1.62; g.add(hm);
      for (const sx of [-1, 1]) {
        const a = new THREE.Mesh(arm, suit);
        const up = flag && sx > 0;
        a.position.set(sx * 0.25, up ? 1.3 : 1.08, up ? 0.12 : 0); a.rotation.x = up ? -1.1 : 0.1; a.rotation.z = sx * (up ? 0.1 : 0.12); g.add(a);
      }
      if (flag) {   // furled yellow flag held across the body, ready
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.0, 6), boots); pole.position.set(0.28, 1.45, 0.42); pole.rotation.x = -0.4; g.add(pole);
        const f = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.025, 0.55, 8), flagY); f.position.set(0.28, 1.62, 0.36); f.rotation.x = -0.4; g.add(f);
      }
      g.position.set(x, 0, z); g.rotation.y = yaw + (R() - 0.5) * 0.5; g.scale.setScalar(0.94 + R() * 0.12);
      g.traverse((o) => { o.castShadow = quality.level === 'high'; });
      return g;
    };
    // every number on one sheet of 4 x 4, so that all plates share a material
    const num = new THREE.MeshStandardMaterial({ map: canvasTex(512, 384, (g) => {
      const w = 128, h = 96;
      for (let k = 0; k < 16; k++) {
        g.setTransform(1, 0, 0, 1, k % 4 * w, Math.floor(k / 4) * h);
        g.fillStyle = '#f1f1ec'; g.fillRect(0, 0, w, h); g.strokeStyle = '#111'; g.lineWidth = 6; g.strokeRect(4, 4, w - 8, h - 8);
        g.fillStyle = '#111'; g.font = 'bold 66px "Noto Sans JP", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(k + 1), w / 2, h / 2 + 4);
        g.fillStyle = 'rgba(80,60,30,0.12)'; g.fillRect(0, h * 0.7, w, h * 0.3);
      }
    }, false), roughness: 0.6 });
    const plate = (n) => {
      const g = B(0.72, 0.54, 0.05), uv = g.attributes.uv, k = (n - 1) % 16;
      for (let v = 16; v < 20; v++) uv.setXY(v, (k % 4 + uv.getX(v)) / 4, 1 - (Math.floor(k / 4) + 1 - uv.getY(v)) / 4);   // the face toward the track
      return g;
    };
    const post = (n, R) => {
      const g = new THREE.Group();
      // local +Z faces the track; origin on the ground at the front edge of the slab
      const base = new THREE.Mesh(B(3.6, 1.2, 3.2), slab); base.position.set(0, -0.45, -1.6); base.receiveShadow = true; g.add(base);
      const wb = new THREE.Mesh(B(3.0, 2.4, 0.12), white); wb.position.set(0, 1.35, -2.9); g.add(wb);
      for (const sx of [-1.44, 1.44]) { const w = new THREE.Mesh(B(0.12, 2.4, 2.6), white); w.position.set(sx, 1.35, -1.66); g.add(w); }
      const front = new THREE.Mesh(B(3.0, 1.0, 0.1), white); front.position.set(0, 0.65, -0.42); g.add(front);
      const sill = new THREE.Mesh(B(3.1, 0.06, 0.34), slab); sill.position.set(0, 1.18, -0.42); g.add(sill);
      const roof = new THREE.Mesh(B(3.5, 0.14, 3.3), roofMat); roof.position.set(0, 2.62, -1.5); roof.rotation.x = 0.05; g.add(roof);
      const pl = new THREE.Mesh(plate(n), [white, white, white, white, num, white]); pl.position.set(0, 3.0, -0.3); g.add(pl);
      const plp = new THREE.Mesh(B(0.06, 0.4, 0.06), steelMat); plp.position.set(0, 2.72, -0.33); g.add(plp);
      // light panel on a galvanised pole (off), fire extinguishers by the door
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.9, 10), steelMat); pole.position.set(2.15, 1.45, -0.4); g.add(pole);
      const lp = new THREE.Mesh(B(0.8, 0.56, 0.12), [steelMat, steelMat, steelMat, steelMat, darkGlass, steelMat]); lp.position.set(2.15, 2.6, -0.32); g.add(lp);
      for (const sx of [-1.75, -1.95]) { const e = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.55, 10), red); e.position.set(sx, 0.28, -0.6); g.add(e); }
      g.traverse((o) => { if (o.isMesh) { o.castShadow = quality.level === 'high'; o.receiveShadow = true; } });
      g.add(marshal(0.5 + R() * 0.6, -0.05, 0, true, R));
      g.add(marshal(-0.9 + R() * 0.5, -1.4, R() * 0.6, false, R));
      return g;
    };
    const R = rand(5150);
    let n = 1;
    const spacing = Math.max(220, L / 14);
    for (let s = (track.layout.startS || 0) + spacing * 0.6; s < (track.layout.startS || 0) + L - 60; s += spacing) {
      const ss = ((s % L) + L) % L;
      if (inPaddock(ss, 60)) continue;
      const i = idx(ss); if (hid[i]) continue;
      // the side with the nearer barrier (better view), unless the footprint would touch the road there
      const sides = (track.wallL[i] <= track.wallR[i]) ? [1, -1] : [-1, 1];
      for (const side of sides) {
        const wall = side > 0 ? track.wallL[i] : track.wallR[i];
        const d = side * (wall + tOff(side, i) + 1.6);
        const p = poseFrame(ss, d), yaw = p.yaw - side * Math.PI / 2;
        if (!clearOfRoad(p.x, p.z, yaw, 2.2, -3.6, 0.2)) continue;
        // keep a little clear of overlapping (crossing) sections
        const q = nearest(p.x, p.z); if (Math.abs(q.s - ss) > 40 && Math.abs(q.s - ss) < L - 40) continue;
        const y = groundAt ? groundAt(p.x, p.z) : p.y - 0.4;
        const gp = post(n++, R); gp.position.set(p.x, y + 0.02, p.z); gp.rotation.y = yaw; props.add(gp);
        propKeepOut.push({ x: p.x - 1.6 * Math.sin(yaw), z: p.z - 1.6 * Math.cos(yaw), r: 7 });
        break;
      }
    }
  }
  // ---------- spectators on the corner banks and TV camera towers (photo circuits) ----------
  if (banks.length && groundAt) {
    const sm = (a, c, x) => { const t = Math.min(1, Math.max(0, (x - a) / (c - a))); return t * t * (3 - 2 * t); };
    // one person: legs, torso, arms, head; only the shirt parts take the instance colour (aShirt)
    const parts = [];
    const part = (g, x, y, z, col, shirt, armSide = 0) => {
      g.translate(x, y, z); g.deleteAttribute('uv');
      const n = g.getAttribute('position').count, c = new Float32Array(n * 3), m = new Float32Array(n);
      for (let k = 0; k < n; k++) { c[k * 3] = col[0]; c[k * 3 + 1] = col[1]; c[k * 3 + 2] = col[2]; m[k] = shirt; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('aShirt', new THREE.BufferAttribute(m, 1));
      g.setAttribute('armSide', new THREE.BufferAttribute(new Float32Array(n).fill(armSide), 1));
      parts.push(g.index ? g.toNonIndexed() : g);
    };
    const jeans = [0.075, 0.09, 0.13], skinC = [0.66, 0.48, 0.38];
    // Build both postures once so shadow and reflection passes see the bent legs.
    for (const x of [-.09, .09]) {
      part(new THREE.BoxGeometry(.125, .42, .14), x, .21, 0, jeans, 0);
      part(new THREE.BoxGeometry(.148, .40, .17), x, .62, 0, jeans, 0);
    }
    // Contoured shirts, sleeves, forearms and hair share one material.
    const profile = (rings, sides, depth) => {
      const g = new THREE.LatheGeometry(rings.map(([r,y]) => new THREE.Vector2(r,y)), sides);
      g.scale(1, 1, depth);
      return g;
    };
    const white = [1,1,1];
    part(profile([[.156,.77],[.167,1.04],[.198,1.29],[.079,1.37]], 7, .66), 0, 0, 0, white, 1);
    for (const sign of [-1,1]) {
      part(profile([[.052,1.115],[.073,1.276],[.018,1.33]], 5, 1), sign*.206, 0, 0, white, 1, sign);
      part(profile([[.018,.758],[.047,1.02],[.05,1.13]], 5, 1), sign*.206, 0, 0, skinC, 0, sign);
    }
    part(profile([[.063,1.35],[.079,1.44],[.108,1.555],[.034,1.635]], 6, 1.13),
      0, 0, .014, skinC, 0);
    part(profile([[.111,1.555],[.10,1.633],[0,1.671]], 6, 1.15),
      0, 0, .009, [.11,.078,.05], 0);
    const postures = (parts) => {
      const geoP = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'color', 'aShirt', 'armSide']) {
        const arrs = parts.map((g) => g.getAttribute(name).array), size = parts[0].getAttribute(name).itemSize;
        const out = new Float32Array(arrs.reduce((a, b) => a + b.length, 0)); let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; }
        geoP.setAttribute(name, new THREE.BufferAttribute(out, size));
      }
      const seated = geoP.clone();
      const legVertices = parts[0].getAttribute('position').count;
      const { position: points, normal: normals } = seated.attributes;
      for (let j = 0; j < points.count; j++) {
        const partIndex = Math.floor(j / legVertices);
        const y = points.getY(j), z = points.getZ(j);
        if (partIndex >= 4) points.setY(j, y - .40);
        else if (partIndex % 2 === 0) points.setZ(j, z + .40);
        else {
          points.setXYZ(j, points.getX(j), .42 + z, .82 - y);
          normals.setXYZ(j, normals.getX(j), normals.getZ(j), -normals.getY(j));
        }
      }
      for (const [body, offset] of [[geoP, 0], [seated, .40]]) {
        body.setAttribute('seatedOffset', new THREE.BufferAttribute(new Float32Array(points.count).fill(offset), 1));
      }
      return [geoP, seated];
    };
    const [geoP, seated] = postures(parts.splice(0));
    // The same person from afar, with the joints in the same places.
    for (const x of [-.09, .09]) for (const [w, h, d, y] of [[.125, .42, .14, .21], [.148, .40, .17, .62]]) {
      const g = new THREE.BoxGeometry(w, h, d); g.setIndex([...g.index.array].filter((_, k) => k < 12 || k >= 24)); part(g, x, y, 0, jeans, 0); // no ends
    }
    part(profile([[.165,.77],[.2,1.29],[.079,1.37]], 5, .66), 0, 0, 0, white, 1);
    for (const sign of [-1,1]) {
      part(profile([[.055,1.035],[.072,1.276],[.018,1.33]], 3, 1), sign*.206, 0, 0, white, 1, sign);
      part(profile([[.03,.758],[.052,1.035]], 3, 1), sign*.206, 0, 0, skinC, 0, sign);
    }
    part(profile([[.07,1.35],[.108,1.555]], 5, 1.13), 0, 0, .014, skinC, 0);
    part(profile([[.111,1.555],[.09,1.64],[0,1.671]], 5, 1.15), 0, 0, .009, [.11,.078,.05], 0);
    const afar = postures(parts.splice(0)), figure = new Map([geoP, seated].map((body, i) => [body, thin(body, [{ geometry: afar[i], err: .04 }])]));
    const pMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    // Share the posed silhouette with the directional shadow pass.
    const poseCrowd = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('void main() {', 'attribute float aShirt, seatedOffset, armSide;\nvoid main() {')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            // Bend arms about the shoulders, and lean seated spectators forward.
            vec3 pose = instanceMatrix[3].xyz;
            float variation = fract(dot(pose.xz, vec2(.371,.753)));
            float h = position.y + seatedOffset;
            float gesture = fract(dot(pose.xz,vec2(.914,.183)));
            float sway = fract(dot(pose.xz,vec2(.213,.643))) - .5;
            if (armSide != 0.) {
              float reach = max(0.,1.29-h);
              // Resting, hands on hips, camera at eye level, one arm raised.
              bool cameraPose = variation > .64 && variation < .82;
              float lead = armSide * sign(sway);
              float bend = cameraPose ? 1.26 : (variation > .82 && lead > 0. ?
                1.95 + .83*gesture : .52*gesture - .21 + .24*lead);
              float elbow = min(reach,.255), wrist = reach-elbow;
              float flex = cameraPose ? 2.79 : bend + .18 +
                (variation < .36 ? 1.4*gesture : .37*gesture) + seatedOffset*.94;
              transformed.y += reach - elbow*cos(bend) - wrist*cos(flex);
              transformed.z += elbow*sin(bend) + wrist*sin(flex);
              transformed.x += armSide * (.19 * elbow - (cameraPose ? .64 : .34) * wrist);
            }
            float torso = max(0.,h-.82);
            transformed.x += sway*.25*torso;
            transformed.z += (gesture-.42+seatedOffset*.85)*.32*torso;
            transformed.y += .24*sway*position.x*smoothstep(.83,1.22,h);
            transformed.x *= 1. + .24*(variation-.5)*smoothstep(.8,1.18,h);
            float style = fract(dot(pose.xz,vec2(.53,.83)));
            transformed.x += (style-.5)*.36*max(0.,h-1.32);
            if (h < .77 && seatedOffset == 0.) {
              float stride = sign(position.x) * (.77-h);
              transformed.x += stride * .11 * variation;
              transformed.z += stride * (style-.5)*.36;
            }
            if (h > 1.55 && position.z < .01)
              transformed.y -= .13 * smoothstep(.62,.95,style);
          #endif`);
    };
    const peopleDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    peopleDepth.onBeforeCompile = poseCrowd;
    pMat.onBeforeCompile = (sh) => {
      poseCrowd(sh);
      sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n #ifdef USE_INSTANCING_COLOR\n vColor.xyz = color.xyz * mix(vec3(.48 + .65 * fract(dot(instanceMatrix[3].xz, vec2(.79,.12)))), instanceColor.xyz, aShirt);\n if (position.y + seatedOffset > 1.55 && color.r < .2) vColor.xyz *= .32 + 3.1 * fract(dot(instanceMatrix[3].xz,vec2(.11,.23)));\n vColor.xyz *= .49 + .51 * smoothstep(.0,1.24,position.y);\n #endif');
    };
    pMat.customProgramCacheKey = () => 'photo-spectators';
    // Accessories use the same shoulder, hip and head deformation as the body.
    const crowdDetail = new Map();
    if (quality.level !== 'low') for (const body of [geoP, seated]) {
      const start = parts.length, offset = body === seated ? .40 : 0;
      for (const side of [-1,1]) {
        part(new THREE.BoxGeometry(.139,.092,.248), side*.09,.046,.048+offset,[.042,.039,.035],0);
        part(new THREE.SphereGeometry(.044,5,3),side*.206,.762-offset,0,skinC,0,side);
        part(new THREE.SphereGeometry(.025,4,3),side*.098,1.504-offset,.004,skinC,0);
        part(new THREE.BoxGeometry(.057,.024,.028),side*.046,1.519-offset,.118,[.033,.025,.02],0);
      }
      part(new THREE.CylinderGeometry(.084,.105,.046,8),0,1.354-offset,0,[.56,.55,.53],1);
      part(new THREE.SphereGeometry(.028,4,3),0,1.486-offset,.123,skinC,0);
      const details = mergeGeometries(parts.splice(start));
      const offsets = new Float32Array(details.attributes.position.count).fill(offset);
      details.setAttribute('seatedOffset', new THREE.BufferAttribute(offsets,1));
      crowdDetail.set(body,addDetail(details,pMat,36,96));
    }
    const shirts = [0xf2f2ee, 0x1d2b4a, 0xc0392b, 0x2e6da4, 0x222222, 0xe8c547, 0x7a8a99, 0x3d7a4a, 0xd96f2b, 0xb7c4cf, 0x8e2b56, 0xefe4c8];
    const parasolCols = [0xd63a2f, 0x2c6fb7, 0xf0c53a, 0xf4f4f0, 0x2f8a55];
    const R = rand(7311), col = new THREE.Color(), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc3 = new THREE.Vector3(), p3 = new THREE.Vector3();
    const galv = photoSteelMaterial(0xa9aeb1, { galvanised: true }), deck = photoConcrete(0x8d8c86);
    const tarp = new THREE.MeshStandardMaterial({ color: 0x2f4a3a, roughness: 0.9, side: THREE.DoubleSide });
    const camBody = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.45, metalness: 0.3 });
    const opSuit = new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.8 });
    const tvTower = () => {
      const g = new THREE.Group(), add = (geo, mat, x, y, z, rx = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = quality.level === 'high'; m.receiveShadow = true; g.add(m); return m; };
      const H5 = 5.2, leg = new THREE.CylinderGeometry(0.045, 0.045, H5, 8);
      for (const x of [-1, 1]) for (const z of [-1, 1]) { add(leg, galv, x, H5 / 2, z); add(new THREE.BoxGeometry(0.4, 0.3, 0.4), deck, x, 0.05, z); }
      const diag = Math.hypot(2, 2.6), ang = Math.atan2(2, 2.6), br = new THREE.CylinderGeometry(0.025, 0.025, diag, 6), hz = new THREE.CylinderGeometry(0.03, 0.03, 2, 6);
      for (let b = 0; b < 2; b++) {
        const y = 1.3 + b * 2.6, sgn = b ? 1 : -1;
        add(br, galv, 0, y, 1, 0, sgn * ang); add(br, galv, 0, y, -1, 0, -sgn * ang);
        add(br, galv, 1, y, 0, sgn * ang, 0); add(br, galv, -1, y, 0, -sgn * ang, 0);
        for (const z of [-1, 1]) { add(hz, galv, 0, b * 2.6 + 2.6, z, 0, Math.PI / 2); add(hz, galv, z, b * 2.6 + 2.6, 0, Math.PI / 2, 0); }
      }
      add(new THREE.BoxGeometry(2.5, 0.08, 2.5), deck, 0, H5 + 0.04, 0);
      for (const y of [H5 + 0.55, H5 + 1.05]) for (const [x, z, w, d] of [[0, 1.22, 2.5, 0.04], [0, -1.22, 2.5, 0.04], [1.22, 0, 0.04, 2.5], [-1.22, 0, 0.04, 2.5]]) add(new THREE.BoxGeometry(w, 0.05, d), galv, x, y, z);
      for (const x of [-1.2, 1.2]) for (const z of [-1.2, 1.2]) add(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 6), galv, x, H5 + 1.15, z);
      add(new THREE.BoxGeometry(2.7, 0.05, 2.7), tarp, 0, H5 + 2.3, 0, -0.06, 0);
      // ladder up the back
      for (const x of [-0.22, 0.22]) add(new THREE.CylinderGeometry(0.02, 0.02, H5, 6), galv, x, H5 / 2, -1.12);
      for (let y = 0.3; y < H5; y += 0.3) add(new THREE.CylinderGeometry(0.015, 0.015, 0.44, 5), galv, 0, y, -1.12, 0, Math.PI / 2);
      // camera on a tripod (lens toward the track, +Z) and its operator
      for (let k = 0; k < 3; k++) { const a = k * 2.094; add(new THREE.CylinderGeometry(0.015, 0.015, 1.2, 5), galv, Math.sin(a) * 0.22, H5 + 0.62, 0.3 + Math.cos(a) * 0.22, Math.cos(a) * 0.35, -Math.sin(a) * 0.35); }
      add(new THREE.BoxGeometry(0.3, 0.32, 0.56), camBody, 0, H5 + 1.36, 0.32);
      add(new THREE.CylinderGeometry(0.08, 0.09, 0.42, 12), camBody, 0, H5 + 1.38, 0.78, Math.PI / 2, 0);
      add(new THREE.BoxGeometry(0.3, 0.75, 0.2), jeansMat, 0.05, H5 + 0.45, -0.35);
      add(new THREE.BoxGeometry(0.4, 0.6, 0.24), opSuit, 0.05, H5 + 1.12, -0.32);
      add(new THREE.OctahedronGeometry(0.12, 1), skinMat, 0.05, H5 + 1.56, -0.3);
      return g;
    };
    const jeansMat = new THREE.MeshStandardMaterial({ color: 0x232733, roughness: 0.85 }), skinMat = new THREE.MeshStandardMaterial({ color: 0xa8806a, roughness: 0.7 });
    const parasol = new THREE.ConeGeometry(1.15, 0.38, 10, 1, true); parasol.translate(0, 2.05, 0);
    const pPole = new THREE.CylinderGeometry(0.02, 0.02, 2.1, 5); pPole.translate(0, 1.05, 0);
    for (const b of banks) {
      const wall = b.side > 0 ? track.wallL : track.wallR, list = [];
      const n0 = Math.round(b.half / ds);
      for (let k = -n0; k <= n0; k += Math.max(1, Math.round(0.95 / ds))) {
        const i = (b.i + k + N) % N, edge = 1 - sm(b.half - 25, b.half, Math.abs(k) * ds);
        for (let e = 9; e < 30; e += 1.15) {
          // Leave gaps between small groups along the spectator bank.
          const group = Math.sin(k * ds * .94 + e * .41) * Math.cos(e * 1.37 - k * ds * .21);
          const dens = (.35 + .95 * sm(-.45, .38, group)) * (quality.level === 'low' ? 0.5 : 1) * (e < 14 ? 0.88 : e < 21 ? 0.5 : 0.22) * edge * (0.55 + 0.9 * Math.max(0, Math.sin(k * 0.05 + e * 0.3 + b.i)) ** 2);
          if (R() > dens) continue;
          const d = b.side * (wall[i] + tOff(b.side, i) + e + (R() - 0.5) * 0.9);
          const x = track.x[i] + track.lx[i] * d + (R() - 0.5) * 0.6, z = track.z[i] + track.lz[i] * d + (R() - 0.5) * 0.6;
          const sit = R() < .33 + .23 * group;
          // Stagger successive rows along the track tangent.
          const shift = .68*Math.sin(e*1.92 + k*.41) + .32*Math.sin(e*31.7 + k*5.3);
          const px = x + shift*track.lz[i], pz = z - shift*track.lx[i];
          const yaw = Math.atan2(-b.side * track.lx[i], -b.side * track.lz[i]) + (R() - 0.5) * 0.9;
          list.push([px, groundAt(px, pz) - .02, pz, yaw + .27*group, 0.82 + R() * 0.29, sit, Math.floor((k + n0) / (2 * n0 + 1) * 4)]);
        }
        if (k % Math.round(14 / ds) === 0 && R() < 0.55) {   // a few parasols on the top of the bank
          const d = b.side * (wall[i] + tOff(b.side, i) + 22 + R() * 5);
          const x = track.x[i] + track.lx[i] * d, z = track.z[i] + track.lz[i] * d, y = groundAt(x, z);
          const um = new THREE.Mesh(parasol, new THREE.MeshStandardMaterial({ color: parasolCols[Math.floor(R() * parasolCols.length)], roughness: 0.8, side: THREE.DoubleSide }));
          um.position.set(x, y, z); um.castShadow = quality.level === 'high'; props.add(um);
          const pl = new THREE.Mesh(pPole, galv); pl.position.set(x, y, z); props.add(pl);
        }
      }
      for (const body of [geoP, seated]) {
        const group = list.filter(p => p[5] === (body === seated));
        const blocks = [0, 1, 2, 3].map((b) => group.filter((p) => p[6] === b)).map((g) => g.length && figure.get(body)(new THREE.InstancedMesh(null, pMat, g.length))), seat = [0, 0, 0, 0];
        group.forEach((p, k) => {
          const im = blocks[p[6]], n = seat[p[6]]++;
          q4.setFromAxisAngle(up, p[3]);
          const width = p[4] * (1.01 + .17 * Math.sin(k * 73.4));
          m4.compose(p3.set(p[0], p[1], p[2]), q4, sc3.set(width, p[4], width)); im.setMatrixAt(n, m4);
          im.setColorAt(n, col.setHex(shirts[Math.floor(R() * shirts.length)]).multiplyScalar(0.54 + R() * 0.37));
        });
        for (const im of blocks) if (im) {
          im.customDepthMaterial = peopleDepth;
          im.castShadow = quality.level === 'high'; im.receiveShadow = true; im.computeBoundingSphere(); props.add(im);
          crowdDetail.get(body)?.(im);
        }
      }
      // keep trees off the bank
      for (let k = -n0 - Math.round(30 / ds); k <= n0 + Math.round(30 / ds); k += Math.round(12 / ds)) {
        const i = (b.i + k + N) % N, d = b.side * (wall[i] + tOff(b.side, i) + 22);
        propKeepOut.push({ x: track.x[i] + track.lx[i] * d, z: track.z[i] + track.lz[i] * d, r: 21 });
      }
      // a TV camera tower just before the bank, looking across the bend
      {
        const i = (b.i - n0 - Math.round(16 / ds) + N) % N, d = b.side * (wall[i] + tOff(b.side, i) + 6);
        const x = track.x[i] + track.lx[i] * d, z = track.z[i] + track.lz[i] * d;
        const face = Math.atan2(track.x[b.i] - x, track.z[b.i] - z);
        const t = tvTower(); t.position.set(x, groundAt(x, z), z); t.rotation.y = face; props.add(t);
        propKeepOut.push({ x, z, r: 6 });
      }
    }
  }
  // Paddock fitting above can still move ground vertices. Bound only the final grid.
  if (groundMesh) {
    scene.remove(groundMesh);
    scene.add(new Quilt(groundGeo, tiles(groundGeo), sewn(groundMesh.material), { order: 5, depth: groundMesh.castShadow ? shade : null }));
  }
  // distance boards before heavy braking zones
  if (!hwy && !touge) {
    let acc = 0;
    // real-world layouts have no segment list: derive [S, len] / [A, R, deg] pieces from the curvature profile
    const segs = track.layout.segments || (() => {
      const out = []; let i0 = 0, kind = Math.abs(track.k[0]) < 1 / 400 ? 'S' : 'A';
      const push = (a, b, kd) => {
        const len = (b - a) * ds; if (len <= 0) return;
        if (kd === 'S') out.push(['S', len]);
        else { let ang = 0; for (let j = a; j < b; j++) ang += track.k[j] * ds; const aa = Math.max(Math.abs(ang), 1e-3); out.push(['A', len / aa, Math.sign(ang || 1) * aa * 180 / Math.PI]); }
      };
      for (let i = 1; i < N; i++) { const kd = Math.abs(track.k[i]) < 1 / 400 ? 'S' : 'A'; if (kd !== kind) { push(i0, i, kind); i0 = i; kind = kd; } }
      push(i0, N, kind);
      return out;
    })();
    const marks = [150, 100, 50], boardMat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, map: canvasTex(384, 128, (g, w, h) => {
      for (const n of marks) {
        g.fillStyle = '#fff'; g.fillRect(0, 0, h, h);
        g.fillStyle = '#111'; g.font = 'bold 60px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), h / 2, h / 2 + 4);
        g.strokeStyle = '#111'; g.lineWidth = 6; g.strokeRect(3, 3, h - 6, h - 6);
        g.translate(h, 0);
      }
    }, false) });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x777777 });
    for (let k = 0; k < segs.length; k++) {
      const sg = segs[k];
      const len = sg[0] === 'S' ? sg[1] : sg[1] * Math.abs(sg[2] * Math.PI / 180);
      if (sg[0] === 'A' && k > 0 && segs[k - 1][0] === 'S' && segs[k - 1][1] > 180 && sg[1] < 100) {
        const outside = sg[2] < 0 ? 1 : -1; // right turn -> outside is left
        for (const dist of marks) {
          const s = acc - dist;
          const i = Math.round(((s % track.length) + track.length) % track.length / ds);
          const d = outside * (track.hw[i] + 3.5);
          const p = poseFrame(s, d);
          const board = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), boardMat), uv = board.geometry.attributes.uv;
          for (let v = 0; v < 4; v++) uv.setX(v, (marks.indexOf(dist) + uv.getX(v)) / 3);
          board.position.set(p.x, p.y + 1.3, p.z); board.rotation.y = p.yaw + Math.PI; board.castShadow = true;
          props.add(board);
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.7), postMat);
          post.position.set(p.x, p.y + 0.35, p.z); props.add(post);
        }
      }
      acc += len;
    }
  }
  // Every prop is in place: a few hundred small meshes become one per material.
  scene.add(...stitch(props));
  // trees: instanced crossed-quad billboards (painted conifer / broadleaf atlas), spatially chunked
  let addTrees = null;
  {
    const count = hwy || touge ? 0 : (quality.level === 'high' ? 3200 : quality.level === 'mid' ? 2000 : 900) * (photoTex.ready ? 2.5 : 1);
    // 4 painted impostors (2 Japanese cedar, 2 broadleaf), 256x512 each; light comes from the upper left.
    const atlas = canvasTex(1024, 512, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const R = rand(77);
      if (sugoGround || suzukaFull) { paintWoodlandAtlas(g, w, h, R); return; }
      const blob = (x, y, rx, ry, col) => { g.fillStyle = col; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); };
      const cedar = (ox, seed) => {
        const cx = ox + 128, top = 18 + seed * 20, base = h - 70;
        g.fillStyle = '#3b2a1e'; g.fillRect(cx - 6, base - 40, 12, h - base + 40);
        g.fillStyle = '#5a4330'; g.fillRect(cx - 6, base - 40, 4, h - base + 40);
        // tiers of drooping needle clumps
        for (let y = top; y < base; y += 5) {
          const t = (y - top) / (base - top);
          const half = 12 + Math.pow(t, 0.85) * 82 * (0.85 + R() * 0.3);
          const n = Math.floor(half / 3.2);
          for (let k = 0; k < n; k++) {
            const side = R() < 0.5 ? -1 : 1, rx = R() * half;
            const x = cx + side * rx, yy = y + rx * 0.18 + (R() - 0.5) * 6;
            const lit = 0.5 + 0.5 * (-side * 0.6 + (1 - rx / half) * 0.2 - t * 0.3) + (R() - 0.5) * 0.35;
            const l = 13 + lit * 17, hue = 135 + R() * 18;
            blob(x, yy, 4 + R() * 5, 2 + R() * 2.5, `hsl(${hue},${32 + R() * 12}%,${l}%)`);
          }
        }
      };
      const broadleaf = (ox, seed) => {
        const cx = ox + 128, base = h - 6;
        g.strokeStyle = '#43332a'; g.lineCap = 'round';
        g.lineWidth = 13; g.beginPath(); g.moveTo(cx, base); g.lineTo(cx - 4, base - 190); g.stroke();
        g.lineWidth = 6;
        for (let k = 0; k < 6; k++) { const a = -Math.PI / 2 + (R() - 0.5) * 1.8; g.beginPath(); g.moveTo(cx - 3, base - 150 - k * 8); g.lineTo(cx + Math.cos(a) * 80, base - 190 + Math.sin(a) * 80); g.stroke(); }
        const clumps = [];
        for (let k = 0; k < 9; k++) clumps.push([cx + (R() - 0.5) * 110, 120 + seed * 25 + R() * 190, 34 + R() * 30]);
        clumps.sort((p, q) => q[1] - p[1]);
        for (const [x0, y0, r0] of clumps) {
          for (let k = 0; k < 420; k++) {
            const a = R() * 6.283, rr = Math.sqrt(R()) * r0;
            const x = x0 + Math.cos(a) * rr, y = y0 + Math.sin(a) * rr * 0.85;
            const nx = Math.cos(a) * rr / r0, ny = Math.sin(a) * rr / r0;
            const lit = 0.45 + 0.4 * (-nx * 0.55 - ny * 0.65) + (R() - 0.5) * 0.35;
            blob(x, y, 2.5 + R() * 3, 2 + R() * 2.2, `hsl(${88 + R() * 30 + seed * 10},${34 + R() * 16}%,${12 + lit * 26}%)`);
          }
        }
      };
      cedar(0, 0); cedar(256, 1); broadleaf(512, 0); broadleaf(768, 1);
    }, false);
    atlas.anisotropy = 4;
    const quad = (u0) => {
      const geo = new THREE.BufferGeometry();
      const P = [], U = [], I = [];
      for (let k = 0; k < 2; k++) {
        const ang = k * Math.PI / 2, cx = Math.cos(ang) * 0.5, cz = Math.sin(ang) * 0.5, base = P.length / 3;
        P.push(-cx, 0, -cz, cx, 0, cz, cx, 1, cz, -cx, 1, -cz);
        U.push(u0, 0, u0 + 0.25, 0, u0 + 0.25, 1, u0, 1);
        I.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      if (photoTex.ready) {
        // photographed impostors carry their own baked normals: give each card its true facing
        const Nn = []; for (let k = 0; k < 2; k++) { const ang = k * Math.PI / 2; for (let v = 0; v < 4; v++) Nn.push(-Math.sin(ang), 0, Math.cos(ang)); }
        if (quality.level !== 'low') {
          // Sloped canopy closes the cross from above. Reuse the leafy
          // region of the atlas, including the gaps between branches.
          const pine = u0 < .5, top = pine ? .84 : .91, base = pine ? .48 : .61;
          const radius = pine ? .32 : .42;
          P.push(0,top,0); U.push(u0+.125,.67); Nn.push(0,1,0);
          for (let i=0; i<4; i++) {
            const a = i*Math.PI/2 + .38, x = Math.cos(a), z = Math.sin(a);
            P.push(radius*x,base+.046*x,radius*z);
            U.push(u0+.125+.119*x,.675+.294*z);
            Nn.push(.6*x,.8,.6*z);
            I.push(8,9+(i+1)%4,9+i);
          }
        }
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
      } else geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(P.length).fill(0).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
      geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      geo.setIndex(I);
      return geo;
    };
    const PT = photoTex.ready ? photoTex.trees : null;
    const mat = PT ? new THREE.MeshStandardMaterial({ map: PT.map, normalMap: PT.normal, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.72, alphaToCoverage: quality.level === 'high' })
      : new THREE.MeshStandardMaterial({ map: atlas, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, alphaToCoverage: quality.level === 'high' });
    if (PT) {
      // conifer needles in the photo are a sunlit olive; shade them toward a Japanese cedar green.
      mat.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          float crown = smoothstep(.06, .9, vMapUv.y);
          diffuseColor.rgb *= vMapUv.x < 0.5 ? vec3(.38,.54,.40) : vec3(.68,.85,.58);
          diffuseColor.rgb *= mix(vec3(.49,.57,.62), vec3(1.28,1.22,1.02), crown);
          float rim = abs(fract(vMapUv.x * 4.) - .5);
          // Trim the photographed soil at the foot of each trunk.
          diffuseColor.a *= max(smoothstep(-.01,.11,vMapUv.y), 1. - smoothstep(.025,.084,rim));
          diffuseColor.rgb *= .74 + .46 * smoothstep(.09, .46, rim);
          diffuseColor.rgb *= mix(vec3(.67,.77,.91), vec3(1.14,1.1,1.), crown);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(.85, .64, smoothstep(.018, .16, diffuseColor.g));`);
      };
      mat.customProgramCacheKey = () => 'photo-trees';
    }
    if (sugoGround || suzukaFull) {
      // These texture cards represent up-lit crowns even on their back faces.
      mat.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
          '#include <normal_fragment_begin>\n normal *= faceDirection; nonPerturbedNormal = normal;');
      };
      mat.customProgramCacheKey = () => sugoGround ? 'sugo-woodland-crown' : 'suzuka-woodland-crown';
    }
    const shadeTree = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, renderer) => {
      shadeTree.call(mat, sh, renderer);
      if (PT) {
        // A shared rounded envelope keeps light continuous across intersecting cards.
        sh.vertexShader = 'varying vec3 vCrown;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 radial = vec3(position.x, (position.y - (uv.x < .5 ? .53 : .66))*.54, position.z);
          vCrown = mat3(modelViewMatrix) * mat3(instanceMatrix) * radial / max(.01,length(instanceMatrix[0].xyz));`);
        sh.fragmentShader = 'varying vec3 vCrown;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec3 envelope = normalize(vCrown + viewMatrix[1].xyz*.055 + normalize(vViewPosition)*.19);
          vec3 leafNormal = normal;
          normal = normalize(mix(leafNormal,envelope,.54));
          // A coarser alpha mip estimates neighbouring leaf coverage without
          // blurring the cutout. Suppress transmission through bare trunks.
          float foliage = smoothstep(.12,.42,vMapUv.y);
          float density = ${quality.level === 'high' ? 'texture2D(map,vMapUv,2.5).a' : 'diffuseColor.a*.74'};
          float core = 1. - smoothstep(.035,.36,length(vCrown));
          float depthLeaf = saturate(.56*core+.65*density-.15*vMapUv.y);
          float thinLeaf = foliage*(1.-depthLeaf*.87)*(vMapUv.x < .5 ? .62 : 1.);
          diffuseColor.rgb *= mix(vec3(1.09),vec3(.68,.74,.81),depthLeaf);`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
            // Reuse the shadowed, cloud-filtered sun evaluated by Three.
            vec3 leafSun = directionalLights[0].direction;
            float againstSun = saturate(dot(-geometryViewDir,leafSun));
            float underside = saturate(.46-.54*dot(leafNormal,leafSun));
            float exposureLeaf = smoothstep(-.68,.58,dot(envelope,leafSun));
            float forwardLeaf = pow(againstSun,4.);
            float throughLeaf = thinLeaf*(.06+.27*underside+.57*forwardLeaf);
            reflectedLight.directDiffuse *= .76+.32*exposureLeaf;
            reflectedLight.indirectDiffuse *= mix(vec3(1.),vec3(.72,.81,.94),depthLeaf);
            reflectedLight.directDiffuse += directLight.color*diffuseColor.rgb
              * vec3(1.19,1.23,.63)*throughLeaf*(.6+.4*exposureLeaf);
          #endif`);
      }
      windShader(sh);
    };
    const R = rand(5);
    const items = [[], [], [], []];
    if (sugoGround) {
      // Relocate the same maximum count into seeded pockets; existing exclusions still win.
      const stems = new Map(), spacing = 4.2;
      const id = (a, b) => a + ',' + b;
      let rawCount = 0;
      for (let attempts = 0; rawCount < count && attempts < count * 34; attempts++) {
        const i = Math.floor(R() * N), side = R() < 0.5 ? 1 : -1;
        const wall = side > 0 ? track.wallL[i] : track.wallR[i];
        const setback = 8 + Math.pow(R(), 1.13) * 280, d = side * (wall + setback);
        const x = track.x[i] + track.lx[i] * d, z = track.z[i] + track.lz[i] * d;
        if (R() > woodlandProbability(woodlandCover(x, z), setback) || seaK(z) > 0.05) continue;
        const a = Math.floor(x / spacing), b = Math.floor(z / spacing);
        let space = true;
        for (let dz = -1; dz <= 1 && space; dz++) for (let dx = -1; dx <= 1 && space; dx++)
          for (const [sx, sz] of stems.get(id(a + dx, b + dz)) || [])
            if ((sx - x) ** 2 + (sz - z) ** 2 < spacing * spacing) { space = false; break; }
        if (!space) continue;
        const q = nearest(x, z), w = q.d >= 0 ? track.wallL[q.i] : track.wallR[q.i];
        if (Math.abs(q.d) < w + 6 || (inPaddock(q.s, 20) && Math.abs(q.d) < 80) || nearProp(x, z)) continue;
        const mix = woodlandSpecies(x, z);
        const type = R() < 0.19 + mix * mix * 0.69 ? (R() < 0.62 ? 0 : 1) : (R() < 0.50 ? 2 : 3);
        const height = (type < 2 ? 15.5 : 12) * (0.69 + R() * 0.64);
        const crown = (type < 2 ? 0.48 : 0.76) * (0.87 + R() * 0.26);
        items[type].push([x, groundAt(x, z) - 0.2, z, height, R() * Math.PI * 2, crown]);
        const k = id(a, b);
        if (!stems.has(k)) stems.set(k, []);
        stems.get(k).push([x, z]);
        rawCount++;
      }
      // A restrained second height layer at organic woodland edges only, behind
      // barriers. Small broadleaf crowns reuse the same atlas/instancing batches.
      const Q = rand(181), cap = Math.floor(count * 0.085);
      let understory = 0;
      for (let attempt = 0; understory < cap && attempt < cap * 26; attempt++) {
        const i = Math.floor(Q() * N), side = Q() < 0.5 ? -1 : 1;
        const d = side * ((side < 0 ? track.wallR[i] : track.wallL[i]) + 8 + Q() ** 2 * 76);
        const x = track.x[i] + track.lx[i] * d, z = track.z[i] + track.lz[i] * d;
        const density = woodlandCover(x, z);
        if (density < 0.44 || density > 0.62 || Q() > 0.54) continue;
        const q = nearest(x, z), w = q.d >= 0 ? track.wallL[q.i] : track.wallR[q.i];
        if (Math.abs(q.d) < w + 4 || (inPaddock(q.s, 20) && Math.abs(q.d) < 80) || nearProp(x, z)) continue;
        const cluster = Q() < 0.57 ? 2 : 3;
        items[cluster].push([x, groundAt(x, z) - 0.10, z, 1.6 + Q() ** 1.8 * 2.3, Q() * 2 * Math.PI, 0.87 + Q() * 0.52]);
        understory++;
      }
    } else if (suzukaFull) {
      const groves = suzukaWoodland(track, count, R, nearest, inPaddock,
        (x, z, q) => groundAt ? groundAt(x, z) : terrainY(x, z, q));
      for (let i = 0; i < items.length; i++) items[i] = groves[i];
    } else {
      let tries = 0, n = 0;
      while (n < count && tries < count * 30) {
        tries++;
        const i = Math.floor(R() * N);
        const side = R() < 0.5 ? 1 : -1;
        const wall = side > 0 ? track.wallL[i] : track.wallR[i];
        const d = side * (wall + 7 + Math.pow(R(), 1.4) * 260);
        const x = track.x[i] + track.lx[i] * d, z = track.z[i] + track.lz[i] * d;
        const q2 = nearest(x, z);
        const w2 = q2.d >= 0 ? track.wallL[q2.i] : track.wallR[q2.i];
        if (Math.abs(q2.d) < w2 + 6) continue;
        if (inPaddock(q2.s, 20) && Math.abs(q2.d) < 80) continue;   // keep the paddock clear
        if (nearProp(x, z)) continue;
        if (seaK(z) > 0.05) continue;                               // no trees on the beach
        const y = (groundAt ? groundAt(x, z) : terrainY(x, z, q2)) - 0.2;
        const type = R() < 0.6 ? (R() < 0.5 ? 0 : 1) : (R() < 0.5 ? 2 : 3);
        const sc = (type < 2 ? 17 : 11) * (0.7 + R() * 0.55);
        items[type].push([x, y, z, sc, R() * 6.28]);
        n++;
      }
    }
    // Curved branch fans use only the upper foliage of the existing atlas.
    const nearTrees = [];
    if (PT && quality.level !== 'low') for (let t=0; t<4; t++) {
      const fans = [];
      for (let j=0; j<3; j++) {
        const fan = new THREE.PlaneGeometry(1,1,4,2);
        const { position, uv } = fan.attributes;
        for (let k=0; k<position.count; k++) {
          const x = position.getX(k), v = uv.getY(k);
          const base = (t<2 ? .26 : .40) + .072*j;
          position.setXYZ(k,x*(.96-.09*j),base+(.94-base)*v-.08*x*x,
            (.17-.54*x*x)*(1.-.8*v));
          uv.setXY(k,(t+.012+.976*uv.getX(k))*.25,.34+.65*v);
        }
        fan.rotateY(.64+j*2.11);
        fan.computeVertexNormals();
        fans.push(fan);
      }
      nearTrees[t] = addDetail(mergeGeometries(fans),mat,84,64);
    }
    addTrees = (items) => {
      const woods = [], shades = [];
      if (lightField) {
        for (const group of items) for (const [x,,z,h] of group) lightField.tree(x,z,h);
        lightField.map.needsUpdate = true;
      }
      const treeTint = new THREE.Color();
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      for (let t = 0; t < 4; t++) {
        const geo = quad(t * 0.25);
        // chunk by position grid so frustum culling works
        const chunks = new Map();
        for (const it of items[t]) { const key = Math.floor(it[0] / 250) + ',' + Math.floor(it[2] / 250); if (!chunks.has(key)) chunks.set(key, []); chunks.get(key).push(it); }
        for (const list of chunks.values()) {
          const im = new THREE.InstancedMesh(geo, mat, list.length);
          list.forEach((it, k) => {
            pv.set(it[0], it[1], it[2]);
            q.setFromAxisAngle(up, it[4]);
            const width = it[3] * (it[5] ?? (PT ? (t >= 2 ? 0.95 : 0.6) : 0.5));
            // Vary the crown in both axes while keeping the trunk rooted.
            const spread = PT ? Math.sin(it[0] * 2.13 + it[2] * 1.79) : 0;
            const rise = PT ? .13*Math.sin(it[0]*.075+it[2]*.11) + .09*spread : 0;
            sv.set(width * (1 + .23 * spread), it[3]*(1+rise), width * (1 - .16 * spread));
            m4.compose(pv, q, sv);
            if (PT) m4.elements[4] += .042 * spread * it[3];
            im.setMatrixAt(k, m4);
            if (PT) {
              const hue = Math.sin(it[0] * .14 + it[2] * .31);
              im.setColorAt(k, treeTint.setRGB(.96 + .16*hue, .97 + .09*hue, .91 - .09*hue));
            }
          });
          im.computeBoundingSphere(); im.castShadow = quality.level !== 'low'; im.receiveShadow = quality.level === 'high';
          woods.push(im);
          nearTrees[t]?.(im);
        }
      }
      // soft ground shadow / occlusion under every tree (the shadow map only covers the area around the car)
      {
        const st = canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,0.4)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.15)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, false);
        const sg = new THREE.PlaneGeometry(1, 1); sg.rotateX(-Math.PI / 2);
        const sm = new THREE.MeshBasicMaterial({ map: st, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
        const all = items.flat();
        const chunks = new Map();
        for (const it of all) { const key = Math.floor(it[0] / 250) + ',' + Math.floor(it[2] / 250); if (!chunks.has(key)) chunks.set(key, []); chunks.get(key).push(it); }
        // offset a little away from the sun (late-afternoon light from the north-west)
        for (const list of chunks.values()) {
          const im = new THREE.InstancedMesh(sg, sm, list.length);
          list.forEach((it, k) => { pv.set(it[0] + it[3] * 0.14, it[1] + 0.25, it[2] - it[3] * 0.08); q.identity(); sv.set(it[3] * 0.62, 1, it[3] * 0.62); m4.compose(pv, q, sv); im.setMatrixAt(k, m4); });
          shades.push(im);
        }
      }
      if (woods.length) scene.add(plant(woods), plant(shades, { most: 160, reach: 160, sway: 0, order: -1, sort: false }));
    };
    addTrees(items);
    if (groveSites.length && PT) {
      // A single batch for distant stands. No shadow or reflection passes.
      const rng = rand(2741), budget = quality.level === 'high' ? 6800 : quality.level === 'mid' ? 3900 : 1600;
      // Fold the grove around a raised centre spine so it keeps volume
      // even edge-on. Keep the original two triangles on low.
      const card = new THREE.PlaneGeometry(1, 1, quality.level === 'low' ? 1 : 2);
      card.translate(0, .5, 0);
      const verts = card.attributes.position;
      for (let i=0; i<verts.count; i++) {
        if (verts.getX(i) === 0) verts.setZ(i,.25 + .09*verts.getY(i));
      }
      // Bake the overlapping crowns once, still one texture lookup.
      const size = quality.level === 'low' ? 128 : 256;
      const groveMap = canvasTex(8*size, size, ctx => {
        const image = PT.map.image, cell = image.width / 4, random = rand(723);
        for (let slot=0; slot<8; slot++) {
          ctx.save();
          ctx.translate(slot*size, 0);
          ctx.scale(size, size);
          ctx.beginPath(); ctx.rect(0,0,1,1); ctx.clip();
          for (let j=0; j<8; j++) {
            const species = j < 3 && random() < .72 ? slot%4 : Math.floor(4*random());
            const peak = (slot*5)%3;
            const height = j === peak ? .99 : j < 3 ? .56+.36*random() : .22+.46*random();
            const width = height * (species < 2 ? .31 : .53) * (.83+.42*random());
            const center = j < 3 ? .24 + .26*j + (random()-.5)*.11 : .13 + .74*random();
            ctx.drawImage(image, cell*species, 0, cell, image.height,
              center - width*.5, 1-height, width, height*1.04);
          }
          ctx.restore();
        }
      }, false);
      groveMap.anisotropy = 2;
      const leaves = new THREE.MeshBasicMaterial({ map: groveMap, alphaTest: .46, side: THREE.DoubleSide });
      leaves.onBeforeCompile = sh => {
        windShader(sh);
        sh.uniforms.groveSun = { value: sun || new THREE.Vector3(0,1,0) };
        sh.vertexShader = 'uniform vec3 groveSun; varying float vEdgeLight, vBackLight;\n' +
          sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
          vEdgeLight = dot(normalize(instanceMatrix[0].xyz),groveSun) * (uv.x*2.-1.);
          float alignment = saturate(dot(normalize(instanceMatrix[3].xyz-cameraPosition),groveSun));
          vBackLight = alignment*alignment*alignment*alignment;
          float species = floor(8. * fract(dot(instanceMatrix[3].xz, vec2(.132,.217))));
          vMapUv.x = (species + mix(.011,.989,vMapUv.x)) * .125;`);
        sh.fragmentShader = 'varying float vEdgeLight, vBackLight;\n' +
          sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          float top = smoothstep(.21,.82,vMapUv.y + .26*vEdgeLight);
          float sun = 1.;
          #ifdef COURSE_CLOUDS
            sun = courseSunlight();
          #endif
          // At distance the atlas already filters groups of leaves together.
          float fringe = 1.-smoothstep(.46,.99,diffuseColor.a);
          float opening = saturate(.58*top+.31*fringe+.29*vEdgeLight);
          vec3 skylight = mix(vec3(.12,.18,.28),vec3(.27,.33,.39),opening);
          vec3 transmission = vec3(1.24,1.31,.62)*opening*(.21+.89*vBackLight);
          diffuseColor.rgb *= skylight + sun * (transmission +
            mix(vec3(.045),vec3(1.86,1.61,1.15),top) * (.93+.45*vEdgeLight));`);
      };
      const batch = new THREE.InstancedMesh(card, leaves, budget);
      const sun = scene.userData.look?.sunDir;
      const colors = groundGeo.attributes.color;
      const stride = groundGeo.parameters.widthSegments + 1;
      const pos = groundGeo.attributes.position, matrix = new THREE.Matrix4(), tint = new THREE.Color();
      const scale = new THREE.Vector3();
      let used = 0;
      const margins = [];
      while (used < budget && groveSites.length) {
        const index = Math.floor(rng() * groveSites.length);
        const site = groveSites[index];
        groveSites[index] = groveSites[groveSites.length - 1];
        groveSites.pop();
        const cx = pos.getX(site), cz = pos.getZ(site), yaw = rng()*Math.PI;
        const height = (10 + 11*rng()) * (1 + .21*Math.sin(cx*.038+cz*.017));
        // Follow the local fall in woodland density out toward open grass.
        const dx = colors.getZ(site-1)-colors.getZ(site+1);
        const dz = colors.getZ(site-stride)-colors.getZ(site+stride);
        if (Math.hypot(dx,dz) > .18) margins.push([cx,cz,Math.atan2(dz,dx)]);
        // Project each stand onto the existing 12–18 m field grid once.
        if (sun) {
          const reach = height * .64 / Math.max(.32, sun.y);
          for (let dz=-2; dz<=2; dz++) for (let dx=-2; dx<=2; dx++) {
            const index = site + dz*stride + dx;
            const u = (pos.getX(index)-cx + sun.x*reach) / 31;
            const v = (pos.getZ(index)-cz + sun.z*reach) / 25;
            const density = Math.max(0, 1-u*u-v*v);
            colors.setX(index, Math.min(colors.getX(index), .21 - .18*density));
          }
        }
        for (let j=0; j<8 && used<budget; j++) {
          const x = cx + (rng()-.5)*41, z = cz + (rng()-.5)*32;
          const h = height * (j % 4 === 0 ? .24 + .24*rng() : .66 + .51*rng());
          matrix.makeRotationY(yaw + j*2.4).scale(scale.set(h*(j % 4 === 0 ? 2.32 : 1.29+.52*rng()), h, h));
          matrix.setPosition(x, groundAt(x,z)-h*.17, z);
          batch.setMatrixAt(used, matrix);
          batch.setColorAt(used++, tint.setRGB(.32,.46,.29).multiplyScalar(.66+.6*rng()));
        }
      }
      // Bake crown-to-crown occlusion in sun space. Project each crown
      // onto a shared plane, then query the tallest tree along that ray.
      if (sun && quality.level !== 'low') {
        const a = batch.instanceMatrix.array, tops = new Map();
        const slope = 1 / Math.max(.32,sun.y);
        const project = (i, write) => {
          const p = i*16, h = a[p+5], y = a[p+13]+.76*h;
          const x = (a[p+12]-y*sun.x*slope)/7;
          const z = (a[p+14]-y*sun.z*slope)/7;
          const key = Math.round(x)+65536*Math.round(z);
          if (write) {
            tops.set(key,Math.max(y,tops.get(key) ?? -Infinity));
            return;
          }
          let shade = 0;
          for (let j=-1; j<=1; j++) for (let k=-1; k<=1; k++) {
            const dy = (tops.get(key+j+65536*k) ?? y)-y;
            shade = Math.max(shade,Math.min(1,dy*.115)/(1+.65*(j*j+k*k)));
          }
          batch.getColorAt(i,tint);
          tint.r *= 1-.48*shade;
          tint.g *= 1-.36*shade;
          tint.b *= 1-.18*shade;
          batch.setColorAt(i,tint);
        };
        for (let i=0; i<used; i++) project(i,true);
        for (let i=0; i<used; i++) project(i,false);
      }
      batch.count = used;
      batch.layers.set(2);
      if (used) scene.add(plant([batch], { most: 96, reach: 160 }));

      if (photoTex.under && quality.level !== 'low') {
        // One main-view batch, using the mountain pass understory atlas.
        const shrubLimit = quality.level === 'high' ? 3600 : 1600;
        const capacity = shrubLimit + (quality.level === 'high' ? 3000 : 1200);
        const patch = new THREE.PlaneGeometry(1,1).translate(0,.5,0);
        const scrub = mergeGeometries([patch,patch.clone().rotateY(Math.PI/2)]);
        const slots = new Uint8Array(capacity);
        const foliage = new THREE.MeshBasicMaterial({
          map: photoTex.under.map, side: THREE.DoubleSide, alphaTest: .43,
        });
        foliage.onBeforeCompile = sh => {
          windShader(sh,true);
          // Use angular height, so a telephoto view keeps the individual stems.
          // Sink the whole clump together before the alpha mask becomes speckled.
          sh.vertexShader = 'varying float plantDetail;\n' + sh.vertexShader.replace(
            '#include <uv_vertex>', `#include <uv_vertex>
              float angularHeight = instanceMatrix[1].y * projectionMatrix[1][1] /
                max(1.,distance(cameraPosition,instanceMatrix[3].xyz));
              plantDetail = smoothstep(.011,.046,angularHeight);`)
            .replace('#include <project_vertex>', `
              transformed *= vec3(sqrt(plantDetail),plantDetail,sqrt(plantDetail));
              #include <project_vertex>`);
          sh.fragmentShader = 'varying float plantDetail;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
            float tip = smoothstep(.05,.91,vMapUv.y);
            float light = 1.;
            #ifdef COURSE_CLOUDS
              light = courseSunlight();
            #endif
            diffuseColor.rgb *= vec3(.19,.245,.28) + light*tip*vec3(1.24,1.13,.86);
            diffuseColor.rgb = mix(vec3(.102,.128,.058)*(.55+.45*light),diffuseColor.rgb,plantDetail);`);
        };
        const bushes = new THREE.InstancedMesh(scrub,foliage,capacity);
        const random = rand(8451);
        let filled = 0;
        const sow = (x,z,outer,size,dry = null) => {
          if (filled >= capacity) return;
          const slot = dry !== null ? (random()<.76 ? 1 : 3) : outer > .68 ? 1 : random() < .18 ? 2 : random() < .5 ? 0 : 3;
          const height = size*(1-.72*outer)*(.65+.6*random())*(slot===2 ? 1.62 : 1);
          const width = height*(slot===2 ? .7 : 2.35);
          matrix.makeRotationY(random()*Math.PI).scale(scale.set(width,height,width));
          // Shear both lower edges to the slope; keep stems upright.
          const gx = (groundAt(x+1,z)-groundAt(x-1,z))*.5;
          const gz = (groundAt(x,z+1)-groundAt(x,z-1))*.5;
          const a = matrix.elements;
          a[1] = gx*a[0]+gz*a[2];
          a[9] = gx*a[8]+gz*a[10];
          matrix.setPosition(x,groundAt(x,z)-.09*height,z);
          bushes.setMatrixAt(filled,matrix);
          slots[filled] = slot;
          tint.setRGB(.31+.19*outer,.43+.13*outer,.28).multiplyScalar(.75+.42*random());
          if (dry !== null) tint.setRGB(.43+.64*dry,.59+.17*dry,.31-.08*dry)
            .multiplyScalar(1.28+.42*random());
          bushes.setColorAt(filled++,tint);
        };
        // Scatter small clumps under individual trees, away from race furniture.
        for (const group of items) for (const [x,,z] of group) {
          if (filled >= shrubLimit*.36 || random()>.055) continue;
          const q = nearest(x,z);
          if (Math.abs(q.d) < (q.d>0 ? track.wallL[q.i] : track.wallR[q.i])+16) continue;
          const angle = random()*Math.PI*2;
          for (let j=0; j<3; j++) {
            const r = 1+1.65*j;
            sow(x+r*Math.cos(angle)+random(),z+r*Math.sin(angle)+random(),j*.41,1.56);
          }
        }
        for (const [x,z,angle] of margins) {
          if (filled >= shrubLimit) break;
          const reach = 11+random()*14, size = 1.8+random()*1.5;
          for (let j=0; j<10; j++) {
            const t = random(), r = 4+t*reach, theta = angle+(random()-.5)*1.28;
            sow(x+r*Math.cos(theta),z+r*Math.sin(theta),t,size);
          }
        }
        // Irregular drifts with taller seed heads in the centre, shorter
        // scattered stems around them. Reuse the wind, atlas and draw call.
        while (meadowSites.length && filled < capacity) {
          const index = Math.floor(random()*meadowSites.length);
          const site = meadowSites[index];
          meadowSites[index] = meadowSites[meadowSites.length-1];
          meadowSites.pop();
          const x = pos.getX(site), z = pos.getZ(site);
          const q = nearest(x,z);
          if (nearProp(x,z) || (inPaddock(q.s,25) && Math.abs(q.d)<110)) continue;
          const dir = random()*Math.PI, c = Math.cos(dir), s = Math.sin(dir);
          const dry = random()**1.6, reach = 2+random()*6;
          groundGeo.attributes.drift.setX(site,2*dry-1);
          const stems = 4+Math.floor(random()*9);
          for (let j=0; j<stems; j++) {
            const u = random()*2-1, v = (random()-.5)*3 + u*u;
            sow(x+c*u*reach-s*v,z+s*u*reach+c*v,.58*Math.abs(u),
              .64+.52*random(),dry);
          }
        }
        // One shape for each plant of the atlas. Far enough away the shader has sunk them all.
        const kinds = [0,1,2,3].map((slot) => {
          const shape = scrub.clone(), { uv } = shape.attributes, at = [];
          for (let i=0; i<uv.count; i++) uv.setX(i,(slot+.014+.972*uv.getX(i))*.25);
          for (let i=0; i<filled; i++) if (slots[i]===slot) at.push(i);
          const im = new THREE.InstancedMesh(shape,foliage,at.length);
          im.layers.set(2);
          at.forEach((i,k) => { bushes.getMatrixAt(i,matrix); im.setMatrixAt(k,matrix); bushes.getColorAt(i,tint); im.setColorAt(k,tint); });
          return im;
        }).filter((im) => im.count);
        let tallest = 0;
        for (let i=0; i<filled; i++) tallest = Math.max(tallest,bushes.instanceMatrix.array[i*16+5]);
        const gone = new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([],3));
        if (kinds.length) scene.add(plant(kinds,{ reach: 70, light: [{ geometry: gone, err: .2*tallest }] }));
      }
    }
  }
  // ---------- distant mountain ranges (Kirishima volcanic skyline): two silhouette rings with aerial perspective ----------
  if (!cityBg) {
    let cx = 0, cz = 0; for (let i = 0; i < N; i += 10) { cx += track.x[i]; cz += track.z[i]; } cx /= N / 10; cz /= N / 10;
    const R = rand(404);
    const ring = (radius, hMax, seed, colTop, colBot, segs) => {
      const ph = [R() * 6, R() * 6, R() * 6, R() * 6];
      const hAt = (t) => {
        if (suzukaFull) return suzukaRidge(t, seed, ph) * hMax;
        const a = t * Math.PI * 2;
        let h = 0.55 * Math.pow(Math.max(0, Math.sin(a * 2 + ph[0]) * 0.5 + 0.5), 1.6) + 0.3 * (Math.sin(a * 5 + ph[1]) * 0.5 + 0.5)
          + 0.12 * (Math.sin(a * 13 + ph[2]) * 0.5 + 0.5) + 0.05 * (Math.sin(a * 37 + ph[3]) * 0.5 + 0.5);
        // a volcano cone or two
        for (const [c, w] of [[0.18 + seed * 0.3, 0.05], [0.63 - seed * 0.2, 0.035]]) { const dd = Math.abs(((t - c + 1.5) % 1) - 0.5); h += Math.max(0, 1 - dd / w) * 0.55; }
        return h * hMax;
      };
      if (photoTex.ready) {
        // photo look: a lit 3D range instead of a painted curtain. Each spoke is a radial profile that climbs from
        // the plain to the ridge line and falls away behind it, roughened by noise in both directions.
        const rows = [-1500, -1000, -600, -300, 0, 350, 900], prof = [0.0, 0.24, 0.51, 0.73, 1.0, 0.72, 0.3];
        const segN = segs * (quality.low ? 2 : 4), nr = rows.length, P2 = [], I2 = [], cuts = [];
        const nz = (a, b) => Math.sin(a * 1.7 + b * 0.9) * 0.5 + Math.sin(a * 4.3 - b * 2.1 + 1.3) * 0.25 + Math.sin(a * 11.1 + b * 5.7 + 2.1) * 0.12 + Math.sin(a * 27.0 - b * 13.0) * 0.05;
        for (let k = 0; k < segN; k++) {
          const t = k / segN, a = t * Math.PI * 2, h = hAt(t);
          const foothill = .5 + .28*Math.sin(9*a+ph[1]) + .22*Math.sin(23*a+ph[3]);
          // Integer angular frequencies keep channels continuous at the seam.
          const divide = 61*a + 1.8*Math.sin(13*a+ph[1]) + .61*Math.sin(33*a+ph[2]);
          const crag = Math.abs(Math.sin(219*a + 2*Math.sin(57*a+ph[0]))) - .64;
          for (let r = 0; r < nr; r++) {
            // Stagger the spurs down the slope instead of extruding the
            // skyline vertically through every elevation band.
            const spur = Math.sin(17*a + r*.9) + .42*Math.sin(43*a - r*1.1);
            const rad = radius + (rows[r] + 106*spur) * (hMax / 900);
            // A nearer, broken ridge and a saddle before the summit. Keep
            // the existing mesh density and the same elevation at the seam.
            const lift = r === 1 ? .1 + .22*foothill : r === 2 ? -.09 : 0;
            const y = r === 0 ? -60 : h * (prof[r] + lift) * (1 + .14*nz(a * 8,r))
              + 18*nz(a * 36,r * 3);
            const fine = Math.sin(73*a + ph[0]) * .014 + Math.sin(167*a + ph[1]) * .007 + Math.sin(341*a + ph[2]) * .004;
            const flow = divide + .26*(4-r)*Math.sin(11*a+ph[3]);
            const ravine = (1-Math.abs(Math.sin(flow))) ** 2;
            const branch = (1-Math.abs(Math.sin(2*flow+.51*r+ph[0]))) ** 3;
            const channel = (.74*ravine+.26*branch)*[0,.39,.78,1,.54,.36,.12][r];
            const crest = r === 4 ? fine + .021*crag : .12*fine;
            const height = y + hMax*crest - channel*(.085*h+.022*hMax);
            P2.push(cx + Math.cos(a) * rad, height, cz + Math.sin(a) * rad);
            cuts.push(channel);
            if (r < nr - 1) {
              const b = k * nr + r, next = ((k + 1) % segN) * nr + r;
              I2.push(b, next, b+1, b+1, next, next+1);
            }
          }
        }
        const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(P2, 3)); g2.setIndex(I2); g2.computeVertexNormals();
        g2.setAttribute('channelDepth', new THREE.Float32BufferAttribute(cuts, 1));
        const mm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .85, side: THREE.DoubleSide });
        mm.onBeforeCompile = (sh) => {
          withWorldPos(sh);
          sh.vertexShader = 'attribute float channelDepth; varying float vCut;\n' +
            sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCut = channelDepth;');
          sh.fragmentShader = 'varying float vCut;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
            { vec2 wp = vWPos.xz; float n = rrFbm(wp / 180.0), n2 = rrFbm(wp / 45.0 + 3.0);
              float steep = 1.0 - smoothstep(.56, .96, abs(normalize(vWNrm).y));
              float gully = smoothstep(.11,.66,vCut+.31*(n2-.5));
              float strata = rrNoise(vec2(vWPos.y*.063+2.4*n, dot(wp,vec2(.008,.013))));
              float upland = smoothstep(220., 690., vWPos.y + 190.*(n-.5));
              vec3 forest = mix(vec3(0.028, 0.048, 0.026), vec3(0.05, 0.07, 0.035), n) * (0.8 + 0.4 * n2);
              vec3 rock = vec3(0.11, 0.1, 0.09) * (0.8 + 0.4 * n2);
              float outcrop = smoothstep(.39,.79,steep*.47+n2*.24+.13*n+upland*.26+.22*vCut);
              rock *= .67+.68*strata;
              vec3 scree = vec3(.117,.079,.052)*(.64+.75*n2);
              forest = mix(forest,scree,smoothstep(.16,.54,vCut+.14*(n-.5))*(1.-steep));
              rock *= mix(vec3(.79,.85,.91),vec3(1.42,1.33,1.22),upland);
              forest *= mix(vec3(.7,.84,.83), vec3(1.18,1.08,.92), n);
              diffuseColor.rgb = mix(forest, rock, outcrop);
              diffuseColor.rgb *= (.69 + .53 * smoothstep(.18, .78, n2)) *
                mix(vec3(1.),vec3(.48,.56,.67),gully); }`)
            .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
              normal = normalize(mix(normal, viewMatrix[1].xyz, .12));`);
        };
        mm.customProgramCacheKey = () => 'photo-range';
        const m2 = new THREE.Mesh(g2, mm); m2.frustumCulled = false; m2.receiveShadow = false; m2.renderOrder = 8; scene.add(m2);
        return;
      }
      const P = [], C = [], I = [];
      for (let k = 0; k <= segs; k++) {
        const t = k / segs, a = t * Math.PI * 2, x = cx + Math.cos(a) * radius, z = cz + Math.sin(a) * radius;
        const h = hAt(t);
        P.push(x, -80, z, x, h, z);
        if (suzukaFull) {
          const facet = suzukaRidgeFacet(a, ph);
          C.push(...colBot.map(v => v * (1 + facet * 0.42)), ...colTop.map(v => v * (1 + facet)));
        } else C.push(...colBot, ...colTop);
        if (k < segs) { const b = k * 2; I.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: photoTex.ready, side: THREE.DoubleSide }));
      m.frustumCulled = false; m.renderOrder = 8; scene.add(m);
    };
    if (suzukaFull) {
      ring(6800, 940, 0, [0.34, 0.44, 0.56], [0.47, 0.55, 0.63], 360);
      ring(4300, 445, 1, [0.21, 0.31, 0.39], [0.35, 0.44, 0.51], 300);
    } else {
      ring(6800, 950, 0, [0.4, 0.47, 0.57], [0.6, 0.67, 0.75], 360);
      ring(4300, 560, 1, [0.27, 0.34, 0.38], [0.55, 0.62, 0.7], 300);
    }
  }

  // ---------- mountain pass: real terrain from the GSI DEM grid (loaded after the road), verge, forest ----------
  function tougeTerrain() {
    const draw = (D) => {
      const NX = D.nx, NZ = D.nz, bin = atob(D.h), hg = new Float32Array(NX * NZ);
      for (let k = 0; k < hg.length; k++) hg[k] = (bin.charCodeAt(k * 2) | (bin.charCodeAt(k * 2 + 1) << 8)) * D.scale + D.off;
      const dem = (x, z) => {
        const fx = Math.min(NX - 1.001, Math.max(0, (x - D.x0) / D.dx)), fz = Math.min(NZ - 1.001, Math.max(0, (z - D.z0) / D.dx));
        const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, o = iz * NX + ix;
        return (hg[o] * (1 - tx) + hg[o + 1] * tx) * (1 - tz) + (hg[o + NX] * (1 - tx) + hg[o + NX + 1] * tx) * tz;
      };
      // road proximity on the DEM grid: nearest visible sample index + distance (cells within ~45 m of the road)
      const nearI = new Int32Array(NX * NZ).fill(-1), nearD = new Float32Array(NX * NZ).fill(1e9), Rr = 3;
      for (let i = 0; i < N; i += 2) {
        if (hid[i]) continue;
        const cx = Math.round((track.x[i] - D.x0) / D.dx), cz = Math.round((track.z[i] - D.z0) / D.dx);
        for (let a = -Rr; a <= Rr; a++) for (let b = -Rr; b <= Rr; b++) {
          const gx = cx + b, gz = cz + a; if (gx < 0 || gz < 0 || gx >= NX || gz >= NZ) continue;
          const o = gz * NX + gx, d = Math.hypot(D.x0 + gx * D.dx - track.x[i], D.z0 + gz * D.dx - track.z[i]);
          if (d < nearD[o]) { nearD[o] = d; nearI[o] = i; }
        }
      }
      // verge width: up to 26 m, less on the inside of tight bends so the strips do not fold over
      const vergeW = (i, side) => { const k = track.k[i]; return k * side > 0 ? Math.max(4, Math.min(26, 0.6 / Math.abs(k) - track.hw[i])) : 26; };
      const blendY = (x, z, i, d) => {
        const side = d >= 0 ? 1 : -1, wall = side > 0 ? track.wallL[i] : track.wallR[i], ad = Math.abs(d);
        const base = H(i, side * Math.min(ad, wall)) - 0.25;
        const t = Math.min(1, Math.max(0, (ad - wall - 1) / (vergeW(i, side) - 1))), w = t * t * (3 - 2 * t);
        return base + (dem(x, z) - base) * w;
      };
      // the mountainside: DEM grid, sunk just under the road and verge ribbons (only the cells they cover)
      const st = quality.level === 'high' ? 1 : quality.level === 'mid' ? 2 : 3;
      const gx = Math.floor((NX - 1) / st), gz = Math.floor((NZ - 1) / st);
      const g = new THREE.PlaneGeometry(gx * st * D.dx, gz * st * D.dx, gx, gz); g.rotateX(-Math.PI / 2);
      g.translate(D.x0 + gx * st * D.dx / 2, 0, D.z0 + gz * st * D.dx / 2);
      const p = g.getAttribute('position'), col = new Float32Array(p.count * 3), R = rand(99);
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k), z = p.getZ(k);
        p.setY(k, dem(x, z));
        const sl = Math.abs(dem(x + 8, z) - dem(x - 8, z)) + Math.abs(dem(x, z + 8) - dem(x, z - 8));
        const rock = Math.min(1, Math.max(0, (sl / 16 - 0.9) * 1.5)), v = 0.85 + R() * 0.15, v2 = Math.sin(x * 0.013 + Math.cos(z * 0.011) * 2) * 0.5 + 0.5;
        col[k * 3] = (0.13 + 0.05 * v2 + 0.2 * rock) * v; col[k * 3 + 1] = (0.2 + 0.06 * v2 + 0.12 * rock) * v; col[k * 3 + 2] = (0.1 + 0.02 * v2 + 0.2 * rock) * v;
      }
      // sink the grid 0.3 m under the road and the blending part of the verge (only the corners that need it)
      const grid = gridOf(p.array, gx, gz), vEdge = (i, side) => (side > 0 ? track.wallL[i] : track.wallR[i]) + 0.6 + vergeW(i, side) + 2;
      sinkUnderBand(grid, track, hid, (i, side) => (side > 0 ? track.wallL[i] : track.wallR[i]) + vergeW(i, side), (i, d) => {
        const ad = Math.abs(d), wall = d >= 0 ? track.wallL[i] : track.wallR[i];
        return ad <= wall + 0.6 ? H(i, d) : blendY(track.x[i] + track.lx[i] * d, track.z[i] + track.lz[i] * d, i, d);
      }, 0.3);
      groundAt = grid.at;
      // drawn verge height: the road-to-DEM blend, handed over to the drawn grid (+5 cm) on its outer part, so the
      // strip never floats over the sunk grid and its edge meets the mountainside without a step
      const vergeY = (x, z, i, d) => {
        const wall = d >= 0 ? track.wallL[i] : track.wallR[i], b = blendY(x, z, i, d);
        const t = Math.min(1, Math.max(0, (Math.abs(d) - wall - 1) / (vergeW(i, d >= 0 ? 1 : -1) - 1)));
        const e = t <= 0.7 ? 0 : (t - 0.7) / 0.3, w = e * e * (3 - 2 * e);
        return b + (grid.at(x, z) + 0.05 - b) * w;
      };
      // verge ribbons (fine strip from the guardrail out to the natural slope)
      const vergeMat = groundMaterial(tex.grassDet, false), verges = [];
      for (const side of [1, -1]) {
        const wall = side > 0 ? track.wallL : track.wallR;
        const dAt = (i, f) => side * (wall[i] + 0.6 + (vergeW(i, side) + 2) * f);
        const g = ribbon(full, 8, dAt, {
          yAt: (i, d) => vergeY(track.x[i] + track.lx[i] * d, track.z[i] + track.lz[i] * d, i, d),
          u: (i, d) => d / 4, v: (i, v) => v / 4, flip: side < 0,
          color: (i, d, f) => {
            const x = track.x[i] + track.lx[i] * d, z = track.z[i] + track.lz[i] * d;
            const rise = Math.abs(vergeY(x, z, i, d) - H(i, side * wall[i])) / Math.max(1, Math.abs(d) - wall[i]);
            const rock = Math.min(1, Math.max(0, (rise - 0.7) * 2)), n = 0.9 + 0.1 * Math.sin(i * 0.05 + f * 4);
            return [(0.2 + 0.2 * rock) * n, (0.27 + 0.11 * rock) * n, (0.13 + 0.22 * rock) * n];
          },
        });
        verges.push({ geometry: g, cols: 8, steps: [[2, 2, .5], [4, 4, 1.5]] });
      }
      lay(verges, vergeMat, { order: 5 });
      // drawn surface at x, z: the verge ribbon where it reaches, otherwise the grid
      const surfAt = (x, z, q) => (Math.abs(q.d) <= vEdge(q.i, q.d >= 0 ? 1 : -1) ? vergeY(x, z, q.i, q.d) : grid.at(x, z));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
      scene.add(new Quilt(g, tiles(g), sewn(groundMaterial(tex.grassDet, false, false, true)), { order: 5, depth: quality.level !== 'low' ? shade : null }));
      // forest: a dense band along the road (the trees that rush past) plus the slopes beyond
      if (addTrees) {
        const items = [[], [], [], []], RT = rand(7), vis = []; for (let i = 0; i < N; i++) if (!hid[i]) vis.push(i);
        const dens = photoTex.ready ? 2 : 1, nBand = (quality.level === 'high' ? 7000 : quality.level === 'mid' ? 4200 : 1800) * dens, nFar = (quality.level === 'high' ? 5000 : quality.level === 'mid' ? 2800 : 1200) * dens;
        const put = (x, z, y) => { const type = RT() < (photoTex.ready ? 0.72 : 0.55) ? (RT() < 0.5 ? 0 : 1) : (RT() < 0.5 ? 2 : 3); items[type].push([x, y - 0.3, z, (type < 2 ? 19 : 12) * (0.7 + RT() * 0.6), RT() * 6.28]); };
        const clear = (x, z) => { const ox = Math.round((x - D.x0) / D.dx), oz = Math.round((z - D.z0) / D.dx); if (ox < 0 || oz < 0 || ox >= NX || oz >= NZ) return false; const o = oz * NX + ox, i = nearI[o]; if (i < 0) return true; const wall = Math.max(track.wallL[i], track.wallR[i]); return nearD[o] > wall + 4.5; };
        for (let n = 0, t = 0; n < nBand && t < nBand * 6; t++) {
          const i = vis[Math.floor(RT() * vis.length)], side = RT() < 0.5 ? 1 : -1, wall = side > 0 ? track.wallL[i] : track.wallR[i];
          const d = side * (wall + 4.5 + Math.pow(RT(), 1.3) * 40), x = track.x[i] + track.lx[i] * d, z = track.z[i] + track.lz[i] * d;
          if (!clear(x, z)) continue;
          const q = nearest(x, z); if (Math.abs(q.d) < (q.d >= 0 ? track.wallL[q.i] : track.wallR[q.i]) + 4.5) continue;
          put(x, z, surfAt(x, z, q)); n++;
        }
        for (let n = 0, t = 0; n < nFar && t < nFar * 4; t++) {
          const x = D.x0 + RT() * (NX - 1) * D.dx, z = D.z0 + RT() * (NZ - 1) * D.dx;
          if (!clear(x, z)) continue;
          const ox = Math.round((x - D.x0) / D.dx), oz = Math.round((z - D.z0) / D.dx);
          if (nearI[oz * NX + ox] >= 0) continue;
          put(x, z, grid.at(x, z)); n++;
        }
        addTrees(items);
        if (photoTex.ready && photoTex.under && quality.level !== 'low') {
          // understory: bamboo-grass/fern masses, tall grass and young firs fill the verge and the forest floor,
          // so the ground between the trunks is no longer bare lawn
          const U = [[], [], [], []], RU = rand(11), ratio = [2.6, 2.4, 0.6, 2.6];
          const nU = quality.level === 'high' ? 76000 : 34000;
          for (let n = 0, t = 0; n < nU && t < nU * 4; t++) {
            const i = vis[Math.floor(RU() * vis.length)], side = RU() < 0.5 ? 1 : -1, wall = side > 0 ? track.wallL[i] : track.wallR[i];
            const zr = RU(), off = zr < 0.38 ? 0.9 + Math.pow(RU(), 1.7) * 7 : zr < 0.82 ? 3 + RU() * 24 : 27 + RU() * 30;
            const d = side * (wall + off), x = track.x[i] + track.lx[i] * d, z = track.z[i] + track.lz[i] * d;
            const q = nearest(x, z); if (Math.abs(q.d) < (q.d >= 0 ? track.wallL[q.i] : track.wallR[q.i]) + 0.7) continue;
            const r = RU(), type = off > 3 && r < 0.1 ? 2 : r < 0.42 ? 0 : r < 0.72 ? 3 : 1;
            const h = type === 2 ? 2.5 + RU() * 3.5 : type === 1 ? 0.7 + RU() * 0.6 : 1.0 + RU() * 0.8;
            U[type].push([x, surfAt(x, z, q) - 0.06, z, h, RU() * 6.28, ratio[type] * (0.85 + RU() * 0.3)]);
            n++;
          }
          const PU = photoTex.under;
          const umat = new THREE.MeshStandardMaterial({ map: PU.map, normalMap: PU.normal, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.73, alphaToCoverage: quality.level === 'high' });
          umat.onBeforeCompile = (sh) => {
            sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
              diffuseColor.rgb *= vMapUv.x < 0.25 || vMapUv.x > 0.75 ? vec3(0.62, 0.74, 0.5) : vMapUv.x < 0.5 ? vec3(0.8, 0.86, 0.62) : vec3(0.5, 0.62, 0.48);
              diffuseColor.rgb *= mix(0.55, 1.0, smoothstep(0.0, 0.45, vMapUv.y));
              { float facing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
                if (diffuseColor.a * smoothstep(0.12, 0.42, facing) < 0.5) discard; }`)
            .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
              #if NUM_DIR_LIGHTS > 0
              { vec3 L = directionalLights[0].direction; float back = max(dot(-geometryViewDir, L), 0.0);
                reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * (0.08 + 0.3 * pow(back, 4.0)); }
              #endif`);
          };
          umat.customProgramCacheKey = () => 'photo-under';
          const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), low = [], firs = [];
          for (let ty = 0; ty < 4; ty++) {
            const geo = new THREE.BufferGeometry(), P = [], UV = [], NN = [], I = [], u0 = ty * 0.25;
            for (let k = 0; k < 3; k++) {
              const ang = k * Math.PI / 3, cx = Math.cos(ang) * 0.5, cz = Math.sin(ang) * 0.5, b = P.length / 3;
              P.push(-cx, 0, -cz, cx, 0, cz, cx, 1, cz, -cx, 1, -cz); UV.push(u0, 0, u0 + 0.25, 0, u0 + 0.25, 1, u0, 1);
              for (let v = 0; v < 4; v++) NN.push(-Math.sin(ang), 0, Math.cos(ang));
              I.push(b, b + 1, b + 2, b, b + 2, b + 3);
            }
            geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
            geo.setAttribute('normal', new THREE.Float32BufferAttribute(NN, 3)); geo.setIndex(I);
            const im = new THREE.InstancedMesh(geo, umat, U[ty].length);
            U[ty].forEach((it, k) => { pv.set(it[0], it[1], it[2]); qq.setFromAxisAngle(up, it[4]); sv.set(it[3] * it[5], it[3], it[3] * it[5]); m4.compose(pv, qq, sv); im.setMatrixAt(k, m4); });
            im.receiveShadow = true; im.castShadow = ty === 2 && quality.level === 'high';
            (im.castShadow ? firs : low).push(im);
          }
          for (const kinds of [low, firs]) if (kinds.some((im) => im.count)) scene.add(plant(kinds, { most: 80, reach: 40, sway: 0 }));
        }
      }
    };
    // Browser launch resolves the selected DEM beforehand; scene tools can still fetch it.
    if (terrain) draw(terrain);
    else fetch(track.layout.dem).then((r) => r.json()).then(draw).catch((e) => console.warn('DEM load failed', e));
  }
  if (touge && track.layout.dem) tougeTerrain();
  // Solid things are drawn from front to back, so that little is shaded only to be covered: the cars, what stands beside the road, the road
  // (4), the ground (5), the hills (8) and last of all the sky. The depth buffer sorts out the rest.
  scene.traverse((o) => {
    if (o.name === 'photo-sky') o.renderOrder = 10;
    else if (o.isMesh && !o.renderOrder && [].concat(o.material).every((m) => !m.transparent)) o.renderOrder = 1;
  });
  return { tex, highway };
}

export function buildSkyAndLights(scene, renderer, quality, night = false) {
  if (night) {
    // night: dark blue sky with a warm city glow at the horizon, dim moonlight, dark fog
    const bg = canvasTex(4, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#02040a'); gr.addColorStop(0.55, '#0b1424'); gr.addColorStop(0.8, '#2a2630'); gr.addColorStop(1, '#3a2c26'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, false);
    bg.colorSpace = THREE.SRGBColorSpace; bg.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = bg;
    const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene(); envScene.background = bg;
    scene.environment = pmrem.fromScene(envScene, 0.02).texture; scene.environmentIntensity = 0.5;
    scene.add(new THREE.HemisphereLight(0x5a6e9a, 0x2a2420, 0.35));
    const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(40), THREE.MathUtils.degToRad(210));
    const sun = new THREE.DirectionalLight(0x9fb4ff, 0.35);
    sun.position.copy(sunDir).multiplyScalar(200); sun.castShadow = true;
    const sz = quality.level === 'high' ? 2048 : 1024; sun.shadow.mapSize.set(sz, sz);
    const sc = sun.shadow.camera; sc.left = -40; sc.right = 40; sc.top = 40; sc.bottom = -40; sc.near = 50; sc.far = 1400; sun.userData.ext = 40;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035;
    scene.add(sun); scene.add(sun.target);
    scene.fog = new THREE.FogExp2(0x101626, 0.0011);
    return { sun, sunDir };
  }
  // Clear afternoon: higher sun and more skylight, keeping the current visible cloud style.
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(49), THREE.MathUtils.degToRad(300));
  const mkSky = (scale, cloudOctaves) => {
    const sky = new Sky(); sky.scale.setScalar(scale);
    const u = sky.material.uniforms;
    u.turbidity.value = 2.8; u.rayleigh.value = 1.32; u.mieCoefficient.value = 0.003; u.mieDirectionalG.value = 0.76;
    // Keep the existing cloud composition and trim only the faintest FBM octaves.
    const fbmLoop = /(float fbm\s*\([^]*?i < )4(;)/;
    sky.material.fragmentShader = sky.material.fragmentShader.replace(fbmLoop, (_, prefix, suffix) => prefix + cloudOctaves + suffix);
    // tame the physically-based sky radiance (it is far brighter than the lit scene -> glare)
    sky.material.fragmentShader = sky.material.fragmentShader.replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( texColor * 0.5, 1.0 );');
    u.sunPosition.value.copy(sunDir);
    if (u.cloudCoverage) { u.cloudCoverage.value = 0.42; u.cloudDensity.value = 0.5; u.cloudScale.value = 0.00025; }
    return sky;
  };
  const sky = mkSky(20000, quality.level === 'low' ? 2 : 3); scene.add(sky); scene.userData.sky = sky;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene(); const probeSky = mkSky(1000, 2); envScene.add(probeSky);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  probeSky.geometry.dispose(); probeSky.material.dispose(); pmrem.dispose();
  scene.environmentIntensity = 0.23;
  const hemi = new THREE.HemisphereLight(0xd8e6ff, 0x807661, 0.16);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffecd6, 2.65);
  sun.position.copy(sunDir).multiplyScalar(200);
  sun.castShadow = true;
  // one wide shadow map over the scenery in front of the camera (trees, stands, hills), snapped to texels each frame
  const sz = quality.level === 'high' ? 4096 : quality.level === 'mid' ? 2048 : 1024;
  // Keep the visible day-sky style separate from the blurred reflection probe.
  sky.material.fragmentShader = naturalDaySky(sky.material.fragmentShader);
  sun.shadow.mapSize.set(sz, sz);
  const sc = sun.shadow.camera; const ext = quality.level === 'high' ? 170 : quality.level === 'mid' ? 120 : 45;
  sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 50; sc.far = 1400;
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = quality.level === 'low' ? 0.05 : 0.08;
  sun.userData.ext = ext;
  scene.add(sun); scene.add(sun.target);
  scene.fog = new THREE.FogExp2(0xa7b8c9, 0.00051);
  return { sun, sunDir };
}

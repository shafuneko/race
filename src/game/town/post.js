// The camera's response: contact shade, bloom, exposure and film.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { MeteredGrade } from '../metered-grade.js';

const Lens = {
  uniforms: { tContact: { value: null }, tDepth: { value: null }, uLens: { value: new THREE.Vector4() }, uExposure: { value: null }, tDiffuse: { value: null }, uVig: { value: .1 }, uTime: { value: 0 }, uFade: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse,uExposure,tDepth,tContact; uniform vec4 uLens; uniform float uVig,uTime,uFade; varying vec2 vUv;
    void main(){
      vec2 uv=vUv,c=vUv-.5,pixel=1./vec2(textureSize(tDiffuse,0)); vec3 col=texture2D(tDiffuse,uv).rgb; if(any(isnan(col))||any(isinf(col))) col=vec3(0.);
      float invZ=mix(uLens.x,uLens.y,texture2D(tDepth,uv).r); vec2 contact=texture2D(tContact,(uv/pixel-.5)/(2.*vec2(textureSize(tContact,0)))).rg;
      float ao=contact.r*(1.-smoothstep(.025,.105,abs(contact.g-invZ)/max(invZ,.001))); float l=dot(col,vec3(.2126,.7152,.0722));
      col*=1.-1.25*ao*(1.-smoothstep(.32,1.1,max(col.r,max(col.g,col.b))));
      float lens=1.+uVig*dot(c*vec2(1.12,.85),c*vec2(1.12,.85)); col*=texture2D(uExposure,vec2(.5)).r/(lens*lens);
      float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))+floor(uTime*24.)*.013)); col*=1.+(noise-.5)*.012*(1.-smoothstep(.28,1.2,l));
      gl_FragColor=vec4(max(col,vec3(0.))*(1.-uFade),1.); }`,
};

// Draws the street, then whatever `over` adds (the cabin), into one multisampled target.
class WorldPass extends Pass {
  constructor(draw) { super(); this.draw = draw; this.needsSwap = false; }
  render(renderer, write, read) { this.draw(read); }
}

export class Lensed {
  constructor(renderer, draw, samples = 4) {
    const w = innerWidth, h = innerHeight, k = renderer.getPixelRatio();
    const composer = this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(w * k, h * k, { type: THREE.HalfFloatType, samples })); composer.setSize(w, h);
    const read = composer.readBuffer; composer.writeBuffer.samples = 0; composer.writeBuffer.depthBuffer = false; read.depthTexture = new THREE.DepthTexture(read.width, read.height);
    composer.addPass(new WorldPass(draw)); this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), .13, .3, 1.5); this.bloom.highPassUniforms.smoothWidth.value = .74; composer.addPass(this.bloom);
    // A single bad sample must stay a single pixel instead of blooming over the picture.
    const high = this.bloom.materialHighPassFilter; high.fragmentShader = high.fragmentShader.replace(/vec4 texel = [^;]+;/, '$& if ( any( isnan( texel ) ) || any( isinf( texel ) ) ) texel = vec4( 0. );');
    // From the driver's seat the eye adapts to the street, not to the dashboard.
    this.grade = new MeteredGrade(Lens); const m = this.grade.meter; m.uniforms.uField = this.field = { value: new THREE.Vector4(.5, .46, .94, .78) }; m.material.fragmentShader = m.material.fragmentShader.replace('uniform float response;', 'uniform float response; uniform vec4 uField;').replace('vec2(.5,.46) + p * vec2(.94,.78)', 'uField.xy + p * uField.zw');
    this.grade.uniforms.tDepth.value = read.depthTexture; composer.addPass(this.grade); composer.addPass(new OutputPass());
  }
  get materials() { const b = this.bloom, g = this.grade; return [b.materialHighPassFilter, ...b.separableBlurMaterials, b.compositeMaterial, b.blendMaterial, g.meter.material, g.ao.material, g.material]; }
  size(pr) { this.composer.setPixelRatio(pr); this.composer.setSize(innerWidth, innerHeight); this.bloom.resolution.set(innerWidth / 2, innerHeight / 2); }
  render(camera, dt, time, fade = 0, seated = false) {
    if (seated) this.field.value.set(.44, .66, .66, .34); else this.field.value.set(.5, .46, .94, .78);
    const u = this.grade.uniforms; this.grade.ao.uniforms.focalPixels.value = .5 * this.composer.readBuffer.height * camera.projectionMatrix.elements[5]; u.uLens.value.set(1 / camera.near, 1 / camera.far, 1, 0); u.uTime.value = time; u.uFade.value = fade; this.composer.render(dt);
  }
  dispose() { this.bloom.materialHighPassFilter.dispose(); for (const p of this.composer.passes) p.dispose(); this.composer.dispose(); }
}

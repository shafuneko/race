import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

// One persistent pixel stores the exposure multiplier. Blend the new reading
// into it on the GPU; never read back a frame or allocate a luminance pyramid.
const meter = {
  uniforms: { tDiffuse: { value: null }, response: { value: 1 } },
  vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float response;
    void main(){
      float sum = 0., total = 0.;
      for (int i=0; i<64; ++i) {
        float n = float(i) + .5;
        vec2 p = vec2(fract(n*.618034), n/64.) - .5;
        vec3 sampleRGB = texture2D(tDiffuse, vec2(.5,.46) + p * vec2(.94,.78)).rgb;
        float luma = dot(sampleRGB, vec3(.2126,.7152,.0722));
        if (isnan(luma) || isinf(luma)) continue;
        // Meter the surroundings too. Limit bias from vivid paint, dark
        // tyres and small sun glints without a second sampling pass.
        float peak = max(sampleRGB.r,max(sampleRGB.g,sampleRGB.b));
        float chroma = peak - min(sampleRGB.r,min(sampleRGB.g,sampleRGB.b));
        float weight = (1. - .8 * dot(p,p)) * (1. - .48 * smoothstep(.32,.85,chroma/max(.04,peak)));
        weight *= .55 + .45 * smoothstep(.02,.095,luma) * (1. - smoothstep(.52,1.35,luma));
        sum += log2(clamp(luma,.025,1.4)) * weight;
        total += weight;
      }
      float ev = total > 0. ? clamp((log2(.155) - sum/total)*.31,-.32,.36) : 0.;
      gl_FragColor = vec4(vec3(exp2(ev)),response);
    }`,
};

// One half-resolution pass. Pack reciprocal depth beside occlusion so
// the lens pass can reject interpolated samples across silhouettes.
const contactAO = {
  uniforms: { tDepth: { value: null }, lens: { value: null }, focalPixels: { value: 0 } },
  vertexShader: meter.vertexShader,
  fragmentShader: `
    uniform sampler2D tDepth;
    uniform vec4 lens;
    uniform float focalPixels;
    vec3 pointAt(vec2 p, vec2 size) {
      p = clamp(floor(p)+.5, vec2(.5), size-.5);
      float z = 1. / mix(lens.x,lens.y,texelFetch(tDepth,ivec2(p),0).r);
      return vec3((p-.5*size)/focalPixels,-1.)*z;
    }
    void main(){
      vec2 size = vec2(textureSize(tDepth,0));
      vec2 p = min(floor(gl_FragCoord.xy*2.)+.5,size-.5);
      vec3 center = pointAt(p,size);
      float z = -center.z;
      gl_FragColor = vec4(0.,1./z,0.,1.);
      if (z > 95.) return;
      // Choose the closer neighbour on each axis to avoid spanning
      // a discontinuity when estimating the visible surface normal.
      vec2 dx = vec2(1.,0.);
      vec3 l = center-pointAt(p-dx,size), r = pointAt(p+dx,size)-center;
      vec3 b = center-pointAt(p-dx.yx,size), t = pointAt(p+dx.yx,size)-center;
      vec3 n = cross(abs(l.z)<abs(r.z)?l:r, abs(b.z)<abs(t.z)?b:t);
      n *= inversesqrt(max(1.e-18,dot(n,n)));
      float radius = clamp(.55*focalPixels/z, 3., 48.);
      float sum = 0.;
      vec2 axis = vec2(.96,.28);
      for(int i=0; i<8; ++i){
        float ring = (i%2==0) ? .31 : .87;
        vec3 v = pointAt(p + radius*ring*axis,size)-center;
        float d2 = dot(v,v);
        float horizon = (dot(n,v)-.004)*inversesqrt(max(d2,.00001));
        sum += max(0.,horizon-.075) * max(0.,1.-d2/.49);
        axis = mat2(.707107,.707107,-.707107,.707107)*axis;
      }
      gl_FragColor.r = min(.32, sum*.102) * (1.-smoothstep(52.,95.,z));
    }`,
};

export class MeteredGrade extends ShaderPass {
  constructor(shader) {
    super(shader);
    this.history = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, depthBuffer: false,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    });
    this.uniforms.uExposure.value = this.history.texture;
    this.ao = new ShaderPass(contactAO);
    this.ao.material.depthTest = this.ao.material.depthWrite = false;
    this.contacts = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false,
    });
    this.uniforms.tContact.value = this.contacts.texture;
    this.ao.uniforms.lens = this.uniforms.uLens;
    this.meter = new ShaderPass(meter);
    Object.assign(this.meter.material, { transparent: true, depthWrite: false, depthTest: false });
    this.initialized = false;
  }
  setSize(width, height) {
    this.contacts.setSize(Math.max(1,Math.ceil(width/2)), Math.max(1,Math.ceil(height/2)));
  }
  render(renderer, write, read, dt = 0) {
    if (read.depthTexture) {
      this.ao.uniforms.tDepth.value = read.depthTexture;
      this.ao.render(renderer, this.contacts, read);
    }
    if (!this.initialized || dt > 0) {
      const auto = renderer.autoClear;
      try {
        renderer.autoClear = false;
        this.meter.uniforms.response.value = this.initialized ? 1 - Math.exp(-Math.min(dt,.1)*2.8) : 1;
        this.meter.render(renderer, this.history, read);
        this.initialized = true;
      } finally {
        renderer.autoClear = auto;
      }
    }
    super.render(renderer, write, read);
  }
  dispose() {
    this.contacts.dispose();
    this.ao.dispose();
    this.history.dispose();
    this.meter.dispose();
    super.dispose();
  }
}

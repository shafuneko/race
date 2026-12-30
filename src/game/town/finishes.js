// Surface finishes of a Japanese street, drawn once on the GPU into two texture arrays:
//   tone   rgb colour, a = how much of the building's own paint shows
//   relief rg tangent-space normal, b roughness, a occlusion
import * as THREE from 'three';

const NOISE = `
float h1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float w1(vec2 i, vec2 n){ return h1(mod(i,n)+n*1.7); }
float vn(vec2 uv, vec2 n){ vec2 p=uv*n,i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(w1(i,n),w1(i+vec2(1,0),n),f.x),mix(w1(i+vec2(0,1),n),w1(i+vec2(1,1),n),f.x),f.y); }
float fb(vec2 uv, vec2 n){ float s=0.,a=.5; for(int k=0;k<5;k++){ s+=a*vn(uv,n); a*=.5; n*=2.; } return s/.97; }
float ce(vec2 uv, vec2 n){ vec2 p=uv*n,i=floor(p),f=fract(p); float d=9.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y),o=h2(mod(i+g,n)+n*2.3); d=min(d,length(g+o-f)); } return d; }
float gr(float x, float w, float s){ return smoothstep(w+s,w,abs(x)); }           // a groove centred on zero
float sq(vec2 p, vec2 b, float r, float s){ vec2 q=abs(p)-b+r; return smoothstep(s,-s,length(max(q,0.))+min(max(q.x,q.y),0.)-r); }
struct Fin{ float h; vec3 c; float t; float r; };
`;

// Each entry: physical size of one tile in metres, then the body of `Fin f(vec2 uv)`.
// h is height in millimetres, c the colour under the paint, t the share of paint, r roughness.
const LAYERS = {
  stucco: [1.6, 1.6, `float a=fb(uv,vec2(48.)),b=ce(uv,vec2(90.)),m=fb(uv,vec2(4.)); f.h=2.2*(1.-b)+2.*a; f.c=vec3(.93+.12*(m-.5)+.1*(a-.5)); f.r=.95;`],
  plaster: [2.4, 2.4, `float a=fb(uv,vec2(20.)),m=fb(uv,vec2(3.)); f.h=.7*a+.25*vn(uv,vec2(180.)); f.c=vec3(.95+.09*(m-.5)); f.r=.9;`],
  lap: [3.03, .91, `vec2 p=uv*vec2(3030.,910.); float row=mod(p.y,455.),g=mod(row,91.)-45.5; float joint=gr(mod(p.x+floor(p.y/455.)*1515.,3030.)-1515.,2.5,1.5),lapj=gr(row-1.,2.,3.); float a=fb(uv,vec2(180.,60.)); f.h=6.*(1.-gr(g,3.5,2.5))-7.*joint-6.*lapj+.7*a; f.c=vec3(.95+.08*(a-.5))*(1.-.42*gr(g,3.,2.))*(1.-.5*joint)*(1.-.45*lapj); f.r=.74;`],
  brick: [1.82, .91, `vec2 n=vec2(8.,12.),p=uv*n; float row=floor(p.y); p.x+=.5*mod(row,2.); vec2 i=vec2(mod(floor(p.x),n.x),row),q=(fract(p)-.5)*vec2(227.5,75.8); float b=sq(q,vec2(109.,33.),4.,2.2),k=h1(i+3.1),a=fb(uv,vec2(90.,45.)); f.h=b*(7.+1.6*k)+1.6*a; f.c=mix(vec3(.62,.6,.57),vec3(.78+.34*k+.2*(a-.5)),b); f.t=mix(.35,1.,b); f.r=.86;`],
  stone: [1.82, .91, `vec2 n=vec2(4.,8.),p=uv*n; float row=floor(p.y),s=h1(vec2(row,7.)); p.x+=s*4.; float c=mod(floor(p.x),4.); vec2 q=(fract(p)-.5)*vec2(455.,113.7); float split=step(.55,h1(vec2(c,row))); if(split>.5){ float e=sign(q.x); q.x=abs(q.x)-113.7; c+=e*.31; } float b=sq(q,vec2(mix(222.,108.,split),52.),7.,3.),k=h1(vec2(c*3.7,row+2.)),a=fb(uv,vec2(60.,30.)); f.h=b*(9.+5.*k)+9.*a*b; f.c=mix(vec3(.5),vec3(.72+.36*k+.3*(a-.5)),b); f.t=mix(.4,1.,b); f.r=.88;`],
  spandrel: [.96, .96, `float x=uv.x*960.,g=mod(x,96.)-48.,a=fb(uv,vec2(30.,4.)); f.h=11.*smoothstep(3.,9.,abs(g))-1.5*gr(abs(g)-30.,1.5,2.); f.c=vec3(.96+.05*(a-.5))*(1.-.45*gr(g,3.,4.)); f.r=.42+.1*a;`],
  panel: [1.82, .6, `vec2 p=uv*vec2(1820.,600.); float j=max(gr(mod(p.y+300.,600.)-300.,4.,2.5),gr(mod(p.x+910.,1820.)-910.,4.,2.5)); float a=fb(uv,vec2(90.,30.)),m=fb(uv,vec2(5.,2.)); f.h=-8.*j+1.*a; f.c=vec3(.95+.07*(a-.5)+.07*(m-.5))*(1.-.5*j); f.r=.88;`],
  tile45: [.8, .8, `vec2 n=vec2(8.,16.),p=uv*n; vec2 i=mod(floor(p),n),q=(fract(p)-.5)*vec2(100.,50.); float b=sq(q,vec2(47.,22.),1.6,1.1),k=h1(i+1.7),a=fb(uv,vec2(64.)); f.h=b*(5.5+.8*k)+.5*a; f.c=mix(vec3(.6,.59,.57),vec3(.83+.26*k+.06*(a-.5)),b); f.t=mix(.25,1.,b); f.r=mix(.9,.34+.2*k,b);`],
  tile50: [.5, .5, `vec2 n=vec2(10.),p=uv*n; vec2 i=floor(p),q=(fract(p)-.5)*50.; float b=sq(q,vec2(22.6),1.5,1.),k=h1(i+5.); f.h=b*(4.+.7*k); f.c=mix(vec3(.72),vec3(.9+.14*k),b); f.t=mix(.3,1.,b); f.r=mix(.9,.3,b);`],
  concrete: [3.6, 1.8, `vec2 p=uv*vec2(3600.,1800.); vec2 g=mod(p+vec2(450.,900.),vec2(900.,1800.))-vec2(450.,900.); float j=max(gr(g.x,2.,2.),gr(abs(g.y)-900.,2.,2.)); vec2 c=mod(p,vec2(450.,600.))-vec2(225.,300.); float o=smoothstep(15.,12.,length(c)); float a=fb(uv,vec2(28.,14.)),m=fb(uv,vec2(5.,3.)),s=fb(uv,vec2(40.,2.)); f.h=-3.*j-14.*o+.9*a; f.c=vec3(.74,.735,.71)*(.9+.24*(m-.5)+.16*(a-.5)+.12*(s-.5))*(1.-.35*j)*(1.-.45*o); f.t=.45; f.r=.84;`],
  boards: [1.2, 1.2, `float x=uv.x*8.,i=floor(x),g=(fract(x)-.5)*150.,k=h1(vec2(i,3.)); float a=fb(vec2(uv.x*1.,uv.y+k),vec2(120.,4.)),b=fb(uv,vec2(240.,14.)); f.h=8.*smoothstep(72.,66.,abs(g))+1.8*a; f.c=vec3(.74+.3*k+.4*(a-.5)+.2*(b-.5))*(1.-.6*smoothstep(68.,74.,abs(g))); f.r=.86;`],
  corrugated: [.768, .768, `float x=uv.x*768.; f.h=9.*sin(x/76.8*6.28318); float a=fb(uv,vec2(24.,4.)),s=fb(uv,vec2(48.,2.)),r=smoothstep(.73,.9,s*.65+a*.42); f.c=mix(vec3(.9+.16*(a-.5)),vec3(.36,.19,.1),r); f.t=1.-.9*r; f.r=.5+.35*r;`],
  block: [1.6, .8, `vec2 n=vec2(4.,4.),p=uv*n,i=floor(p),q=(fract(p)-.5)*vec2(400.,200.); float b=sq(q,vec2(195.,95.),3.,3.),k=h1(i+9.),a=fb(uv,vec2(120.,60.)),c=ce(uv,vec2(130.,65.)),m=fb(uv,vec2(4.,2.)); f.h=b*(6.+.5*k)+1.8*(1.-c)+1.5*a; f.c=vec3(.66,.655,.63)*(.86+.13*k+.3*(a-.5)+.26*(m-.5))*mix(.82,1.,b); f.t=.35; f.r=.96;`],
  ribblock: [1.2, .8, `vec2 n=vec2(3.,4.),p=uv*n,i=floor(p),q=(fract(p)-.5)*vec2(400.,200.); float b=sq(q,vec2(196.,96.),3.,2.),x=mod(q.x+200.,50.)-25.,k=h1(i+4.),a=fb(uv,vec2(90.,60.)); f.h=b*(5.+11.*smoothstep(19.,10.,abs(x)))+3.*a; f.c=vec3(.84+.12*k+.3*(a-.5))*mix(.75,1.,b)*mix(.8,1.,smoothstep(21.,12.,abs(x))); f.t=.9; f.r=.95;`],
  slate: [1.82, .91, `vec2 p=vec2(uv.x*8.,uv.y*5.); float row=floor(p.y),y=fract(p.y); p.x+=mod(row,2.)*.5+.2*h1(vec2(row,2.)); float i=mod(floor(p.x),8.),x=(fract(p.x)-.5)*227.; float k=h1(vec2(i,row)),drop=step(.5,h1(vec2(i+3.,row+5.)))*.09; float edge=smoothstep(.0+drop,.035+drop,y); float slit=gr(abs(x)-113.5,2.,1.5)*step(y,.98); float a=fb(uv,vec2(120.,60.)),m=fb(uv,vec2(5.,3.)); f.h=6.*edge*(1.-.75*y)-3.*slit+.8*a; f.c=vec3(.84+.18*k+.24*(a-.5)+.22*(m-.5))*mix(.42,1.,edge)*(1.-.4*slit); f.r=.88;`],
  kawara: [1.06, .94, `vec2 p=uv*4.; float i=mod(floor(p.x),4.),x=fract(p.x),row=floor(p.y); float roll=.5+.5*cos((x-.12)*6.28318); float prof=x<.32?sin(x/.32*3.14159)*1.:-.34*sin((x-.32)/.68*3.14159); float lip=.05*sin(x*6.28318); float y=fract(p.y-lip),k=h1(vec2(i,row)),a=fb(uv,vec2(40.)); float edge=smoothstep(0.,.06,y); f.h=30.*prof+15.*edge*(1.-.8*y); f.c=vec3(.86+.2*k+.1*(a-.5))*mix(.38,1.,edge)*mix(.72,1.,smoothstep(-.34,.1,prof)); f.r=.46+.2*a;`],
  seam: [.91, 1.82, `float x=uv.x*910.,g=mod(x,455.)-227.5,a=fb(uv,vec2(8.,10.)); f.h=22.*smoothstep(14.,10.,abs(g)); f.c=vec3(.96+.07*(a-.5))*(1.-.3*gr(abs(g)-14.,3.,4.)); f.r=.44+.12*a;`],
  sheet: [2., 2., `vec2 p=uv*2000.; float j=max(gr(mod(p.x+500.,1000.)-500.,5.,4.),gr(mod(p.y+1000.,2000.)-1000.,5.,4.)); float m=fb(uv,vec2(4.)),a=fb(uv,vec2(60.)); f.h=-2.*j+.5*a; f.c=vec3(.7+.36*(m-.5)+.1*(a-.5))*(1.-.2*j); f.r=.9;`],
  paver: [.8, .8, `vec2 p=uv*vec2(4.,8.); float row=floor(p.y); p.x+=.5*mod(row,2.); vec2 i=vec2(mod(floor(p.x),4.),row),q=(fract(p)-.5)*vec2(200.,100.); float b=sq(q,vec2(97.,47.),4.,2.),k=h1(i+11.),a=fb(uv,vec2(70.)); f.h=b*5.+1.3*a; f.c=vec3(.74+.26*k+.34*(a-.5))*mix(.5,1.,b); f.t=1.; f.r=.93;`],
  flag: [1.2, 1.2, `vec2 p=uv*4.,i=floor(p),q=(fract(p)-.5)*300.; float b=sq(q,vec2(147.5),2.,2.),k=h1(i+2.),a=fb(uv,vec2(90.)),m=fb(uv,vec2(5.)); f.h=b*4.+.8*a; f.c=vec3(.84+.12*k+.24*(a-.5)+.14*(m-.5))*mix(.55,1.,b); f.t=1.; f.r=.92;`],
  studs: [.6, .6, `vec2 q=(fract(uv*2.)-.5)*300.,d=mod(uv*600.,60.)-30.; float b=sq(q,vec2(147.),3.,2.),o=smoothstep(12.,8.,length(d)),a=fb(uv,vec2(50.)); f.h=b*4.+5.*o; f.c=vec3(.93+.2*(a-.5))*mix(.5,1.,b)*mix(.93,1.,o); f.r=.8;`],
  bars: [.6, .6, `vec2 q=(fract(uv*2.)-.5)*300.; float x=mod(uv.x*600.+37.5,75.)-37.5,b=sq(q,vec2(147.),3.,2.),o=smoothstep(12.,8.,abs(x))*step(abs(q.y),136.),a=fb(uv,vec2(50.)); f.h=b*4.+5.*o; f.c=vec3(.93+.2*(a-.5))*mix(.5,1.,b)*mix(.93,1.,o); f.r=.8;`],
  gutter: [1.2, .5, `vec2 p=uv*vec2(1200.,500.); float j=gr(mod(p.x,600.)-300.,3.,2.),lip=smoothstep(.93,.97,uv.y),a=fb(uv,vec2(100.,42.)),m=fb(uv,vec2(5.,2.)),c=ce(uv,vec2(150.,62.)); f.h=-5.*j+1.2*(1.-c)+.8*a-3.*lip; f.c=vec3(.6,.595,.57)*(.95+.34*(a-.5)+.4*(m-.5))*(1.-.5*j)*(1.-.25*lip); f.t=0.; f.r=.94;`],
  grate: [.5, .5, `vec2 p=uv*500.; float x=mod(p.x,31.25)-15.6,y=mod(p.y+62.5,125.)-62.5; float b=max(smoothstep(5.,3.4,abs(x)),smoothstep(4.,3.,abs(y))),r=max(smoothstep(242.,245.,abs(p.y-250.)),smoothstep(242.,245.,abs(p.x-250.))); b=max(b,r); f.h=26.*b; f.c=mix(vec3(.02),vec3(.36,.36,.35),b); f.t=0.; f.r=.6;`],
  louver: [.48, .48, `float y=mod(uv.y*480.,30.)/30.; f.h=9.*y; f.c=vec3(.3+.72*smoothstep(.0,.55,y)); f.r=.55;`],
  shutter: [.76, .76, `float y=(fract(uv.y*10.)-.5)*2.,a=fb(uv,vec2(6.,10.)); f.h=7.*sqrt(max(0.,1.-y*y*.92)); f.c=vec3(.93+.12*(a-.5))*(.62+.38*smoothstep(1.,.75,abs(y))); f.r=.45+.15*a;`],
  smooth: [1., 1., `float a=fb(uv,vec2(5.)); f.h=.25*vn(uv,vec2(160.)); f.c=vec3(.97+.05*(a-.5)); f.r=.5;`],
  steel: [1., 1., `float a=fb(uv,vec2(6.)),s=fb(uv,vec2(60.,3.)),r=smoothstep(.66,.8,a*.6+s*.5); f.h=.3*vn(uv,vec2(120.)); f.c=mix(vec3(.95+.12*(a-.5)),vec3(.38,.2,.11),r); f.t=1.-.85*r; f.r=.48+.4*r;`],
  grain: [1.2, 1.2, `float a=fb(uv,vec2(70.,3.)),b=fb(uv,vec2(200.,9.)); f.h=.6*a; f.c=vec3(.84+.5*(a-.5)+.24*(b-.5)); f.r=.5;`],
  slope: [.6, .4, `vec2 p=uv*vec2(600.,400.); float x=mod(p.x+p.y,28.)-14.,y=mod(p.x-p.y,28.)-14.; float o=max(smoothstep(4.,2.,abs(x))*step(7.,abs(y)),smoothstep(4.,2.,abs(y))*step(7.,abs(x))),a=fb(uv,vec2(20.)); f.h=3.*o; f.c=vec3(.9+.3*(a-.5)+.1*o); f.r=.72;`],
  ballast: [1.6, 1.6, `float c=ce(uv,vec2(34.)),d=ce(uv+.31,vec2(47.)),a=fb(uv,vec2(40.)),m=fb(uv,vec2(5.)); f.h=34.*(1.-min(c,d*1.1)); f.c=vec3(.47,.42,.37)*(.45+.95*(1.-min(c,1.))+.5*(a-.5)+.3*(m-.5)); f.t=0.; f.r=.97;`],
  cement: [3., 3., `vec2 p=uv*3000.; float j=max(gr(mod(p.x+1500.,3000.)-1500.,4.,3.),gr(mod(p.y+1500.,3000.)-1500.,4.,3.)),a=fb(uv,vec2(70.)),m=fb(uv,vec2(5.)),b=fb(uv,vec2(160.,11.)); f.h=-4.*j+.8*a; f.c=vec3(.71,.705,.68)*(.94+.2*(m-.5)+.18*(a-.5)+.1*(b-.5))*(1.-.4*j); f.t=.2; f.r=.93;`],
  gravel: [1.2, 1.2, `float c=ce(uv,vec2(56.)),d=ce(uv+.31,vec2(71.)),a=fb(uv,vec2(60.)),m=fb(uv,vec2(5.)),k=1.-min(c,d*1.1); f.h=13.*k; f.c=vec3(.62,.60,.56)*(.5+.72*k+.5*(a-.5)+.3*(m-.5)); f.t=.3; f.r=.97;`],
  tarmac: [2.4, 2.4, `float c=ce(uv,vec2(230.)),a=fb(uv,vec2(90.)),m=fb(uv,vec2(5.)),s=fb(uv+.4,vec2(11.)); f.h=1.7*(1.-c); f.c=vec3(.41,.41,.415)*(.84+.3*(1.-c)+.34*(a-.5)+.22*(m-.5)+.12*(s-.5)); f.t=.2; f.r=.95;`],
  lawn: [2., 2., `float a=fb(uv,vec2(70.,110.)),b=fb(uv,vec2(140.,60.)),m=fb(uv,vec2(5.)),g=smoothstep(.4,.62,m*.6+a*.4); f.h=16.*a+6.*b; f.c=mix(vec3(.47,.435,.33),vec3(.385,.435,.255),g*.85)*(.62+.45*a+.32*b); f.t=0.; f.r=.98;`],
  soil: [2.4, 2.4, `float a=fb(uv,vec2(60.)),c=ce(uv,vec2(70.)),m=fb(uv,vec2(5.)),g=smoothstep(.56,.72,fb(uv,vec2(9.))); f.h=7.*a+3.*(1.-c); f.c=mix(vec3(.455,.395,.325),vec3(.34,.375,.21),g*.55)*(.9+.55*(a-.5)+.4*(m-.5)); f.t=0.; f.r=.98;`],
};
export const FIN = Object.fromEntries(Object.keys(LAYERS).map((k, i) => [k, i]));
export const FIN_SIZE = Object.values(LAYERS).map(([w, h]) => [w, h]);

// Colours of these are absolute rather than a modulation of the paint.
const PLAIN = new Set(['concrete', 'block', 'ballast', 'cement', 'gravel', 'tarmac', 'lawn', 'soil', 'gutter', 'grate']);

export async function drawFinishes(renderer, size = 512) {
  const names = Object.keys(LAYERS), make = () => {
    const rt = new THREE.WebGLArrayRenderTarget(size, size, names.length, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()), colorSpace: THREE.NoColorSpace });
    rt.texture.mipmapsAutoUpdate = false; return rt;
  };
  const tone = make(), relief = make(), scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; scene.add(quad);
  const vertexShader = 'in vec3 position; out vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }', raw = (fragmentShader, uniforms = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms, vertexShader, fragmentShader });
  // Each finish is evaluated once: colour on the left half, height with roughness on the right. Slopes and hollows are then read from the height.
  const first = new THREE.WebGLRenderTarget(size * 2, size, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const layers = names.map((n) => raw(`precision highp float; in vec2 vUv; out vec4 o; ${NOISE}
    Fin finish(vec2 uv){ Fin f; f.h=0.; f.c=vec3(1.); f.t=1.; f.r=.8; ${LAYERS[n][2]} return f; }
    void main(){ Fin f=finish(vec2(fract(vUv.x*2.),vUv.y)); o=vUv.x<.5?vec4(${PLAIN.has(n) ? 'clamp(f.c,0.,1.)' : 'sqrt(clamp(f.c,0.,1.))'},clamp(f.t,0.,1.)):vec4(f.h,clamp(f.r,0.,1.),0.,1.); }`));
  const copy = raw('precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D t; void main(){ o=texelFetch(t,ivec2(gl_FragCoord.xy),0); }', { t: { value: first.texture } });
  const slope = raw(`precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D t; uniform vec2 px; const ivec2 R=ivec2(${size},0); float h(ivec2 p){ return texelFetch(t,(p+${size})%${size}+R,0).r; }
    void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec2 c=texelFetch(t,p+R,0).rg,s=vec2(h(p-ivec2(1,0))-h(p+ivec2(1,0)),h(p-ivec2(0,1))-h(p+ivec2(0,1)))/(2.*px); s*=1./max(1.,length(s)*.72); vec3 n=normalize(vec3(s,1.)); float m=0.;
      for(int k=0;k<12;k++){ float a=float(k)*.5236; m+=h(p+ivec2(vec2(cos(a),sin(a))*(k%2==0?7.:14.)*${(size / 512).toFixed(2)})); } o=vec4(n.xy*.5+.5,c.g,clamp(1.-max(0.,m/12.-c.r)*.055,.35,1.)); }`, { t: { value: first.texture }, px: { value: new THREE.Vector2() } });
  const group = new THREE.Group(); for (const m of [...layers, copy, slope]) { const q = new THREE.Mesh(quad.geometry, m); q.frustumCulled = false; group.add(q); }
  try { await renderer.compileAsync(group, camera); } catch { /* compiled on first use below */ }
  const before = renderer.getRenderTarget(), mode = renderer.toneMapping, pass = (m, to, layer) => { quad.material = m; renderer.setRenderTarget(to, layer); renderer.render(scene, camera); }; renderer.toneMapping = THREE.NoToneMapping;
  layers.forEach((m, i) => { pass(m, first, 0); slope.uniforms.px.value.set(LAYERS[names[i]][0] * 1000 / size, LAYERS[names[i]][1] * 1000 / size); if (i === layers.length - 1) tone.texture.mipmapsAutoUpdate = relief.texture.mipmapsAutoUpdate = true; pass(copy, tone, i); pass(slope, relief, i); });
  renderer.setRenderTarget(before); renderer.toneMapping = mode; for (const m of [...layers, copy, slope]) m.dispose(); first.dispose(); quad.geometry.dispose();
  return { tone: tone.texture, relief: relief.texture, dispose() { tone.dispose(); relief.dispose(); } };
}

// One material for everything built: walls, roofs, fences, frames, and glass.
// Vertex data: `fin` = layer, kind, weathering, seed; `paint` = colour; `uv` = metres / tile size; `rise` = height above ground, pane size.
//   kind 0 opaque, 1 window of a home, 2 lit panel, 4 shop or lobby glass with a room behind, 6 smooth gloss (weathering = roughness)
//   with `wire`: 3 upright bars, 5 square mesh (weathering = share covered, pane = pitch in mm), drawn as coverage
export function kitMaterial(textures, { side = THREE.FrontSide, low = false, wire = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, side, alphaToCoverage: wire });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTone = { value: textures.tone }; sh.uniforms.uRelief = { value: textures.relief };
    sh.vertexShader = 'attribute vec4 fin; attribute vec4 paint; attribute vec2 rise; varying vec2 vFinUv; varying float vRise; flat varying vec4 vFin; flat varying float vPane; varying vec3 vPaint; varying vec3 vWall;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vFinUv=uv; vWall=normal; vFin=vec4(fin.xy*255.,fin.z*2.55,fin.w*31.875); vRise=rise.x*327.67; vPane=rise.y*327.67; vPaint=paint.rgb*(paint.rgb*(paint.rgb*.305306011+.682171111)+.012522878);');
    sh.fragmentShader = `precision highp sampler2DArray; uniform sampler2DArray uTone, uRelief; varying vec2 vFinUv; varying float vRise; flat varying vec4 vFin; flat varying float vPane; varying vec3 vPaint; varying vec3 vWall; float finRough, finAO, finGlass; vec3 finLit;
      float hash(float n){ return fract(sin(n*91.7+17.3)*43758.5453); }
      float hash2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      ${wire ? '' : `// A lit room seen through a shop window: walls, floor, a ceiling with lamps, and one or two rows of furniture.
      // use 0 shelves, 1 tables, 2 salon, 3 office, 4 laundry, 5 arcade, 6 workshop, 7 showcase, above that the hall of a block of flats.
      vec4 row(vec2 q, float use, float s){
        float n,x; if(use<.5){ if(q.y>1.32) return vec4(0.); float r=floor(q.y/.31),b=floor(q.x/.11+r*3.); n=hash2(vec2(b,r+s*17.)); vec3 g=mix(vec3(.6,.57,.52),.5+.5*cos(6.283*(n+vec3(0.,.33,.67))),.3)*(.3+.62*hash2(vec2(b*1.7,r+3.))); return vec4(g*smoothstep(.02,.05,abs(fract(q.y/.31)-.03)),1.); }
        if(use<1.5){ x=abs(fract(q.x/1.9+hash(s))-.5)*1.9; float top=step(x,.58)*step(abs(q.y-.71),.025),leg=step(abs(x-.05),.03)*step(q.y,.7),back=step(abs(x-.74),.035)*step(q.y,.88)+step(abs(x-.62),.16)*step(abs(q.y-.44),.03),cup=step(abs(x-.25),.035)*step(abs(q.y-.77),.045); if(cup>.5) return vec4(.62,.6,.55,1.); return vec4(vec3(.30,.18,.10)*(top>.5?1.5:.8),min(1.,top+leg+back)); }
        if(use<2.5){ x=abs(fract(q.x/1.55+hash(s))-.5)*1.55; float seat=step(x,.27)*step(abs(q.y-.52),.09)+step(x,.24)*step(abs(q.y-.86),.24)+step(x,.05)*step(q.y,.45)+step(x,.25)*step(q.y,.05); return vec4(vec3(.05,.045,.045)+.03*hash(s),min(1.,seat)); }
        if(use<3.5){ if(q.y<.96) return vec4(mix(vec3(.62,.60,.55),vec3(.44,.34,.24),step(.5,hash(s*3.3)))*(q.y>.90?1.25:.85),1.); x=abs(fract(q.x/1.6+.3)-.5)*1.6; return vec4(.05,.055,.06,step(x,.24)*step(q.y,1.32)*step(1.0,q.y)+step(x,.03)*step(q.y,1.02)); }
        if(use<4.5){ if(q.y>1.86) return vec4(0.); vec2 c=vec2(abs(fract(q.x/.72)-.5)*.72,abs(fract(q.y/.93)-.46)*.93); float r=length(c); return vec4(r<.17?vec3(.05,.06,.07):r<.21?vec3(.42,.44,.45):vec3(.70,.72,.73)*(c.x>.345?.55:1.),1.); }
        if(use<5.5){ x=fract(q.x/.86)-.5; n=floor(q.x/.86); if(q.y>1.66||abs(x)>.44) return vec4(0.); float scr=step(abs(x),.34)*step(abs(q.y-1.13),.24); vec3 k=.5+.5*cos(6.283*(hash2(vec2(n,s))+vec3(0.,.33,.67)+q.y*.5+.2*step(.5,fract(q.x*7.)))); return vec4(scr>.5?k*2.1:q.y>1.46?k.zxy*1.6:vec3(.07,.07,.10),1.); }
        if(use<6.5) return vec4(0.);
        if(use<7.5){ if(q.y>1.2) return vec4(0.); if(q.y<.42) return vec4(.55,.50,.44,1.); float r=floor((q.y-.42)/.25),b=floor(q.x/.13); vec2 c=vec2(fract(q.x/.13)-.5,fract((q.y-.42)/.25)); n=hash2(vec2(b,r+s*9.)); float cake=step(abs(c.x),.36)*step(c.y,.30+.25*n)*step(.06,c.y); return vec4(q.y>1.17?vec3(.8):cake>.5?mix(vec3(.85,.72,.5),n<.5?vec3(.55,.24,.16):vec3(.95,.86,.84),step(.4,n))*1.3:vec3(.92,.88,.78)*1.1*(c.y<.06?.5:1.),1.); }
        return vec4(0.); }
      vec3 room(vec2 at, vec3 d, float s, float W, float light, float use){
        float H=2.62,D=(use>.5&&use<2.5||use>6.5?3.0:3.4)+2.4*hash(s*1.9); vec3 p=vec3(at,0.); vec3 inv=1./max(abs(d),vec3(1e-4)); float tx=((d.x>0.?W-p.x:p.x))*inv.x,ty=((d.y>0.?H-p.y:p.y))*inv.y,tz=D*inv.z,t=min(tx,min(ty,tz)); vec3 q=p+d*t,col=vec3(0.),glow=vec3(0.); float n=hash(s*4.7);
        bool wood=use>.5&&use<1.5||use>6.5&&use<7.5&&n<.5; vec3 lamp=wood?vec3(1.,.74,.46):use>4.5&&use<5.5?vec3(.62,.66,1.):use<2.5&&use>1.5&&n>.5?vec3(1.,.84,.62):vec3(1.,.97,.90),wall=wood?mix(vec3(.46,.31,.19),vec3(.68,.60,.46),step(.5,hash(s*8.1))):use>4.5&&use<5.5?vec3(.16,.14,.22):use>5.5&&use<6.5?vec3(.40,.40,.38):mix(vec3(.72,.70,.66),vec3(.62,.66,.66),n),ground=wood?vec3(.34,.22,.14):use>5.5&&use<6.5?vec3(.30,.30,.29):mix(vec3(.50,.48,.45),vec3(.42,.34,.26),step(.6,hash(s*6.3))); float hit=0.;
        for(int k=0;k<2;k++){ float z=(use>6.5?.75:use>2.5&&use<3.5?1.7:1.1)+1.35*float(k),u=z*inv.z; if(hit>.5||z>D-.5||u>t||(k>0&&(use>2.5&&use<3.5||use>6.5))) continue; vec3 r=p+d*u; vec4 f=row(r.xy,use,s+float(k)*3.7); if(f.a>.5){ q=r; t=u; hit=1.; col=min(f.rgb,vec3(1.)); glow=max(f.rgb-1.,vec3(0.))*1.6; } }
        vec3 ceiling=vec3(0.); bool above=false;
        if(hit>.5) {} else if(t==tz){ col=wall; vec2 c=vec2(0.);
          if(use<.5){ if(q.y<1.95) col=row(vec2(q.x+.4,mod(q.y,1.24)),0.,s+9.).rgb; } else if(use<1.5){ c=vec2(abs(fract(q.x/.21)-.5)*.21,abs(q.y-1.92)); if(c.x<.055&&c.y<.19&&hash(floor(q.x/.21)+s)<.8) col=vec3(.90,.86,.74); if(q.y<1.05) col*=.62; } else if(use<2.5){ c=vec2(abs(fract(q.x/1.55+hash(s))-.5)*1.55,abs(q.y-1.45)); if(c.x<.40&&c.y<.62) col=c.x>.37||c.y>.59?vec3(.12):vec3(.50,.53,.55)*(.8+.4*fract(q.x*1.3+q.y*.6)); } else if(use<3.5||use>7.5){ c=vec2(abs(fract(q.x/.82)-.5)*.82,abs(q.y-1.5)); float k=hash(floor(q.x/.82)*1.7+s); if(use>7.5){ if(q.x<2.2&&q.y>.55&&q.y<1.65) col=vec3(.46,.48,.49)*(min(fract(q.x/.31),fract(q.y/.14))<.07?.45:1.); } else if(k<.75&&c.x<.27&&c.y<.38) col=mix(vec3(.86,.88,.88),.5+.5*cos(6.283*(k*3.+vec3(0.,.3,.6))),.38)*(c.y<.3?1.:.75); } else if(use<4.5) col=wall*(.9+.1*step(.5,fract(q.y*3.))); }
        else if(t==ty){ if(d.y>0.){ above=true; if(wood){ vec2 g=(fract(q.xz/vec2(1.5,1.7))-.5)*vec2(1.5,1.7); ceiling=lamp*mix(.22,6.,step(length(g),.10))*light; } else { vec2 g=abs(fract(q.xz/vec2(1.9,1.3))-.5); float on=step(g.x,.33)*step(g.y,.07); ceiling=lamp*mix(use>4.5&&use<6.5?.12:.5,5.5,on)*light; } } else col=ground*(.85+.15*step(.02,min(fract(q.x/.45),fract(q.z/.45)))); }
        else col=wall*.92;
        float fall=mix(1.,.45,smoothstep(0.,D,q.z))*(.7+.3*q.y/H); vec3 day=vec3(.9,1.,1.12)*.55*exp(-q.z*.9); return above ? ceiling : col*(lamp*fall*light+day*.6)+glow*light;
      }`}
      ` + sh.fragmentShader
      .replace('#include <color_fragment>', `
        float layer=floor(vFin.x+.5), kind=floor(vFin.y+.5); finGlass=0.; finLit=vec3(0.); vec4 tone=vec4(1.),relief=vec4(.5,.5,.8,1.);
        if(kind!=1.&&kind!=4.){ tone=texture(uTone,vec3(vFinUv,layer)); relief=texture(uRelief,vec3(vFinUv,layer)); }
        diffuseColor.rgb=tone.rgb*tone.rgb*mix(vec3(1.),vPaint,tone.a); finRough=relief.b; finAO=relief.a;
        ${wire ? `float pitch=vPane*.1; vec2 g=vFinUv/pitch,w=max(fwidth(g),vec2(1e-4)),c=abs(fract(g)-.5); vec2 bar=clamp((vFin.z*.5-c)/w+.5,0.,1.); bar=mix(bar,vec2(vFin.z),smoothstep(vec2(.45),vec2(1.1),w)); float cover=kind==3.?bar.x:max(bar.x,bar.y); diffuseColor.a=cover; if(cover<.03) discard;` : `
        if(kind==1.){
          // Behind the pane: a dim room, a lace curtain in folds, or obscured glass in small washroom windows.
          float s=vFin.w; float what=hash(s*3.1+1.); finGlass=1.; finRough=.04; finAO=1.; float u=vFinUv.x,v=vFinUv.y;
          vec3 dim=vec3(.032,.034,.037)*(.6+1.1*hash(s*7.7)); float folds=.5+.5*sin(u*(38.+20.*hash(s))+2.5*sin(u*9.+s*20.)); folds=mix(.5,folds,1.-smoothstep(12.,45.,vFogDepth));
          vec3 cloth=mix(vec3(.62,.62,.6),mix(vec3(.52,.44,.34),vec3(.36,.41,.44),hash(s*2.7)),step(.72,hash(s*6.1))); vec3 lace=cloth*mix(.52,.86,folds)*(.42+.3*hash(s*5.3)); float open=.1+.55*hash(s*9.1);
          float drawn=what<.6?1.:what<.84?step(open*vPane,u):0.; diffuseColor.rgb=mix(dim,lace,drawn*.92);
          if(vFin.z>.75){ diffuseColor.rgb=vec3(.40,.43,.43)*(.8+.3*hash(s*3.3)); finRough=.38; finGlass=.4; }
        } else if(kind==4.){
          vec3 N=normalize(vWall),R=vec3(N.z,0.,-N.x),E=normalize(vFogWorld-cameraPosition); finGlass=1.; finRough=.03; finAO=1.; diffuseColor.rgb=vec3(.004);
          finLit=room(vFinUv,vec3(dot(E,R),E.y,max(.02,-dot(E,N))),vFin.w,max(1.,vPane),vFin.z,layer)*.62;
        } else if(kind==6.){ finRough=vFin.z; finGlass=.55; diffuseColor.rgb=vPaint; }`}
        #ifndef PLAIN_FINISH
        else {
          // Rain streaks below ledges and splash marks near the ground.
          vec3 w=vFogWorld; float side=w.x*.83+w.z*.71; float n1=texture(uTone,vec3(side*.31,w.y*.021,0.)).r,n2=texture(uTone,vec3(side*.083+.3,w.y*.05,1.)).r;
          float patchy=smoothstep(.93,.985,texture(uTone,vec3(side*.017,w.y*.019,0.)).r),near=1.-.6*smoothstep(25.,90.,vFogDepth); float dirt=vFin.z*((smoothstep(.93,.99,n1)*.1+smoothstep(.94,1.,n2)*.075)*(.3+.9*patchy)*near+.34*smoothstep(.5,.0,vRise)*n1); diffuseColor.rgb*=1.-min(.6,dirt)*vec3(.82,.88,1.);
        }
        #endif
        if(kind==2.) finLit=diffuseColor.rgb*vFin.z;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=finRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=0.;')
      .replace('#include <normal_fragment_maps>', `
        if(finGlass==0.){ vec3 q0=dFdx(-vViewPosition),q1=dFdy(-vViewPosition); vec2 s0=dFdx(vFinUv),s1=dFdy(vFinUv); vec3 N=normal,p1=cross(q1,N),p0=cross(N,q0),T=p1*s0.x+p0*s1.x,B=p1*s0.y+p0*s1.y; float d=max(dot(T,T),dot(B,B));
          if(d>0.){ float k=inversesqrt(d); vec2 xy=(relief.rg*2.-1.)*${low ? '.7' : '1.'}*faceDirection; normal=normalize(mat3(T*k,B*k,N)*vec3(xy,sqrt(max(.05,1.-dot(xy,xy))))); } }
        else if(finGlass>.9) { float s=vFin.w*31.; normal=normalize(normal+mat3(viewMatrix)*vec3(sin(s+vFogWorld.y*2.1),sin(s*1.7+vFogWorld.x*1.7+vFogWorld.z*1.3),cos(s))*.006); }`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n if(finGlass>0.) material.specularColor=material.specularColorBlended=vec3(mix(.04,.1,finGlass));')
      .replace('#include <aomap_fragment>', `
        reflectedLight.indirectDiffuse*=finAO; reflectedLight.indirectSpecular*=finAO; reflectedLight.directDiffuse*=mix(1.,finAO,.4);
        // The street reflects itself, not open sky, unless the mirrored ray climbs over the roofs.
        { vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix); float sky=smoothstep(-.02,.42,ray.y); reflectedLight.indirectSpecular=mix(reflectedLight.indirectSpecular*vec3(.34,.33,.31),reflectedLight.indirectSpecular,sky); }`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=finLit;');
  };
  m.customProgramCacheKey = () => 'town-kit' + low + wire; return m;
}

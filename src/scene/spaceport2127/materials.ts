import * as THREE from 'three';

/**
 * The surfaces of Tanegashima 2127, from its web prototype (RC1). One material draws many meshes: colour, roughness
 * and light travel with the vertices. Everything is worked out in the city's own metres, so turning the city (place.ts)
 * does not change its patterns. The shader text is the prototype's, on purpose.
 */
export interface SkinUniforms { uBones: THREE.IUniform<THREE.Texture>; uSample: THREE.IUniform<number>; uPer: THREE.IUniform<number>; uRows: THREE.IUniform<number> }
export interface RampStop { p: number; c: number[] }
interface Kind { plant?: boolean; skin?: SkinUniforms; ocean?: boolean; flat?: boolean }

const NOISE=`float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}

#ifdef LITE
float fbm(vec3 p){return n3(p)*.62+n3(p*2.6)*.38;}
#else
float fbm(vec3 p){return n3(p)*.55+n3(p*2.03)*.28+n3(p*4.1)*.17;}
#endif
`;
const WIND=`{vec3 o=vec3(instanceMatrix[3]);float al=o.x*.8-o.z*.6,ph=fract(sin(dot(o.xz,vec2(12.98,78.2)))*43758.5)*6.283-al*.12;
 float g=.65+.35*sin(al*.045-uTime*.42),s=(sin(uTime*1.5+ph)*.7+sin(uTime*2.6+ph*1.9)*.3)*g*uWind;transformed.xz+=vec2(.8,-.6)*s*.013*max(position.y,0.);}`;
// people and wakes: one rigid bone per vertex, bones in a half-float texture [sample][bone], blended between two samples
const SKIN_HEAD=`attribute float aBone;attribute vec3 aPos2;attribute vec2 aTwo;uniform highp sampler2D uBones;uniform float uSample;uniform int uPer,uRows;
mat4 bone(int s,int b){int x=(b%uPer)*3,y=s*uRows+b/uPer;vec4 a=texelFetch(uBones,ivec2(x,y),0),c=texelFetch(uBones,ivec2(x+1,y),0),d=texelFetch(uBones,ivec2(x+2,y),0);return mat4(a.x,c.x,d.x,0,a.y,c.y,d.y,0,a.z,c.z,d.z,0,a.w,c.w,d.w,1);}
mat4 skinM(float bb){int b=int(bb+.5),s=int(uSample);float f=fract(uSample);return bone(s,b)*(1.-f)+bone(s+1,b)*f;}
vec3 yup(vec3 p){return vec3(p.x,p.z,-p.y);}`;

export type CityMaterials = ReturnType<typeof createMaterials>;

/** One set for one renderer: the ground view and the launch have their own time, light and camera. */
export function createMaterials(turn: THREE.Matrix3, lite = false) {
  const U = {
    time: { value: 0 }, night: { value: 0 }, lamp: { value: 1 }, wind: { value: 1 },
    /** The camera, in city metres. */
    eye: { value: new THREE.Vector3() }, turn: { value: turn }, haze: { value: new THREE.Color(.52, .62, .72) },
  };
const patch = <M extends THREE.Material>(m: M, { plant, skin, ocean, flat }: Kind = {}): M => {
  m.onBeforeCompile=s=>{
    Object.assign(s.uniforms,{uTime:U.time,uNight:U.night,uLamp:U.lamp,uWind:U.wind,uEye:U.eye,uTurn:U.turn,uHaze:U.haze});if(skin)Object.assign(s.uniforms,skin);
    let v=s.vertexShader,f=s.fragmentShader;
    v=v.replace('#include <common>',`#include <common>\nuniform float uTime,uWind;${flat||ocean?'':'attribute vec4 aRM;varying vec4 vRM;'}varying vec3 vW;${skin?SKIN_HEAD:''}`);
    if(skin)v=v.replace('#include <beginnormal_vertex>','mat4 SK=skinM(aBone);'+(flat?'vec3 objectNormal=normal;':'vec3 objectNormal=yup(mat3(SK)*normal);')).replace('#include <begin_vertex>','vec3 transformed=yup((SK*vec4(position,1.)).xyz);if(aTwo.y>0.)transformed=mix(transformed,yup((skinM(aTwo.x)*vec4(aPos2,1.)).xyz),aTwo.y);');
    if(skin&&flat)v=v.replace('mat4 SK=skinM(aBone);vec3 objectNormal','vec3 objectNormal').replace('vec3 transformed=','mat4 SK=skinM(aBone);vec3 transformed=');
    if(!flat&&!ocean)v=v.replace('#include <color_vertex>','#include <color_vertex>\nvColor.rgb*=vColor.rgb;');
    if(plant)v=v.replace('#include <begin_vertex>',`#include <begin_vertex>\n#ifdef USE_INSTANCING\n${WIND}\n#endif`);
    v=v.replace('#include <project_vertex>',`#include <project_vertex>\n{vec4 q=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nq=instanceMatrix*q;\n#endif\nvW=q.xyz;}${flat||ocean?'':'vRM=aRM;'}`);
    f=f.replace('#include <common>',`#include <common>\nuniform float uTime,uNight,uLamp;uniform vec3 uEye,uHaze;uniform mat3 uTurn;varying vec3 vW;${flat||ocean?'':'varying vec4 vRM;'}${NOISE}`);
    if(!flat&&!ocean)f=f.replace('#include <roughnessmap_fragment>','float roughnessFactor=vRM.x;').replace('#include <metalnessmap_fragment>','float metalnessFactor=vRM.y;')
      .replace('#include <emissivemap_fragment>',`totalEmissiveRadiance+=vColor.rgb*vRM.z*uLamp*4.;
 if(vRM.w>.9){vec3 c=floor(vW/vec3(3.4,3.2,3.4));totalEmissiveRadiance+=vec3(1.,.70,.40)*uNight*(.25+.5*h3(c+.5));}
 else if(vRM.w>.1)totalEmissiveRadiance+=vec3(1.,.74,.46)*uNight*lit;`)
      // window grid of the Blender facades: 2.4 m by 3.3 m, 7 % and 16 % frame. It fades to its average where it gets finer than a pixel.
      .replace('#include <color_fragment>',`#include <color_fragment>
 float lit=0.;{
#ifdef LITE
 float n=n3(vW*.11);
#else
 float n=n3(vW*.9)*.6+n3(vW*.11)*.4;
#endif
 diffuseColor.rgb*=.93+.14*n;
 // plaza joints 1.5 m, roof solar cells 1.15 by 0.95 m, laid out in world space because the export has no UVs. They fade to their average like the facades.
 if(vRM.w>.01&&vRM.w<.09){bool pv=vRM.w<.035;vec2 q=vW.xz/(pv?vec2(1.15,.95):vec2(1.5)),w=max(fwidth(q),1e-4),e=pv?vec2(.061,.074):vec2(.033),f=fract(q);vec2 b=clamp((e-f)/w+.5,0.,1.)+clamp((f-1.)/w+.5,0.,1.);float av=e.x+e.y-e.x*e.y,fr=mix(max(b.x,b.y),av,smoothstep(.35,.9,max(w.x,w.y)));
  if(pv)diffuseColor.rgb=mix(vec3(.022,.04,.085),vec3(.42,.47,.52),fr);else diffuseColor.rgb*=mix(1.,1.27,fr-av);}
 if(vRM.w>.1&&vRM.w<.9){vec3 g=normalize(cross(dFdx(vW),dFdy(vW)));if(abs(g.y)<.6){vec2 q=vec2(dot(vW.xz,normalize(vec2(-g.z,g.x)+1e-5))/2.4,vW.y/3.3),w=max(fwidth(q),1e-4),e=vec2(.07,.16),f=fract(q);vec2 b=clamp((e-f)/w+.5,0.,1.)+clamp((f-1.)/w+.5,0.,1.);float fr=mix(max(b.x,b.y),.22,smoothstep(.35,.9,max(w.x,w.y)));vec2 c=floor(q);float r=h3(vec3(c,3.));
  if(vRM.w>.4)diffuseColor.rgb=mix(vec3(.12,.17,.20)*(.8+.45*r),vec3(.36,.35,.32),fr);lit=mix(step(.62,h3(vec3(floor(c.x/3.),c.y,7.)))*(.25+.6*r),.14,smoothstep(.35,.9,max(w.x,w.y)))*(1.-fr);}}}`);
    // Aerial haze of the Blender scene. Its own code, so that the application's other scenes keep three's fog.
    if(!flat)f=f.replace('#include <fog_fragment>','gl_FragColor.rgb=mix(gl_FragColor.rgb,uHaze,1.-exp(-length(vW-uEye)/9500.));');
    if(ocean)f=f.replace('#include <color_fragment>',`float depth=vColor.r,dist=length(vW-uEye),big=fbm(vec3(vW.xz*.028,3.));
 float edge=1.-clamp((depth*20.-7.*(fbm(vec3(vW.xz*.22,uTime*.05))-.45)-.2)/2.6,0.,1.),near=1.-clamp((depth*20.+9.*(big-.5)-1.)/6.5,0.,1.);
 vec2 w=vW.xz*.42+(fbm(vec3(vW.xz*.12,uTime*.06))-.5)*5.;float lace=1.-smoothstep(.0,.1,abs(n3(vec3(w,uTime*.12))-.5));
 float foam=max(edge,near)>.01?clamp(max(edge,near*lace)*smoothstep(.3,.55,fbm(vec3(vW.xz*1.6,uTime*.1))),0.,1.):0.;
 vec3 deep=ramp(clamp(depth+(big-.5)*.28,0.,1.));deep=mix(deep,vec3(.17,.42,.37),near*.4)*1.25;diffuseColor.rgb=mix(deep,vec3(.84,.88,.87),foam);`)
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=mix(.09,.7,foam)+.05+.2*smoothstep(150.,2200.,dist);')
      .replace('#include <normal_fragment_maps>',`{float k=1.-smoothstep(60.,520.,dist),sl=mix(.16,1.,k)*(1.-.6*smoothstep(500.,3000.,dist));vec2 e=vec2(.09,0.);
#ifdef LITE
#define HH(p) (n3(vec3((p)*vec2(.10,.22)+uTime*vec2(.03,.10),uTime*.12))*.34+n3(vec3((p)*mat2(.97,.24,-.24,.97)*vec2(.9,2.2)+uTime*vec2(.1,.3),uTime*.4))*.13*k)
#else
#define HH(p) (n3(vec3((p)*vec2(.10,.22)+uTime*vec2(.03,.10),uTime*.12))*.34+n3(vec3((p)*mat2(.9,.42,-.42,.9)*vec2(.55,1.3)-uTime*vec2(.05,.12),uTime*.22+4.))*.13+n3(vec3((p)*mat2(.97,.24,-.24,.97)*vec2(1.5,3.6)+uTime*vec2(.1,.3),uTime*.4))*.062*k+n3(vec3((p)*mat2(.8,-.6,.6,.8)*vec2(4.,8.),uTime*.7))*.024*k*k)
#endif
 vec2 p=vW.xz;float h=HH(p);vec3 wn=normalize(vec3((h-HH(p+e.xy))*sl*1.35,e.x,(h-HH(p+e.yx))*sl*1.35));normal=normalize((viewMatrix*vec4(uTurn*wn,0.)).xyz);}`)
      .replace('#include <common>','#include <common>\n__RAMP__').replace('__RAMP__',String(m.userData.ramp));
    s.vertexShader=v;s.fragmentShader=f;
  };
  m.customProgramCacheKey=()=>'t27'+[!!plant,!!skin,!!ocean,!!flat].join();return m;
};
  const std = (o: THREE.MeshStandardMaterialParameters = {}, kind?: Kind) => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
    if (lite) m.defines = { ...m.defines, LITE: 1 };
    return patch(m, kind);
  };
  return {
    uniforms: U,
    solid: std({ side: THREE.DoubleSide, shadowSide: THREE.FrontSide }),
    plant: std({ side: THREE.DoubleSide }, { plant: true }),
    glass: std({ transparent: true, opacity: .35, depthWrite: false }),
    skinned: (skin: SkinUniforms) => std({ side: THREE.DoubleSide }, { skin }),
    skinnedDepth: (skin: SkinUniforms) => patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), { skin, flat: true }),
    ocean(stops: readonly RampStop[]) {
      const m = new THREE.MeshStandardMaterial({ vertexColors: true });
      m.userData.ramp = `vec3 ramp(float x){vec3 c=vec3(${stops[0].c});${stops.slice(1).map((s, i) => `c=mix(c,vec3(${s.c}),smoothstep(${stops[i].p.toFixed(4)},${s.p.toFixed(4)},x));`).join('')}return c;}`;
      if (lite) m.defines = { ...m.defines, LITE: 1 };
      return patch(m, { ocean: true });
    },
  };
}

import * as T from 'three'
// Local, normalized arch coordinates. RG = mass / thermal field, BA = velocity.
// Two fixed subpasses keep the published texture identity stable across frames.
export function createFlow(renderer,tier){
 if(tier==='lite'){
  const texture=new T.DataTexture(new Uint8Array([0,0,128,128]),1,1)
  texture.needsUpdate=true
  return {texture,enabled:false,update(){},dispose(){texture.dispose()}}
 }
 const n=tier==='ultra'?256:128,hz=n===256?60:30
 const target=()=>new T.WebGLRenderTarget(n,n,{type:T.HalfFloatType,depthBuffer:false})
 const previous=target(), advected=target()
 const uniforms={src:{value:previous.texture},delta:{value:1/hz},texel:{value:1/n},clock:{value:0},forcing:{value:new T.Vector4()},initial:{value:true}}
 const make=body=>new T.ShaderMaterial({depthWrite:false,depthTest:false,uniforms,
 vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
 fragmentShader:`varying vec2 v;uniform sampler2D src;uniform float texel,delta,clock;uniform bool initial;uniform vec4 forcing;
 vec2 spin(vec2 p){return vec2(-p.y,p.x);}
 void main(){
   vec2 p=(v-vec2(.5,0.))*vec2(2.,1.39);
   float side=sign(p.x);
   float rise=forcing.z;
   ${body}
 }`})
 const transport=make(`
   vec4 old=texture2D(src,v);
   vec2 velocity=initial?vec2(0.):old.ba*2.-1.;
   vec2 mid=v-velocity*delta*.5;
   vec2 u=initial?vec2(0.):texture2D(src,mid).ba*2.-1.;
   vec2 coord=v-u*delta;
   vec4 q=texture2D(src,coord);
   // Forget off-grid samples and reject stale plasma during new ignition.
   if(initial||coord.y<0.||coord.y>1.||abs(coord.x-.5)>.5)q=vec4(0.,0.,.5,.5);
   gl_FragColor=q;
 `)
 const confine=make(`
   vec4 q=texture2D(src,v);
   vec2 dx=vec2(texel,0.),dy=dx.yx;
   vec4 neighbors=(texture2D(src,v+dx)+texture2D(src,v-dx)+texture2D(src,v+dy)+texture2D(src,v-dy))*.25;
   q=mix(q,neighbors,min(.24,delta*6.));
   vec2 bend=vec2(p.x-.12*sin(clock*.9+p.y*2.)*p.y,p.y);
   vec2 radial=bend/vec2(.51,.91);
   float arc=length(radial);
   vec2 tangent=spin(radial)/max(arc,.1);
   vec2 force=-side*tangent*vec2(.22,.42)*(.38+rise);
   force-=radial*clamp(arc-1.,-.4,.4)*.65;
   force.y+=.28*q.g-.22*max(0.,q.r-q.g);
   vec2 curl=vec2(cos(19.*p.y-clock*2.1)*sin(13.*p.x+clock),
                  -13./19.*cos(13.*p.x+clock)*sin(19.*p.y-clock*2.1));
   force+=curl*.13+vec2(.05*sin(p.y*21.+clock),.09*forcing.w);
   vec2 vel=mix(q.ba*2.-1.,force,1.-exp(-delta*6.));
   float foot=exp(-65.*pow(abs(abs(p.x)-.42),2.)-32.*p.y*p.y);
   float source=foot*forcing.x*7.+forcing.w*5.*exp(-26.*dot(p-vec2(0.,.68),p-vec2(0.,.68)));
   float jet=exp(-26.*(arc-1.)*(arc-1.))*forcing.x;
   vec2 gas=q.rg*exp(-delta*vec2(.86,1.53));
   gas+=delta*(source+jet*1.9)*vec2(1.,.24+1.35*forcing.y);
   gas*=1.-smoothstep(.94,1.,v.y);
   gl_FragColor=vec4(clamp(gas,0.,1.),clamp(.5+.5*vel,0.,1.));
 `)
 const mesh=new T.Mesh(new T.PlaneGeometry(2,2),transport),camera=new T.OrthographicCamera(-1,1,1,-1,0,1)
 let step=-1
 return {enabled:true,texture:previous.texture,hz,update(t,r){
  const end=Math.floor(t*hz)
  if(step<0||end<step||end-step>6){step=end-1;uniforms.initial.value=true}
  if(step===end)return
  const save=renderer.getRenderTarget()
  const face=renderer.getActiveCubeFace(), level=renderer.getActiveMipmapLevel()
  try {
  uniforms.forcing.value.set(r.energy,r.heat,r.velocity,r.reconnect)
  while(step<end){
   uniforms.clock.value=++step/hz
   mesh.material=transport;uniforms.src.value=previous.texture;renderer.setRenderTarget(advected);renderer.render(mesh,camera)
   mesh.material=confine;uniforms.src.value=advected.texture;renderer.setRenderTarget(previous);renderer.render(mesh,camera)
   uniforms.initial.value=false
  }
  } finally { renderer.setRenderTarget(save,face,level) }
 },dispose(){previous.dispose();advected.dispose();mesh.geometry.dispose();transport.dispose();confine.dispose()}}
}

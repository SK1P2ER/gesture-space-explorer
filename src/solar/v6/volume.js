import * as THREE from 'three'

// A seamless velocity and density atlas shared by every active volume.
// Trigonometric basis functions are baked once, not evaluated for each ray.
function plasmaAtlas(){
  const n=64, data=new Uint8Array(n*n*n*4)
  const wave=Float32Array.from({length:n},(_,i)=>Math.sin(2*Math.PI*i/n))
  const s=i=>wave[i&63]
  let k=0
  for(let z=0;z<n;z++)for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    data[k++]=128+34*s(x+y)+32*s(2*y-z)+31*s(z-2*x)+27*s(y+3*z+3*x)
    data[k++]=128+37*s(y-z)+35*s(x+z)+29*s(3*x-y)+24*s(3*y+2*z-x)
    data[k++]=128+40*s(z+x-y)+35*s(y+2*x)+28*s(x+2*z)+22*s(3*x-4*y-z)
    data[k++]=128+40*s(x-y+2*z)+32*s(z-2*y)+29*s(x+3*y)+24*s(3*z-4*x-y)
  }
  const tex=new THREE.Data3DTexture(data,n,n,n)
  tex.magFilter=tex.minFilter=THREE.LinearFilter
  tex.wrapS=tex.wrapT=tex.wrapR=THREE.RepeatWrapping
  tex.needsUpdate=true
  return tex
}

const vertexShader=`
  varying vec3 eye,exitPoint;
  void main(){
    eye=inverse(modelViewMatrix)[3].xyz;
    exitPoint=position;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }`

const fragmentShader=`
  precision highp sampler3D;
  uniform mat4 projectionMatrix;
  varying vec3 eye,exitPoint;
  uniform sampler3D field;
  uniform float clock,radius,seed;
  uniform vec4 state; // normalized phase, energy, temperature and velocity
  uniform float cooling;
  #ifdef ADVECT
   uniform sampler2D transport;
  #endif
  void main(){
    // Exit face in local coordinates also works with asymmetric view frusta.
    vec3 ray=normalize(exitPoint-eye);
    vec3 nearPlane=mix(vec3(1.34,1.74,.68),vec3(-1.34,-.16,-.68),step(vec3(0.),ray));
    vec3 d=(nearPlane-eye)/(ray+mix(vec3(-1.e-7),vec3(1.e-7),step(vec3(0.),ray)));
    float a=max(0.,max(d.x,max(d.y,d.z)));
    float b=distance(exitPoint,eye);
    // Opaque photosphere is a sphere of local radius 1/reach.
    vec3 center=eye+vec3(0.,radius,0.);
    float pr=dot(ray,center);
    float disc=pr*pr-dot(center,center)+radius*radius;
    if(disc>0.&&pr<0.) b=min(b,-pr-sqrt(disc));
    if(b<=a)discard;
    float age=state.x;
    float grow=smoothstep(.04,.42,age);
    float height=.1+.69*grow+.26*smoothstep(.29,.65,age)-.63*smoothstep(.56,1.,age);
    height+=.12*state.w*smoothstep(.13,.24,age)*(1.-smoothstep(.39,.61,age));
    float scale=.28+.17*grow;
    float skew=.33*sin(seed+clock*.3192)+.12*cos(seed)+.082*sin(seed+age*5.5)*grow;
    float release=smoothstep(.32,.40,age)*(1.-smoothstep(.40,.48,age));
    float pulse=smoothstep(.13,.24,age)*(1.-smoothstep(.24,.36,age));
    float speed=clock*.145+seed*.49+.38*grow;
    float thermal=clamp(state.z*.83+state.w*.13+.35*release-.35*cooling,0.,1.);
    float drive=.55+thermal*.73;
    // Sample shorter chords less often. No sampling behind the star or volume.
    float count=clamp(ceil((b-a)*float(STEPS)*.70),6.,float(STEPS));
    float ds=(b-a)/count;
    vec3 light=vec3(0.);
    float transmit=1.;
    for(int j=0;j<STEPS;j++){
      if(float(j)>=count || transmit<.018) break;
      vec3 p=eye+ray*(a+(float(j)+.5)*ds);
      float h=p.y/height;
      if(h>1.62 || abs(p.z)>.65)continue;
      float x=(p.x-skew*h)/(scale+.24*clamp(h,0.,1.));
      float r=length(vec2(x,h));
      if(abs(r-1.)>.72)continue;
      // Velocity advects the mantle upward then folds it over the crown.
      vec3 q=vec3(p.x*1.26,h*.78,p.z*1.36);
      vec4 gas=vec4(.0,.0,.5,.5);
      #ifdef ADVECT
       // Slice the evolving field at slightly different depths along the ray.
       vec2 uv=vec2(.5+p.x*.5,p.y*.72)+p.z*vec2(.09,-.055);
       gas=clamp(textureLod(transport,clamp(uv,.002,.998),0.),0.,1.);
       q.xy-=(gas.ba-.5)*(.14+.11*state.w);
      #endif
      vec4 drift=textureLod(field,q*.79+vec3(.2*speed,-speed,.25*speed),0.)-.5;
      vec3 path=q+drift.xyz*.23+vec3(-speed*.31,-speed*.8,speed*.15);
      vec4 eddy=textureLod(field,path*1.58,0.)-.5;
      float fine=textureLod(field,4.5*path+eddy.rgb*.32,0.).a-.5;
      float ridge=r-1.+.31*drift.x+.17*eddy.g+.063*fine;
      float z=p.z+.27*drift.g+.16*eddy.b;
      float dist2=ridge*ridge+1.72*z*z;
      // Hot spine, turbulent orange envelope and cooler detached curls.
      float grain=clamp(.71+drift.w*.62+eddy.r*1.08+fine*.62+.26*gas.r,.035,1.44);
      float mist=exp(-10.*dist2)*grain;
      float body=exp(-32.*dist2)*grain;
      // Narrow hot pockets break apart along the advected ridge. Avoid a
      // constant-width line and keep radiance separate from optical density.
      float knot=smoothstep(.18,.87,.43+eddy.g*.97+drift.r*.59+fine*.31+gas.g*.43);
      // Keep depth broad enough for the 16-step raymarch while thinning the ridge.
      float filament=ridge+.038*eddy.r-.023*fine;
      float coreD2=filament*filament+.90*z*z;
      float spine=exp(-coreD2*(285.-130.*knot))*grain*(.16+.84*knot);
      float flash=release*exp(-18.*x*x-55.*(h-.75)*(h-.75)-48.*z*z);
      float foot=(1.-smoothstep(.05,.36,h))*(.55+pulse);
      float taper=1.-smoothstep(1.12,1.32,abs(p.x));
      taper*=1.-smoothstep(.45,.65,abs(p.z));
      taper*=1.-smoothstep(1.28,1.59,h);
      float mass=(.41*mist+1.6*body+2.75*spine+flash*1.9)*(.86+.26*gas.r+.22*thermal)*state.y*taper;
      float opacity=1.-exp(-ds*mass*1.68);
      float heat=(body*.50+spine*.89+foot*.31+flash*1.34)*drive;
      heat+=.16*gas.g*body;
      vec3 col=mix(vec3(.36,.011,.004),vec3(.88,.055,.008),smoothstep(.01,.22,heat));
      col=mix(col,vec3(1.38,.24,.021),smoothstep(.17,.54,heat));
      col=mix(col,vec3(1.82,.68,.094),smoothstep(.47,.94,heat));
      col=mix(col,vec3(2.22,1.38,.33),smoothstep(.85,1.36,heat));
      col=mix(col,vec3(2.68,2.18,.88),smoothstep(1.30,2.05,heat));
      col*=vec3(1.,1.-.59*cooling,1.-.69*cooling);
      col+=vec3(1.22,.81,.21)*thermal*(spine+.52*flash);
      light+=col*opacity*transmit;
      transmit*=1.-opacity;
    }
    // Compare the ray entry to the app depth buffer so foreground
    // planets occlude the plasma even when a flare is over the disc.
    float z=max(.000001,a/(gl_FragCoord.w*distance(exitPoint,eye)));
    gl_FragDepth=clamp(.5+.5*(-projectionMatrix[2].z+projectionMatrix[3].z/z),0.,1.);
    gl_FragColor=vec4(light/(1.+.64*light.r),(1.-transmit)*.90);
  }`

export function createVolumes(parent,tier,activity){
  if(tier==='lite')return ()=>{}
  const field=plasmaAtlas()
  const time={value:0}
  const box=new THREE.BoxGeometry(2.68,1.90,1.36).translate(0,.79,0)
  const volumes=(tier==='ultra'?[0,1,7]:[0]).map((index)=>{
    const region=activity.regions[index]
    const {axis,root,reach}=region
    const state=new THREE.Vector4()
    const cooling={value:0}
    const material=new THREE.ShaderMaterial({
      uniforms:{cooling,transport:{value:activity.flow?.texture??null},clock:time,field:{value:field},radius:{value:1/reach},state:{value:state},seed:{value:index*9.217+1.2}},
      defines:{STEPS:tier==='ultra'?40:16,...(activity.flow?.enabled?{ADVECT:1}:{})},vertexShader,fragmentShader,
      side:THREE.BackSide,depthWrite:false,depthTest:true,toneMapped:false,
      transparent:true,premultipliedAlpha:true,blending:THREE.NormalBlending
    })
    const mesh=new THREE.Mesh(box,material)
    mesh.position.copy(root)
    mesh.scale.setScalar(reach)
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(axis,root,new THREE.Vector3().crossVectors(axis,root)))
    mesh.renderOrder=2
    mesh.name='Volumetric plasma '+index
    parent.add(mesh)
    return {region,state,cooling,mesh}
  })
  const update=(t,lod)=>{
    time.value=t
    for(const {region,state,cooling,mesh} of volumes){
      state.set(region.age,region.energy,region.heat??region.energy,region.velocity??0)
      cooling.value=region.cooling??0
      mesh.visible=region.energy>.006 && (lod >= 4 || mesh === volumes[0].mesh)
    }
  }
  update.dispose=()=>{
    for(const {mesh} of volumes){parent.remove(mesh);mesh.material.dispose()}
    field.dispose();box.dispose()
  }
  return update
}

import * as THREE from 'three';

// profile = radial extent, activity index, event class, deterministic seed.
// strand = cross-stream location, width, seed, layer (mist / fiber / debris).
export function createLoops(parent,tier,activity){
  const [fibers,spans,veils]=({ultra:[10,118,1],high:[8,86,1],lite:[5,60,1]})[tier];
  const regions=activity.regions;
  const state=regions.map(()=>new THREE.Vector4());
  const cooling=regions.map(()=>0);
  const hasFlow=tier!=='lite' && !!activity.flow?.enabled;
  const plasma={value:hasFlow?activity.flow.texture:null};
  const clock={value:0};
  let seed=2937;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const points=[],indices=[],roots=[],axes=[],profiles=[],strands=[];
  for(let k=0;k<=spans;k++){
    const v=k*2;
    points.push(k/spans,-1,0,k/spans,1,0);
    if(k<spans)indices.push(v,v+1,v+2,v+2,v+1,v+3);
  }
  regions.forEach(({root,axis,reach,type},i)=>{
    const main=type===2||i===0;
    const sheets=i<8?fibers:Math.max(4,fibers-4);
    const count=sheets+(i<8?(main?4:2):0);
    const hasVolume=(tier==='ultra'&&[0,1,7].includes(i))||(tier==='high'&&i===0);
    for(let j=0;j<count;j++){
      roots.push(root.x,root.y,root.z);
      axes.push(axis.x,axis.y,axis.z);
      profiles.push(reach,i,type,i*9.217+1.2);
      const layer=j>=sheets?2:j<veils?0:1;
      const width=layer===0?.37:layer===2?.088+rand()*.073:.13+rand()*.079;
      strands.push(j===0?0:(j%2?-1:1)*(.24+.09*rand()),width,rand()*53,layer+(hasVolume?4:0));
    }
  });
  const geometry=new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  for(const [name,data,size] of [['root',roots,3],['axis',axes,3],['profile',profiles,4],['strand',strands,4]]){
    geometry.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(data),size));
  }
  geometry.instanceCount=roots.length/3;
  geometry.setIndex(indices);
  geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(),3);
  const atlas=flowAtlas();
  const shells=createShells(parent,tier,regions,atlas,clock);
  const material=new THREE.ShaderMaterial({
    defines:hasFlow?{ADVECT_GAS:1}:{},
    uniforms:{clock,plasma,advection:{value:0},cooling:{value:cooling},events:{value:state},flow:{value:atlas},density:{value:5/fibers},mistWeight:{value:.54}},
    transparent:true,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,depthWrite:false,toneMapped:false,
    vertexShader:`
      uniform float clock,density,mistWeight;
      uniform vec4 events[${regions.length}];
      uniform float cooling[${regions.length}];
      attribute vec3 root,axis;
      attribute vec4 profile,strand;
      varying vec4 v;
      varying vec4 activity;
      varying vec4 gasState;
      void main(){
        float u=position.x,side=position.y,m=profile.w,size=profile.x;
        float seed=strand.z,kind=mod(strand.w,4.),mode=profile.z;
        vec4 eventState=events[int(profile.y)];
        float heat=eventState.z,velocity=eventState.w;
        float cold=cooling[int(profile.y)];
        float age=eventState.x;
        float live=eventState.y*smoothstep(.01,.1,age)*(1.-smoothstep(.85,1.,age));
        float grow=smoothstep(.04,.42,age);
        float eject=smoothstep(.29,.65,age);
        float fallback=smoothstep(.56,1.,age);
        float t=clock*1.33,key=sin(seed);
        float reconnect=1.-smoothstep(.0,.08,abs(age-.4));
        float split=smoothstep(.39,.58,age)*(1.-smoothstep(.68,.97,age));
        float fragment=step(1.5,kind);
        // A knot peels away in the fast expansion, then escapes or drains.
        float drop=clamp((age-.29-.045*key)*1.8,0.,1.);
        float escape=step(.40,cos(seed))*(1.-step(3.5,mode))+step(4.5,mode);
        float kick=velocity*smoothstep(.13,.24,age)*(1.-smoothstep(.39,.61,age));
        float arcU=mix(u,.5+.26*key+(u-.5)*.18+drop*.13*key,fragment);
        float p=arcU*3.141593;
        float h=sin(p),x=cos(p);
        float twist=seed+6.*p-1.72*t;
        float fan=.28+.17*grow+.14*strand.x;
        float skew=.33*sin(m+t*.24)+.12*cos(m);
        skew+=.082*sin(m+age*5.5)*grow;
        float lift=.1+.69*grow+.26*eject-.63*fallback+.12*kick;
        float height=lift*(1.+.36*strand.x);
        float fold=.065*sin(3.*p-t*.72+m)+.035*cos(5.*p+t+m)
                  +.025*sin(twist)+.009*cos(10.*p-2.*t+seed);
        // Counter-advecting branches converge, exchange energy, then shear apart.
        float knot=1.-smoothstep(.0,.25,abs(h-.75));
        float braid=sin(5.*p-4.*age+seed*.045);
        float along=x*(fan+.22*h)+h*(skew+fold+.045*key+.25*strand.x*braid);
        along=mix(along,x*(fan+.22*h)+h*skew,reconnect*knot*.95);
        float radius=h*(height+.92*fold+.036*sin(twist*1.7));
        radius=mix(radius,h*lift,reconnect*knot*.92);
        radius+=split*strand.x*h*.56;
        // Stretch the leading foot, compress the trailing side, reverse after release.
        float shear=sin(5.5*age+m)*(.034+.065*split);
        along+=shear*(.56+x*.46)+h*kick*.065*x;
        radius*=1.+shear*x;
        float throwHeight=drop*(1.86+.26*key)-2.66*drop*drop;
        radius+=fragment*mix(throwHeight,drop*(1.77+.52*drop+.23*key),escape);
        along+=fragment*drop*key*.34;
        float depth=h*(.13*key+.068*cos(twist))*(1.-reconnect*knot);
        float power=1.+.31*kick;
        float impact=0.;
        if(mode<.5){
          // Flare: fast low burst from a compact active area.
          radius*=.18+.48*(1.-smoothstep(.14,.47,age));
          along*=.53;
          power=.34+2.22*exp(-245.*(age-.22)*(age-.22))+.62*kick;
        }else if(mode<1.5){
          // Magnetic loop: torsional oscillation and out-of-plane braiding.
          depth+=.12*h*sin(twist*.5);
          along+=.094*h*cos(twist*.5);
        }else if(mode<2.5){
          // Prominence: more mass, wide slow arch over a pair of feet.
          depth*=1.34;
          along+=.08*x*h;
          power=.86+.37*kick;
        }else if(mode<3.5){
          // Jets leave an anchored plume that thins into spray.
          radius=arcU*(.12+1.2*grow+.54*kick-.8*fallback)*(1.+.52*strand.x)+fragment*drop*.66;
          along=radius*(.29*key+.33*sin(m)+.5*fold)+.03*key;
          power=(1.-smoothstep(.24,1.,arcU))*.92;
          h=arcU;
        }else if(mode<4.5){
          // Cool falling plasma condenses and accelerates down the legs.
          float pulse=fract(.245*t+seed+strand.x*.19);
          float rain=1.-pulse*pulse;
          radius*=.91;
          float leg=smoothstep(-.15,.26,x*sign(key));
          float condense=exp(-126.*(h-rain)*(h-rain))*sin(3.14159*pulse);
          power=.16+3.25*condense*(.5+leg);
          float arrival=fract(pulse+.12)-.073;
          impact=leg*exp(-335.*arrival*arrival-22.*h*h);
          power+=2.7*impact;
        }else{
          // Expanding front detaches while the bright base rapidly cools.
          float breakaway=smoothstep(.25,.68,age);
          radius+=breakaway*(.8+1.25*age+.19*key);
          along*=1.+.82*breakaway;
          // Taper the detached ends into the wind; no hard-cut glowing roots.
          float taper=mix(1.,smoothstep(.0,.44,h),smoothstep(.0,.13,breakaway));
          power=taper*(1.-breakaway*(.53+.47*abs(x)));
        }
        // The inner legs converge before the cap breaks away. A short
        // cross-field pinch transfers intensity into the escaping shell.
        if(mode>.5 && mode<2.5 && fragment<.5){
          float throat=exp(-22.*(h-.64)*(h-.64));
          float constrict=smoothstep(.26,.398,age)*(1.-smoothstep(.413,.61,age));
          float neck=.74*throat*constrict;
          along=mix(along,h*skew-.055*x,neck);
          depth*=1.-.92*neck;
          radius+=.085*neck;
          power*=1.-.36*neck;
          float sever=smoothstep(.414,.53,age)*(1.-smoothstep(.71,.91,age));
          // Drain the remaining arch into a newly closed lower arcade.
          float apex=smoothstep(.62,.96,h);
          radius*=1.-sever*(.37+.16*apex);
          along*=1.-sever*.16;
          power*=1.-sever*(.18+.53*apex);
        }
        // Falling gas creates a short, localized second pulse at the root.
        if(mode>.5 && mode<2.5){
          float hit=exp(-290.*(age-.79)*(age-.79)-22.*h*h);
          impact=hit*(.55+.45*x*cos(m));
          power+=1.6*impact;
        }
        vec3 point=root*(.992+size*radius)+size*(axis*along+cross(root,axis)*depth);
        vec3 dir=axis*(-h*(fan+.19*h)+x*(.19*x+skew))+root*(x*height);
        if(mode>2.5&&mode<3.5)dir=root+axis*(.29*key+.33*sin(m));
        vec4 eye=modelViewMatrix*vec4(point,1.);
        vec3 d=mat3(modelViewMatrix)*dir;
        vec2 perp=normalize(vec2(-d.y,d.x)+vec2(.00001));
        eye.xy+=perp*length(modelViewMatrix[0].xyz)*side*size*strand.y*(.54+.48*h+.13*sin(twist));
        gl_Position=projectionMatrix*eye;
        float energy=mix(mistWeight,density,step(.5,kind))*(m>100.?.66:1.);
        // Multiple translucent layers share the same light budget.
        energy*=.71/(1.+.25*reconnect+.14*kick);
        energy*=mix(1.,mix(.39,.95,fragment),step(3.5,strand.w));
        energy*=mix(1.,.78+.68*velocity,fragment);
        energy*=mix(1.,sin(3.141593*u)*smoothstep(.0,.16,drop),fragment);
        float impulse=1.-smoothstep(.0,.19,abs(age-.19));
        float afterglow=cold*.22*(1.-smoothstep(.78,.99,age));
        v=vec4(side,u,seed,(live+afterglow)*energy*power);
        gasState=vec4(.5+.5*along+.06*side,radius*.72,heat-cold*.5,velocity);
        float pulse=knot*reconnect*step(.5,mode)*(1.-step(2.5,mode));
        activity=vec4(t,kind,(1.-smoothstep(.07,.44,h))*(1.+impulse*.82),pulse+impact);
      }`,
    fragmentShader:`
      uniform sampler2D flow;
      #ifdef ADVECT_GAS
      uniform sampler2D plasma;
        uniform float advection;
      #endif
      varying vec4 v;
      varying vec4 activity;
      varying vec4 gasState;
      void main(){
        float u=v.y, t=activity.x;
        float mist=1.-step(.5,activity.y);
        float fallback=step(1.5,activity.y);
        float arc=1.-abs(2.*u-1.);
        float speed=mix(.105,-.14,fallback);
        vec2 uv=vec2(arc*.68-t*speed,v.x*.21)+vec2(v.z*.73,v.z*.37);
        vec2 curl=texture2D(flow,uv*.66+vec2(-t*.026,t*.019)).rg-.5;
        vec2 fuel=vec2(.26,.19);
        #ifdef ADVECT_GAS
          vec4 transported=texture2D(plasma,clamp(gasState.xy,.005,.995));
          fuel=mix(fuel,clamp(transported.rg,0.,1.),advection);
          curl+=clamp(transported.ba*2.-1.,-1.,1.)*.12*advection;
        #endif
        curl+=vec2(.065,-.07)*gasState.w;
        vec4 gas=texture2D(flow,uv+vec2(curl.y,-curl.x)*.17);
        vec2 wisp=texture2D(flow,uv*vec2(1.15,2.64)+curl*.19+vec2(.038*t,0.)).ba;
        float eddy=v.x+.38*curl.x+.15*(gas.g-.5);
        float falloff=exp(-3.9*eddy*eddy)*(1.-smoothstep(.57,1.,abs(v.x)));
        float column=falloff*(.09+.72*gas.b+.32*gas.a+.39*wisp.y);
        column*=mix(1.,.54,mist)*(.89+.46*fuel.x+.13*gasState.w);
        float temp=column+.19*wisp.x+.23*activity.z+.31*activity.w;
        temp+=.19*gasState.z+.25*fuel.y-.095;
        float coreRadius=.092+.058*gas.g+.027*wisp.y;
        float heart=exp(-eddy*eddy/(coreRadius*coreRadius))*smoothstep(.29,.79,column)*(.56+.44*gasState.z);
        temp*=.83;
        temp+=heart*.35;
        // Diffuse halo, cool rupture margin, orange body, gold front, hot core.
        vec3 col=mix(vec3(.32,.009,.002),vec3(.74,.054,.005),smoothstep(.06,.38,temp));
        col=mix(col,vec3(1.,.215,.016),smoothstep(.36,.68,temp));
        col=mix(col,vec3(1.18,.54,.07),smoothstep(.70,1.03,temp));
        col=mix(col,vec3(1.34,.92,.36),smoothstep(1.09,1.5,temp)*heart);
        col+=heart*vec3(.21,.18,.073)*(.35+gasState.w);
        float optical=column*(.68+.46*activity.z+.57*activity.w+.21*heart);
        gl_FragColor=vec4(col,(1.-exp(-optical))*v.w*.84);
      }`
  });
  material.addEventListener('dispose',()=>{shells.dispose();atlas.dispose();});
  material.forceSinglePass=true;
  const group=new THREE.Mesh(geometry,material);
  group.name='Six plasma eruption families';
  group.renderOrder=3;
  parent.add(group);
  return (seconds,advect)=>{
    material.uniforms.advection.value=advect?1:0;
    clock.value=seconds;
    shells.update(seconds);
    if(hasFlow)plasma.value=activity.flow.texture;
    regions.forEach((r,i)=>{
      state[i].set(r.age,r.energy,r.heat??r.energy,r.velocity??0);
      cooling[i]=r.cooling??0;
    });
  };
}


// Periodic multiscale fields for gas curl (RG), density and filaments (BA).
function flowAtlas(){
  const n=256,texels=new Uint8Array(n*n*4);
  let seed=12478;
  for(let c=0;c<4;c++){
    const field=new Float32Array(n*n);
    for(let k=0;k<4;k++){
      const freq=(c===3?16:8)<<k,mask=freq-1;
      const grid=Float32Array.from({length:freq*freq},()=>{
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        return seed/4294967296-.5;
      });
      for(let y=0;y<n;y++){
        const py=y*freq/n,iy=Math.floor(py),v=py-iy,b=v*v*(3-2*v);
        const y0=iy*freq,y1=((iy+1)&mask)*freq;
        for(let x=0;x<n;x++){
          const px=x*freq/n,ix=Math.floor(px),u=px-ix,a=u*u*(3-2*u);
          const nx=(ix+1)&mask;
          const top=grid[y0+ix]*(1-a)+grid[y0+nx]*a;
          const bottom=grid[y1+ix]*(1-a)+grid[y1+nx]*a;
          field[y*n+x]+=((1-b)*top+b*bottom)*Math.pow(.56,k);
        }
      }
    }
    for(let i=0;i<field.length;i++)texels[i*4+c]=Math.min(255,Math.max(0,128+field[i]*205));
  }
  const tex=new THREE.DataTexture(texels,n,n,THREE.RGBAFormat);
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
  tex.generateMipmaps=true;tex.magFilter=THREE.LinearFilter;
  tex.minFilter=THREE.LinearMipmapLinearFilter;tex.needsUpdate=true;
  return tex;
}

// Depth-tested, projected shells. A distorted signed radial field approximates
// front and back layers of a hollow bubble without a fullscreen volume pass.
function createShells(parent,tier,regions,atlas,clock){
  const sites=(tier==='ultra'?[0,5,1]:tier==='high'?[0,5]:[0]).map(i=>regions[i]);
  const count=sites.length;
  const geom=new THREE.InstancedBufferGeometry();
  geom.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
  geom.setIndex([0,1,2,0,2,3]);
  const center=new THREE.InstancedBufferAttribute(new Float32Array(count*4),4);
  const stage=new THREE.InstancedBufferAttribute(new Float32Array(count*4),4);
  geom.setAttribute('centerRadius',center);geom.setAttribute('stage',stage);
  geom.instanceCount=count;
  geom.boundingSphere=new THREE.Sphere(new THREE.Vector3(),3.4);
  const mat=new THREE.ShaderMaterial({
    uniforms:{flow:{value:atlas},clock},transparent:true,depthWrite:false,
    blending:THREE.AdditiveBlending,toneMapped:false,
    vertexShader:`
      attribute vec4 centerRadius,stage;
      varying vec2 q;
      varying vec4 state;
      void main(){
        vec4 center=modelViewMatrix*vec4(centerRadius.xyz,1.);
        vec2 delta=center.xy-modelViewMatrix[3].xy;
        vec2 outward=delta/max(.00001,length(delta));
        if(length(delta)<.00001)outward=vec2(1.,0.);
        q=position.xy*1.55;
        state=stage;
        vec2 extent=q*vec2(.81+.19*stage.y,1.+.11*stage.y);
        center.xy+=mat2(outward,vec2(-outward.y,outward.x))*extent*centerRadius.w*length(modelViewMatrix[0].xyz);
        gl_Position=projectionMatrix*center;
      }`,
    fragmentShader:`
      uniform float clock;
      uniform sampler2D flow;
      varying vec2 q;
      varying vec4 state;
      void main(){
        float t=clock*.32+state.z;
        float phase=state.y;
        float turn=t+.58*dot(q,q);
        vec2 uv=mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*q;
        vec4 n=texture2D(flow,.27*uv+vec2(t*.08,-t*.13));
        vec2 p=q+.23*(n.xy-.5)+vec2(.13*q.y*q.y-.09,.05*sin(3.*q.x+t));
        vec4 f=texture2D(flow,uv*.59+.15*n.rg+vec2(-t*.11,t*.07));
        float r=length(p)+.13*(f.r-.5);
        float turbulence=smoothstep(.07,.83,.59*f.a+.41*n.b);
        float envelope=exp(-17.*(r-.88)*(r-.88));
        float edge=exp(-155.*(r-.9)*(r-.9));
        float hot=exp(-650.*(r-.95)*(r-.95))*turbulence;
        // The shell opens towards the Sun, then shreds in the outflow.
        float tear=smoothstep(.13,.59,.71*f.g+.29*n.r+.29-.62*phase);
        float falloff=1.-smoothstep(1.18,1.52,length(q));
        float density=(.28*envelope+.48*edge+.49*hot)*(.28+.98*turbulence);
        density+=.20*smoothstep(.57,.88,f.b)*(1.-smoothstep(.3,.88,r));
        vec3 color=mix(vec3(.73,.061,.002),vec3(1.32,.64,.10),hot+.35*edge);
        color.g+=.08*state.w;
        gl_FragColor=vec4(color,state.x*density*falloff*tear);
      }`
  });
  const mesh=new THREE.Mesh(geom,mat);
  mesh.name='Detached magnetic shells';
  mesh.renderOrder=4;
  parent.add(mesh);
  const pos=new THREE.Vector3();
  function update(seconds){
    let active=false;
    sites.forEach((s,i)=>{
      const {age,root,axis,reach}=s;
      const cme=s.type===5;
      const progress=THREE.MathUtils.clamp((age-(cme?.29:.394))/(cme?.65:.55),0,1);
      const strength=THREE.MathUtils.smoothstep(progress,0,.15)*(1-THREE.MathUtils.smoothstep(progress,.51,1));
      active ||= strength>0;
      const lift=(cme?.85:.88)+progress*(1.35+.47*progress);
      const bend=.33*Math.sin((i===0?0:i===1?5:1)*9.217+1.2+.3192*seconds);
      pos.copy(root).multiplyScalar(1+reach*lift).addScaledVector(axis,reach*(bend*(1-progress)+progress*.41));
      center.setXYZW(i,pos.x,pos.y,pos.z,reach*(.14+.36*Math.sqrt(progress))*(cme?1.14:1));
      stage.setXYZW(i,strength*(.7+.44*s.energy),progress,i*1.86,s.heat);
    });
    mesh.visible=active;
    center.needsUpdate=stage.needsUpdate=active;
  }
  return {update,dispose(){parent.remove(mesh);geom.dispose();mat.dispose();}};
}

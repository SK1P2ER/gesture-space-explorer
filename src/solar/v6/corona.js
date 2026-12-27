import * as THREE from 'three';

// A camera-facing shell at the exact tangent plane keeps the limb attached
// while zooming. A separate population of ejecta moves in solar coordinates.
export function createCorona(parent, tier, activity) {
  const lite = tier === 'lite';
  const count = ({ultra:36000, high:8000, lite:1500})[tier] || 300;
  let seed = 226;
  function rand() {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    return seed / 4294967296;
  }
  // Build a periodic angular atlas once. Independent octave channels retain
  // contrast across spatial scales, unlike averaged white noise mip levels.
  const n = lite ? 512 : 2048;
  const rows=32, data=new Uint8Array(n*rows*4);
  for(const [channel,freq] of [16,58,171,n].entries()){
    for(let y=0;y<rows;y++){
      const samples=Float32Array.from({length:freq},rand);
      for(let x=0;x<n;x++){
        const p=x*freq/n, i=Math.floor(p), u=p-i;
        const w=u*u*(3-2*u);
        data[4*(y*n+x)+channel]=Math.round(255*((1-w)*samples[i]+w*samples[(i+1)%freq]));
      }
    }
  }
  const noise = new THREE.DataTexture(data,n,rows,THREE.RGBAFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = noise.minFilter = THREE.LinearFilter;
  noise.needsUpdate = true;
  const time = {value:0}, resolution = {value:1};
  const blend = { transparent:true, blending:THREE.AdditiveBlending, depthWrite:false, toneMapped:false };
  // The same region data drives optical limb brightness and escaping particles.
  const regions=activity.regions;
  const energy=new Float32Array(regions.length);
  // Restrict the optically visible bow fronts to broad, energetic events.
  const sources=regions.filter(r=>r.reach>.21)
  const cones=sources.map(()=>new THREE.Vector4())
  const strength=new Float32Array(sources.length)
  const segments = lite ? 224 : 512;
  const ring = new THREE.RingGeometry(.987,1.79,segments);
  // U follows the circumference, allowing seamless texture repeat without atan.
  const uv = ring.attributes.uv;
  for(let i=0;i<=segments;i++){
    uv.setXY(i,i/segments,.987);
    uv.setXY(i+segments+1,i/segments,1.79);
  }
  const haze = new THREE.Mesh(ring,new THREE.ShaderMaterial({
    defines:{FRONTS:sources.length,...(lite ? {LITE:1} : {})},
    ...blend, uniforms:{cones:{value:cones},strength:{value:strength},t:time,noiseTex:{value:noise},hotMap:{value:activity.map}},
    vertexShader:`
      varying vec2 polar;
      varying float flux;
      varying vec2 bow;
      uniform sampler2D hotMap;
      uniform vec4 cones[FRONTS];
      uniform float strength[FRONTS];
      float powerAt(vec3 n){
        vec2 uv=vec2(atan(n.z,n.x)/6.2831853+.5,asin(clamp(n.y,-1.,1.))/3.14159265+.5);
        return texture2D(hotMap,uv).r;
      }
      void main(){
        vec3 center=modelViewMatrix[3].xyz;
        float unitRadius=length(modelViewMatrix[0].xyz);
        float d=max(1.001,length(center)/unitRadius);
        vec3 eye=normalize(-center);
        vec3 right=normalize(cross(vec3(0.,1.,0.),eye));
        vec3 up=cross(eye,right);
        float tangent=sqrt(1.-1./(d*d));
        center+=eye*(unitRadius/d);
        // Back-project the exact tangent and sample both sides of the limb.
        // The angular profile follows the rotating globe, including on zoom.
        vec3 radial=normalize(right*position.x+up*position.y);
        vec3 limb=radial*tangent+eye/d;
        vec3 depth=-radial/d+eye*tangent;
        mat3 toLocal=transpose(mat3(modelViewMatrix));
        vec3 n=normalize(toLocal*limb),z=normalize(toLocal*depth);
        flux=powerAt(n);
        flux=max(flux,.85*max(powerAt(normalize(n+z*.135)),powerAt(normalize(n-z*.135))));
        #ifndef LITE
          flux=max(flux,.58*max(powerAt(normalize(n+z*.27)),powerAt(normalize(n-z*.27))));
        #endif
        // One-sided spreading fans in object space. Their projected apex
        // moves along the eruption and fades when the source turns away.
        bow=vec2(0.);
        for(int i=0;i<FRONTS;i++){
          vec3 dir=cones[i].xyz;
          float t=cones[i].w;
          float lateral=dot(dir,cross(n,z));
          float width=.064+.17*t;
          float fan=max(0.,1.-(1.-dot(n,dir))/(width*width*1.7));
          float amp=strength[i]*fan*fan;
          float height=(.035+.64*t)*(1.+lateral*.74-.36*(1.-fan));
          if(amp>bow.x)bow=vec2(amp,height);
        }
        polar=uv;
        gl_Position=projectionMatrix*vec4(center+radial*(polar.y*unitRadius*tangent),1.);
      }`,
    fragmentShader:`
      uniform float t;
      uniform sampler2D noiseTex;
      varying vec2 polar;
      varying float flux;
      varying vec2 bow;
      void main(){
        float r=max(0.,polar.y-1.);
        float a=polar.x;
        float v=t*.009;
        // Local magnetic field deflection and plasma flowing outwards.
        vec4 field=texture2D(noiseTex,vec2(a+v*.019,v-r*.20));
        float u=a+r*((field.r-.5)*.071+(field.g-.5)*.019)+v*.017;
        vec4 gas=texture2D(noiseTex,vec2(u,.38+t*.016-r*.30));
        vec4 fine=texture2D(noiseTex,vec2(2.*u+v*.018,v*2.5-r*.79));
        float hot=smoothstep(.015,.87,flux);
        float activity=clamp(.49*smoothstep(.16,.86,.62*field.r+.38*gas.g)+.78*hot,0.,1.);
        float plume=.52*gas.g+.31*gas.b+.17*fine.b;
        float fiber=.55*gas.a+.45*fine.a;
        #ifndef LITE
          vec4 wave=texture2D(noiseTex,vec2(u-.004*gas.b,t*.022-r*.61));
          plume=mix(plume,wave.b,.18);
          fiber=mix(fiber,wave.a,.23);
        #endif
        float density=(.36+1.14*plume)*(.50+1.9*fiber*fiber);
        float mainGlow=exp(-r*(22.-12.*activity));
        float outer=exp(-r*(8.-4.*activity));
        vec3 light=vec3(0.);
        float edge=max(.0015,fwidth(r));
        // Beyond this annulus even the longest jet contributes < 1/255.
        // Keep derivative and mipmapped reads out of divergent branches.
        #ifdef LITE
        if (r<.31) {
        #endif
        float spike=exp(-r*(91.-58.*fine.b));
        // Red spicules, gold streamers, diffuse amber envelope, hot limb.
        float jets=exp(-r*(130.-85.*fine.a)/(1.+hot));
        light=vec3(1.,.065,.012)*spike*(.22+.36*fiber);
        light+=vec3(1.,.24,.028)*jets*fine.a*fine.a*(.62+.79*hot);
        // Chromospheric spicules extend and subside with a moving, feathered
        // front. Bound their contrast when the view minifies the angular atlas.
        float shafts=smoothstep(.46,.92,fine.a*.68+gas.b*.32);
        float surge=.5+.5*sin(t*2.14+field.g*8.+gas.r*13.);
        float rise=(.007+.045*shafts*gas.g)*(.71+hot*.73+.36*surge);
        float front=1.-smoothstep(.46*rise,1.12*rise+edge,r);
        light+=vec3(1.,.22,.019)*front*shafts*(.55+.46*hot);
        #ifdef LITE
        }
        #endif
        // High-energy regions spread a soft local envelope behind the loops.
        // Compressed plasma disperses into fine streamers. No circular
        // outline or fixed screen-space radius.
        float apex=bow.y*(.91+.19*field.g+.09*(gas.b-.5));
        float gap=(r-apex)/(.019+.16*apex);
        float compression=max(0.,1.-abs(gap)*(.64+.49*step(0.,gap)));
        light+=vec3(.57,.155,.029)*bow.x*compression*compression*density;
        float streamer=exp(-r*(6.8-2.2*plume));
        float haze=exp(-r*(13.-6.*plume));
        light+=vec3(1.,.28,.045)*hot*(.52*haze+.36*streamer*density*plume);
        // A broad scatter field follows the activity envelope without
        // overexposing the central streamers during reconnection.
        float scatter=outer*hot*(.40+.60*gas.r)*(.76+.24*field.b);
        light+=vec3(.25,.061,.013)*scatter;
        light+=vec3(1.,.66,.21)*hot*mainGlow*.32;
        light+=vec3(1.,.26,.048)*mainGlow*density*(.125+.29*activity);
        light+=vec3(1.,.32,.11)*outer*(.041+.19*activity*plume*plume*density);
        light+=vec3(1.,.58,.22)*.72*exp(-208.*r);
        gl_FragColor=vec4(light,1.-smoothstep(.43,.783,r));
      }`
  }));
  noise.generateMipmaps=true;
  noise.minFilter=THREE.LinearMipMapLinearFilter;
  haze.renderOrder=1;
  haze.name='Solar corona';
  parent.add(haze);

  const geo=new THREE.BufferGeometry();
  const origin=[], params=[];
  // Emission cones follow the exact solar coordinates of the active regions.
  for(let k=0;k<count;k++){
    const id=k%regions.length;
    const region=regions[id],source=region.root.clone();
    const scatter=region.type===3?.044:.12;
    source.add(new THREE.Vector3(rand()-.5,rand()-.5,rand()-.5).multiplyScalar(scatter)).normalize();
    origin.push(source.x,source.y,source.z);
    const chance=region.type===5?.78:region.type===3?.66:region.type===4?.025:.20;
    params.push(rand(),rand(),rand(),id+(rand()<chance?.75:.25));
  }
  geo.setAttribute('position',new THREE.Float32BufferAttribute(origin,3));
  geo.setAttribute('params',new THREE.Float32BufferAttribute(params,4));
  geo.boundingSphere=new THREE.Sphere(new THREE.Vector3(),1.83);
  const spray=new THREE.Points(geo,new THREE.ShaderMaterial({
    ...blend, defines:{REGIONS:regions.length}, uniforms:{t:time,px:resolution,power:{value:energy}},
    vertexShader:`
      attribute vec4 params;
      uniform float t,px;
      uniform float power[REGIONS];
      varying float brightness;
      void main(){
        float wind=step(.5,fract(params.w));
        float hot=power[int(params.w)];
        float rate=mix(.17+.23*params.y,.072+.092*params.y,wind);
        float phase=fract(params.x+t*rate);
        // Only luminosity follows the instantaneous flare. Preserve particle
        // trajectories even when the source rapidly cools.
        float height=(.05+.235*params.z*params.z)*(.45+.55*params.y);
        vec3 tangent=normalize(cross(position,vec3(0.,0.,1.)));
        vec3 side=cross(position,tangent);
        vec3 drift=tangent*(.18*sin(params.w*58.)+.11*(params.z-.5))+side*.11*(params.y-.5);
        float altitude=mix(height*4.*phase*(1.-phase),.79*phase*(.4+.6*phase),wind);
        // Radial wind shears into a slight spiral as material escapes;
        // cooler ballistic particles keep a more compact falling path.
        drift+=tangent*(.066*wind*phase+.035*sin(phase*6.283+params.z*4.1));
        vec3 loc=normalize(position+drift*phase)*(1.+altitude);
        vec4 eye=modelViewMatrix*vec4(loc,1.);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(px*length(modelViewMatrix[0].xyz)*(.45+1.8*params.z)/max(.00001,-eye.z),1.,6.);
        brightness=sin(3.14159*phase)*(.015+.30*hot*hot)*(.35+.65*params.z);
        brightness*=mix(1.,.65*(1.-phase),wind);
      }`,
    fragmentShader:`
      varying float brightness;
      void main(){
        vec2 p=gl_PointCoord-.5;
        gl_FragColor=vec4(1.,.35,.061,brightness*max(0.,1.-4.*dot(p,p)));
      }`
  }));
  spray.name='Plasma ejecta';
  spray.renderOrder=2;
  const size=new THREE.Vector2();
  spray.onBeforeRender=(renderer,_scene,camera)=>{
    resolution.value=renderer.getDrawingBufferSize(size).y*.00095*camera.projectionMatrix.elements[5];
  };
  parent.add(spray);
  function update(t){
    time.value=t;
    for(let i=0;i<sources.length;i++){
      const s=sources[i]
      cones[i].set(s.root.x,s.root.y,s.root.z,s.wave)
      strength[i]=s.compression
    }
    for(let i=0;i<regions.length;i++)energy[i]=Math.min(1,regions[i].energy+.19*regions[i].cooling);
  }
  update.dispose=()=>{
    parent.remove(spray,haze);
    geo.dispose(); ring.dispose(); noise.dispose();
    spray.material.dispose(); haze.material.dispose();
  };
  return update;
}

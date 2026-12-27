import * as THREE from 'three';

// The atlas packs a periodic domain-warped brightness field (R)
// and two independent, lower-frequency advection fields (GB).
// Three local projections keep the poles and seam invisible during orbit.
export function createSurface(parent, tier, activity, loader) {
  const lite = tier === 'lite';
  const segments = lite ? 80 : tier === 'high' ? 128 : 192;
  const atlas = loader.load(lite
    ? new URL('./photosphere-lite.jpg', import.meta.url).href
    : new URL('./photosphere.jpg', import.meta.url).href);
  const cells = loader.load(lite
    ? new URL('./cells-lite.jpg', import.meta.url).href
    : new URL('./cells-ultra.jpg', import.meta.url).href);
  for (const tex of [atlas, cells]) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.NoColorSpace;
  }
  const phase = new THREE.Vector2();
  const material = new THREE.ShaderMaterial({
    uniforms: { solarPhase: { value: phase }, activityMap: { value: activity.map }, cells: { value: cells }, atlas: { value: atlas }, time: { value: 0 }, loaded: { value: 1 } },
    defines: lite ? { LITE: 1 } : {},
    vertexShader: `
      varying vec3 local, plasma;
      varying float facing;
      uniform float time;
      #ifdef LITE
        varying vec2 solarUV;
      #endif
      void main() {
        local = position;
        #ifdef LITE
          // Three's sphere duplicates the longitude seam. Reverse U to match
          // atan(z,x) and reuse latitude instead of two inverse trig ops per pixel.
          solarUV = vec2(1.-uv.x, uv.y);
        #endif
        // Faster equator and slower high latitudes. The underlying magnetic
        // footpoints stay in their own coordinate frame. Only gas slips past.
        float lat2 = position.y*position.y;
        float shear = (.0036-.0058*lat2-.0024*lat2*lat2)*time;
        float sn=sin(shear),cs=cos(shear);
        plasma=position;
        plasma.xz=mat2(cs,-sn,sn,cs)*position.xz;
        vec4 pos = modelViewMatrix * vec4(position, 1.);
        facing = dot(normalize(normalMatrix * normal), normalize(-pos.xyz));
        gl_Position = projectionMatrix * pos;
      }`,
    fragmentShader: `
      uniform sampler2D atlas, cells, activityMap;
      uniform float time, loaded;
      #ifdef LITE
        uniform vec2 solarPhase;
        varying vec2 solarUV;
      #endif
      varying vec3 local, plasma;
      varying float facing;


      vec4 convection(vec2 uv, vec2 phase, float agitation) {
        vec2 flow = texture2D(atlas,uv*.74+phase*.021).gb-.5;
        // Counter-flowing bands shear the chromosphere above the slower umbra.
        vec2 curl = vec2(-flow.y,flow.x);
        // Counter-rotating eddies carry the smaller cells around the
        // velocity field. Shear stays continuous through each turnover.
        float vortex=(flow.x-flow.y)*(.043+.023*agitation);
        vec2 drift=flow*.026+curl*(phase*(.022+.009*agitation)+vortex*phase.x);
        // Sparse sunspots follow the slow convective field rather than
        // jittering with the much faster filamentary envelope.
        vec3 layer = texture2D(cells, uv+drift*.16).rgb;
        #ifndef LITE
          // A second warped scale gives the red filaments internal structure.
          float veil=texture2D(cells,uv.yx*1.73-flow*.04-phase*.009).g;
          layer.g += .42*(veil-.48);
        #endif
        float envelope = texture2D(atlas,uv+drift).r-.5;
        vec2 path = uv*2.85+drift*2.1+phase*.005;
        // Individual bright granules rise and fade on independent clocks.
        float cycle=.5+.5*sin(time*.94+flow.x*11.+flow.y*9.+envelope*5.+agitation*.64*sin(time*3.7));
        float cellsA = texture2D(cells,path+curl*.013*cycle).r-.465;
        #ifndef LITE
          float cellsB=texture2D(cells,path.yx*1.86-phase.yx*.012-flow*.012).r-.465;
          cellsA = cellsA*(1.07-.55*cycle)+cellsB*(.29+.68*cycle);
        #else
          cellsA *= .73+.55*cycle;
        #endif
        return vec4(envelope,layer.g-.48,cellsA,layer.b);
      }
      void main(){
        vec3 n=normalize(local);
        vec3 gas=normalize(plasma);
        vec3 w=gas*gas;
        w=normalize(w*w);
        // Read in local solar coordinates. Rotating the view must never slide
        // a bright flare away from the roots of its magnetic arcade.
        #ifdef LITE
          vec2 fieldUV=solarUV;
        #else
          float longitude=atan(n.z,n.x+1.e-7);
          vec2 fieldUV=vec2(longitude/6.2831853,asin(clamp(n.y,-1.,1.))/3.14159265)+.5;
        #endif
        // The thermal and residual footprints persist between bright impulses.
        vec4 activity=texture2D(activityMap,fieldUV);
        float power=activity.r;
        float localHeat=activity.g, afterglow=activity.b, impulse=activity.a;
        float agitation=clamp(localHeat*.62+impulse*.48,0.,1.);

        #ifdef LITE
          vec2 phase=solarPhase;
        #else
          vec2 phase=vec2(sin(.73*time),cos(.61*time));
        #endif
        vec3 p=gas*.49+vec3(.56,.51,.12);
        vec4 fields=w.z*convection(p.xy,phase,agitation)
                   +w.x*convection(p.yz+.46,phase.yx,agitation)
                   +w.y*convection(p.zx-.22,-phase,agitation);
        float rim=1.-clamp(facing,0.,1.);
        // Slow emergence and decay of umbrae with a warm peripheral zone.
        float age=.5+.5*sin(.19*time+dot(gas,vec3(7.,-8.,11.)));
        float spot=fields.w*(.61+.54*age);
        float penumbra=smoothstep(.025,.149,spot)*(1.-smoothstep(.149,.39,spot));
        float activeZone=smoothstep(.035,.32,spot);
        float faculae=smoothstep(.12,.43,fields.y+.32*fields.x);
        float flame=faculae*(.14+.047*sin(time*1.74+n.x*18.+n.y*10.));
        // Absorption threads ride the same moving field, crossing the cell
        // boundaries without baking a static shadow into the surface.
        float threads=smoothstep(.105,.35,-fields.y+.17*fields.x);
        // Cool absorbing filaments curl along isocontours of the advected gas.
        float ridge=fields.y+.26*fields.x+.04*fields.z+.027*sin(time*.7+gas.y*49.);
        float aa=min(.17,fwidth(ridge));
        float filament=(1.-smoothstep(.009,.045+aa,abs(ridge+.112)))
                      *smoothstep(.105,.29,-fields.x)*(1.-smoothstep(.04,.17,aa));
        float sparks=clamp(.76+fields.x*.85+fields.y*1.34+fields.z*.67,.22,1.5);
        float heat=.445+loaded*(fields.x*.52+fields.y*.31+fields.z*.34
                              +flame+.148*activeZone-.074*threads);
        // Subdivide the penumbra with striae in the existing flow field.
        float fibers=smoothstep(-.19,.19,fields.y+.37*fields.z);
        heat+=sparks*(power*.35+.15*localHeat+.086*impulse)
              +penumbra*(.124*fibers-.059);
        // The strongest footpoints heat surrounding granules, then cool into
        // an irregular red footprint. Keep the umbra dark throughout.
        float edge=afterglow*(1.-afterglow)*4.;
        heat+=.087*afterglow*sparks+.041*edge*faculae;
        // Cooling condensations absorb light along the old eruption bed.
        float rain=afterglow*smoothstep(.005,.19,-ridge)*(1.-impulse);
        heat-=.122*filament*(1.-.48*power)+rain*(.108+.085*threads);
        heat-=.115*rim;
        // Display-referred crimson, orange, gold and an unclipped white core
        // for the half-float bloom pass. Lite writes to the canvas directly.
        vec3 col=mix(vec3(.148,.009,.015),vec3(.56,.021,.012),smoothstep(.015,.32,heat));
        col=mix(col,vec3(.941,.125,.018),smoothstep(.245,.51,heat));
        col=mix(col,vec3(1.06,.456,.043),smoothstep(.46,.67,heat));
        col=mix(col,vec3(1.26,.836,.175),smoothstep(.61,.81,heat));
        col=mix(col,vec3(1.51,1.09,.51),smoothstep(.765,1.09,heat));
        col+=vec3(.18,.125,.05)*impulse*smoothstep(.62,.98,heat);
        col+=vec3(.21,.041,.004)*afterglow*(.56+.55*sparks);
        col*=1.-.49*smoothstep(.10,.43,spot);
        col=mix(col,vec3(.095,.009,.009),smoothstep(.375,.64,spot));
        col+=power*vec3(.13,.047,.008)*smoothstep(.15,.56,flame+power);
        col+=vec3(.47,.154,.036)*pow(rim,6.)*(.85+.64*power+fields.y);
        // Preserve detail on both shared HDR composer and direct sRGB paths.
        float peak=max(col.r,max(col.g,col.b));
        float over=max(0.,peak-.84);
        col*=(min(peak,.84)+.20*over/(.20+over))/max(peak,.001);
        gl_FragColor=vec4(pow(max(col,vec3(.0)),vec3(2.15)),1.);
        #include <colorspace_fragment>
      }
`
  });
  // Distant discs are usually only tens of pixels across on phones.
  const distant = lite ? new THREE.SphereGeometry(1, 40, 20) : null;
  let detailed = lite ? null : new THREE.SphereGeometry(1, segments, segments/2);
  const ball = new THREE.Mesh(distant ?? detailed, material);
  ball.name = 'Convective photosphere';
  parent.add(ball);
  material.addEventListener('dispose', () => {
    // The host disposes the active geometry.
    if (ball.geometry !== distant) distant?.dispose();
    if (ball.geometry !== detailed) detailed?.dispose();
    atlas.dispose();
    cells.dispose();
  });
  return (t, lod) => {
    material.uniforms.time.value = t;
    if (lite) {
      phase.set(Math.sin(.73*t), Math.cos(.61*t));
      if (lod > 0) detailed ??= new THREE.SphereGeometry(1, segments, segments/2);
      ball.geometry = lod === 0 ? distant : detailed;
    }
  };
}

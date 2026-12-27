import * as THREE from 'three';

// Three independent scales of irregular radial strands. Bake narrow peaks
// before mip generation so unresolved peaks contribute their average energy.
function ringletTable(targetWidth: number) {
  const width = 8192;
  const data = new Uint8Array(width * 4);
  let state = 29107;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (const [channel, spacing] of [92, 19, 3.5].entries()) {
    for (let start = 0; start < width;) {
      const size = Math.round(spacing * (.58 + .84 * random()));
      const center = start + (.25 + .5 * random()) * size;
      const extent = Math.max(.85, size * (.09 + .32 * random()));
      const strength = .32 + .68 * random();
      for (let i = start; i < Math.min(width, start + size); i++) {
        const d = (i + .5 - center) / extent;
        data[4*i + channel] = Math.round(255 * strength * Math.exp(-d*d));
      }
      start += size;
    }
  }
  // Resonant density waves compress as they propagate away from a boundary.
  for (let i = 0; i < width; i++) {
    const u = (i + .5) / width;
    let wave = 0;
    for (const edge of [.106,.223,.331,.468,.726,.81,.915]) {
      const x = u - edge;
      if (x > 0) wave += Math.cos(x*(290 + 36000*x)) * Math.exp(-27*x);
    }
    data[4*i + 3] = Math.round(127.5 + 105 * wave);
  }
  // Match the profile tier without shifting the seeded ringlets between devices.
  // DataTexture uploads are not automatically downscaled by the renderer.
  const stride = width / targetWidth;
  const pixels = stride === 1 ? data : new Uint8Array(targetWidth * 4);
  if (stride > 1) {
    for (let i = 0; i < targetWidth; ++i) {
      for (let channel = 0; channel < 4; ++channel) {
        let sum = 0;
        for (let j = 0; j < stride; ++j) sum += data[4*(i*stride+j)+channel];
        pixels[4*i+channel] = Math.round(sum/stride);
      }
    }
  }
  const texture = new THREE.DataTexture(pixels, targetWidth, 1);
  texture.name = 'Saturn V4 ringlets and resonant waves';
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Phase (horizontal) and normal optical coverage (vertical). The first two
 * channels approximate broad ice diffraction and opposition brightening.
 * The third sums higher orders of a diffuse return with bounded albedo. */
function scatteringTable() {
  const width = 128, height = 32;
  const bytes = new Uint8Array(width * height * 4);
  for (let j = 0; j < height; j++) {
    const coverage = j / (height - 1);
    const albedo = .64 * coverage;
    for (let i = 0; i < width; i++) {
      const mu = 2 * i / (width - 1) - 1;
      const forward = (1 + 9 * (1 + mu)) ** -1.65;
      const back = (1 + 7 * (1 - mu)) ** -1.45;
      const bounce = albedo * albedo * .8 / (1 - albedo);
      const idx = (j * width + i) * 4;
      bytes[idx] = Math.round(255 * forward * (1 - .48 * coverage));
      bytes[idx + 1] = Math.round(255 * back * (.35 + .65 * coverage));
      bytes[idx + 2] = Math.round(255 * bounce);
      bytes[idx + 3] = 255;
    }
  }
  const lut = new THREE.DataTexture(bytes, width, height);
  lut.minFilter = lut.magFilter = THREE.LinearFilter;
  lut.needsUpdate = true;
  return lut;
}

/** All lengths are absolute scene units before overview magnification.
 * Profile and dust are shared with the host and stay owned by the caller. */
export function createV4Rings(profile: THREE.DataTexture, inner: number, outer: number, radius: number, dust: THREE.Texture) {
  dust.colorSpace = THREE.NoColorSpace;
  dust.wrapS = dust.wrapT = THREE.RepeatWrapping;
  dust.needsUpdate = true;
  const lut = scatteringTable();
  const ringlets = ringletTable(profile.image.width);
  const material = new THREE.ShaderMaterial({
    name: 'Saturn V4 layered ice scattering',
    transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false,
    defines: { FINE_ICE: profile instanceof THREE.DataTexture && profile.image.width >= 8192 ? 1 : 0 },
    uniforms: {
      uProfile: { value: profile }, uDust: { value: dust }, uPhase: { value: lut },
      uRinglets: { value: ringlets },
      uTime: { value: 0 }, uConserve: { value: false },
      uRadius: { value: radius }, uSpan: { value: new THREE.Vector2(inner / radius, outer / radius) },
    },
    vertexShader: /* glsl */ `
      uniform float uRadius;
      varying vec2 vPlane;
      varying vec3 vSun, vEye;
      void main() {
        mat3 basis = mat3(modelMatrix);
        vec3 origin = modelMatrix[3].xyz;
        float k = 1. / (uRadius * dot(basis[0], basis[0]));
        vPlane = position.xy / uRadius;
        vSun = (-origin * basis) * k;
        vEye = ((cameraPosition - origin) * basis) * k;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vPlane;
      varying vec3 vSun, vEye;
      uniform vec2 uSpan;
      uniform sampler2D uProfile, uDust, uPhase, uRinglets;
      float crystal(vec2 uv) {
        return dot(texture2D(uDust,uv).rgb,vec3(.2126,.7152,.0722));
      }
      uniform float uTime;
      uniform bool uConserve;
      vec2 rotateFlow(float a) {
        return mat2(cos(a), -sin(a), sin(a), cos(a)) * vPlane;
      }
      float facets(vec2 p) {
        float footprint = max(length(dFdx(p)),length(dFdy(p)));
        vec3 h = fract(floor(p).xyx * vec3(.1031,.11369,.13787));
        h += dot(h,h.yzx + 19.19);
        h = fract((h.xxy + h.yzz)*h.zyx);
        vec2 d = fract(p) - .5 + (h.xy - .5)*.4;
        float coverage = 1. - smoothstep(0., min(.34,.083 + .39*footprint), length(d));
        return coverage * smoothstep(.77,.99,h.z) * (1. - smoothstep(.18,.56,footprint));
      }
      float strand(float offset, float width, float filterWidth) {
        return (1. - smoothstep(.0,width + filterWidth,abs(offset))) * width / (width + filterWidth);
      }
      // Smith visibility, GGX microfacets and Schlick ice reflectance.
      float reflection(vec3 L, vec3 V, float roughness) {
        vec3 sum = L+V;
        vec3 H = sum * inversesqrt(max(dot(sum,sum),.00001));
        float a = roughness * roughness;
        float a2 = a*a;
        float x = 1. + (a2 - 1.) * H.z * H.z;
        float D = a2 / (3.141593 * x*x);
        float nv = max(abs(V.z),.03), nl = max(abs(L.z),.03);
        float smith = .5 / (nl*sqrt(nv*nv*(1.-a2)+a2) + nv*sqrt(nl*nl*(1.-a2)+a2));
        float F = .021 + .979 * pow(clamp(1.-dot(H,V),0.,1.),5.);
        return min(.75, F * D * smith * nl);
      }
      void main() {
        float r = length(vPlane);
        float u = (r-uSpan.x)/(uSpan.y-uSpan.x);
        float dr = max(.00001,fwidth(r));
        float resolve = 1. - smoothstep(.006,.024,dr);
        vec3 p = vec3(vPlane,0.);
        vec3 L = normalize(vSun-p), V = normalize(vEye-p);
        float facing = abs(V.z), incidence = abs(L.z);
        float transmitted = smoothstep(-.04,.04,-L.z*V.z);
        // Overlapping time windows bound longitudinal shear. The reset of
        // each advected field occurs only when its contribution is zero.
        float omega = .017 / (r * sqrt(r));
        float t = mod(uTime+20.,40.)-20.;
        float blend = smoothstep(0.,20.,abs(t));
        vec2 a = rotateFlow(omega*t);
        vec2 b = rotateFlow(omega*(mod(uTime,40.)-20.));
        vec2 spoke = rotateFlow(.005*uTime)/r;
        float arms = 2.*spoke.x*spoke.y;
        float wave = sin(181.*r + 61.*u*u + 6.*arms - .072*uTime);
        float ripple = sin(822.*r + 3.*wave + 9.*spoke.y) * (1.-smoothstep(.001,.005,dr));
        // The two tenuous layers shift in opposite directions about the
        // midplane. Clamp long sight lines to avoid bleeding across gaps.
        vec2 parallax = .0016*V.xy / max(.13,facing);
        float du = dot(vPlane/r,parallax)/(uSpan.y-uSpan.x);
        float shift = .00029 * wave * resolve;
        vec4 strands = texture2D(uRinglets,vec2(u + shift,.5));
        float filaments = dot(strands.rgb - vec3(.29,.29,.35),vec3(.89,.96,1.17));
        float densityWave = strands.a - .5;
        vec4 core = texture2D(uProfile,vec2(u + shift,.5));
        vec4 front = texture2D(uProfile,vec2(u + du + shift,.5));
        vec4 rear = texture2D(uProfile,vec2(u - du + shift,.5));
        float grain = mix(crystal(a*.71 + parallax),crystal(b*.71 + parallax),blend) - .45;
        float glints = mix(facets(27.*a),facets(27.*b),blend);
        #if FINE_ICE
          if (!uConserve) {
            grain += .45 * (mix(crystal(a*5.1-parallax),crystal(b*5.1-parallax),blend) - .45);
            glints += .81*mix(facets(93.*a),facets(93.*b),blend);
          }
        #endif
        float wake = (.09*wave + .084*ripple + .41*grain)*resolve + .32*densityWave;
        float dustD = smoothstep(1.08,1.14,r)*(1.-smoothstep(1.15,uSpan.x,r));
        float braid = .006 * sin(15.*spoke.x + 4.*arms + .07*uTime);
        float f = r-uSpan.y-.034-.002*wave;
        float dustF = strand(f,.003,dr) + .54*strand(f+braid,.0018,dr)
                    + .48*strand(f-braid,.002,dr);
        float coreTau = -log(max(.003,1.-core.a));
        float nearTau = -log(max(.003,1.-front.a));
        float farTau = -log(max(.003,1.-rear.a));
        // Keep parallax from bridging the Cassini division and Encke gap.
        float layer = smoothstep(.0,.22,core.a);
        float tau = mix(coreTau,.82*coreTau + .10*nearTau + .08*farTau,layer)
                    * max(.14,1.+wake+.48*filaments)
                    + (.08*dustD + .55*dustF)*(1.+.42*grain);
        float coverage = 1.-exp(-tau);
        float opacity = 1.-exp(-tau/max(.33,facing));
        float through = exp(-.48*tau/max(.19,incidence));
        vec3 hue = core.rgb*.77 + front.rgb*.15 + rear.rgb*.08;
        hue += vec3(.30,.14,.072)*dustD + vec3(.85,.67,.43)*dustF;
        // Soft planetary eclipse and scattered return on the shadow side.
        float travel = max(0.,-dot(p,L));
        float miss = length(p+travel*L);
        float penumbra = .016 + .063*travel + .68*fwidth(miss);
        float sun = smoothstep(1.-penumbra,1.+penumbra,miss);
        vec3 phase = texture2D(uPhase,vec2(.5+.5*dot(V,L),coverage)).rgb;
        float ridge = smoothstep(.37,.96,max(hue.r,.84*hue.b));
        float roughness = clamp(.53 + .42*grain - .16*ridge,.22,.86);
        float spec = reflection(L,V,roughness)*(1.-transmitted);
        float scatter = (.52+.68*incidence+.45*phase.g+.24*(1.-facing))
                      * mix(1.,.40+.77*through,transmitted) + phase.r*(.38+through);
        // Longitudinal wakes are brightest when viewed along their tangent.
        vec2 radial = vPlane/r;
        float tangent = exp(-8.*pow(abs(dot(radial,V.xy)),2.));
        float sunward = .5+.5*dot(radial,L.xy);
        float flash = tangent*(.24+.76*sunward) + .42*phase.r + .19*phase.g;
        vec3 gold = vec3(1.,.64,.31);
        vec3 champagne = mix(vec3(1.,.86,.65),gold,transmitted);
        float relief = exp2(clamp(1.62*filaments+.86*wake,-1.8,2.1));
        vec3 tint = mix(vec3(1.,1.,1.08), vec3(1.18,.97,.81), transmitted);
        vec3 lit = hue*tint*(.24+.57*ridge)*scatter;
        lit += champagne*(.12+.64*ridge*ridge)*scatter*(.72+1.76*flash);
        lit += vec3(.94,.97,1.) * spec * (.18+.82*ridge);
        lit *= relief * (.86 + .48*flash);
        float sparkle = smoothstep(.05,.59,grain + .46*strands.g + .2*strands.r);
        lit += champagne * glints * (.13+3.7*sparkle) * (.59+2.6*flash+3.*spec);
        vec3 returnLight = hue * (mix(vec3(.046,.061,.099),vec3(.24,.125,.064),1./r)
                                 + phase.b*vec3(.067,.079,.093)) * sqrt(relief);
        gl_FragColor = vec4(returnLight + sun*lit,opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  material.addEventListener('dispose', () => {
    lut.dispose();
    ringlets.dispose();
  });
  const geometry = new THREE.RingGeometry(radius * 1.07, outer + .055*radius, 512, 1);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.name = 'Saturn V4 layered ice rings';
  // Subpixel glints in the distant rings survive the texture mip transition.
  // Positions are anchored to material orbits, never randomized per frame.
  const grains = new THREE.BufferGeometry();
  const data = new Float32Array(8400 * 3);
  let seed = 29;
  const random = () => ((seed = (Math.imul(seed,1664525)+1013904223) >>> 0)/4294967296);
  for(let i=0;i<data.length;i+=3) {
    data[i] = random();
    data[i+1] = random()*Math.PI*2;
    data[i+2] = random();
  }
  grains.setAttribute('position',new THREE.BufferAttribute(data,3));
  const sparkle = new THREE.ShaderMaterial({
    uniforms: material.uniforms,
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    vertexShader:`
      uniform float uRadius,uTime;
      uniform sampler2D uProfile;
      uniform vec2 uSpan;
      varying float flux;
      void main(){
        float r=mix(uSpan.x,uSpan.y,position.x);
        float theta=position.y+.017*uTime/(r*sqrt(r));
        vec3 local=vec3(r*cos(theta),r*sin(theta),.004*(position.z-.5));
        vec4 eye=modelViewMatrix*vec4(local*uRadius,1.);
        vec3 sun=normalize(-modelMatrix[3].xyz*mat3(modelMatrix));
        float sunlit=smoothstep(.92,1.07,length(local+max(0.,-dot(local,sun))*sun));
        float density=textureLod(uProfile,vec2(position.x,.5),0.).a;
        float d=length(cameraPosition-modelMatrix[3].xyz)/(uRadius*length(modelMatrix[0].xyz));
        float pulse=.55+.45*cos(3.*theta+position.z*70.+uTime*.46);
        flux=smoothstep(2.55,3.7,d)*(1.-smoothstep(7.,14.,d))*sunlit*
          smoothstep(.04,.52,density)*(.08+.9*position.z*position.z)*(.2+.8*pulse);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=1.3+2.7*flux;
      }`,
    fragmentShader:`
      varying float flux;
      void main(){
        vec2 q=gl_PointCoord-.5;
        gl_FragColor=vec4(1.,.84,.60,flux*exp(-15.*dot(q,q)));
      }`,
  });
  const sparks = new THREE.Points(grains,sparkle);
  sparks.frustumCulled=false;
  sparks.renderOrder=mesh.renderOrder+1;
  mesh.add(sparks);
  material.addEventListener('dispose',()=>{ grains.dispose(); sparkle.dispose(); });
  return mesh;
}

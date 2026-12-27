import * as THREE from 'three';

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
export function createV3Rings(profile: THREE.Texture, inner: number, outer: number, radius: number, dust: THREE.Texture) {
  dust.colorSpace = THREE.NoColorSpace;
  dust.wrapS = dust.wrapT = THREE.RepeatWrapping;
  dust.needsUpdate = true;
  const lut = scatteringTable();
  const material = new THREE.ShaderMaterial({
    name: 'Saturn V3 layered ice scattering',
    transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false,
    defines: { FINE_ICE: profile instanceof THREE.DataTexture && profile.image.width >= 8192 ? 1 : 0 },
    uniforms: {
      uProfile: { value: profile }, uDust: { value: dust }, uPhase: { value: lut },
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
      uniform sampler2D uProfile, uDust, uPhase;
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
        float dr = max(.0001,fwidth(r));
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
        float shift = .00053 * wave * resolve;
        vec4 core = texture2D(uProfile,vec2(u + shift,.5));
        vec4 front = texture2D(uProfile,vec2(u + du + shift,.5));
        vec4 rear = texture2D(uProfile,vec2(u - du + shift,.5));
        float grain = mix(texture2D(uDust,a*1.72 + parallax).r,
                          texture2D(uDust,b*1.72 + parallax).r,blend) - .5;
        float glints = mix(facets(14.*a),facets(14.*b),blend);
        #if FINE_ICE
          if (!uConserve) {
            grain += .45 * (mix(texture2D(uDust,a*7.1-parallax).r,
                                texture2D(uDust,b*7.1-parallax).r,blend) - .5);
            glints += .71*mix(facets(37.*a),facets(37.*b),blend);
          }
        #endif
        float wake = (.12*wave + .084*ripple + .46*grain)*resolve;
        float dustD = smoothstep(1.08,1.14,r)*(1.-smoothstep(1.15,uSpan.x,r));
        float braid = .006 * sin(15.*spoke.x + 4.*arms + .07*uTime);
        float f = r-uSpan.y-.034-.002*wave;
        float dustF = strand(f,.003,dr) + .54*strand(f+braid,.0018,dr)
                    + .48*strand(f-braid,.002,dr);
        float coreTau = -log(max(.003,1.-core.a));
        float nearTau = -log(max(.003,1.-front.a));
        float farTau = -log(max(.003,1.-rear.a));
        float tau = (.76*coreTau + .14*nearTau + .10*farTau)*(1.+wake)
                    + (.08*dustD + .55*dustF)*(1.+.42*grain);
        float coverage = 1.-exp(-tau);
        float opacity = 1.-exp(-tau/max(.33,facing));
        float through = exp(-.48*tau/max(.19,incidence));
        vec3 hue = core.rgb*.77 + front.rgb*.15 + rear.rgb*.08;
        hue += vec3(.30,.14,.072)*dustD + vec3(.85,.67,.43)*dustF;
        // Soft planetary eclipse and scattered return on the shadow side.
        float travel = max(0.,-dot(p,L));
        float miss = length(p+travel*L);
        float penumbra = .006 + .024*travel + .68*fwidth(miss);
        float sun = smoothstep(1.-penumbra,1.+penumbra,miss);
        vec3 phase = texture2D(uPhase,vec2(.5+.5*dot(V,L),coverage)).rgb;
        float ridge = smoothstep(.37,.96,max(hue.r,.84*hue.b));
        float roughness = clamp(.53 + .42*grain - .16*ridge,.22,.86);
        float spec = reflection(L,V,roughness)*(1.-transmitted);
        float scatter = (.52+.68*incidence+.45*phase.g+.24*(1.-facing))
                      * mix(1.,.40+.77*through,transmitted) + phase.r*(.38+through);
        vec3 tint = mix(vec3(.92,1.,1.10), vec3(1.21,.86,.61), transmitted);
        vec3 lit = hue*tint*(.108+.62*ridge+.18*wake)*scatter;
        lit += vec3(.87,.94,1.) * spec * (.18+.82*ridge);
        lit += vec3(2.30,1.63,.96)*(.245*ridge*ridge*scatter
               + glints*(.83+phase.r+phase.g+2.*spec+.86*(1.-facing)));
        vec3 returnLight = hue * (mix(vec3(.028,.043,.075),vec3(.13,.069,.036),1./r)
                                 + phase.b*vec3(.043,.054,.064));
        gl_FragColor = vec4(returnLight + sun*lit,opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  material.addEventListener('dispose', () => lut.dispose());
  const geometry = new THREE.RingGeometry(radius * 1.07, outer + .055*radius, 512, 1);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.name = 'Saturn V3 layered ice rings';
  return mesh;
}

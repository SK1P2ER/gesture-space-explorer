import * as THREE from 'three';

/** Ring radii are in Saturn radii. Textures belong to the installer. */
export function createV4Bands(
  atlas: THREE.Texture, profile: THREE.Texture, inner: number, outer: number,
  detail: THREE.Texture, flow: THREE.Texture, tier: 'ultra' | 'balanced' | 'high' | 'lite',
  polar: THREE.Texture,
) {
  for (const map of [atlas, detail, flow]) {
    map.colorSpace = THREE.NoColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = map === detail ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    map.flipY = false;
    map.needsUpdate = true;
  }
  polar.colorSpace = THREE.NoColorSpace;
  polar.wrapS = polar.wrapT = THREE.ClampToEdgeWrapping;
  polar.flipY = false;
  polar.needsUpdate = true;
  return new THREE.ShaderMaterial({
    name: 'Saturn V4 atmospheric bands',
    defines: { DECKS: tier === 'ultra' ? 5 : tier === 'balanced' ? 4 : tier === 'lite' ? 1 : 2 },
    uniforms: {
      uTime: { value: 0 },
      uConserve: { value: false },
      uAtlas: { value: atlas },
      uDetail: { value: detail },
      uFlow: { value: flow },
      uPolar: { value: polar },
      uProfile: { value: profile },
      uRadii: { value: new THREE.Vector2(inner, outer) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vPoint, vSun, vEye;
      void main() {
        vPoint = position;
        vUv = uv;
        mat3 basis = mat3(modelMatrix);
        vec3 center = modelMatrix[3].xyz;
        vSun = normalize(-center * basis);
        vEye = ((cameraPosition - center) * basis) / dot(basis[0], basis[0]) - position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas, uProfile, uDetail, uFlow, uPolar;
      uniform vec2 uRadii;
      uniform float uTime;
      uniform bool uConserve;
      varying vec2 vUv;
      varying vec3 vPoint, vSun, vEye;

      float iceOpacity(float u, float sinB) {
        float a = texture2D(uProfile, vec2(u,.5)).a;
        return 1. - pow(max(.001, 1. - a), 1. / max(.15, sinB));
      }

      float ringShadow(vec3 p) {
        // Cast through the ice only when it lies between the Sun and this point.
        // The slope term accounts for a longer ray path near the equinox.
        float sinB = abs(vSun.y);
        float t = abs(p.y) / max(sinB, .001);
        float radius = length(p.xz + t * vSun.xz);
        float u = (radius - uRadii.x) / (uRadii.y - uRadii.x);
        float spread = min(.08, (.00021 + .00048 * t) / max(.065, sinB));
        float width = min(.25, spread + .5 * fwidth(u));
        float coverage = smoothstep(-width, width, u) * (1. - smoothstep(1.-width, 1.+width, u));
        float a = iceOpacity(u, sinB);
        // Integrate attenuated light, not raw density, across the solar disk.
        // This preserves slivers of sunlight inside a mostly opaque texel.
        #if DECKS >= 4
          if (!uConserve) {
            float flank = iceOpacity(u - spread*.70, sinB) + iceOpacity(u + spread*.70, sinB);
            a = .44 * a + .28 * flank;
          }
        #endif
        float hit = step(p.y * vSun.y, 0.) * smoothstep(.001, .005, sinB);
        return hit * coverage * a;
      }

      // The visible arc of the nearest bright main ring shrinks towards a pole.
      // An eclipsed arc contributes less amber light to the night hemisphere.
      float ringShine(vec3 n) {
        float span = max(.001, length(n.xz));
        float r = mix(uRadii.x,uRadii.y,.46);
        vec2 nearby = n.xz * r / span;
        float facing = min(0., dot(nearby,vSun.xz));
        float lit = smoothstep(.48,1.56, r*r-facing*facing);
        float face = smoothstep(-.08,.08, vSun.y*n.y);
        float arc = smoothstep(.90,1.6, r*span);
        return (.23 + .77*lit)*(.45 + 1.65*abs(vSun.y))*(.52 + .48*face)*arc;
      }

      mat2 rotateCap(float a) {
        float c = cos(a), s = sin(a);
        return mat2(c,s,-s,c);
      }

      // Twist the texture in polar coordinates while keeping the jet edge
      // tied to the spin axis. The eye and outer eddies advect independently.
      vec3 polarStorm(vec2 cap, vec3 color, float direct) {
        float r = length(cap);
        float spin = -.019*uTime + .46*sin(.071*uTime + 21.*r) * exp(-7.*r);
        vec2 flow = rotateCap(spin) * cap;
        vec3 field = texture2D(uPolar,.5 + flow/.70).rgb - .5;
        vec2 q = abs(rotateCap(.007*uTime) * cap);
        float plane = dot(q,vec2(.5,.8660254));
        // A rounded hexagon, corrugated by local weather rather than a hard mask.
        float k = max(0., .038 - abs(q.x-plane));
        float edge = max(q.x,plane) + k*k/.152 + .016*field.g + .006*field.r;
        float aa = min(.06, fwidth(edge));
        float jet = 1. - smoothstep(.002,.019 + aa, abs(edge-.196));
        float bowl = 1. - smoothstep(.16,.222 + aa,edge);
        float eye = 1. - smoothstep(.018,.044 + aa,r + .009*field.g);
        float eyewall = 1. - smoothstep(.001,.015 + aa,abs(r-.047+.008*field.g));
        float eddies = field.r + .45*field.b;
        #if DECKS >= 2
          if (!uConserve) {
            vec2 whorl = rotateCap(.032*uTime + 1.2*field.g)*cap;
            eddies += .58*(texture2D(uDetail,.5 + whorl*vec2(3.,4.)).r-.5);
          }
        #endif
        float sun = .11 + .89*direct;
        float innerJet = 1. - smoothstep(.001,.011 + aa,abs(edge-.174-.004*eddies));
        vec3 sea = mix(vec3(.010,.032,.066),vec3(.15,.31,.40),clamp(.50 + eddies,0.,1.));
        vec3 storm = mix(color,sea*sun,.78*bowl);
        storm *= max(.35, 1. + .88*eddies - .29*innerJet + .055*sin(192.*edge+3.5*field.g));
        storm += vec3(.19,.24,.21)*sun*(.50+field.b)*(1.27*jet + 1.12*eyewall);
        storm *= 1. - .60*eye;
        return mix(color,storm,1. - smoothstep(.25,.345,r));
      }

      void main() {
        vec3 n = normalize(vPoint);
        vec3 eye = normalize(vEye);
        float mu = clamp(dot(n, eye), 0., 1.);
        float light = dot(n, vSun);
        float lat = n.y;
        float equator = 1. - smoothstep(.04,.86,abs(lat));
        float fade = 1. - smoothstep(.92, .997, abs(lat));
        // Each deck travels at its own speed. Bounded shear keeps the UV
        // derivatives stable even after long sessions. U wraps in the sampler.
        float wind = .00048 * uTime;
        float jet = sin(31. * lat + .61 * sin(16. * lat));
        vec2 p = vUv + vec2(wind + .009 * sin(uTime*.037 + jet * 1.4) * fade, 0.);
        vec3 weather = texture2D(uFlow, p).rgb - .5;
        vec2 drift = weather.rg * vec2(.024,.006) * fade;
        // Cross-stream shear bends high clouds around a pair of counterrotating
        // vortices. Use wrapped distances so each cell crosses the map seam.
        #if DECKS >= 2
          if (!uConserve) {
            vec2 a = vec2(fract(vUv.x + .19 + wind*.87)-.5, lat-.39) * vec2(43.,27.);
            vec2 b = vec2(fract(vUv.x - .17 - wind*.61)-.5, lat+.26) * vec2(57.,34.);
            vec2 curl = vec2(-a.y,a.x)*exp(-.63*dot(a,a)) - vec2(-b.y,b.x)*exp(-.88*dot(b,b));
            drift += vec2(.022,.010)*curl;
            drift.y += .0013*weather.b*sin(76.*lat + 5.*weather.r + .026*uTime)*fade;
          }
        #endif
        vec2 uv = p + drift * (.82 + .25 * sin(.043*uTime));
        // Short projected offsets separate the upper jet, cloud tops and deeper storms.
        vec3 east = vec3(n.z,0.,-n.x) * inversesqrt(max(.001,1.-lat*lat));
        vec3 south = cross(east,n);
        vec2 parallax = vec2(dot(eye,east),dot(eye,south)) * vec2(.0015,.003) * fade / (.35+mu);
        float belt = texture2D(uAtlas,uv).r - .5;
        float extra = 0.;
        #if DECKS >= 2
          if (!uConserve) {
            vec2 micro = vec2(uv.x * 4. + .52 * wind, uv.y * 7.) + 2. * drift + 3.*parallax;
            extra += .33 * (texture2D(uDetail,micro).r - .5);
          }
        #endif
        #if DECKS >= 4
          if (!uConserve) {
            vec2 deep = vec2(vUv.x + .32 - wind*.46, .93 - .86*vUv.y) - drift - parallax;
            vec2 hazeUV = vec2(uv.x*2. - .74*wind, uv.y*3.) + vec2(.014,-.031)*belt + 1.5*parallax;
            extra += .25*(texture2D(uAtlas,deep).r - .5)
                   + .16*(texture2D(uDetail,hazeUV).r - .5);
          }
        #endif
        #if DECKS == 5
          if (!uConserve) {
            vec2 plume = vec2(uv.x*3. + 1.21*wind,uv.y*4.) + parallax*5. + weather.rg*.045;
            extra += .20*(texture2D(uDetail,plume).r-.5);
          }
        #endif
        // A travelling oval cloud in the temperate belt; shortest signed
        // longitude distance keeps it intact at the map seam.
        vec2 delta = vec2(fract(vUv.x + .19 + wind*.87)-.5, lat-.39) * vec2(43.,27.);
        float d = dot(delta,delta);
        float oval = exp(-1.7*d) * (.11 - .14*exp(-6.*d));
        belt = (.95*belt + .27*weather.b + 1.09*extra + oval + .039*jet) * fade;
        float density = clamp(.49 + 1.32 * belt, 0., 1.);
        float cool = smoothstep(.11,.90,abs(lat) + .09*belt);
        vec3 ochre = mix(vec3(.17,.053,.016), vec3(.87,.51,.20),density);
        vec3 ice = mix(vec3(.040,.082,.130),vec3(.45,.61,.70),density);
        vec3 albedo = mix(ochre,ice,cool);
        float shade = ringShadow(n);
        float incidence = light + .048*belt;
        float direct = smoothstep(-.09,.23,incidence) * (.104 + .79 * max(light,0.));
        vec3 color = albedo * direct * (1. - .91*shade) * (.83 + .17*mu);
        color += mix(vec3(.016,.008,.005),vec3(.003,.009,.020),cool)*(.53 + .94*density);
        float shine = ringShine(n);
        float h = 1. - mu;
        float rim = h*h;
        color += vec3(.130,.052,.016) * shine * equator*equator * (.46 + .88*density);
        // Broad amber ring bounce with a narrow core, filtered at distance.
        float height = abs(lat-.014-.004*belt);
        float width = .013 + .5*fwidth(lat);
        float glint = exp(-height/width)*(.013/width);
        color += vec3(.58,.204,.034) * shine * (.61 + .56*rim)
               * (glint + .29*exp(-height*18.));
        // Diffuse skylight in the penumbra keeps the ring divisions readable.
        color += vec3(.019,.025,.035) * shade * direct * (.5 + density);
        color += vec3(.096,.206,.344) * smoothstep(.61,1.,lat) * (.09 + .41*rim);
        // Evaluate derivatives for the whole cap before masking the south.
        vec3 storm = polarStorm(n.xz,color,direct*(1.-.91*shade));
        color = mix(color,storm,step(0.,lat));
        float back = smoothstep(-.4,.99,-dot(eye,vSun));
        float transmission = 1. - .70*shade;
        float scatter = (.12 + .88*smoothstep(-.42,.69,light)) * (.48 + .66*back) * transmission;
        // Low-angle sunlight warms the upper clouds across the terminator.
        float dusk = 1. - smoothstep(.0,.26,abs(incidence-.038));
        color += vec3(.112,.044,.008)*dusk*(.46+.82*density)*transmission*(1.-.70*cool);
        vec3 haze = mix(vec3(1.,.39,.086),vec3(.51,.76,1.),cool);
        color += haze * rim * scatter * (.22 + .68*rim*rim);
        float polarLight = smoothstep(.54,.94,lat) * (.25 + .75*back) * transmission;
        color += vec3(.30,.47,.61) * polarLight * rim*rim;
        color += mix(vec3(.96,.68,.37),vec3(.79,.91,1.),cool) * pow(h,12.) * (scatter + .44*polarLight);
        gl_FragColor = vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

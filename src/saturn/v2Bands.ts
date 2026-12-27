import * as THREE from 'three';

/** Ring radii are in Saturn radii. Textures belong to the installer. */
export function createV2Bands(
  atlas: THREE.Texture, profile: THREE.Texture, inner: number, outer: number,
  detail: THREE.Texture, flow: THREE.Texture, tier: 'ultra' | 'balanced' | 'high' | 'lite',
) {
  for (const map of [atlas, detail, flow]) {
    map.colorSpace = THREE.NoColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = map === detail ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    map.flipY = false;
    map.needsUpdate = true;
  }
  return new THREE.ShaderMaterial({
    name: 'Saturn V2 atmospheric bands',
    defines: { DECKS: tier === 'ultra' ? 4 : tier === 'lite' ? 1 : 2 },
    uniforms: {
      uTime: { value: 0 },
      uConserve: { value: false },
      uAtlas: { value: atlas },
      uDetail: { value: detail },
      uFlow: { value: flow },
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
      uniform sampler2D uAtlas, uProfile, uDetail, uFlow;
      uniform vec2 uRadii;
      uniform float uTime;
      uniform bool uConserve;
      varying vec2 vUv;
      varying vec3 vPoint, vSun, vEye;

      float ringShadow(vec3 p) {
        // Local Y is the shared pole. Only the hemisphere across the plane
        // from the Sun can cast a positive-distance ray through the ice.
        float sinB = abs(vSun.y);
        float t = abs(p.y) / max(sinB, .001);
        float radius = length(p.xz + t * vSun.xz);
        float u = (radius - uRadii.x) / (uRadii.y - uRadii.x);
        float spread = min(.12, (.0006 + .00053 * t) / max(.065, sinB));
        float width = min(.25, spread + .5 * fwidth(u));
        float coverage = smoothstep(-width, width, u) * (1. - smoothstep(1.-width, 1.+width, u));
        float a = texture2D(uProfile, vec2(u,.5)).a;
        #if DECKS == 4
          if (!uConserve) {
            float flank = texture2D(uProfile, vec2(u - spread,.5)).a
                        + texture2D(uProfile, vec2(u + spread,.5)).a;
            a = .50 * a + .25 * flank;
          }
        #endif
        float tau = -log(max(.001, 1. - a));
        float hit = step(p.y * vSun.y, 0.) * smoothstep(.001, .005, sinB);
        return hit * coverage * (1. - exp(-tau / max(.15, sinB)));
      }

      // Average illumination of the nearest part of the ring. Account for
      // Saturn's eclipse there and transmission to the opposite ring face.
      float ringShine(vec3 n) {
        vec2 nearby = n.xz * inversesqrt(max(.001, dot(n.xz,n.xz))) * mix(uRadii.x, uRadii.y,.46);
        float facing = dot(nearby,vSun.xz);
        float miss2 = dot(nearby,nearby) - min(0., facing) * min(0., facing);
        float lit = smoothstep(.48, 1.56, miss2);
        float face = smoothstep(-.05,.05, vSun.y*n.y);
        return (.27 + .73 * lit) * (.46 + 1.6 * abs(vSun.y)) * (.58 + .42 * face);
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
        vec2 uv = p + drift * (.82 + .25 * sin(.043*uTime));
        float belt = texture2D(uAtlas,uv).r - .5;
        float extra = 0.;
        #if DECKS >= 2
          if (!uConserve) {
            vec2 micro = vec2(uv.x * 4. + .52 * wind, uv.y * 7.) + 2. * drift;
            extra += .33 * (texture2D(uDetail,micro).r - .5);
          }
        #endif
        #if DECKS == 4
          if (!uConserve) {
            vec2 deep = vec2(vUv.x + .32 - wind*.46, .93 - .86*vUv.y) - drift;
            vec2 hazeUV = vec2(uv.x*2. - .74*wind, uv.y*3.) + vec2(.014,-.031)*belt;
            extra += .25*(texture2D(uAtlas,deep).r - .5)
                   + .16*(texture2D(uDetail,hazeUV).r - .5);
          }
        #endif
        belt = (.82*belt + .20*weather.b + extra + .037*jet) * fade;
        float density = clamp(.49 + 1.32 * belt, 0., 1.);
        // Six-sided northern jet from a local pole projection. This avoids
        // angular seams and leaves the southern polar vortex circular.
        vec2 q = abs(n.xz);
        // Project onto the cap before twisting, so no longitude seam crosses the eye.
        float swirl = .16 * sin(44.*length(q) - .05*uTime) + .52*exp(-8.*length(q));
        vec2 cap = mat2(cos(swirl),sin(swirl),-sin(swirl),cos(swirl))*n.xz;
        float eddies = texture2D(uDetail,cap * vec2(1.4,1.12)+.5).r - .5;
        float apothem = max(q.x, dot(q, vec2(.5,.8660254))) + .011 * weather.g * fade + .024*eddies;
        float north = smoothstep(.90,.96,lat);
        float aa = min(.12, fwidth(apothem));
        float front = 1. - smoothstep(.003, .020 + aa, abs(apothem - .202));
        float vortex = 1. - smoothstep(.171, .212 + aa, apothem);
        float eyeSpot = 1. - smoothstep(.018,.054 + aa,length(q));
        float cool = smoothstep(.11,.90,abs(lat) + .09*belt);
        vec3 ochre = mix(vec3(.17,.053,.016), vec3(.87,.51,.20),density);
        vec3 ice = mix(vec3(.040,.082,.130),vec3(.45,.61,.70),density);
        vec3 albedo = mix(ochre,ice,cool);
        float shade = ringShadow(n);
        float direct = smoothstep(-.11,.19,light) * (.125 + .78 * max(light,0.));
        vec3 color = albedo * direct * (1. - .91*shade);
        color += mix(vec3(.013,.006,.004),vec3(.003,.009,.019),cool)*(.58 + .75*density);
        float shine = ringShine(n);
        float h = 1. - mu;
        float rim = h*h;
        color += vec3(.088,.033,.007) * shine * equator*equator * (.54 + .65*density);
        color += vec3(.46,.145,.014) * shine * exp(-abs(lat-.014)*52.) * (.47 + .53*rim);
        color += vec3(.145,.286,.422) * smoothstep(.57,1.,lat) * (.19 + .68*rim);
        color *= 1. - north*(.26*vortex + .46*eyeSpot);
        color *= 1. + north*(.82*eddies + .09*sin(168.*apothem + 4.*eddies));
        color += vec3(.036,.082,.096)*north*front*(.35 + .65*direct);
        float back = smoothstep(-.4,.99,-dot(eye,vSun));
        float scatter = (.17 + .83*smoothstep(-.47,.66,light)) * (.50 + .80*back) * (1.-.62*shade);
        vec3 haze = mix(vec3(1.,.39,.086),vec3(.46,.72,1.),cool);
        color += haze * rim * scatter * (.35 + .75*rim*rim);
        color += mix(vec3(.96,.68,.37),vec3(.75,.89,1.),cool) * pow(h,12.) * scatter;
        gl_FragColor = vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

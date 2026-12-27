import * as THREE from 'three';

/** Uses the same radial optical profile as the visible rings. Both textures
 * belong to the installer. Ring radii are measured in units of Saturn's radius. */
export function createSaturnBands(atlas: THREE.Texture, profile: THREE.Texture, inner: number, outer: number) {
  atlas.colorSpace = THREE.NoColorSpace;
  atlas.wrapS = THREE.RepeatWrapping;
  atlas.wrapT = THREE.ClampToEdgeWrapping;
  atlas.flipY = false;
  atlas.needsUpdate = true;
  return new THREE.ShaderMaterial({
    name: 'Saturn atmospheric bands',
    uniforms: {
      uTime: { value: 0 },
      uAtlas: { value: atlas },
      uProfile: { value: profile },
      uRadii: { value: new THREE.Vector2(inner, outer) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vPoint, vSun, vEye;
      void main() {
        vPoint = position;
        vUv = uv;
        // The shared sphere rotates around local Y, so its equatorial plane
        // remains the ring plane at every spin angle.
        mat3 basis = mat3(modelMatrix);
        vec3 center = modelMatrix[3].xyz;
        vSun = normalize(-center * basis);
        vEye = ((cameraPosition - center) * basis) / dot(basis[0], basis[0]) - position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas, uProfile;
      uniform vec2 uRadii;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vPoint, vSun, vEye;

      float ringShadow(vec3 p, vec3 sun) {
        // Cast toward the Sun. The guarded denominator also keeps derivatives
        // finite at an equinox when there is no illuminated ring footprint.
        float elevation = abs(sun.y);
        float t = abs(p.y) / max(elevation, .001);
        float radius = length(p.xz + t * sun.xz);
        float u = (radius - uRadii.x) / (uRadii.y - uRadii.x);
        float w = min(.25, .001 + .55 * fwidth(u));
        float coverage = smoothstep(-w, w, u) * (1. - smoothstep(1.-w, 1.+w, u));
        float opacity = texture2D(uProfile, vec2(u, .5)).a;
        float hit = step(p.y * sun.y, 0.) * smoothstep(.001, .005, elevation);
        // Near grazing incidence the optical path through the ice is longer.
        return hit * coverage * (1. - pow(max(.001, 1.-opacity), 1./max(.36, elevation)));
      }

      void main() {
        vec3 n = normalize(vPoint);
        vec3 eye = normalize(vEye);
        float mu = clamp(dot(n, eye), 0., 1.);
        float light = dot(n, vSun);
        float latitude = n.y;
        float equator = 1. - smoothstep(.04, .87, abs(latitude));
        float pole = smoothstep(.92, 1., abs(latitude));
        // Two independently advected cloud decks. Keep longitudes continuous
        // and phase speeds constant across each storm so they never stretch.
        vec2 deck = vUv + vec2(.00049 * uTime, 0.);
        float high = texture2D(uAtlas, deck).r - .5;
        float low = texture2D(uAtlas, vec2(vUv.x + .37 - .00024 * uTime, .93 - .86 * vUv.y)).r - .5;
        float lane = sin(38. * latitude + .55 * sin(21. * latitude) + .23 * low);
        float belt = mix(low, high, .51 + .32 * equator) + .038 * lane;
        float density = clamp(.50 + 1.42 * belt * (1. - pole), 0., 1.);
        // Warm ochre at the equator, cooler upper haze toward the poles.
        float cool = smoothstep(.13, .88, abs(latitude) + .07 * belt);
        vec3 ochre = mix(vec3(.23, .078, .022), vec3(.91, .56, .24), density);
        vec3 ice = mix(vec3(.052, .092, .148), vec3(.48, .64, .71), density);
        vec3 albedo = mix(ochre, ice, cool);
        float shade = ringShadow(n, vSun);
        float direct = smoothstep(-.085, .21, light) * (.14 + .76 * max(light, 0.));
        vec3 color = albedo * direct * (1. - .89 * shade);
        // Indirect light from the rings and cool sky fill on the night hemisphere.
        color += mix(vec3(.013, .006, .004), vec3(.003, .009, .019), cool) * (.63 + .69 * density);
        color += vec3(.053, .017, .003) * equator * equator * (.91 + .09 * lane) * (.47 + .53 * density);
        float horizon = 1. - mu;
        float rim = horizon * horizon;
        float back = smoothstep(-.4, .99, -dot(eye, vSun));
        float scatter = (.16 + .84 * smoothstep(-.47, .66, light)) * (.50 + .80 * back) * (1. - .62 * shade);
        vec3 haze = mix(vec3(1.00, .39, .086), vec3(.46, .72, 1.00), cool);
        // Cool polar cap and reflected light from the equatorial ice.
        color += vec3(.16,.32,.47) * smoothstep(.61,1.,latitude) * (.22 + .78 * rim);
        color += vec3(.52,.163,.014) * exp(-abs(latitude - .012) * 60.) * (.35 + .65 * rim);
        color += haze * rim * scatter * (.39 + .78 * rim * rim);
        color += mix(vec3(.96,.68,.37), vec3(.75,.89,1.), cool) * pow(horizon, 12.) * scatter;
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

import * as THREE from 'three';

/** Artist-directed short ray through four advected density slices. The installer owns the maps.
 * Longitude wraps in the sampler, keeping derivatives continuous across the seam.
 */
export function createV3Material(
  atlas: THREE.Texture,
  detail: THREE.Texture | null,
  tier: 'lite' | 'high' | 'ultra',
  weather: THREE.Texture,
): THREE.ShaderMaterial {
  for (const map of [atlas, detail, weather]) {
    if (!map) continue;
    map.colorSpace = THREE.NoColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = map === detail ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    map.flipY = false;
    map.needsUpdate = true;
  }
  return new THREE.ShaderMaterial({
    name: 'Venus V3 golden cloud deck',
    defines: {
      DECKS: tier === 'ultra' ? 4 : tier === 'high' ? 3 : 2,
      MICRO_DETAIL: detail && tier !== 'lite' ? 1 : 0,
    },
    uniforms: {
      uConserve: { value: false },
      uTime: { value: 0 },
      uAtlas: { value: atlas },
      uDetail: { value: detail },
      uWeather: { value: weather },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocal, vSun, vEye;
      void main() {
        vUv = uv;
        vLocal = position;
        mat3 basis = mat3(modelMatrix);
        vec3 center = modelMatrix[3].xyz;
        vSun = normalize(-center * basis);
        vEye = ((cameraPosition - center) * basis) / dot(basis[0], basis[0]) - position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas, uWeather;
      #if MICRO_DETAIL
        uniform sampler2D uDetail;
      #endif
      uniform float uTime;
      uniform bool uConserve;
      varying vec2 vUv;
      varying vec3 vLocal, vSun, vEye;

      float deck(vec2 uv) { return texture2D(uAtlas, uv).r - .5; }

      void main() {
        vec3 n = normalize(vLocal);
        vec3 eye = normalize(vEye);
        float mu = clamp(dot(n, eye), 0., 1.);
        float light = dot(n, vSun);
        float pole = n.y * n.y;
        float fade = 1. - smoothstep(.959, 1., pole);
        vec3 east = vec3(n.z, 0., -n.x) * inversesqrt(max(.001, 1. - pole));
        vec3 south = cross(east, n);
        // Bound view and light paths at the horizon. UVs use a 2:1 projection.
        vec2 scale = vec2(.0028, .0056) * fade;
        vec2 viewPath = vec2(dot(east, eye), dot(south, eye)) * scale / (.35 + mu);
        vec2 lightPath = vec2(dot(east, vSun), dot(south, vSun)) * scale / (.55 + max(light, 0.));

        // Constant longitudinal transport, bounded latitude shear and polar circulation.
        // No cumulative stretching of the cloud texture over long sessions.
        float wind = uTime * .00059;
        float polar = smoothstep(.61, .98, pole);
        float shear = .017 * sin(.026 * uTime + 3.7 * pole)
                    + .056 * polar * sin(.034 * uTime + 15. * pole);
        vec2 p = vUv + vec2(wind + shear * fade, 0.);
        vec3 weather = texture2D(uWeather, p).rgb - .5;
        vec2 drift = weather.rg * vec2(.024, .044) * fade;
        p += drift * (.74 + .31 * sin(.058 * uTime + weather.b * 5.));
        float thickness = weather.b * fade;
        float cloud = 0.;
        float shadow = 0.;
        float veil = 0.;

        #if DECKS == 4
          // Front-to-back Beer-Lambert integration through a local slab. Project
          // the view ray into each depth slice, then weight its scattered light
          // by the transmission of all overlying slices.
          float trans = 1.;
          float path = 1.32 / (.56 + mu);
          for (int i = 0; i < 4; ++i) {
            float z = float(i) / 3.;
            vec2 uv = p - viewPath * z + drift * (.8 - 1.65 * z);
            uv.x += (.42 - .93 * z) * wind;
            if (i == 0) uv = vec2(uv.x + .29, .93 - .86 * uv.y);
            if (i == 2) uv = vec2(uv.x - .22, .09 + .82 * uv.y);
            if (i == 3) uv = vec2(uv.x + .47, .95 - .90 * uv.y);
            float field = deck(uv);
            if (i == 0) veil = field;
            if (i < 2 && !uConserve) {
              vec2 stepUV = lightPath * vec2(1., i == 0 ? -.86 : 1.);
              shadow += max(0., deck(uv + stepUV) - field) * (.53 - .12 * z);
            }
            float tau = max(.08, .55 + field + .36 * thickness) * path;
            if (i == 0) tau *= .60;
            if (i == 1) tau *= 1.67;
            float transmission = exp(-tau);
            cloud += trans * (1. - transmission) * field;
            trans *= transmission;
          }
          cloud *= 1.58 / max(.2, 1. - trans);
        #else
          // Two or three depth taps on mobile, with a single optional light tap.
          float mid = deck(p - .4 * viewPath);
          vec2 top = vec2(p.x + .29 + .42 * wind, .93 - .86 * p.y) + .8 * drift;
          veil = deck(top);
          cloud = .86 * mid + .54 * veil;
          #if DECKS == 3
            cloud += .32 * deck(vec2(p.x - .22 - .35 * wind, .09 + .82 * p.y) - viewPath - drift);
            if (!uConserve) shadow = max(0., deck(top + lightPath * vec2(1., -.86)) - veil) * .67;
          #endif
        #endif

        #if MICRO_DETAIL
          if (!uConserve) {
            vec2 fine = vec2(p.x * 4. + 1.31 * wind, p.y * 2.) + 2. * drift
                      + vec2(.017, -.024) * veil + viewPath;
            cloud += .39 * (texture2D(uDetail, fine).r - .5);
          }
        #endif
        cloud = (cloud + .22 * thickness) * fade;
        veil *= fade;
        // Soft shoulders retain filaments in the densest sunlit patches.
        float d = cloud - .035;
        float density = .5 + .49 * d * inversesqrt(.0625 + d * d);
        float twilight = smoothstep(-.56, .42, light + .12 * veil - .18 * thickness);
        float day = smoothstep(-.16, .94, light - .066 * thickness);
        float extinction = exp(-min(.62, shadow * fade + max(0., thickness) * .27) * twilight);

        // Warm, restrained shadows with copper twilight and pale sulfur highlights.
        vec3 dark = mix(vec3(.009, .004, .0018), vec3(.033, .014, .0058), density);
        vec3 copper = mix(vec3(.046, .011, .002), vec3(.38, .127, .022), density);
        vec3 sulfur = mix(vec3(.15, .034, .005), vec3(.94, .382, .061), density);
        vec3 color = dark + (copper * twilight + sulfur * day) * extinction;

        float h = 1. - mu;
        float limb = h * h;
        float edge = limb * limb;
        float forward = smoothstep(-.3, .97, -dot(eye, vSun));
        float sunward = smoothstep(-.30, .82, light + .21 * veil - .10 * thickness);
        float aerosol = sunward * (.68 + .62 * forward) * clamp(1. + .74 * cloud + .28 * veil, .48, 1.51);
        color += vec3(.59, .157, .009) * limb * aerosol;
        color += vec3(2.16, 1.16, .105) * edge * edge * aerosol;
        color += vec3(1.55, 1.33, .51) * edge * edge * edge * edge * aerosol;
        color += vec3(.055, .021, .004) * edge * (.32 + .68 * forward);
        // Local soft shoulder for the limb only. Global scene exposure is untouched.
        vec3 peak = max(color - vec3(1.12), vec3(0.));
        color -= peak * peak / (peak + 3.7);

        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

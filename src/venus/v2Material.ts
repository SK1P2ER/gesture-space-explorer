import * as THREE from 'three';

/** Density maps are linear, with v increasing southward on the shared planet geometry.
 * The installer retains ownership of both maps. No offscreen passes or extra shells.
 */
export function createV2Material(
  atlas: THREE.Texture,
  detail: THREE.Texture | null,
  tier: 'lite' | 'high' | 'ultra',
): THREE.ShaderMaterial {
  for (const map of [atlas, detail]) {
    if (!map) continue;
    map.colorSpace = THREE.NoColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = map === atlas ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    map.flipY = false;
    map.needsUpdate = true;
  }

  return new THREE.ShaderMaterial({
    name: 'Venus V2 golden cloud deck',
    defines: {
      DECKS: tier === 'ultra' ? 3 : tier === 'high' ? 2 : 1,
      MICRO_DETAIL: detail && tier !== 'lite' ? 1 : 0,
    },
    uniforms: {
      uConserve: { value: false },
      uTime: { value: 0 },
      uAtlas: { value: atlas },
      uDetail: { value: detail },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocal, vSun, vEye;
      void main() {
        vUv = uv;
        vLocal = position;
        // Inverse rotation of the world-space sunlight and camera, in planet radii.
        mat3 basis = mat3(modelMatrix);
        vec3 center = modelMatrix[3].xyz;
        vSun = normalize(-center * basis);
        vEye = ((cameraPosition - center) * basis) / dot(basis[0], basis[0]) - position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;
      #if MICRO_DETAIL
        uniform sampler2D uDetail;
      #endif
      uniform float uTime;
      uniform bool uConserve;
      varying vec2 vUv;
      varying vec3 vLocal, vSun, vEye;

      float deck(vec2 p) { return texture2D(uAtlas, p).r - .5; }

      void main() {
        vec3 n = normalize(vLocal);
        vec3 eye = normalize(vEye);
        float mu = clamp(dot(n, eye), 0., 1.);
        float light = dot(n, vSun);
        float pole = n.y * n.y;
        float fade = 1. - smoothstep(.969, 1., pole);
        float wind = uTime * .00067 * (1. - .39 * pole);
        float shear = .005 * sin(11. * n.y + .035 * uTime) * fade;
        vec2 p = vUv + vec2(wind + shear, 0.);
        float mid = deck(p);
        float cloud = mid;
        float shadow = 0.;
        float veil = mid;

        #if DECKS >= 2
          vec3 east = vec3(n.z, 0., -n.x) * inversesqrt(max(.001, 1. - pole));
          vec3 south = cross(east, n);
          vec2 uvScale = vec2(.0016, .0032) * fade;
          // Bounded path through the layer even at grazing incidence.
          vec2 parallax = vec2(dot(east, eye), dot(south, eye)) * uvScale / (.42 + mu);
          vec2 sunStep = vec2(dot(east, vSun), dot(south, vSun)) * uvScale;
          // Advance the upper wisps along a separate stream. Integer longitudinal
          // repeats keep all samples continuous across the antimeridian.
          vec2 topUV = vec2(p.x + .29 + .48 * wind, .93 - .86 * p.y)
                     + parallax * vec2(1., -1.) + vec2(.009, .019) * mid * fade;
          veil = deck(topUV);
          cloud = .80 * mid + .50 * veil;
          float blocker = deck(topUV + sunStep * vec2(1., -1.));
          shadow = max(0., blocker - veil) * .72;
          #if DECKS == 3
            vec2 lowerUV = vec2(p.x - .38 * wind - .22, .09 + .82 * p.y)
                         - parallax + vec2(.015, -.008) * veil * fade;
            float low = deck(lowerUV);
            cloud = .88 * cloud + .39 * low;
            shadow += max(0., deck(p + 1.7 * sunStep) - mid) * .59;
          #endif
          #if MICRO_DETAIL
            vec2 uvFine = vec2(p.x * 4. + 1.56 * wind, p.y * 2.)
                        + vec2(.024, -.036) * veil + parallax * 2.;
            if (!uConserve) cloud += .31 * (texture2D(uDetail, uvFine).r - .5);
          #endif
        #endif
        cloud *= fade;
        veil *= fade;
        float density = smoothstep(-.36, .36, cloud);
        float day = smoothstep(-.20, .97, light);
        float twilight = smoothstep(-.56, .43, light + .14 * veil);
        float occlusion = 1. - clamp(shadow * fade, 0., .43) * twilight;

        // Keep the nightside in umber. Only sunlit mist reaches HDR brightness.
        vec3 dark = mix(vec3(.008, .0035, .0015), vec3(.023, .009, .0035), density);
        vec3 copper = mix(vec3(.051, .013, .003), vec3(.38, .121, .026), density);
        vec3 amber = mix(vec3(.21, .035, .005), vec3(1.14, .41, .063), density);
        vec3 color = dark + (copper * twilight + amber * day) * occlusion;

        float horizon = 1. - mu;
        float limb = horizon * horizon;
        float edge = limb * limb;
        float forward = smoothstep(-.3, .97, -dot(eye, vSun));
        float sunward = smoothstep(-.26, .79, light + .17 * veil);
        float aerosol = sunward * (.62 + .64 * forward) * (1. + .85 * cloud);
        color += vec3(.54, .102, .009) * limb * aerosol;
        color += vec3(2.7, 1.01, .078) * edge * edge * aerosol;
        color += vec3(2.1, 1.75, .69) * edge * edge * edge * edge * aerosol;
        color += vec3(.059, .018, .003) * edge * (.32 + .68 * forward);

        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

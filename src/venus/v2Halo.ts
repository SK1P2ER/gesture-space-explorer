import * as THREE from 'three';
import { ATMOSPHERE_SHELL } from '../data/scale';

/** One back-facing shell, with optical depth expressed in apparent Venus radii. */
export function createV2Halo(): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    name: 'Venus V2 aerosol scattering',
    side: THREE.BackSide,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    // In-scattered radiance + transmitted background. Stars dim behind the dense limb.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { shellDepth: { value: ATMOSPHERE_SHELL - 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vRay, vCenter, vSun;
      void main() {
        vec4 eye = modelViewMatrix * vec4(position, 1.);
        float radius = length(modelViewMatrix[0].xyz);
        vRay = eye.xyz;
        vCenter = modelViewMatrix[3].xyz / radius;
        vSun = -(mat3(viewMatrix) * modelMatrix[3].xyz) / radius;
        gl_Position = projectionMatrix * eye;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vRay, vCenter, vSun;
      uniform float shellDepth;
      void main() {
        vec3 ray = normalize(vRay);
        vec3 tangent = cross(ray, cross(ray, vCenter));
        float r = length(tangent);
        float h = max(0., r - 1.);
        vec3 sun = normalize(vSun - tangent);
        float mu = dot(tangent, sun) / max(r, .0001);
        // The upper haze catches light just past the geometric horizon.
        float day = smoothstep(-.24, .57, mu + sqrt(2. * h));
        // Bounded approximation to a forward HG phase function, g = .55.
        float denom = 1.3025 - 1.1 * clamp(dot(ray, sun), -1., 1.);
        float forward = .091125 * inversesqrt(denom) / denom;
        float source = .028 + day * (.34 + .58 * max(0., mu)) + forward * (.13 + .56 * day);

        // Three altitude profiles, filtered to conserve the narrow crest when zoomed out.
        float width = .0028 + min(.05, .38 * fwidth(r));
        float crest = exp2(-h / width) * (.0028 / width);
        float mist = exp2(-h * 121.);
        float haze = exp2(-h * 48.);
        float fade = 1. - smoothstep(.48, .90, h / shellDepth);
        float tau = 1.21 * crest + .5 * mist + .09 * haze;
        float opacity = (1. - exp(-tau)) * fade;
        vec3 scattering = vec3(1., .80, .43) * (2.12 * crest)
                        + vec3(1., .49, .073) * (.60 * mist)
                        + vec3(.19, .082, .025) * haze;
        vec3 radiance = scattering * source * opacity / max(.0001, tau);
        gl_FragColor = vec4(radiance, opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(ATMOSPHERE_SHELL, 64, 32), material);
  halo.name = 'Venus V2 golden limb';
  return halo;
}

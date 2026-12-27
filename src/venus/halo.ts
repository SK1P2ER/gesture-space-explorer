import * as THREE from 'three';
import { ATMOSPHERE_SHELL } from '../data/scale';

/** Unit shell. The host supplies the planet radius, and the tilt parent supplies overview boost. */
export function createVenusHalo(): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    name: 'Venus aerosol scattering',
    side: THREE.BackSide,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { shellDepth: { value: ATMOSPHERE_SHELL - 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vEyeRay;
      varying vec3 vCenter;
      varying vec3 vSun;
      void main() {
        vec4 eye = modelViewMatrix * vec4(position, 1.);
        float radius = length(modelViewMatrix[0].xyz);
        vEyeRay = eye.xyz;
        // Work in Venus radii. The Sun is at the scene origin.
        vCenter = modelViewMatrix[3].xyz / radius;
        vSun = -(mat3(viewMatrix) * modelMatrix[3].xyz) / radius;
        gl_Position = projectionMatrix * eye;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vEyeRay;
      varying vec3 vCenter;
      varying vec3 vSun;
      uniform float shellDepth;
      void main() {
        vec3 ray = normalize(vEyeRay);
        // Tangency point on the perspective ray, relative to the planet center.
        vec3 tangent = cross(ray, cross(ray, vCenter));
        float distanceToCenter = length(tangent);
        float h = max(0., distanceToCenter - 1.);
        vec3 normal = tangent / max(distanceToCenter, .0001);
        vec3 lightDir = normalize(vSun - tangent);
        float mu = dot(normal, lightDir);
        float day = smoothstep(-.30, .68, mu);
        float backlit = max(dot(ray, lightDir), 0.);
        float forward = backlit * backlit * backlit;
        float phase = .038 + day * (.65 + .48 * max(mu, 0.)) + .52 * forward * forward;

        // A thin bright limb inside the more diffuse amber aerosol layer.
        // Broaden the subpixel peak and conserve its energy as the disc shrinks.
        float width = .006 + min(.06, .42 * fwidth(distanceToCenter));
        float edge = exp2(-h / width) * (.006 / width);
        float haze = exp2(-h * 47.);
        float fade = 1. - smoothstep(.53, .94, h / shellDepth);
        vec3 gold = mix(vec3(.82, .18, .022), vec3(1., .62, .14), day);
        vec3 radiance = (gold * (1.85 * edge) + vec3(.29, .112, .023) * haze) * phase;
        gl_FragColor = vec4(radiance * fade, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(ATMOSPHERE_SHELL, 64, 32), material);
  halo.name = 'Venus golden limb';
  return halo;
}

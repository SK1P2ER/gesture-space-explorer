import * as THREE from 'three';
import { ATMOSPHERE_SHELL } from '../data/scale';

/** One depth-tested shell. The cloud deck owns the shared linear weather map. */
export function createV3Halo(weather: THREE.Texture): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    name: 'Venus V3 aerosol scattering',
    side: THREE.BackSide,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    // Outgoing radiance plus background starlight attenuated by transmittance.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { shellDepth: { value: ATMOSPHERE_SHELL - 1 }, uWeather: { value: weather } },
    vertexShader: /* glsl */ `
      varying vec3 vRay, vEye, vSun;
      void main() {
        // Unrotate into local planet radii, including the overview scale.
        mat3 basis = mat3(modelMatrix);
        vec3 center = modelMatrix[3].xyz;
        float inverseArea = 1. / dot(basis[0], basis[0]);
        vEye = ((cameraPosition - center) * basis) * inverseArea;
        vRay = position - vEye;
        vSun = (-center * basis) * inverseArea;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vRay, vEye, vSun;
      uniform sampler2D uWeather;
      uniform float shellDepth;
      // Henyey–Greenstein, normalized to unity at the forward peak.
      float phaseHG(float cosTheta, float g) {
        float s = 1. - g;
        float d = s*s / (s*s + 2.*g*(1. - cosTheta));
        return d * sqrt(d);
      }
      void main() {
        vec3 ray = normalize(vRay);
        vec3 tangent = cross(ray, cross(vEye, ray));
        float r = length(tangent);
        float h = max(0., r - 1.);
        vec3 n = tangent / max(r, .0001);
        vec3 sun = normalize(vSun - tangent);
        float mu = dot(n, sun);
        float cosTheta = clamp(dot(ray, sun), -1., 1.);
        // Map the sightline's closest point onto the weather atlas. Unwrap
        // derivatives before mip selection so the meridian stays continuous.
        float u = atan(n.z, -n.x + 1.e-7) * .159154943;
        vec2 uv = vec2(u, acos(clamp(n.y, -1., 1.)) * .318309886);
        vec2 dx = dFdx(uv), dy = dFdy(uv);
        dx.x -= floor(dx.x + .5);
        dy.x -= floor(dy.x + .5);
        float column = textureGrad(uWeather, uv, 2.*dx, 2.*dy).b;
        float variation = (column - .5) * (1. - smoothstep(.95, 1., abs(n.y)));
        float height = h / (1. + .42 * variation);
        float width = .0022 + min(.05, .38 * fwidth(r));
        float crest = exp2(-height / width) * (.0022 / width);
        float gold = exp2(-height * 151.);
        float amber = exp2(-height * 72.);
        float haze = exp2(-height * 35.);
        float fade = 1. - smoothstep(.49, .92, h / shellDepth);
        // Beer–Lambert extinction. The finite shell is tapered before blending.
        float tau = (1.18*crest + .53*gold + .24*amber + .095*haze)
                  * (1. + .59*variation) * fade;
        float opacity = 1. - exp(-tau);
        float day = smoothstep(-.21, .61, mu + sqrt(2.*h) + .06*variation);
        float forward = phaseHG(cosTheta, .61);
        float soft = phaseHG(cosTheta, .31);
        float direct = day * (.32 + .48 * max(mu, 0.) + .54 * forward);
        // Approximate diffuse return from collisions within thick aerosol.
        float bounce = (.06 + .32 * soft) * opacity * (.13 + .87 * day);
        float aureole = .018 + .135 * forward;
        vec3 layers = vec3(1., .89, .54) * (1.92*crest)
                    + vec3(1., .62, .115) * (.79*gold)
                    + vec3(1., .31, .037) * (.32*amber)
                    + vec3(1., .54, .21) * (.14*haze);
        vec3 radiance = layers * (direct + bounce + aureole) * fade
                      * (1. + .78*variation) * opacity / max(tau, .0001);
        gl_FragColor = vec4(radiance, opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(ATMOSPHERE_SHELL, 64, 32), material);
  halo.name = 'Venus V3 golden limb';
  return halo;
}

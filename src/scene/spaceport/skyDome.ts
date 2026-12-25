import * as THREE from 'three';
import { MOON, type SkyState } from './skyModel';

const VERTEX = /* glsl */`
varying vec3 vRay;
void main() {
  // One triangle over the whole screen, at the far plane: drawn after the port, it only shades the sky that is left.
  gl_Position = vec4(position.xy, 0.9999999, 1.0);
  vec3 view = vec3((position.x + projectionMatrix[2][0]) / projectionMatrix[0][0], (position.y + projectionMatrix[2][1]) / projectionMatrix[1][1], -1.0);
  vRay = transpose(mat3(viewMatrix)) * view; // length = distance per metre of view depth
}`;

const FRAGMENT = /* glsl */`
uniform vec3 zenith, middle, haze, glow, cloud, cloudShade, sea, sunDirection, moonDirection;
uniform float density, stars, time;
varying vec3 vRay;

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hash3(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float sum = 0., weight = .5;
  for (int i = 0; i < OCTAVES; i++) { sum += weight * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; weight *= .5; }
  return sum / (1. - weight * 2.);
}

void main() {
  vec3 dir = normalize(vRay);
  float up = max(dir.y, 0.);
  float toward = max(dot(dir, sunDirection), 0.);
  // The glow lies along the horizon rather than in a circle once the Sun is low.
  float flatToward = max(dot(normalize(vec3(dir.x, dir.y * 2.2, dir.z)), normalize(vec3(sunDirection.x, max(sunDirection.y, 0.) * 2.2, sunDirection.z))), 0.);
  vec3 halo = glow * (.24 * pow(flatToward, 7.) + .42 * pow(flatToward, 48.) + .5 * pow(toward, 420.));
  vec3 color;
  if (dir.y > 0.) {
    color = mix(mix(haze, middle, smoothstep(0., .17, up)), zenith, smoothstep(.12, .85, up)) + halo;
    if (stars > .001) {
      vec3 cell = dir * 170., id = floor(cell);
      float pick = hash3(id);
      if (pick > .991) {
        float d = length(cell - id - .5);
        float bright = fract(pick * 4177.);
        color += mix(vec3(.70, .82, 1.), vec3(1., .90, .76), fract(pick * 911.)) * smoothstep(.36, .05, d) * (.10 + 1.1 * bright * bright * bright) * stars * smoothstep(.03, .22, up);
      }
      color += vec3(.030, .038, .060) * stars * exp(-pow(dot(dir, normalize(vec3(.62, .52, .58))) * 4.2, 2.)) * smoothstep(.05, .4, up);
      float moon = dot(dir, moonDirection);
      color += stars * vec3(.80, .88, 1.) * (smoothstep(.99989, .99993, moon) * 1.6 + .10 * pow(max(moon, 0.), 600.));
    }
    color += glow * smoothstep(.99993, .99997, toward) * 14.;
    // Fair-weather cloud on a flat layer, thinning into the haze.
    vec2 p = dir.xz / (up + .11) * 1.35 + vec2(time * .0035, time * .0012);
    float field = fbm(p);
    float cover = smoothstep(.50, .78, field) * smoothstep(.015, .16, up);
    if (cover > .002) {
      float thick = clamp((field - fbm(p + sunDirection.xz * .22)) * 2.6 + .62, 0., 1.);
      vec3 lit = mix(cloudShade, cloud, thick) + glow * .55 * pow(flatToward, 5.) * (1. - cover * .5);
      color = mix(color, mix(lit, haze, .5 * smoothstep(.22, .02, up)), cover * .80);
    }
  } else {
    // The sea goes on to the horizon beyond the modelled water, in the same fog as everything else.
    float depth = (cameraPosition.y + 1.) / max(-vRay.y, 1e-5);
    float fog = 1. - exp(-density * density * depth * depth);
    float grazing = pow(1. - min(-dir.y, 1.), 6.);
    vec3 water = mix(sea, middle, grazing * .30) + halo * grazing * .35;
    color = mix(water, haze + halo * smoothstep(.5, 1., fog), fog);
  }
  gl_FragColor = vec4(color, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (hash(gl_FragCoord.xy) - .5) / 255.; // no banding in long gradients
}`;

export interface SkyDome {
  readonly mesh: THREE.Mesh;
  set(state: SkyState): void;
  setTime(seconds: number): void;
  dispose(): void;
}

export function createSkyDome(low: boolean): SkyDome {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const color = () => ({ value: new THREE.Color() });
  const uniforms = {
    zenith: color(), middle: color(), haze: color(), glow: color(), cloud: color(), cloudShade: color(), sea: color(),
    sunDirection: { value: new THREE.Vector3(0, 1, 0) }, moonDirection: { value: MOON },
    density: { value: .0002 }, stars: { value: 0 }, time: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    name: 'T26 | Sky', uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: { OCTAVES: low ? 3 : 5 },
    depthWrite: false, fog: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'T26 | sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 50; // last of the opaque pass
  mesh.raycast = () => {};
  return {
    mesh,
    set(state) {
      for (const name of ['zenith', 'middle', 'haze', 'glow', 'cloud', 'cloudShade', 'sea'] as const) uniforms[name].value.copy(state[name]);
      uniforms.sunDirection.value.copy(state.sunDirection);
      uniforms.density.value = state.fog; uniforms.stars.value = state.stars;
    },
    setTime(seconds) { uniforms.time.value = seconds; },
    dispose() { mesh.removeFromParent(); geometry.dispose(); material.dispose(); },
  };
}

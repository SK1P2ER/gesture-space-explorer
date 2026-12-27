import * as THREE from 'three';
import { createRingProfile } from './profile';

/** C through A share the V1 radii and pigment stops. Bake additional fine-scale
 * structure at 8K, then box-filter it for smaller devices. This gives every
 * tier identical gaps and the same average optical depth. */
export function createV2Profile(width: number): THREE.DataTexture {
  if (![2048, 4096, 8192].includes(width)) throw new RangeError('Unsupported Saturn profile width');
  const base = createRingProfile();
  const source = base.image.data as Uint8Array;
  const data = new Uint8Array(width * 4);
  const count = 8192 / width;
  for (let i = 0; i < width; i++) {
    const rgba = [0, 0, 0, 0];
    for (let j = 0; j < count; j++) {
      const index = i * count + j;
      const u = (index + .5) / 8192;
      const offset = (index >> 1) * 4;
      // Tightly packed wakes, fine ringlets, and thin dark lanes through the A ring.
      const wake = Math.sin(879 * u + 7 * Math.cos(43 * u));
      const micro = Math.sin(14119 * u + 3 * Math.sin(990 * u));
      const lane = Math.pow(.5 + .5 * Math.cos(443 * u + 3 * Math.sin(29 * u)), 6);
      const gain = 1 + .13 * wake + .18 * micro - lane * (u > .72 ? .76 : .39);
      const ice = THREE.MathUtils.smoothstep(u, .47, .51) * (1 - THREE.MathUtils.smoothstep(u, .57, .61));
      rgba[0] += Math.min(255, source[offset] * gain * (1 - .18 * ice));
      rgba[1] += Math.min(255, source[offset + 1] * gain);
      rgba[2] += Math.min(255, source[offset + 2] * gain * (1 + .15 * ice));
      rgba[3] += Math.min(255, source[offset + 3] * (.58 + .42 * gain));
    }
    for (let c = 0; c < 4; c++) data[i * 4 + c] = Math.round(rgba[c] / count);
  }
  base.dispose();
  const texture = new THREE.DataTexture(data, width, 1);
  texture.name = 'Saturn V2 ice reflectance and optical coverage';
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** The radial profile is borrowed from the shared ring/planet shadow system.
 * Inner and outer are absolute scene lengths in the unboosted tilt frame. */
export function createV2Rings(profile: THREE.Texture, inner: number, outer: number, radius: number) {
  const material = new THREE.ShaderMaterial({
    name: 'Saturn V2 ice scattering',
    uniforms: {
      uProfile: { value: profile },
      uTime: { value: 0 },
      uRadius: { value: radius },
      uSpan: { value: new THREE.Vector2(inner / radius, outer / radius) },
    },
    side: THREE.DoubleSide,
    transparent: true,
    forceSinglePass: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uRadius;
      varying vec2 vPlane;
      varying vec3 vSun, vEye;
      void main() {
        // The local XY plane follows the pole, independent of the body's spin.
        // Use planet radii for positions, accounting for overview magnification.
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
      uniform sampler2D uProfile;
      uniform float uTime;

      // Advected icy facets at two spatial scales. Smooth out unresolved grains
      // before they can shimmer. No temporal jitter or polar UV seam.
      float ice(vec2 p) {
        float footprint = max(length(dFdx(p)), length(dFdy(p)));
        vec3 h = fract(floor(p).xyx * vec3(.1031, .11369, .13787));
        h += dot(h, h.yzx + 19.19);
        h = fract((h.xxy + h.yzz) * h.zyx);
        vec2 d = fract(p) - .5 + (h.xy - .5) * .38;
        float width = min(.30, .095 + .35 * footprint);
        float coverage = 1. - smoothstep(.0, width, length(d));
        return coverage * smoothstep(.80, .99, h.z) * (1. - smoothstep(.19, .55, footprint));
      }

      // Co-rotate in overlapping time windows. Reset each window only at
      // zero weight to keep Kepler shear bounded over a long session.
      vec2 rotateIntoFlow(float time, float speed) {
        float a = time * speed;
        return mat2(cos(a), -sin(a), sin(a), cos(a)) * vPlane;
      }

      void main() {
        float r = length(vPlane);
        float u = (r - uSpan.x) / (uSpan.y - uSpan.x);
        vec4 profile = texture2D(uProfile, vec2(u, .5));
        float dr = max(.0001, fwidth(r));
        float resolved = 1. - smoothstep(.006, .024, dr);
        float omega = .017 / (r * sqrt(r));
        float t0 = mod(uTime + 20., 40.) - 20.;
        float t1 = mod(uTime, 40.) - 20.;
        vec2 a = rotateIntoFlow(t0, omega);
        vec2 b = rotateIntoFlow(t1, omega);
        float blend = smoothstep(.0, 20., abs(t0));
        float wake = mix(sin(147.*r + 5.*a.y), sin(147.*r + 5.*b.y), blend);
        // D dust and the narrow braided F strand extend the visible plane
        // only, leaving the shared C through A shadow and picking span intact.
        float d = smoothstep(1.08, 1.14, r) * (1. - smoothstep(1.15, uSpan.x, r));
        float strand = abs(r - uSpan.y - .035 - .002 * wake);
        float f = (1. - smoothstep(.001, .004 + dr, strand)) * .004 / (.004 + dr);
        profile.rgb += vec3(.29,.15,.083) * d + vec3(.83,.62,.41) * f;
        float coverage = clamp(profile.a * (1. + .10 * wake * resolved) + .094 * d + .76 * f, 0., .998);

        vec3 p = vec3(vPlane, 0.);
        vec3 L = normalize(vSun - p);
        vec3 V = normalize(vEye - p);
        float t = max(.0, -dot(p,L));
        float miss = length(p + t * L);
        float soft = .012 + .016 * t + .65 * fwidth(miss);
        float direct = smoothstep(1. - soft, 1. + soft, miss);
        float incidence = abs(L.z);
        float facing = abs(V.z);
        float alignment = clamp(dot(V,L), -1., 1.);
        float transmitted = smoothstep(-.045, .045, -L.z * V.z);
        // Beer attenuation with a finite path at grazing angles. More
        // opaque bands self-shadow when viewed from the unlit face.
        float tau = -log(1. - coverage);
        float opacity = 1. - exp(-tau / max(.37, facing));
        float through = exp(-.55 * tau / max(.22, incidence));
        float fresnel = .021 + .979 * pow(1. - min(1., facing), 5.);
        float forward = pow(max(.0, -alignment), 6.);
        float back = pow(max(.0, alignment), 10.);
        float scatter = (.48 + .71 * incidence + .41 * fresnel + .46 * back)
                      * mix(1., .35 + .82 * through, transmitted)
                      + forward * (.27 + 1.15 * through);
        // A cool diffuse floor, amber transmission, and sparse highlights
        // whose intensity depends on the direction of illumination.
        vec3 tint = mix(vec3(.94,.98,1.), vec3(1.23,.85,.59), transmitted);
        float ridge = smoothstep(.38, .99, max(profile.r, .85 * profile.b));
        vec3 albedo = profile.rgb * (.10 + .63 * ridge + .055 * wake * resolved);
        vec3 lit = albedo * tint * scatter;
        float grains = mix(ice(a*12.) + ice(a*31.), ice(b*12.) + ice(b*31.), blend);
        float sparkle = grains * (.68 + 2.7*fresnel + 1.85*forward + back);
        lit += vec3(2.38,1.72,.97) * (sparkle + .26*ridge*ridge*scatter);
        vec3 bounce = profile.rgb * mix(vec3(.021,.033,.067), vec3(.12,.067,.035), 1./r);
        gl_FragColor = vec4(bounce + direct * lit, opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const geometry = new THREE.RingGeometry(radius * 1.07, outer + .055 * radius, 512, 1);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.name = 'Saturn V2 ice rings';
  return mesh;
}

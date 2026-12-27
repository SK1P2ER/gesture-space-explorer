import * as THREE from 'three';

const budgets = { ultra: 80000, balanced: 35000, high: 12000, lite: 3000 };

/** A single instanced draw in the tilt frame. The caller owns both textures.
 * Keep the same seeds across quality levels so a smaller draw is a stable prefix. */
export function createIce(profile: THREE.Texture, iceAtlas: THREE.Texture, radius: number, tier: keyof typeof budgets) {
  const count = budgets[tier];
  const geometry = new THREE.InstancedBufferGeometry();
  // Four indexed vertices per chunk. The fragment shader resolves the exposed facets.
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    .62, .52, .55, -.57, -.44, .65, -.69, .63, -.47, .51, -.58, -.56,
  ], 3));
  geometry.setIndex([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius * 2.35);
  let seed = 0x27be1;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const orbit = new Float32Array(4 * count);
  for (let i = 0; i < orbit.length; i += 4) {
    orbit[i] = random() * Math.PI * 2;
    orbit[i + 1] = 1.185 + 1.14 * random();
    orbit[i + 2] = .018 * (random() - random());
    orbit[i + 3] = random();
  }
  geometry.setAttribute('aOrbitSeed', new THREE.InstancedBufferAttribute(orbit, 4));
  geometry.instanceCount = 0;
  iceAtlas.wrapS = iceAtlas.wrapT = THREE.RepeatWrapping;
  iceAtlas.colorSpace = THREE.NoColorSpace;
  iceAtlas.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uProfile: { value: profile },
      uIce: { value: iceAtlas },
      uRadius: { value: radius },
      uTime: { value: 0 },
      uHeight: { value: 1 },
      uClose: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform sampler2D uProfile;
      uniform float uRadius, uTime, uHeight, uClose;
      attribute vec4 aOrbitSeed;
      varying vec3 vOffset, vToSun, vToEye;
      varying vec4 vIce;
      varying vec2 vUV;
      void main() {
        float r = aOrbitSeed.y;
        float phase = aOrbitSeed.x + .017 * uTime / (r * sqrt(r));
        float seed = aOrbitSeed.w;
        float height = aOrbitSeed.z * cos(phase + seed * 6.283);
        vec3 p = vec3(r * cos(phase), height, -r * sin(phase));
        vec4 band = textureLod(uProfile, vec2((r - 1.18) / 1.15, .5), 0.);
        mat3 basis = mat3(modelMatrix);
        float k = 1. / (uRadius * dot(basis[0], basis[0]));
        vToSun = normalize((-modelMatrix[3].xyz * basis) * k - p);
        vec3 eye = (cameraPosition - modelMatrix[3].xyz) * basis * k - p;
        float dist = max(length(eye), .0001);
        vToEye = eye / dist;
        float t = max(0., -dot(p, vToSun));
        float lit = smoothstep(.975, 1.025, length(p + t * vToSun));
        // The ring plane attenuates particles seen or lit through the ice bed.
        float through = smoothstep(-.001, .001, -height * vToSun.y);
        lit *= 1. - .71 * through * band.a;
        vec3 tint = mix(vec3(.44,.56,.68), band.rgb, .48);
        vIce.rgb = tint * (.06 + lit * 1.32);

        // Expand grains below pixel size and reduce their energy proportionally.
        vec4 center = modelViewMatrix * vec4(p * uRadius, 1.);
        float pixel = max(.000001, -2. * center.z /
          (uHeight * projectionMatrix[1][1] * uRadius * length(basis[0])));
        float size = .00075 + .00335 * seed * seed * seed;
        float expanded = max(size, 1.35 * pixel);
        float coverage = size / expanded;
        float visible = smoothstep(.024, .095, dist) * smoothstep(.035, .57, band.a);
        vIce.a = visible * uClose * coverage * coverage * (1. - .82 * band.a * smoothstep(-.001,.001,-height * vToEye.y));

        vec3 offset = position * vec3(1., .6 + .39 * seed, .71 + .28 * cos(aOrbitSeed.x));
        float spin = 47. * seed + (.04 + .12 * seed) * uTime;
        float s = sin(spin), c = cos(spin);
        offset.xz = mat2(c,s,-s,c) * offset.xz;
        offset.xy = mat2(c,-s,s,c) * offset.xy;
        vOffset = offset;
        vUV = vec2(seed * 7., aOrbitSeed.x) + .19 * (position.xy + position.z * vec2(.39,.62));
        gl_Position = projectionMatrix * (center + modelViewMatrix * vec4(offset * expanded * uRadius, 0.));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uIce;
      varying vec3 vOffset, vToSun, vToEye;
      varying vec4 vIce;
      varying vec2 vUV;
      void main() {
        vec3 n = normalize(cross(dFdx(vOffset), dFdy(vOffset)));
        float frost = texture2D(uIce, vUV).r;
        float diffuse = .46 + .73 * abs(dot(n, vToSun));
        float specular = pow(max(0.,dot(reflect(-vToSun, n), vToEye)), 10.);
        float fresnel = pow(1. - clamp(dot(n, vToEye), 0., 1.), 3.);
        vec3 color = vIce.rgb * ((.78 + .5 * frost) * diffuse + .33 * fresnel + 2.4 * specular);
        gl_FragColor = vec4(color, vIce.a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Saturn orbital ice';
  mesh.visible = false;
  mesh.raycast = () => {};
  const viewport = new THREE.Vector4();
  mesh.onBeforeRender = renderer => {
    material.uniforms.uHeight.value = Math.max(1, renderer.getCurrentViewport(viewport).w);
  };
  return {
    mesh,
    update(timeSeconds: number, close: number, conserve: boolean) {
      const fade = THREE.MathUtils.smoothstep(close, 0, 1);
      material.uniforms.uTime.value = timeSeconds;
      material.uniforms.uClose.value = fade;
      mesh.visible = fade > 0;
      geometry.instanceCount = mesh.visible ? Math.ceil(count * (conserve ? .25 : 1)) : 0;
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}

import * as THREE from 'three';

/**
 * A single opaque cloud deck. Use the existing planet mesh, including its spin
 * and north-to-south UVs. The caller owns the packed linear-data atlas.
 */
export function createVenusMaterial(texture: THREE.Texture): THREE.ShaderMaterial {
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.flipY = false;
  texture.needsUpdate = true;

  return new THREE.ShaderMaterial({
    name: 'Venus golden cloud deck',
    uniforms: { uClouds: { value: texture }, uTime: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vLocal, vSun, vEye;
      void main() {
        vUv = uv;
        vLocal = position;
        // World origin is the Sun. Transform directions back into the body's
        // uniformly scaled frame so the terminator follows the orbit.
        vec3 center = modelMatrix[3].xyz;
        vSun = normalize((-center) * mat3(modelMatrix));
        vEye = (cameraPosition - center) * mat3(modelMatrix)
             - position * dot(modelMatrix[0].xyz, modelMatrix[0].xyz);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uClouds;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vLocal, vSun, vEye;

      void main() {
        vec3 n = normalize(vLocal);
        vec3 eye = normalize(vEye);
        float mu = clamp(dot(n, eye), 0., 1.);
        float light = dot(n, vSun);
        float lat = n.y * n.y;

        // A continuous zonal drift with latitude shear. No time-dependent
        // change in luminance or screen-space turbulence.
        vec2 p = vUv;
        p.x += uTime * .0012 + .019 * lat * sin(.041 * uTime + 4. * lat);
        vec3 a = texture2D(uClouds, p).rgb - .5;

        // Offset the second sample along the projected sunlight for relief
        // within the turbulent layers. Fade longitude detail at the poles.
        vec3 east = vec3(n.z, 0., -n.x) * inversesqrt(max(.001, 1. - lat));
        vec2 slope = vec2(dot(east, vSun), dot(cross(east, n), vSun));
        vec3 b = texture2D(uClouds, p + slope * vec2(.0018, .0036)).rgb - .5;
        float relief = dot(a - b, vec3(.5, .7, .42));
        float cloud = dot(a, vec3(.58, .29, .13)) + .36 * relief;
        // Fine wind shear on the upper cloud deck, with an integer longitude repeat.
        vec2 threads = vec2(p.x * 3. + a.g * .014, .12 + p.y * .76 + a.r * .032);
        vec2 fine = texture2D(uClouds, threads).gb - .5;
        cloud += dot(fine, vec2(.22, .15));
        cloud *= 1. - smoothstep(.982, 1., lat);
        float density = clamp(.5 + 1.45 * cloud, 0., 1.);

        // Light leaking through the upper cloud layers softens the terminator.
        float twilight = smoothstep(-.78, .44, light + .10 * cloud);
        float day = smoothstep(-.24, .98, light);
        float grazing = 1. - mu;
        float limb = grazing * grazing;
        float edge = limb * limb;
        float forward = smoothstep(-.35, .92, -dot(eye, vSun));
        float litRim = smoothstep(-.28, .72, light + .10 * cloud);

        vec3 umber = mix(vec3(.012, .006, .003), vec3(.052, .021, .008), density);
        vec3 copper = mix(vec3(.125, .027, .004), vec3(.55, .161, .026), density);
        vec3 gold = mix(vec3(.45, .082, .006), vec3(1.32, .39, .045), density);
        vec3 color = umber + copper * twilight * .53 + gold * day * .74;
        color *= 1. + cloud * (.25 + .42 * twilight);

        // The broad amber scattering layer and its thin cream crest remain
        // directional. Only a small part of the sunward limb reaches bloom.
        float rim = litRim * (.68 + .69 * forward) * (1. + cloud * .46);
        color += vec3(.73, .122, .009) * limb * rim;
        color += vec3(2.65, 1.19, .125) * edge * edge * rim;
        color += vec3(1.8, 1.35, .66) * edge * edge * edge * rim;
        color += vec3(.094, .035, .006) * edge * (.35 + .65 * forward);

        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

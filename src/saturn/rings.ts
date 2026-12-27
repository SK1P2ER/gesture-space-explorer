import * as THREE from 'three';

/** The radial profile is borrowed from the shared ring/planet shadow system.
 * Inner and outer are absolute scene lengths in the unboosted tilt frame. */
export function createSaturnRings(profile: THREE.Texture, inner: number, outer: number, radius: number) {
  const material = new THREE.ShaderMaterial({
    name: 'Saturn ice and dust',
    uniforms: {
      uProfile: { value: profile },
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

      // Fixed icy facets at two spatial scales. Smooth out unresolved grains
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

      void main() {
        float r = length(vPlane);
        float u = (r - uSpan.x) / (uSpan.y - uSpan.x);
        vec4 profile = texture2D(uProfile, vec2(u, .5));
        vec3 point = vec3(vPlane, 0.);
        vec3 light = normalize(vSun - point);
        vec3 view = normalize(vEye - point);
        // Closest distance of the sunward ray to Saturn. Clamp to the
        // forward half ray so the illuminated near side cannot self-eclipse.
        float t = max(0., -dot(point, light));
        float miss = length(point + t * light);
        float penumbra = .009 + .009 * t + .55 * fwidth(miss);
        float direct = smoothstep(1. - penumbra, 1. + penumbra, miss);
        float incidence = abs(light.z);
        float backlit = max(0., -dot(view, light));
        float glancing = 1. - abs(view.z);
        float forward = backlit * backlit;
        float transmission = smoothstep(-.035, .035, -light.z * view.z);
        float dense = profile.a;
        float scatter = (.91 + .74 * incidence + .30 * glancing)
                      * (1. - .48 * transmission * dense)
                      + forward * forward * (.22 + .9 * (1. - dense));

        // Warm transmitted light, cool reflected light from the sky. The
        // thin bright radial bands carry a little extra highlight energy.
        // Dark ice between narrow reflecting ridges. Suppress subpixel
        // grooves at distance instead of letting them shimmer.
        float resolvable = 1. - smoothstep(.004, .023, fwidth(u));
        float groove = .5 + .5 * sin(224. * u + 2.4 * sin(86. * u));
        float ridge = smoothstep(.68,.96,profile.r);
        float striae = mix(.59, .19 + .81 * groove, resolvable);
        profile.rgb *= mix(.20 * striae + .10 * profile.r, 1.10, ridge);
        float shine = profile.r * profile.r;
        vec3 lit = profile.rgb * scatter * mix(vec3(1.), vec3(1.16, .88, .68), transmission);
        lit += shine * profile.rgb * vec3(1.74, .99, .46);
        float grains = ice(vPlane * 10.) + ice(vPlane * 24.) + .67 * ice(vPlane * 59. + 2.56);
        lit += grains * vec3(4.2, 2.88, 1.42) * (.54 + shine + .38 * forward);
        vec3 ambient = profile.rgb * vec3(.037, .045, .067);
        // Preserve the profile gaps at grazing incidence.
        float opacity = dense + dense * (1. - dense) * glancing * .76;
        gl_FragColor = vec4(ambient + direct * lit, opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 384, 1), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.name = 'Saturn ice rings';
  return mesh;
}

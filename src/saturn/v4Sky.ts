import * as THREE from 'three';
import { patchShader, replaceOnce } from '../planets/shaderPatch';

/** Reuse the camera-centered sky sphere, preserving the NASA map's equatorial
 * projection and its asynchronous tier swaps. The gradient is fixed in world
 * space so panning reveals different regions of haze without screen noise. */
export function createSaturnSky(scene: THREE.Scene, hazeMap: THREE.Texture) {
  hazeMap.wrapS = THREE.RepeatWrapping;
  const strength = { value: 0 };
  const sky = scene.children.find((o): o is THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> =>
    o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial &&
    o.material.customProgramCacheKey() === 'sky-celestial');
  const source = sky?.material;
  const navy = source?.clone();
  if (navy && source) {
    navy.customProgramCacheKey = () => 'sky-celestial|saturn-haze';
    navy.onBeforeCompile = (shader, renderer) => {
      source.onBeforeCompile(shader, renderer);
      shader.uniforms.uSaturnSky = strength;
      shader.uniforms.uCirrus = {value:hazeMap};
      shader.fragmentShader = 'uniform sampler2D uCirrus; uniform float uSaturnSky;\n' + replaceOnce(
        shader.fragmentShader, 'vec4 sampledDiffuseColor = texture2D( map, skyUv );', `
        vec4 sampledDiffuseColor = texture2D( map, skyUv );
        float haze = smoothstep(-.81,.30,dot(normalize(vSkyDir),vec3(.08,.94,.32)));
        vec3 navy = mix(vec3(.001,.002,.006), vec3(.018,.039,.066), haze);
        vec3 dir29 = normalize(vSkyDir);
        float mist = texture2D(uCirrus,skyUv + vec2(.1*dir29.y,.06*dir29.x)).r;
        navy = navy*.44 + smoothstep(.015,.35,mist)*vec3(.022,.032,.043);
        vec3 dust = sampledDiffuseColor.rgb * vec3(.31,.4,.52);
        sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, navy + dust, uSaturnSky);`);
    };
  }
  const stars = scene.children.find((o): o is THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> =>
    o instanceof THREE.Points && o.material instanceof THREE.PointsMaterial &&
    !o.material.sizeAttenuation && !o.material.map && !o.material.transparent);
  const original = stars?.material;
  const glints = original?.clone();
  if (glints) patchShader(glints, 'saturn-v4-stars', shader => {
    shader.uniforms.uSaturnSky = strength;
    shader.vertexShader = 'uniform float uSaturnSky; varying vec3 vIceStar;\n' +
      replaceOnce(shader.vertexShader, 'gl_PointSize = size;', `
        float seed = fract(float(gl_VertexID) * .618034);
        float glint = seed * seed * seed * seed;
        vIceStar = mix(vec3(1.), mix(vec3(.62,.81,1.), vec3(1.,.81,.55), fract(seed * 31.))
                       * (.1 + .72 * glint), uSaturnSky);
        gl_PointSize = size * mix(1., .63 + .81 * glint, uSaturnSky);`);
    shader.fragmentShader = 'varying vec3 vIceStar;\n' + replaceOnce(shader.fragmentShader,
      'outgoingLight = diffuseColor.rgb;', 'outgoingLight = diffuseColor.rgb * vIceStar;');
  });
  const guides: { material: THREE.LineBasicMaterial; opacity: number }[] = [];
  const belts: { material: THREE.MeshStandardMaterial; color: THREE.Color; opacity: number; transparent: boolean; depthWrite: boolean }[] = [];
  for (const obj of scene.children) {
    if (obj instanceof THREE.Line && obj.material instanceof THREE.LineBasicMaterial &&
      obj.material.transparent && [0x334466, 0x4f6a88, 0x445566].includes(obj.material.color.getHex())) {
      guides.push({ material: obj.material, opacity: obj.material.opacity });
    }
    if (obj instanceof THREE.InstancedMesh && obj.material instanceof THREE.MeshStandardMaterial &&
      obj.geometry.hasAttribute('aOrbit') && obj.geometry.hasAttribute('aNode')) {
      belts.push({ material: obj.material, color: obj.material.color.clone(), opacity: obj.material.opacity, transparent: obj.material.transparent, depthWrite: obj.material.depthWrite });
    }
  }
  function apply(value: number) {
    if (strength.value === value) return;
    strength.value = value;
    if (sky && navy && source) sky.material = value > 0 ? navy : source;
    if (stars && original && glints) stars.material = value > 0 ? glints : original;
    for (const {material, opacity} of guides) material.opacity = opacity * (1 - .99 * value);
    for (const {material, color, transparent, opacity, depthWrite} of belts) {
      material.color.copy(color).multiplyScalar(1 - .98 * value);
      material.opacity = opacity * (1 - .96 * value);
      material.depthWrite = value > 0 ? false : depthWrite;
      const blend = value > 0 || transparent;
      if (material.transparent !== blend) {
        material.transparent = blend;
        material.needsUpdate = true;
      }
    }
  }
  return {
    update(dt: number, focused: boolean, reducedMotion: boolean) {
      if (navy && source) navy.map = source.map;
      const target = focused ? 1 : 0;
      const next = target + (strength.value - target) * Math.exp(-6 * dt);
      apply(reducedMotion || Math.abs(target - next) < .001 ? target : next);
    },
    dispose() { apply(0); glints?.dispose(); navy?.dispose(); },
  };
}

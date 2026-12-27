import * as THREE from 'three';
import type { CameraRig } from '../scene/cameraRig';
import { patchShader, replaceOnce } from '../planets/shaderPatch';

// Reuse the far-field star points and NASA sky map. Per-star variation is
// independent of time and screen position, so rotating never causes twinkle.
function stellarDetail(original: THREE.PointsMaterial) {
  const material = original.clone();
  const strength = { value: 0 };
  patchShader(material, 'venus-stellar-detail', shader => {
    shader.uniforms.uFocusStrength = strength;
    shader.vertexShader = 'uniform float uFocusStrength; varying vec3 vStarlight;\n' +
      replaceOnce(shader.vertexShader, 'gl_PointSize = size;', `
        float seed = fract(float(gl_VertexID) * .618034);
        float bright = seed * seed * seed * seed;
        vec3 tint = mix(vec3(.82, .9, 1.), vec3(1., .9, .77), fract(seed * 17.));
        vStarlight = mix(vec3(1.), tint * (.39 + .82 * bright), uFocusStrength);
        gl_PointSize = size * mix(1., .87 + .78 * bright, uFocusStrength);
      `);
    shader.fragmentShader = 'varying vec3 vStarlight;\n' +
      replaceOnce(shader.fragmentShader, 'outgoingLight = diffuseColor.rgb;', 'outgoingLight = diffuseColor.rgb * vStarlight;');
  });
  return { material, strength };
}

/**
 * Venus only. The rig owns the flight, insets, and transitions to other bodies.
 * Changing its framing extent leaves gestures and any manual zoom on top intact.
 * Neither orbital geometry nor the clean-view visibility flags are touched.
 */
export function createVenusV3Focus(rig: CameraRig, scene: THREE.Scene) {
  const stars = scene.children.find((o): o is THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> =>
    o instanceof THREE.Points && o.material instanceof THREE.PointsMaterial &&
    !o.material.sizeAttenuation && !o.material.map && !o.material.transparent);
  const original = stars?.material;
  const detail = original && stellarDetail(original);
  const guides: { material: THREE.LineBasicMaterial; opacity: number }[] = [];
  const belts: { material: THREE.MeshStandardMaterial; color: THREE.Color }[] = [];
  for (const object of scene.children) {
    // SolarSystem's orbit guides are direct children. Moon orbits start at
    // zero and have their own opacity animation in SolarSystem.updateView.
    if (object instanceof THREE.Line && object.material instanceof THREE.LineBasicMaterial &&
        object.material.transparent && [0x334466, 0x4f6a88, 0x445566].includes(object.material.color.getHex())) {
      guides.push({ material: object.material, opacity: object.material.opacity });
    }
    if (object instanceof THREE.InstancedMesh && object.material instanceof THREE.MeshStandardMaterial &&
        object.geometry.hasAttribute('aOrbit') && object.geometry.hasAttribute('aNode')) {
      belts.push({ material: object.material, color: object.material.color.clone() });
    }
  }

  let dim = 0;
  let active = false;
  function setDim(value: number) {
    if (value === dim) return;
    dim = value;
    if (stars && original && detail) {
      detail.strength.value = dim;
      stars.material = dim > 0 ? detail.material : original;
    }
    for (const { material, opacity } of guides) material.opacity = opacity * (1 - .995 * dim);
    // Keep the belt opaque and depth-tested. Changing transparency here would
    // change render ordering and potentially recompile its instancing shader.
    for (const { material, color } of belts) material.color.copy(color).multiplyScalar(1 - .985 * dim);
  }
  return {
    update(dt: number, focused: boolean, radius: number) {
      if (focused) {
        // The rig normally fills half of the unobstructed limiting dimension
        // with the bounding extent. A smaller framing proxy gives ~60% of
        // desktop height or ~75% of phone width at the usual HUD insets.
        // reframe is a no-op while the extent is unchanged.
        rig.reframe(radius, radius * (rig.camera.aspect < 1 ? .68 : .74));
        if (rig.reducedMotion && !active) rig.settleFraming();
      }
      active = focused;
      const target = focused ? 1 : 0;
      if (dim === target) return;
      const next = target + (dim - target) * Math.exp(-6 * dt);
      setDim(rig.reducedMotion || Math.abs(target - next) < .001 ? target : next);
    },
    dispose() { setDim(0); detail?.material.dispose(); },
  };
}

import * as THREE from 'three';
import type { CameraRig } from '../scene/cameraRig';

/**
 * Venus only. The rig owns the flight, insets, and transitions to other bodies.
 * Changing its framing extent leaves gestures and any manual zoom on top intact.
 * Neither orbital geometry nor the clean-view visibility flags are touched.
 */
export function createVenusFocus(rig: CameraRig, scene: THREE.Scene) {
  const guides: { material: THREE.LineBasicMaterial; opacity: number }[] = [];
  const belts: { material: THREE.MeshStandardMaterial; color: THREE.Color }[] = [];
  for (const object of scene.children) {
    // SolarSystem's orbit guides are direct children. Moon orbits start at
    // zero and have their own opacity animation in SolarSystem.updateView.
    if (object instanceof THREE.Line && object.material instanceof THREE.LineBasicMaterial &&
        object.material.transparent && object.material.opacity > 0 && object.material.opacity < 1) {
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
    for (const { material, opacity } of guides) material.opacity = opacity * (1 - .94 * dim);
    // Keep the belt opaque and depth-tested. Changing transparency here would
    // change render ordering and potentially recompile its instancing shader.
    for (const { material, color } of belts) material.color.copy(color).multiplyScalar(1 - .91 * dim);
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
    dispose() { setDim(0); },
  };
}

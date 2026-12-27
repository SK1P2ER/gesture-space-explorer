import * as THREE from 'three';
import type { BodyNode } from '../planets/planet';
import type { SolarEngine } from './v6/engine.js';
import { SolarCadence, SolarLod } from './lod';

export function attachSun(renderer: THREE.WebGLRenderer, node: BodyNode, mobile: boolean) {
  const lod = new SolarLod();
  const cadence = new SolarCadence();
  function suspend() {
    cadence.suspend();
    lod.suspend();
  }
  const center = new THREE.Vector3(), radius = new THREE.Vector3(), limb = new THREE.Vector3();
  const target = new THREE.Quaternion(), parent = new THREE.Quaternion();
  const bounds = new THREE.Sphere(center), frustum = new THREE.Frustum(), matrix = new THREE.Matrix4();
  let engine: SolarEngine | undefined, time = 0, generation = 0, track = false;
  const original = node.mesh.visible;
  function reset() {
    generation++;
    suspend();
    time = 0;
    node.mesh.visible = original;
    engine?.dispose();
    engine = undefined;
  }
  function fail(error: unknown) {
    reset();
    console.warn('Living Sun unavailable, restoring original Sun', error);
  }
  async function load() {
    const token = ++generation;
    try {
      const { createEngine } = await import('./v6/engine.js');
      if (generation !== token) return;
      const next = await createEngine(renderer, mobile);
      if (generation !== token) return next.dispose();
      next.group.visible = false;
      node.tilt.add(next.group);
      engine = next;
    } catch (error) { if (generation === token) fail(error); }
  }
  void load();
  const canvas = renderer.domElement;
  canvas.addEventListener('webglcontextlost', reset);
  canvas.addEventListener('webglcontextrestored', load);
  return {
    get energy() { return engine?.energy; },
    track(active: boolean) { track = active; },
    update(camera: THREE.PerspectiveCamera, dt: number, enabled: boolean, tracking: boolean, reduced: boolean) {
      if (!engine) return;
      const { group } = engine;
      group.visible = false;
      node.mesh.visible = original;
      if (!enabled || !original || !node.anchor.visible || !node.pivot.visible) return suspend();
      node.mesh.getWorldPosition(center);
      const r = node.mesh.getWorldScale(radius).x;
      bounds.radius = r * 2.5;
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      if (!frustum.intersectsSphere(bounds)) return suspend();
      const size = r / (camera.position.distanceTo(center) * Math.tan(camera.fov * Math.PI / 360));
      const elapsed = mobile ? cadence.elapsed(performance.now()) : dt;
      const level = lod.update(size, elapsed, mobile, tracking);
      if (!reduced) time += mobile ? elapsed : Math.min(dt, .08);
      group.scale.copy(node.mesh.scale);
      group.position.copy(node.mesh.position);
      if (track) {
        node.tilt.getWorldQuaternion(parent).invert();
        limb.set(.76, .25, .6).normalize().applyQuaternion(camera.quaternion).applyQuaternion(parent);
        target.setFromUnitVectors(engine.root, limb);
      } else target.copy(node.mesh.quaternion);
      group.quaternion.slerp(target, reduced ? 1 : 1 - Math.exp(-elapsed * 5));
      try {
        if (!mobile || cadence.due(time, level, tracking, reduced)) engine.update(time, level);
        group.userData.lod = level;
        group.visible = true;
        node.mesh.visible = false;
      } catch (error) { fail(error); }
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', reset);
      canvas.removeEventListener('webglcontextrestored', load);
      reset();
    },
  };
}

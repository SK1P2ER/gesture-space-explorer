import * as THREE from 'three';

/**
 * A screen point (0–1) → a base's ground there, in base units: the curved ground, to within a hair.
 *
 * The base's group sits on the surface with y as the local up and a scale of 1 / the body's radius, so the ground
 * curves away from the base's origin as a sphere of that radius. Three steps refine the hit: the flat plane first,
 * then the sphere's height under each guess. One Raycaster is kept and reused for every pick.
 */
export class GroundPick {
  private readonly ray = new THREE.Raycaster();

  /** Null when the ray runs parallel to the ground or the ground is behind the camera. */
  at(group: THREE.Object3D, camera: THREE.Camera, x: number, y: number): [number, number] | null {
    const g = group;
    g.updateWorldMatrix(true, false);
    this.ray.setFromCamera(new THREE.Vector2(x * 2 - 1, -(y * 2 - 1)), camera);
    const inv = g.matrixWorld.clone().invert();
    const o = this.ray.ray.origin.clone().applyMatrix4(inv);
    const d = this.ray.ray.direction.clone().transformDirection(inv);
    const R = 1 / g.scale.x;
    let h = 0;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d.y) < 1e-6) return null;
      const s = (h - o.y) / d.y;
      if (s <= 0) return null;
      const [px, pz] = [o.x + d.x * s, o.z + d.z * s];
      h = Math.sqrt(Math.max(0, R * R - px * px - pz * pz)) - R; // the ground curves away
      if (k === 2) return [px, pz];
    }
    return null;
  }
}

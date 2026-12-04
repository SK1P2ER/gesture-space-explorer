import * as THREE from 'three';
import type { StationWorld } from './showcase';

/** Distant scene dressing, beyond the stations' routes and landing envelope. */
export function outpostTerrain(world: StationWorld) {
  if (world === 'europa') {
    const ridge = [[-3.8, -1.8, .14], [-3.3, -2.2, .18], [-2.7, -2.1, .26], [-2.1, -2.5, .2],
      [-1.55, -2.23, .16], [-1.03, -2.62, .22], [-.49, -2.60, .12], [.02, -2.86, .07]];
    const position: number[] = [];
    for (let i = 1; i < ridge.length; i++) {
      const [x, z, height] = ridge[i - 1];
      const [nextX, nextZ, nextHeight] = ridge[i];
      position.push(x, .006, z + .23, x, height, z, nextX, nextHeight, nextZ,
        x, .006, z + .23, nextX, nextHeight, nextZ, nextX, .006, nextZ + .23,
        x, height, z, x, .006, z - .19, nextX, .006, nextZ - .19,
        x, height, z, nextX, .006, nextZ - .19, nextX, nextHeight, nextZ);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.computeVertexNormals();
    return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xaec2ca, roughness: 0.92, side: THREE.DoubleSide }));
  }
  if (world === 'titan') {
    // The local inlet is a scenic approximation, outside the foreground work yard.
    const shore = new THREE.Shape();
    shore.moveTo(-6.1, 2.8);
    shore.bezierCurveTo(-4.8, 2.2, -2.6, 1.62, -1.75, 1.95);
    shore.bezierCurveTo(-.72, 2.36, .10, 2.02, .88, 2.65);
    shore.bezierCurveTo(1.6, 3.2, 1.0, 4.9, -1.2, 5.8);
    shore.bezierCurveTo(-3.4, 6.65, -5.6, 4.9, -6.1, 2.8);
    const surface = new THREE.ShapeGeometry(shore, 14).rotateX(-Math.PI / 2).translate(0, .014, 0);
    return new THREE.Mesh(surface, new THREE.MeshStandardMaterial({
      color: 0x424550, roughness: 0.48, metalness: 0.13, emissive: 0x100e0c,
    }));
  }
  return null;
}

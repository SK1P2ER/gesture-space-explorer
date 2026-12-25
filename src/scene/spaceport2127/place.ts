import * as THREE from 'three';

/**
 * Where the city of Tanegashima 2127 stands in the application's port. Both are in metres and hold the same 56 m
 * Shuttle, so the city is turned and raised until its launch pad fits the application's rocket. The rocket, its
 * heading, its scale and its flight are never changed.
 *
 * City file: the Shuttle is turned by -50 deg and stands at 12.6 m. Application: turned by 180 deg, at 13 m.
 */
export const CITY_TURN = THREE.MathUtils.degToRad(230);
export const CITY_LIFT = 13 - 12.600000381;

export const CITY_MATRIX = new THREE.Matrix4().makeRotationY(CITY_TURN).setPosition(0, CITY_LIFT, 0);

/** A point written in the city file's own axes (x, y on the ground, z up) in the application's port. */
export function inPort(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(x, z, -y).applyMatrix4(CITY_MATRIX);
}

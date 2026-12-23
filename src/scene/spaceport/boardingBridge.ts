import * as THREE from 'three';
import type { DesignContext, DesignPart } from './types';

export function createBoardingBridge(_context: DesignContext): DesignPart {
  const root = new THREE.Group();
  root.name = 'T26 | boardingBridge';
  return { root, dispose() { root.removeFromParent(); } };
}

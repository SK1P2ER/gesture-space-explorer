import * as THREE from 'three';
import type { DesignContext, DesignPart } from './types';

export function createLaunchComplex(_context: DesignContext): DesignPart {
  const root = new THREE.Group();
  root.name = 'T26 | launchComplex';
  return { root, dispose() { root.removeFromParent(); } };
}

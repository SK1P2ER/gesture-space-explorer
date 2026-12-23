import * as THREE from 'three';
import type { DesignContext, DesignPart } from './types';

export function createEnvironment(_context: DesignContext): DesignPart {
  const root = new THREE.Group();
  root.name = 'T26 | environment';
  return { root, dispose() { root.removeFromParent(); } };
}

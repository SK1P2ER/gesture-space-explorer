import * as THREE from 'three';
import type { DesignContext, DesignPart } from './types';

export function createLighting(_context: DesignContext): DesignPart {
  const root = new THREE.Group();
  root.name = 'T26 | lighting';
  return { root, dispose() { root.removeFromParent(); } };
}

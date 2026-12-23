import * as THREE from 'three';
import type { DesignContext, DesignPart } from './types';

export function createTransport(_context: DesignContext): DesignPart {
  const root = new THREE.Group();
  root.name = 'T26 | transport';
  return { root, dispose() { root.removeFromParent(); } };
}

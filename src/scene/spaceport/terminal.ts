import * as THREE from 'three';
import type { DesignContext, DesignPart } from './types';

export function createTerminal(_context: DesignContext): DesignPart {
  const root = new THREE.Group();
  root.name = 'T26 | terminal';
  return { root, dispose() { root.removeFromParent(); } };
}

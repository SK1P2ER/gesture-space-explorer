import * as THREE from 'three';
import type { DesignContext, DesignPart } from './types';

export function createMissionControl(_context: DesignContext): DesignPart {
  const root = new THREE.Group();
  root.name = 'T26 | missionControl';
  return { root, dispose() { root.removeFromParent(); } };
}

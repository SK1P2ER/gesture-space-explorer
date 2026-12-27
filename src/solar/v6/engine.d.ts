import type { Group, Vector3, WebGLRenderer } from 'three';
export interface SolarEngine {
  group: Group;
  readonly root: Vector3;
  readonly energy: number;
  update(t: number, lod: number): void;
  dispose(): void;
}
export function createEngine(renderer: WebGLRenderer, mobile: boolean): Promise<SolarEngine>;

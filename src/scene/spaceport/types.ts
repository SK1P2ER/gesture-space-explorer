import type * as THREE from 'three';
import type { SiteBox, SpaceportSite } from '../spaceportCollision';
import type { Kit } from './kit';

/** Camera viewpoints of the Tanegashima 2126 ground view, in tour order. */
export type ViewpointId = 'coast' | 'terminal' | 'deck' | 'vehicle' | 'bridge';
export const VIEWPOINTS: readonly ViewpointId[] = ['coast', 'terminal', 'deck', 'vehicle', 'bridge'];

/** What a part may use while it is built. Metres; y up; the pad is the origin; the sea lies toward +z. */
export interface DesignContext {
  scene: THREE.Scene;
  /** The authored campus (tanegashima-m03.glb). Parts may hide or trim its meshes, never the rocket. */
  model: THREE.Group;
  site: SpaceportSite;
  kit: Kit;
  low: boolean;
  /** 'ground': the interactive Ground View. 'preview': the Launch Preview and the mission's cinematic launch. */
  host: 'ground' | 'preview';
}

/** One frame, read-only. A part never owns a clock, a trip or a render loop. */
export interface DesignFrame {
  dt: number;
  /** Seconds of scene time (stands still with reduced motion). */
  time: number;
  low: boolean;
  reduced: boolean;
  /** 0 by day … 1 at night. */
  night: number;
  /** Elevation of the Sun, degrees. */
  sunElevation: number;
  /** Launch preparation, 0 (boarding) … 1 (bridge clear, pad ready), read from the mission or the launch timeline. */
  prep: number;
  camera: THREE.PerspectiveCamera;
}

export interface DesignPart {
  readonly root: THREE.Object3D;
  /** Boxes the camera must not enter (merged with the site's own). */
  readonly colliders?: readonly SiteBox[];
  update?(frame: DesignFrame): void;
  /** Free what the part itself created. Kit materials belong to the kit. */
  dispose(): void;
}

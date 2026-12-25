import type * as THREE from 'three';
import type { FollowStop } from './followPath';
import type { LightingPreset } from './previewDaylight';
import type { PAD_SHOT } from './spaceport/cameraDirector';
import type { Shot } from './spaceport/cameraDirector';
import type { CameraDirector } from './spaceport/cameraDirector';
import type { DesignContext, DesignFrame } from './spaceport/types';
import type { SpaceportSite } from './spaceportCollision';

export type { DesignFrame } from './spaceport/types';

/** What a view hands a redesign of the port when it installs it. */
export type DesignInput = Omit<DesignContext, 'kit'> & { renderer: THREE.WebGLRenderer };
export interface PortDesign {
  /** The site the camera, the landing and the place buttons use from now on. */
  readonly site: SpaceportSite;
  update(frame: DesignFrame): void;
  dispose(): void;
}

/** An optional redesign of the port (?flags=spaceport2126 or spaceport2127). Absent: exactly the authored port. */
export interface DesignModule {
  SpaceportDesign: new (input: DesignInput) => PortDesign;
  CameraDirector: new () => CameraDirector;
  PAD_SHOT: typeof PAD_SHOT;
  previewDay(): LightingPreset;
  /** Its own path of the camera that follows the rising rocket. */
  FOLLOW?: readonly FollowStop[];
  /** Its own shots for the Launch Preview's views. */
  viewShots?: Partial<Record<string, { wide: Shot; tall: Shot }>>;
  /** Where the camera stands during a landing, seen from the pad: x and z, together 1 long. */
  landingSide?: readonly [number, number];
  /** It replaces the whole campus: the authored kerbside arrival has no place in it. */
  wholePort?: boolean;
}

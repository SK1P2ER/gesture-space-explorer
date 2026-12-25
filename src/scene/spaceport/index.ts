import * as THREE from 'three';
import type { SpaceportSite } from '../spaceportCollision';
import { createBoardingBridge } from './boardingBridge';
import { createEnvironment } from './environment';
import { createKit } from './kit';
import { createLaunchComplex } from './launchComplex';
import { createLighting } from './lighting';
import { createMissionControl } from './missionControl';
import { createTerminal } from './terminal';
import { createTransport } from './transport';
import type { DesignContext, DesignFrame, DesignPart } from './types';

export { CameraDirector, PAD_SHOT } from './cameraDirector';
export { previewDay } from './skyModel';
export { VIEWPOINTS, type ViewpointId } from './types';

/**
 * Tanegashima 2126 (?flags=spaceport2126): the redesigned port, installed into the authored site. Ground View and the
 * launch presentation both install it, so the port a visitor explores is the one the rocket leaves.
 *
 * It only draws. The rocket, the site's terrain, the mission and its physics are read, never changed.
 */
export class SpaceportDesign {
  readonly root = new THREE.Group();
  /** The site with the new buildings' boxes added: what the camera must stay out of. */
  readonly site: SpaceportSite;
  private readonly kit = createKit();
  private readonly parts: DesignPart[] = [];
  private night = -1;
  private disposed = false;

  constructor(input: Omit<DesignContext, 'kit'>) {
    const context: DesignContext = { ...input, kit: this.kit };
    this.root.name = 'Tanegashima 2126';
    try {
      // Lighting first: it replaces the sky's reflection, and a part still holding the old one would upload it again.
      for (const create of [createLighting, createEnvironment, createTerminal, createLaunchComplex, createBoardingBridge, createMissionControl, createTransport]) {
        const part = create(context);
        this.parts.push(part);
        this.root.add(part.root);
      }
    } catch (error) {
      this.dispose();
      throw error;
    }
    this.site = { ...input.site, colliders: [...input.site.colliders, ...this.parts.flatMap((part) => part.colliders ?? [])] };
    input.scene.add(this.root);
  }

  update(frame: DesignFrame) {
    if (this.night !== frame.night) this.kit.setNight(this.night = frame.night);
    for (const part of this.parts) part.update?.(frame);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const part of this.parts) part.dispose();
    this.kit.dispose();
    this.root.removeFromParent();
  }
}

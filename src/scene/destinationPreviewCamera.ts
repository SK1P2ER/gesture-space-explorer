import * as THREE from 'three';
import { dockNarrow } from '../app/destinationPicker';
import { reachFactor } from '../data/bodies';
import { type BaseNode, padFrame } from './bases';
import type { CameraRig } from './cameraRig';

/** What one frame of the destination preview needs from the host (main.ts). */
export interface PreviewFrame {
  /** The selected destination's base, when the picker owns the screen in the planetarium (not Guided). */
  site: BaseNode | null | undefined;
  /** Framing the pad up close instead of the whole world. Kept by the host. */
  inspecting: boolean;
  /** The app's camera: it takes the preview's view each frame. */
  camera: THREE.PerspectiveCamera;
  reducedMotion: boolean;
  /** The viewport, CSS px: the dock covers the right side on desktop and the lower half on narrow screens. */
  width: number;
  height: number;
  /** Where the camera looks from when a preview starts: the current base. Read only then. */
  origin: () => THREE.Vector3;
}

/**
 * The planetarium's destination preview camera: its own CameraRig, framing the selected destination's world (or its
 * pad while inspecting) and copied into the app's camera while the picker owns the screen. The preview is active
 * from the first frame it frames a destination until reset() or a frame without one.
 */
export class DestinationPreviewCamera {
  /** `${id}|${inspecting}` of the framed preview; empty when none is. */
  private key = '';
  private readonly point = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly center = new THREE.Vector3();
  private readonly markerPoint = new THREE.Vector3();

  constructor(readonly rig: CameraRig) {}

  get active() {
    return this.key !== '';
  }

  get zoomDistance() {
    return this.rig.zoomDistance;
  }

  get flying() {
    return this.rig.flying;
  }

  /** Ends the preview: the next frame that frames a destination starts again from the app's camera. */
  reset() {
    this.key = '';
  }

  /** Turns the preview while it is active; false (nothing done) otherwise. */
  rotate(dx: number, dy: number) {
    if (!this.active) return false;
    this.rig.rotate(dx, dy);
    return true;
  }

  /** Zooms the preview while it is active; false (nothing done) otherwise. */
  zoom(factor: number) {
    if (!this.active) return false;
    this.rig.zoom(factor);
    return true;
  }

  /**
   * Frames the destination and puts the preview's view in `frame.camera`. False, with the preview reset, when there is
   * no destination: the host then ends inspecting too.
   */
  update(dt: number, frame: PreviewFrame): boolean {
    const site = frame.site;
    if (!site) {
      this.key = '';
      return false;
    }
    const { inspecting, camera } = frame;
    const rig = this.rig;
    const body = site.body.body;
    const pad = padFrame(site, this.point, this.normal);
    site.body.anchor.getWorldPosition(this.center);
    const key = `${site.base.id}|${inspecting}`;
    const first = !this.key;
    rig.reducedMotion = frame.reducedMotion;
    if (rig.camera.aspect !== camera.aspect) rig.resize(camera.aspect);
    const narrow = dockNarrow(frame.width, frame.height);
    rig.setInsets({
      top: 0,
      left: 0,
      right: narrow ? 0 : Math.min(0.36, 360 / frame.width),
      bottom: narrow ? 0.48 : 0.15,
    });
    if (this.key !== key) {
      this.key = key;
      if (first) rig.adopt(camera.position, frame.origin());
      rig.setViewDirection(pad.normal);
      const extent = inspecting ? pad.size * 0.9 : body.radius * reachFactor(body);
      rig.focus(inspecting ? pad.size * 0.25 : body.radius, extent, false);
    }
    rig.setTarget(inspecting ? pad.center : this.center);
    rig.update(dt);
    camera.copy(rig.camera, false);
    camera.updateMatrixWorld();
    return true;
  }

  /**
   * The destination's pad on screen (NDC, from `camera`) for the dock's marker: only while the dock shows a framed
   * preview that is not inspecting or flying, and the pad faces the camera. The same vector is reused every call.
   */
  marker(camera: THREE.Camera, dock: boolean, inspecting: boolean): THREE.Vector3 | null {
    return dock &&
      this.active &&
      !inspecting &&
      !this.rig.flying &&
      this.normal.dot(this.markerPoint.copy(camera.position).sub(this.point)) > 0
      ? this.markerPoint.copy(this.point).project(camera)
      : null;
  }
}

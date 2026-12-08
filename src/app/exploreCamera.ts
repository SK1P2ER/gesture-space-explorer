import * as THREE from 'three';
import { isOuterStation, OUTER_STATION_POSES } from '../data/baseLayouts/outerStations';
import { TRANQUILITY_OBSERVATION_POSE, TRANQUILITY_PAD_POSE } from '../data/baseLayouts/tranquility';
import { LAYOUTS } from '../scene/baseKit/showcases';
import type { BaseNode } from '../scene/bases';
import {
  type ClearView,
  clearDistance,
  distanceRange,
  FULL_VIEW,
  isLandmarkId,
  type LandmarkId,
  landmarkPose,
  lookTurn,
} from './jezeroLandmarks';
import type { MoonObservationId } from './moonObservations';

const UP = new THREE.Vector3(0, 1, 0);

/** An Explore (horizon view) pose: the eye orbits `centre` (base frame; the base origin unless a landmark is framed). */
export interface HorizonState {
  yaw: number;
  pitch: number;
  distance: number;
  centre: THREE.Vector3;
  /** The eye above the ground (standing: 0.055). */
  height: number;
}

export interface ExploreCameraDeps {
  camera: THREE.PerspectiveCamera;
  reducedMotion: () => boolean;
  exploreClear?: () => ClearView;
  /** Earth's base node, read only while framing Tranquility's Earth observation. */
  earthNode: () => BaseNode;
  /** Called after leaving Explore (once clip planes & camera up are restored) when a base is active. */
  onExit: (base: BaseNode) => void;
  /** Called when Explore opens on a base (e.g. Mission marks a lunar trip observed). */
  onEnter?: (baseId: string) => void;
  /** Called when a Jezero landmark is framed (Mission updates trip records & persisted visits). */
  onLandmark?: (id: LandmarkId) => void;
  /** Called when a Tranquility moon observation is framed (Mission updates lunar trip observations). */
  onMoonObservation?: (id: MoonObservationId) => void;
}

/**
 * Explore (horizon) camera controller for showcase bases: standing/orbiting poses, Jezero landmark framing &
 * overview return, Tranquility moon observations, near/far clip plane switching, and eased base-frame camera motion.
 */
export class ExploreCamera {
  /** The active horizon pose (identity preserved across in-place pose updates), or null outside Explore. */
  horizon: HorizonState | null = null;
  /** Looks taken in the horizon view (drag, wheel, keys, open hand): the explore hint hides after the first. */
  looks = 0;
  /** Where the horizon view's eye stands, in the base's frame (for the sky dome and cinematics). */
  readonly eye = new THREE.Vector3();
  /** Where Explore's look point is heading this frame (base frame), as `eye` is for the eye. */
  private readonly look = new THREE.Vector3();
  private savedClip: { near: number; far: number } | null = null;
  /** The horizon camera's eye and look point, in the base's frame (eased there, so it rides along with the ground). */
  private cam: { eye: THREE.Vector3; look: THREE.Vector3 } | null = null;
  /** Explore's framed Jezero landmark (null: none), and the Explore pose saved at the first one of the session. */
  private landmarkId: LandmarkId | null = null;
  private landmarkReturn: HorizonState | null = null;
  private pendingLandmark: LandmarkId | null = null;
  /**
   * The framed landmark's clear band, measured once when it was framed and again only when the viewport changes shape
   * (aspect): the card's own changes (a preset's Restore, the hint going, the list folding) never swing the view.
   * `fit` is the distance that framed it for this band (a resize scales the user's distance by the new fit).
   */
  private landmarkFrame: { view: ClearView; aspect: number; fit: number } | null = null;
  private moonObservationId: MoonObservationId | null = null;
  private moonObservationFrame: { width: number; height: number; view: ClearView } | null = null;
  private readonly moonEarth = new THREE.Vector3();
  private readonly moonCentre = new THREE.Vector3();
  private readonly moonOrientation = new THREE.Quaternion();

  constructor(private readonly d: ExploreCameraDeps) {}

  get moonObservation(): MoonObservationId | null {
    return this.moonObservationId;
  }

  /** The stored clear band a framed landmark is centred in (for tests), or null. */
  get landmarkBand(): ClearView | null {
    return this.landmarkFrame ? { ...this.landmarkFrame.view } : null;
  }

  /** The landmark framed in Explore, if any (camera only: the clock is never touched). */
  get landmark(): LandmarkId | null {
    return this.landmarkId;
  }

  /** Landmark to persist in a checkpoint: a pending deferred landmark takes precedence over the active one. */
  get checkpointLandmark(): LandmarkId | null {
    return this.pendingLandmark ?? this.landmarkId;
  }

  /** Back to overview has a pose to return to (saved at the session's first landmark). */
  get landmarkCanReturn(): boolean {
    return this.landmarkReturn !== null;
  }

  /** The pose Back to overview returns to (a copy), or null. */
  get landmarkReturnPose(): {
    yaw: number;
    pitch: number;
    distance: number;
    centre: [number, number, number];
    height: number;
  } | null {
    const r = this.landmarkReturn;
    return r
      ? {
          yaw: r.yaw,
          pitch: r.pitch,
          distance: r.distance,
          centre: [r.centre.x, r.centre.y, r.centre.z],
          height: r.height,
        }
      : null;
  }

  /** O or the 🌄 button at a showcase base: down to the ground and back. */
  toggle(base: BaseNode | null, baseView: boolean) {
    if (this.horizon) return this.exit(base);
    if (!base || !LAYOUTS[base.base.id] || !baseView) return;
    const id = base.base.id;
    const pose =
      id === 'tranquility'
        ? TRANQUILITY_OBSERVATION_POSE
        : isOuterStation(id)
          ? OUTER_STATION_POSES[id]
          : { yaw: Math.PI / 2 - 0.25, pitch: 0.04, distance: 2.1, centre: [0, 0, 0] as const, height: 0.055 };
    this.horizon = { ...pose, centre: new THREE.Vector3(...pose.centre) };
    this.d.onEnter?.(id);
    this.landmarkId = this.landmarkReturn = this.landmarkFrame = null; // every Explore session starts without a landmark
    // Start from where the camera is now, in the base's frame, and glide down from there.
    const g = base.group;
    g.updateWorldMatrix(true, false);
    const cam = this.d.camera;
    const eye = g.worldToLocal(cam.position.clone());
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).add(cam.position);
    this.cam = { eye, look: g.worldToLocal(ahead) };
    // The eye is a few cm (scene units) off the ground: clip much nearer than the orbit views need.
    this.savedClip = { near: cam.near, far: cam.far };
    cam.near = 0.002;
    cam.far = 1200; // the starfield is 600–1000 out
    cam.updateProjectionMatrix();
  }

  /** Back up to the usual view over the base (idempotent and lightweight when already exited). */
  exit(base: BaseNode | null) {
    this.pendingLandmark = null;
    this.moonObservationId = this.moonObservationFrame = null;
    this.landmarkId = this.landmarkReturn = this.landmarkFrame = null; // leaving Explore by any path: no landmark, no saved pose
    if (!this.horizon) return;
    this.horizon = null;
    this.cam = null;
    const cam = this.d.camera;
    if (this.savedClip) [cam.near, cam.far] = [this.savedClip.near, this.savedClip.far];
    this.savedClip = null;
    cam.updateProjectionMatrix();
    cam.up.set(0, 1, 0);
    if (base) this.d.onExit(base);
  }

  openMoon(base: BaseNode | null, baseView: boolean, id: MoonObservationId | null = null) {
    if (base?.base.id !== 'tranquility' || !baseView) return false;
    if (!this.horizon) this.toggle(base, true);
    if (id) this.frameMoonObservation(base, id);
    return !!this.horizon;
  }

  frameMoonObservation(base: BaseNode | null, id: MoonObservationId) {
    const h = this.horizon;
    if (!h || base?.base.id !== 'tranquility') return;
    const { centre, ...pose } = id === 'pad' ? TRANQUILITY_PAD_POSE : TRANQUILITY_OBSERVATION_POSE;
    Object.assign(h, pose);
    h.centre.set(centre[0], centre[1], centre[2]);
    this.moonObservationId = id;
    this.moonObservationFrame = null;
    this.d.onMoonObservation?.(id);
  }

  fitMoonObservation(width: number, height: number) {
    const frame = this.moonObservationFrame;
    if (!this.moonObservationId || (frame?.width === width && frame.height === height)) return;
    this.moonObservationFrame = { width, height, view: this.d.exploreClear?.() ?? FULL_VIEW };
  }

  /** Resume Explore or open it from Passport, then frame the landmark after the controls are laid out. */
  openJezero(base: BaseNode | null, baseView: boolean, id: LandmarkId | null) {
    if (base?.base.id !== 'jezero' || !baseView) return false;
    if (!this.horizon) this.toggle(base, true);
    this.pendingLandmark = id;
    return !!this.horizon;
  }

  finishJezeroEntry(base: BaseNode | null, baseView: boolean) {
    if (this.pendingLandmark) this.frameLandmark(base, baseView, this.pendingLandmark);
  }

  /**
   * Explore's Landmarks (Jezero): frame one. The first of a session saves the Explore pose for Back to overview;
   * switching landmarks keeps it. The camera eases there (a cut with reduced motion); the look controls keep working,
   * orbiting the landmark. Camera only: the clock, presets and Restore are untouched.
   */
  frameLandmark(base: BaseNode | null, baseView: boolean, id: LandmarkId) {
    const h = this.horizon;
    if (!h || !isLandmarkId(id) || base?.base.id !== 'jezero' || !baseView) return;
    this.pendingLandmark = null;
    this.landmarkReturn ??= {
      yaw: h.yaw,
      pitch: h.pitch,
      distance: h.distance,
      centre: h.centre.clone(),
      height: h.height,
    };
    const cam = this.d.camera;
    // The band is measured at the session's first landmark (or after a viewport change), then kept: switching or
    // re-selecting frames the same way whatever the card shows now (Back to overview, Restore, the hint).
    const kept =
      this.landmarkFrame && Math.abs(this.landmarkFrame.aspect - cam.aspect) < 1e-3 ? this.landmarkFrame.view : null;
    const view = kept ?? this.d.exploreClear?.() ?? FULL_VIEW;
    const pose = landmarkPose(id, THREE.MathUtils.degToRad(cam.fov), cam.aspect, view);
    this.landmarkFrame = { view, aspect: cam.aspect, fit: pose.distance };
    this.landmarkId = id;
    this.d.onLandmark?.(id);
    h.yaw = pose.yaw;
    h.pitch = pose.pitch;
    h.distance = pose.distance;
    h.centre.set(...pose.centre);
    h.height = pose.height;
  }

  /** Back to overview: exactly the Explore pose saved before the first landmark; the selection and the saved pose go. */
  landmarkOverview() {
    const h = this.horizon;
    const back = this.landmarkReturn;
    this.pendingLandmark = null;
    this.landmarkId = this.landmarkReturn = this.landmarkFrame = null;
    if (!h || !back) return;
    h.yaw = back.yaw;
    h.pitch = back.pitch;
    h.distance = back.distance;
    h.centre.copy(back.centre);
    h.height = back.height;
  }

  /** Look around while on the ground (Moon `pad` permits looking further down than normal Explore). */
  rotate(dx: number, dy: number) {
    const h = this.horizon;
    if (!h) return;
    this.looks++;
    h.yaw += dx;
    h.pitch = THREE.MathUtils.clamp(h.pitch - dy * 0.5, this.moonObservationId === 'pad' ? -0.7 : -0.15, 0.6);
    if (this.landmarkId) {
      const r = distanceRange(this.landmarkId, h.yaw);
      h.distance = THREE.MathUtils.clamp(h.distance, r.min, r.max);
    }
  }

  /** Step closer or back while on the ground (within the framed landmark's range or the base default). */
  zoom(factor: number) {
    const h = this.horizon;
    if (!h) return;
    this.looks++;
    const r = this.landmarkId ? distanceRange(this.landmarkId, h.yaw) : { min: 0.7, max: 2.3 };
    h.distance = THREE.MathUtils.clamp(h.distance * factor, r.min, r.max);
  }

  /**
   * Explore's camera in the base's frame (for tests and ?debug): the eye and look point now (eased) and where they are
   * heading, the orbit centre, and the camera's world position and look point. Null outside Explore.
   */
  view(base: BaseNode | null): {
    eye: THREE.Vector3;
    look: THREE.Vector3;
    goalEye: THREE.Vector3;
    goalLook: THREE.Vector3;
    centre: THREE.Vector3;
    world: { eye: THREE.Vector3; look: THREE.Vector3 };
  } | null {
    const h = this.horizon;
    const cam = this.cam;
    if (!h || !cam || !base) return null;
    const g = base.group;
    g.updateWorldMatrix(true, false);
    return {
      eye: cam.eye.clone(),
      look: cam.look.clone(),
      goalEye: this.eye.clone(),
      goalLook: this.look.clone(),
      centre: h.centre.clone(),
      world: { eye: g.localToWorld(cam.eye.clone()), look: g.localToWorld(cam.look.clone()) },
    };
  }

  /** Standing on the plain outside the base, eye height, looking in across it with the sky behind. */
  update(base: BaseNode, dt: number, camera: THREE.PerspectiveCamera) {
    const h = this.horizon!;
    const g = base.group;
    g.updateWorldMatrix(true, false);
    // The eye orbits the centre: the base origin, or a framed landmark's (the eye kept clear of the modules).
    const lm = this.landmarkId;
    if (lm) this.refitLandmark(lm, h, camera);
    const distance = lm ? clearDistance(lm, h.yaw, h.distance) : h.distance;
    const eye = this.eye.set(
      h.centre.x + Math.cos(h.yaw) * distance,
      h.height,
      h.centre.z + Math.sin(h.yaw) * distance,
    );
    // A framed landmark sits in the middle of what the Explore card leaves clear: the view turns that much aside.
    const clear = this.landmarkFrame?.view ?? this.moonObservationFrame?.view;
    const turn = clear ? lookTurn(clear, THREE.MathUtils.degToRad(camera.fov), camera.aspect) : null;
    let yaw = h.yaw;
    let pitch = h.pitch;
    if (this.moonObservationId === 'earth') {
      const earth = this.d.earthNode().body.mesh.getWorldPosition(this.moonEarth);
      base.body.mesh.getWorldPosition(this.moonCentre);
      g.getWorldQuaternion(this.moonOrientation).invert();
      const direction = earth.sub(this.moonCentre).normalize().applyQuaternion(this.moonOrientation);
      yaw += Math.atan2(-direction.z, -direction.x) - TRANQUILITY_OBSERVATION_POSE.yaw;
      pitch += Math.asin(THREE.MathUtils.clamp(direction.y, -1, 1)) - TRANQUILITY_OBSERVATION_POSE.pitch;
    }
    const heading = new THREE.Vector3(-Math.cos(yaw), 0, -Math.sin(yaw));
    if (turn) heading.applyAxisAngle(UP, turn.yaw);
    heading.y = Math.tan(THREE.MathUtils.clamp(pitch + (turn?.pitch ?? 0), -1.55, 1.55));
    const look = this.look.copy(heading).add(eye);
    // Eased in the base's frame, then placed: if the planet jumps (a time jump), the view jumps with it.
    const cam = (this.cam ??= { eye: eye.clone(), look: look.clone() });
    const k = this.d.reducedMotion() ? 1 : 1 - Math.exp(-dt * 4);
    cam.eye.lerp(eye, k);
    cam.look.lerp(look, k);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(g.matrixWorld);
    camera.position.copy(g.localToWorld(cam.eye.clone()));
    camera.up.copy(up);
    camera.lookAt(g.localToWorld(cam.look.clone()));
    camera.updateMatrixWorld();
  }

  /** A framed landmark after the viewport changed shape (resize, rotation): measure the band again, re-fit the distance. */
  private refitLandmark(id: LandmarkId, h: HorizonState, camera: THREE.PerspectiveCamera) {
    const f = this.landmarkFrame;
    if (f && Math.abs(camera.aspect - f.aspect) < 1e-3) return;
    const view = this.d.exploreClear?.() ?? FULL_VIEW;
    const fit = landmarkPose(id, THREE.MathUtils.degToRad(camera.fov), camera.aspect, view).distance;
    const r = distanceRange(id, h.yaw);
    if (f) h.distance = THREE.MathUtils.clamp(h.distance * (fit / f.fit), r.min, r.max);
    this.landmarkFrame = { view, aspect: camera.aspect, fit };
  }
}

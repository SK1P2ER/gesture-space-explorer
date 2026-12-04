import * as THREE from 'three';
import { BASES, baseById, baseOn } from '../data/bases';
import { BODIES, type Body } from '../data/bodies';
import type { Intent } from '../intents';
import { nextInSystem } from '../navigation';
import type { CameraRig } from '../scene/cameraRig';
import type { BodyNode } from '../planets/planet';
import { OUTER_STATION_POSES, isOuterStation } from '../data/baseLayouts/outerStations';
import { LAYOUTS } from '../scene/baseKit/showcases';
import { setBaseLayer } from '../scene/baseKit/baseLighting';
import { padFrame, type BaseNode } from '../scene/bases';
import { WarpStreaks } from '../scene/rocket';
import { Rocket, SEPARATE_AT, type RocketOptions } from '../scene/rocketKit';
import { DUST_PUFFS, PadDust } from '../scene/padDust';
import { atmosphereOf, dustFor, type Atmosphere } from '../data/atmosphere';
import type { SimClock } from '../sim/clock';
import { dockingParams, startDocking, stepDocking, STEER_RANGE, type DockingParams, type DockingState } from '../sim/docking';
import type { LandingContext } from '../sim/landingReplay';
import { stamp } from '../sim/passport';
import { fuelLeft, routeKm, tripFuel } from '../sim/route';
import type { MissionReadout } from '../ui/missionHud';
import { storage, writeJezeroVisits, writePassport } from './settings';
import { completeJezeroTrip, readJezeroTrips, startJezeroTrip, type JezeroTrip, type JezeroTripSummary } from './jezeroTrip';
import { arcBetween, bezier, bezierTangent, flightProgress, SKIP_TO, travelSeconds, warpLevel, type V3 } from '../sim/travel';
import { t, tf } from '../ui/i18n';
import type { ModeMachine } from './modes';
import type { AppState } from './state';
import type {MissionCheckpoint} from './checkpoint';
import { completeLunarTrip, readLunarTrips, startLunarTrip, type LunarTrip, type LunarTripSummary } from './lunarTrip';
import type { MoonObservationId } from './moonObservations';
import { TRANQUILITY_OBSERVATION_POSE, TRANQUILITY_PAD_POSE } from '../data/baseLayouts/tranquility';
import { clearDistance, distanceRange, FULL_VIEW, isLandmarkId, landmarkPose, lookTurn, type ClearView, type LandmarkId } from './jezeroLandmarks';

export interface MissionDeps {
  state: AppState;
  modes: ModeMachine;
  rig: CameraRig;
  clock: SimClock;
  bases: BaseNode[];
  /** Solid bodies to avoid during transfers, including planets without a base. */
  bodies?: BodyNode[];
  scene: THREE.Scene;
  /** Focus a body (flies the camera there; SolarView or Focus mode). */
  setFocus: (index: number) => void;
  /** A short on-screen message. */
  flash: (text: string) => void;
  /** Passport stamp notification (optional: lets the host defer it while a full-screen picker is open). */
  flashStamp?: (text: string) => void;
  reducedMotion: () => boolean;
  /** The next golden hour at a base: when (ms) and where the Sun will be (base frame); null if the Sun won't set soon. */
  goldenHour: (base: BaseNode) => { ms: number; sun: THREE.Vector3 } | null;
  /** How to build the rocket: texture size and detail from the quality setting. */
  rocketOptions: () => RocketOptions;
  liftedOff?: (fromBaseId: string, toBaseId: string) => void;
  landed?: (baseId: string) => void;
  /** Optional Earth departure presentation. The returned function releases its view without completing it. */
  presentLaunch?: (destination: BaseNode, complete: () => void, cancel: () => void) => () => void;
  /** Something that should never happen and was recovered from: for the console and the ?debug report. */
  report?: (message: string) => void;
  /**
   * The part of the view the Explore card leaves clear, measured now (a framed landmark is centred in it). Read only
   * when a landmark is framed and when the viewport changes shape, never per frame. Default: all of it.
   */
  exploreClear?: () => ClearView;
}

/** An Explore (horizon view) pose: the eye orbits `centre` (base frame; the base origin unless a landmark is framed). */
export interface HorizonState { yaw: number; pitch: number; distance: number; centre: THREE.Vector3; /** The eye above the ground (standing: 0.055). */ height: number }

/** How the camera is driven this frame: the rig, aimed at a point; or by the mission itself (the chase view). */
export type CameraControl = { target: THREE.Vector3 } | 'chase' | null;

/** The approach point: this many base sizes above the destination pad. */
export const APPROACH_HEIGHT = 3;
/** The landing legs start to open this far into the descent (0–1), and take this long. */
export const LEGS_AT = 0.4;
export const LEGS_SECONDS = 1;
/** The camera shakes this long after liftoff (not with reduced motion). */
export const SHAKE_SECONDS = 1.2;
/** Landing dust starts this far into the descent (0–1). */
export const DUST_FROM = 0.65;
/** At booster separation, the camera looks back at the booster tumbling away for this long. */
export const LOOK_BACK_SECONDS = 1.5;
/** How much of the look-back view to use, t seconds into it: eases in and out over 0.35 s. */
export function lookBackWeight(t: number) {
  const ramp = 0.35;
  const w = Math.max(0, Math.min(1, t / ramp, (LOOK_BACK_SECONDS - t) / ramp));
  return w * w * (3 - 2 * w);
}
/** How far the legs are out during a landing: none before LEGS_AT of the descent, then easing out over LEGS_SECONDS. */
export const legDeploy = (progress: number, secondsSince: number) => (progress < LEGS_AT ? 0 : Math.min(1, secondsSince / LEGS_SECONDS));
/** Base sizes per pad radius (the pad is PAD_RADIUS of a base size), to place the docking rocket. */
const PAD_RADIUS = 0.35;
/** How far the arrow keys move the steering point per press (−1 … 1 across). */
const KEY_STEP = 0.25;

const bodyIndex = (id: string) => BODIES.findIndex((b) => b.id === id);

/** Push a point out to `radius` from `center` if it's inside (the chase camera must stay above ground). */
export function keepAbove(point: THREE.Vector3, center: THREE.Vector3, radius: number) {
  const d = point.distanceTo(center);
  if (d < radius) point.sub(center).multiplyScalar(radius / Math.max(d, 1e-9)).add(center);
  return point;
}
const UP = new THREE.Vector3(0, 1, 0);

/** Japan's arrival view looks inland from the Pacific; other pads keep north behind the camera. */
export function landingViewDirection(base: BaseNode, normal: THREE.Vector3): THREE.Vector3 {
  let toward: THREE.Vector3;
  if (base.base.id === 'cape' && base.base.body === 'earth') {
    const longitude = THREE.MathUtils.degToRad(base.base.lon);
    toward = new THREE.Vector3(-Math.sin(longitude), 0, -Math.cos(longitude))
      .transformDirection(base.body.mesh.matrixWorld);
    toward.addScaledVector(normal, -toward.dot(normal));
  } else {
    toward = UP.clone().addScaledVector(normal, -UP.dot(normal));
  }
  if (toward.lengthSq() < 1e-6) toward.set(1, 0, 0).addScaledVector(normal, -normal.x);
  return toward.normalize();
}
const v3 = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];
const vec = (a: V3) => new THREE.Vector3(...a);

interface Countdown {
  count: 3 | 2 | 1;
  /** Seconds since the last count. */
  timer: number;
  /** Counting by itself (button, Enter) or by hand (fingers). */
  auto: boolean;
}

interface Trip {
  from: BaseNode;
  to: BaseNode;
  elapsed: number;
  seconds: number;
  /** The real distance, km, and the share of the tank it burns. */
  km: number;
  fuel: number;
  /** Lifted off as the lander alone (no booster to drop). */
  lander: boolean;
  /** Seconds into the look-back at the separating booster (null: none, or over). */
  lookBack: number | null;
  /** Preferred bypass side, reused while it still clears the bodies. */
  side?: V3;
  /** The camera when the rocket lifted off, to ease from it into the chase view. */
  camStart: { position: THREE.Vector3; quaternion: THREE.Quaternion };
}

/**
 * Bases, rockets and landings: everything from BaseView on. Takes the intents
 * those modes reinterpret (handle returns true when it did), moves the rocket,
 * and drives the camera there (update).
 */
export class Mission {
  /** One exclusive BaseView camera lease; false leaves the existing owner in control. */
  baseCamera: ((dt: number, camera: THREE.PerspectiveCamera) => boolean) | null = null;
  /** The base you're at (BaseView, Launch), or arriving at (Docking). */
  base: BaseNode | null = null;
  /** Where the rocket will go. */
  destination: BaseNode | null = null;
  countdown: Countdown | null = null;
  trip: Trip | null = null;
  private jezeroTrip: JezeroTrip | null = null;
  private lunarTrip: LunarTrip | null = null;
  guidedLunarDeparture = false;
  get guidedLunarJourney() { return this.guidedLunarDeparture || this.lunarTrip?.guided === true; }
  get onLunarTrip() { return this.lunarTrip !== null; }
  lunarTrips = readLunarTrips(storage);
  lastLunarTrip: LunarTripSummary | null = null;
  private moonObservationId: MoonObservationId | null = null;
  private moonObservationFrame: { width: number; height: number; view: ClearView } | null = null;
  private readonly moonEarth = new THREE.Vector3();
  private readonly moonCentre = new THREE.Vector3();
  private readonly moonOrientation = new THREE.Quaternion();
  get moonObservation() { return this.moonObservationId; }
  jezeroTrips = readJezeroTrips(storage);
  lastJezeroTrip: JezeroTripSummary | null = null;
  /** The docking mini-game, while in Docking. */
  dock: { state: DockingState; params: DockingParams; steer: { x: number; y: number } | null; auto: boolean; startAlt: number; misses: number; settle: number; legT: number; fromId?: string } | null = null;
  /** The rocket (v2.2): built the first time it's needed, freed when you leave the bases and trips. */
  private kit: { rocket: Rocket; key: string; dust: PadDust; layers?: string } | null = null;
  /** A full stack (booster attached), or the lander alone after a separation. Kept here: the rocket itself may be freed and rebuilt. */
  private stacked = true;
  get vehicleStacked(){return this.stacked;}
  private night = 0;
  /** The pad the dust is on (it settles there after the engines stop). */
  private dustPad: BaseNode | null = null;
  readonly warp = new WarpStreaks();
  /** The clock's speed before you came down to a base: bases run in real time, so they don't spin away. */
  private savedRate: number | null = null;
  private launchPresentation: { from: BaseNode; to: BaseNode; close: () => void } | null = null;
  get presentingLaunch() { return this.launchPresentation !== null; }
  private japanYaw=0;
  private japanElevation=.85;
  private japanDistance=8;
  resetJapanView(){if(this.base?.base.id==='cape'&&this.d.modes.mode==='baseView'){this.japanYaw=0;this.japanElevation=.85;this.japanDistance=8;}}
  japanMapCamera(camera:THREE.PerspectiveCamera){
    if(this.base?.base.id!=='cape')return;
    const pad=padFrame(this.base),toward=landingViewDirection(this.base,pad.normal).applyAxisAngle(pad.normal,this.japanYaw);
    const direction=pad.normal.clone().multiplyScalar(Math.sin(this.japanElevation)).addScaledVector(toward,Math.cos(this.japanElevation));
    camera.position.copy(pad.center).addScaledVector(direction,pad.size*this.japanDistance);camera.up.copy(pad.normal);camera.lookAt(pad.center);camera.updateMatrixWorld();
    this.d.rig.adopt(camera.position,pad.center);
  }
  /** The horizon view (showcase bases): standing on the ground, looking along it. Yaw turns round the base. */
  horizon: HorizonState | null = null;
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
  /** The stored clear band a framed landmark is centred in (for tests), or null. */
  get landmarkBand(): ClearView | null { return this.landmarkFrame ? { ...this.landmarkFrame.view } : null; }
  /** The landmark framed in Explore, if any (camera only: the clock is never touched). */
  get landmark(): LandmarkId | null { return this.landmarkId; }
  /** Back to overview has a pose to return to (saved at the session's first landmark). */
  get landmarkCanReturn() { return this.landmarkReturn !== null; }
  /** The pose Back to overview returns to (a copy), or null. */
  get landmarkReturnPose(): { yaw: number; pitch: number; distance: number; centre: [number, number, number]; height: number } | null {
    const r = this.landmarkReturn;
    return r ? { yaw: r.yaw, pitch: r.pitch, distance: r.distance, centre: [r.centre.x, r.centre.y, r.centre.z], height: r.height } : null;
  }
  /** Where Explore's look point is heading this frame (base frame), as horizonEye is for the eye. */
  private readonly horizonLook = new THREE.Vector3();
  /** Looks taken in the horizon view (drag, wheel, keys, the open hand): the explore hint goes after the first. */
  horizonLooks = 0;
  /** Where the horizon view's eye stands, in the base's frame (for the sky dome). */
  readonly horizonEye = new THREE.Vector3();
  private savedClip: { near: number; far: number } | null = null;
  /** The horizon camera's eye and look point, in the base's frame (eased there, so it rides along with the ground). */
  private horizonCam: { eye: THREE.Vector3; look: THREE.Vector3 } | null = null;
  /** Build mode: where the camera looks on the ground (base units; drag pans), and how much it frames (set by main for the screen). */
  readonly buildPan = new THREE.Vector2();
  buildFrame = 1.2;
  private seconds = 0;
  /** What the last trip burned, for the fuel gauge while docking. */
  private lastTripFuel = 0;
  /** The latest landing's settings, for ?debug recordings (replayable with sim/landingReplay.ts). */
  lastLanding: LandingContext | null = null;

  constructor(private readonly d: MissionDeps) {
    d.scene.add(this.warp.lines);
  }

  /** The rocket's scene object (built on first use, at the current quality). */
  get rocket(): THREE.Group {
    if (!this.kit) this.buildRocket();
    return this.kit!.rocket.group;
  }

  /** Once a frame: rebuild if the quality changed (the options are compared here, not on every read). */
  private checkRocket() {
    if (this.kit && this.kit.key !== JSON.stringify(this.d.rocketOptions())) this.freeRocket();
  }

  private buildRocket() {
    const opts = this.d.rocketOptions();
    const key = JSON.stringify(opts);
    {
      const rocket = new Rocket(opts);
      if (!this.stacked) rocket.separate(true); // the booster is long gone: a lander
      const dust = new PadDust(opts.quality === 'low' ? DUST_PUFFS.few : DUST_PUFFS.full);
      this.d.scene.add(rocket.group, dust.mesh);
      this.kit = { rocket, key, dust };
    }
  }

  private freeRocket() {
    this.kit?.rocket.dispose();
    this.kit?.dust.dispose();
    this.kit = null;
  }

  /** Windows glow after dark; sunlit paint and dust dim. */
  setRocketNight(night: number) {
    this.night = night;
    this.kit?.rocket.setNight(night, this.rocketOnBaseLayer);
  }

  /**
   * Is the rocket drawn in the base pass (v2.3)? At a showcase base, standing, counting down,
   * landing or in Build mode: lit by the base's Sun and casting its shadow. In flight, with the planets.
   */
  get rocketOnBaseLayer() {
    const mode = this.d.modes.mode;
    return this.baseShadows && !!this.base && !!LAYOUTS[this.base.base.id] && (mode === 'baseView' || mode === 'launch' || mode === 'docking' || mode === 'build');
  }

  /** The rocket and its dust, as scene branches (the base pass draws only what it needs). */
  baseRoots(): THREE.Object3D[] {
    return this.kit ? [this.kit.rocket.group, this.kit.dust.mesh] : [];
  }

  /** A showcase base has its own Sun, pass and shadows (High, Ultra; Low: off). Set by main from the quality. */
  baseShadows = false;

  /** Engines at this level, in this air (whichever stage is firing; steady with reduced motion). */
  private thrust(level: number, air: Atmosphere) {
    this.kit?.rocket.setThrust(level, this.seconds, air, this.d.reducedMotion());
  }

  /** The rocket's numbers, if it exists (for tests and the budget). */
  rocketStats() {
    return this.kit?.rocket.stats() ?? null;
  }

  private legs(deploy: number) {
    this.kit?.rocket.setLegs(deploy);
  }

  node(baseId: string) {
    return this.d.bases.find((b) => b.base.id === baseId)!;
  }

  /** What pointing can pick: in BaseView, any body with a base (to fly to); otherwise the usual. */
  pickFilter(): ((body: Body) => boolean) | null {
    return this.d.modes.mode === 'baseView' ? (body) => baseOn(body.id) !== null : null;
  }

  /** Fly down to a base (from wherever you are, through its body's Focus). */
  enter(baseId: string) {
    const { modes, state, clock } = this.d;
    const b = this.node(baseId);
    const index = bodyIndex(b.base.body);
    if (modes.mode === 'solarView' || state.focus !== index) this.d.setFocus(index);
    if (!modes.go('baseView')) return;
    this.dismissLaunchPresentation();
    if (this.base !== b) {
      this.lunarTrip = null;
      this.guidedLunarDeparture = false;
    }
    this.base = b;
    this.jezeroTrip = baseId === 'jezero' ? this.jezeroTrip ?? startJezeroTrip(false) : null;
    if (this.destination === b) this.destination = null;
    this.stampPassport(b);
    this.stacked = true;
    this.kit?.rocket.restack();
    state.selected = null;
    if (this.savedRate === null && !clock.paused) {
      this.savedRate = clock.rate;
      clock.setRate(1);
    }
    this.frameBase(b);
  }

  private frameBase(b: BaseNode) {
    const size = padFrame(b).size;
    this.d.rig.focus(size * 0.2, size * (b.base.id==='cape'?1.1:LAYOUTS[b.base.id]?.frame ?? 0.55), false);
  }

  checkpoint():MissionCheckpoint|null {
    const {modes,state,clock}=this.d;
    if(!this.base||!['baseView','launch','build','travel','docking'].includes(modes.mode))return null;
    const snapshot:MissionCheckpoint={version:1,savedAt:Date.now(),time:clock.time,lang:state.lang,baseId:this.base.base.id,destinationId:this.destination?.base.id??null,stacked:this.stacked,fuel:this.lastTripFuel,phase:'base'};
    if(this.jezeroTrip)snapshot.jezeroTrip=this.jezeroTrip;
    if (this.lunarTrip) snapshot.lunarTrip = this.lunarTrip;
    if (this.guidedLunarDeparture && snapshot.baseId === 'cape' && snapshot.destinationId === 'tranquility') {
      snapshot.guidedLunarDeparture = true;
    }
    if (modes.mode === 'baseView' && snapshot.baseId === 'tranquility' && this.horizon) {
      snapshot.lunarExplore = true;
      if (this.moonObservationId) snapshot.moonObservation = this.moonObservationId;
    }
    if(modes.mode==='travel'&&this.trip) {
      const t=this.trip;snapshot.phase='travel';
      snapshot.trip={fromId:t.from.base.id,toId:t.to.base.id,elapsed:t.elapsed,seconds:t.seconds,km:t.km,fuel:t.fuel,lander:t.lander};
    }else if(modes.mode==='docking'&&this.dock) {
      const d=this.dock;snapshot.phase='docking';snapshot.dock={state:{...d.state},auto:d.auto,misses:d.misses,settle:d.settle,legT:d.legT,fromId:d.fromId};
    } else if (modes.mode === 'baseView' && this.base.base.id === 'jezero' && this.horizon) {
      snapshot.lastLandmarkId = this.pendingLandmark ?? this.landmarkId;
    }
    if(modes.mode==='baseView'&&this.horizon&&isOuterStation(this.base.base.id))snapshot.outpostExplore=true;
    return snapshot;
  }

  /** Restore validated state without replaying launch, approach, or awarding a stamp early. */
  resume(snapshot:MissionCheckpoint) {
    const {modes,state,clock,rig}=this.d;
    this.release();
    if(modes.mode==='travel')modes.go('docking');
    if(['docking','launch','build'].includes(modes.mode))modes.go('baseView');
    if(modes.mode!=='solarView'&&modes.mode!=='focus')modes.go('focus');
    this.d.setFocus(bodyIndex(this.node(snapshot.baseId).base.body));
    if(!modes.go('baseView'))return;
    this.base=this.node(snapshot.baseId);this.destination=snapshot.destinationId?this.node(snapshot.destinationId):null;
    state.lang=snapshot.lang;state.selected=null;clock.jumpTo(snapshot.time);
    if(!clock.paused){this.savedRate=clock.rate;clock.setRate(1);}
    this.stacked=snapshot.stacked;this.checkRocket();if(!this.kit)this.buildRocket();
    this.lastTripFuel=snapshot.fuel;
    const from = snapshot.phase === 'travel' ? snapshot.trip?.fromId : snapshot.dock?.fromId;
    const to = snapshot.phase === 'travel' ? snapshot.trip?.toId : snapshot.baseId;
    this.guidedLunarDeparture = snapshot.guidedLunarDeparture === true;
    this.lunarTrip = snapshot.lunarTrip ?? (from === 'cape' && to === 'tranquility' ? startLunarTrip() : null);
    this.jezeroTrip = snapshot.jezeroTrip ?? (to === 'jezero' || (from === 'jezero' && to === 'cape')
      ? startJezeroTrip(from === 'cape' && to === 'jezero') : null);
    if(this.stacked)this.kit!.rocket.restack();else{this.kit!.rocket.separate(true);this.kit!.rocket.setLander(true);}
    this.frameBase(this.base);
    if (snapshot.phase === 'base' && snapshot.baseId === 'jezero' && snapshot.lastLandmarkId !== undefined) {
      this.openJezeroExplore(snapshot.lastLandmarkId);
    }
    if (snapshot.lunarExplore) this.openMoonExplore(snapshot.moonObservation ?? null);
    if(snapshot.phase!=='base') {modes.go('launch');modes.go('travel');}
    if(snapshot.phase==='travel'&&snapshot.trip) {
      const t=snapshot.trip;
      this.trip={from:this.node(t.fromId),to:this.node(t.toId),elapsed:t.elapsed,seconds:t.seconds,km:t.km,fuel:t.fuel,lander:t.lander,lookBack:null,camStart:{position:rig.camera.position.clone(),quaternion:rig.camera.quaternion.clone()}};
    }else if(snapshot.phase==='docking'&&snapshot.dock) {
      modes.go('docking');this.startDock(snapshot.dock.misses, snapshot.dock.fromId);
      const saved=snapshot.dock,dock=this.dock!;
      dock.state={...saved.state};dock.auto=saved.auto;dock.misses=saved.misses;dock.settle=saved.settle;dock.legT=saved.legT;
    } else if (snapshot.phase === 'base' && snapshot.outpostExplore && isOuterStation(snapshot.baseId)) {
      this.toggleHorizon();
    }
  }

  openMoonExplore(id: MoonObservationId | null = null) {
    if (this.base?.base.id !== 'tranquility' || this.d.modes.mode !== 'baseView') return false;
    if (!this.horizon) this.toggleHorizon();
    if (id) this.frameMoonObservation(id);
    return !!this.horizon;
  }

  private frameMoonObservation(id: MoonObservationId) {
    const h = this.horizon;
    if (!h || this.base?.base.id !== 'tranquility') return;
    const { centre, ...pose } = id === 'pad' ? TRANQUILITY_PAD_POSE : TRANQUILITY_OBSERVATION_POSE;
    Object.assign(h, pose);
    h.centre.set(centre[0], centre[1], centre[2]);
    this.moonObservationId = id;
    this.moonObservationFrame = null;
    if (this.lunarTrip) {
      const observations = this.lunarTrip.observations ?? [];
      if (!observations.includes(id)) this.lunarTrip = { ...this.lunarTrip, observations: [...observations, id] };
    }
  }

  fitMoonObservation(width: number, height: number) {
    const frame = this.moonObservationFrame;
    if (!this.moonObservationId || (frame?.width === width && frame.height === height)) return;
    this.moonObservationFrame = { width, height, view: this.d.exploreClear?.() ?? FULL_VIEW };
  }

  /** Back up to orbit around the base's body. */
  leave() {
    if (!this.base || !this.d.modes.canGo('focus')) return;
    const index = bodyIndex(this.base.base.body);
    this.release();
    this.d.setFocus(index);
  }

  /** O or the 🌄 button at a showcase base: down to the ground and back. */
  toggleHorizon() {
    if (this.horizon) return this.exitHorizon();
    if (!this.base || !LAYOUTS[this.base.base.id] || this.d.modes.mode !== 'baseView') return;
    const id = this.base.base.id;
    const pose = id === 'tranquility' ? TRANQUILITY_OBSERVATION_POSE :
      isOuterStation(id) ? OUTER_STATION_POSES[id] :
        { yaw: Math.PI / 2 - 0.25, pitch: 0.04, distance: 2.1, centre: [0, 0, 0] as const, height: 0.055 };
    this.horizon = { ...pose, centre: new THREE.Vector3(...pose.centre) };
    if (id === 'tranquility' && this.lunarTrip && !this.lunarTrip.observed) this.lunarTrip = { ...this.lunarTrip, observed: true };
    this.landmarkId = this.landmarkReturn = this.landmarkFrame = null; // every Explore session starts without a landmark
    // Start from where the camera is now, in the base's frame, and glide down from there.
    const g = this.base.group;
    g.updateWorldMatrix(true, false);
    const eye = g.worldToLocal(this.d.rig.camera.position.clone());
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(this.d.rig.camera.quaternion).add(this.d.rig.camera.position);
    this.horizonCam = { eye, look: g.worldToLocal(ahead) };
    // The eye is a few cm (scene units) off the ground: clip much nearer than the orbit views need.
    const cam = this.d.rig.camera;
    this.savedClip = { near: cam.near, far: cam.far };
    cam.near = 0.002;
    cam.far = 1200; // the starfield is 600–1000 out
    cam.updateProjectionMatrix();
  }

  /**
   * 🌅 Golden hour: time jumps (like timeJump) to the Sun 6° above the horizon before the next
   * local sunset, and the horizon view opens looking across the light: long shadows, warm walls.
   */
  goToGoldenHour() {
    if (this.base?.base.id !== 'jezero') return;
    const golden = this.d.goldenHour(this.base);
    if (!golden) return this.d.flash(t('noSunset', this.d.state.lang));
    this.d.clock.jumpTo(golden.ms);
    if (!this.horizon) this.toggleHorizon();
    this.landmarkOverview(); // a framed landmark gives way: the golden view looks across the whole base
    if (this.horizon) {
      // Stand to the side of the Sun's line, looking in across the base: the light rakes from the side.
      this.horizon.yaw = Math.atan2(golden.sun.z, golden.sun.x) + Math.PI / 2;
      this.horizon.pitch = 0.04;
    }
  }

  /** Resume Explore or open it from Passport, then frame the landmark after the controls are laid out. */
  openJezeroExplore(id: LandmarkId | null) {
    if (this.base?.base.id !== 'jezero' || this.d.modes.mode !== 'baseView') return false;
    if (!this.horizon) this.toggleHorizon();
    this.pendingLandmark = id;
    return !!this.horizon;
  }

  finishJezeroExploreEntry() {
    if (this.pendingLandmark) this.frameLandmark(this.pendingLandmark);
  }

  /**
   * Explore's Landmarks (Jezero): frame one. The first of a session saves the Explore pose for Back to overview;
   * switching landmarks keeps it. The camera eases there (a cut with reduced motion); the look controls keep working,
   * orbiting the landmark. Camera only: the clock, presets and Restore are untouched.
   */
  frameLandmark(id: LandmarkId) {
    const h = this.horizon;
    if (!h || !isLandmarkId(id) || this.base?.base.id !== 'jezero' || this.d.modes.mode !== 'baseView') return;
    this.pendingLandmark = null;
    this.landmarkReturn ??= { yaw: h.yaw, pitch: h.pitch, distance: h.distance, centre: h.centre.clone(), height: h.height };
    const cam = this.d.rig.camera;
    // The band is measured at the session's first landmark (or after a viewport change), then kept: switching or
    // re-selecting frames the same way whatever the card shows now (Back to overview, Restore, the hint).
    const kept = this.landmarkFrame && Math.abs(this.landmarkFrame.aspect - cam.aspect) < 1e-3 ? this.landmarkFrame.view : null;
    const view = kept ?? this.d.exploreClear?.() ?? FULL_VIEW;
    const pose = landmarkPose(id, THREE.MathUtils.degToRad(cam.fov), cam.aspect, view);
    this.landmarkFrame = { view, aspect: cam.aspect, fit: pose.distance };
    this.landmarkId = id;
    this.jezeroTrip ??= startJezeroTrip(false);
    if (!this.jezeroTrip.landmarks.includes(id)) {
      this.jezeroTrip = { ...this.jezeroTrip, landmarks: [...this.jezeroTrip.landmarks, id] };
    }
    const { state } = this.d;
    if (!state.jezeroVisits.includes(id)) {
      const { visited, completedAt } = writeJezeroVisits([...state.jezeroVisits, id]);
      state.jezeroVisits = visited;
      state.jezeroCompletedAt = completedAt;
    }
    h.yaw = pose.yaw;
    h.pitch = pose.pitch;
    h.distance = pose.distance;
    h.centre.set(...pose.centre);
    h.height = pose.height;
  }

  /** Back to overview: exactly the Explore pose saved before the first landmark; the selection and the saved pose go. */
  landmarkOverview() {
    const h = this.horizon, back = this.landmarkReturn;
    this.pendingLandmark = null;
    this.landmarkId = this.landmarkReturn = this.landmarkFrame = null;
    if (!h || !back) return;
    h.yaw = back.yaw;
    h.pitch = back.pitch;
    h.distance = back.distance;
    h.centre.copy(back.centre);
    h.height = back.height;
  }

  /**
   * Explore's camera in the base's frame (for tests and ?debug): the eye and look point now (eased) and where they are
   * heading, the orbit centre, and the camera's world position and look point. Null outside Explore.
   */
  horizonView(): { eye: THREE.Vector3; look: THREE.Vector3; goalEye: THREE.Vector3; goalLook: THREE.Vector3; centre: THREE.Vector3; world: { eye: THREE.Vector3; look: THREE.Vector3 } } | null {
    const h = this.horizon, cam = this.horizonCam;
    if (!h || !cam || !this.base) return null;
    const g = this.base.group;
    g.updateWorldMatrix(true, false);
    return { eye: cam.eye.clone(), look: cam.look.clone(), goalEye: this.horizonEye.clone(), goalLook: this.horizonLook.clone(), centre: h.centre.clone(),
      world: { eye: g.localToWorld(cam.eye.clone()), look: g.localToWorld(cam.look.clone()) } };
  }

  /** Back up to the usual view over the base. */
  exitHorizon() {
    this.pendingLandmark = null;
    this.moonObservationId = this.moonObservationFrame = null;
    this.landmarkId = this.landmarkReturn = this.landmarkFrame = null; // leaving Explore by any path: no landmark, no saved pose
    if (!this.horizon) return;
    this.horizon = null;
    this.horizonCam = null;
    const cam = this.d.rig.camera;
    if (this.savedClip) [cam.near, cam.far] = [this.savedClip.near, this.savedClip.far];
    this.savedClip = null;
    cam.updateProjectionMatrix();
    cam.up.set(0, 1, 0);
    if (this.base) {
      this.d.rig.adopt(cam.position, padFrame(this.base).center);
      this.frameBase(this.base);
    }
  }

  /** Done with bases: forget them and give the clock its speed back. */
  private release() {
    this.dismissLaunchPresentation();
    this.exitHorizon();
    this.d.rig.camera.up.set(0,1,0);
    this.base = this.destination = null;
    this.lunarTrip = null;
    this.guidedLunarDeparture = false;
    this.countdown = null;
    if (this.savedRate !== null) this.d.clock.setRate(this.savedRate);
    this.savedRate = null;
  }

  /** ← → in BaseView: the next base to fly to. */
  private cycleDestination(dir: 1 | -1) {
    const others = BASES.filter((b) => b.id !== this.base?.base.id);
    const i = this.destination ? others.findIndex((b) => b.id === this.destination!.base.id) : dir === 1 ? -1 : 0;
    this.destination = this.node(others[(i + dir + others.length) % others.length].id);
  }

  private choose(baseId: string) {
    if (baseId !== this.base?.base.id) this.destination = this.node(baseId);
  }

  /** Enter, the button, or the first finger count: the countdown starts. */
  private startCountdown(auto: boolean) {
    if (!this.destination) return this.d.flash(t('chooseFirst', this.d.state.lang));
    this.exitHorizon();
    if (!this.d.modes.go('launch')) return;
    this.countdown = { count: 3, timer: 0, auto };
  }

  private abort() {
    this.dismissLaunchPresentation();
    this.countdown = null;
    this.d.modes.go('baseView');
    this.d.flash(t('launchAborted', this.d.state.lang));
  }

  private dismissLaunchPresentation() {
    const presentation = this.launchPresentation;
    this.launchPresentation = null;
    presentation?.close();
  }

  private liftoff(presented = false) {
    const { modes, rig } = this.d;
    if (!this.base || !this.destination || modes.mode !== 'launch' || this.launchPresentation) return;
    // Only a full Earth stack matches the authored M03 animation. Other bases,
    // returning landers and reduced-motion departures retain the direct flight.
    if (!presented && this.stacked && this.base.base.id === 'cape' && this.d.presentLaunch && !this.d.reducedMotion()) {
      this.countdown = null;
      const presentation = { from: this.base, to: this.destination, close: () => {} };
      this.launchPresentation = presentation;
      const finish = (continueFlight: boolean) => {
        if (this.launchPresentation !== presentation) return;
        this.dismissLaunchPresentation();
        if (modes.mode !== 'launch' || this.base !== presentation.from || this.destination !== presentation.to) return;
        if (continueFlight) this.liftoff(true);
        else this.abort();
      };
      try {
        const close = this.d.presentLaunch(this.destination, () => finish(true), () => finish(false));
        if (this.launchPresentation === presentation) presentation.close = close;
        else close(); // A synchronous fallback may have already completed the flight boundary.
      } catch {
        this.d.report?.('Launch presentation unavailable; continuing the mission.');
        finish(true);
      }
      return;
    }
    if (!this.base || !this.destination || !modes.go('travel')) return;
    this.countdown = null;
    const fromId = this.base.base.id;
    const toId = this.destination.base.id;
    if (fromId === 'cape' && toId === 'tranquility') this.lunarTrip = startLunarTrip(this.guidedLunarDeparture);
    else if (fromId !== 'tranquility' || toId !== 'cape') this.lunarTrip = null;
    this.guidedLunarDeparture = false;
    if (toId === 'jezero') this.jezeroTrip = startJezeroTrip(fromId === 'cape');
    else if (fromId === 'jezero' && toId === 'cape') this.jezeroTrip ??= startJezeroTrip(false);
    else this.jezeroTrip = null;
    const from = padFrame(this.base).center.clone();
    const to = padFrame(this.destination).center.clone();
    this.trip = {
      from: this.base,
      to: this.destination,
      // The authored ground sequence has already shown the pad departure; enter
      // the established chase view without replaying its first 1.2-second ease.
      elapsed: presented ? 1.2 : 0,
      seconds: travelSeconds(from.distanceTo(to)),
      km: routeKm(this.base.base.body, this.destination.base.body, this.d.clock.time),
      fuel: tripFuel(routeKm(this.base.base.body, this.destination.base.body, this.d.clock.time)),
      camStart: { position: rig.camera.position.clone(), quaternion: rig.camera.quaternion.clone() },
      lander: !this.stacked,
      lookBack: null,
    };
    this.d.flash(t('liftoff', this.d.state.lang));
    this.d.liftedOff?.(this.trip.from.base.id, this.trip.to.base.id);
  }

  /** The arc as it is now (the planets move): from above the start pad to the approach point above the far one. */
  private arc(trip: Trip) {
    const a = padFrame(trip.from);
    const startN = a.normal.clone();
    const start = a.center.clone().addScaledVector(startN, a.size * 0.6);
    const b = padFrame(trip.to);
    const end = b.center.clone().addScaledVector(b.normal, b.size * APPROACH_HEIGHT);
    // Use world radii: size boost changes the bodies as well as their pads.
    // Padding covers the rocket's extent, rather than clearing its origin only.
    const padding = a.size * 0.5;
    const nodes = this.d.bodies ?? [...new Set(this.d.bases.map(base => base.body))];
    const bodies = nodes.map(node => ({
      center: v3(node.mesh.getWorldPosition(new THREE.Vector3())),
      radius: node.mesh.getWorldScale(new THREE.Vector3()).x + padding,
    }));
    const arc = arcBetween(v3(start), v3(startN), v3(end), v3(b.normal), bodies, trip.side);
    if (arc.lift && Math.hypot(...arc.lift) > 0) trip.side = v3(vec(arc.lift).normalize());
    return arc;
  }

  private arrive() {
    const { modes, state, rig } = this.d;
    const trip = this.trip;
    if (!trip || modes.mode !== 'travel') return;
    this.trip = null;
    this.lastTripFuel = trip.fuel;
    this.base = trip.to;
    this.destination = null;
    state.focus = bodyIndex(trip.to.base.body);
    rig.adopt(rig.camera.position, padFrame(trip.to).center);
    if (!modes.go('docking')) return;
    this.startDock(0, trip.from.base.id);
  }

  /** A docking attempt from the approach height (pad radii). */
  private startDock(misses: number, fromId?: string) {
    const body = BODIES[bodyIndex(this.base!.base.body)];
    const startAlt = APPROACH_HEIGHT / PAD_RADIUS;
    this.lastLanding = { baseId: this.base!.base.id, gravity: body.gravity, sensitivity: this.d.state.steerSensitivity, autoLand: this.d.state.autoLand, startAlt };
    this.dock = { state: startDocking(startAlt), startAlt, params: dockingParams(body.gravity), steer: null, auto: false, misses, settle: 0, legT: 0, fromId };
  }

  private land() {
    if (!this.base || !this.d.modes.go('baseView')) return;
    const returning = this.base.base.id === 'cape' && this.dock?.fromId === 'jezero' && this.jezeroTrip;
    const returningFromMoon = this.base.base.id === 'cape' && this.dock?.fromId === 'tranquility';
    this.dock = null;
    // Hand the camera back to the rig (world-up again) where it is now.
    const { rig } = this.d;
    rig.camera.up.set(0, 1, 0);
    rig.adopt(rig.camera.position, padFrame(this.base).center);
    this.frameBase(this.base);
    if (returning) {
      const { summary, trips } = completeJezeroTrip(storage, returning, Date.now(), this.jezeroTrips);
      this.lastJezeroTrip = summary;
      this.jezeroTrips = trips;
      this.jezeroTrip = null;
    } else {
      this.d.flash(tf('landedOn', this.d.state.lang, { name: this.base.base.name[this.d.state.lang] }));
    }
    if (returningFromMoon) {
      this.lastLunarTrip = null;
      if (this.lunarTrip) {
        const { summary, trips } = completeLunarTrip(storage, this.lunarTrip, Date.now(), this.lunarTrips);
        this.lastLunarTrip = summary;
        this.lunarTrips = trips;
        this.lunarTrip = null;
      }
    }
    this.stampPassport(this.base);
    this.d.landed?.(this.base.base.id);
  }

  /** A stamp for a base you've reached (the first time only), kept on the device. */
  private stampPassport(b: BaseNode) {
    const { state } = this.d;
    const { passport, isNew } = stamp(state.passport, b.base.id, Date.now());
    if (!isNew) return;
    state.passport = passport;
    writePassport(passport);
    // After the arrival message (the HUD shows one at a time).
    setTimeout(() => (this.d.flashStamp ?? this.d.flash)(tf('newStamp', state.lang, { name: b.base.name[state.lang] })), 1600);
  }

  /** The mission HUD's numbers: fuel, distance and time left, and the base. Null outside bases and trips. */
  readout(): MissionReadout | null {
    const { modes, state } = this.d;
    const name = (b: BaseNode) => b.base.name[state.lang];
    switch (modes.mode) {
      case 'baseView':
      case 'launch':
        return this.base ? { base: name(this.base), fuel: 1, km: null, eta: null } : null; // refueled at every base
      case 'travel': {
        const trip = this.trip;
        if (!trip) return null;
        const fraction = Math.min(1, trip.elapsed / trip.seconds);
        const u = flightProgress(fraction);
        return { base: name(trip.to), fuel: fuelLeft(u, trip.fuel), km: trip.km * (1 - u), eta: Math.max(0, trip.seconds - trip.elapsed) };
      }
      case 'docking': {
        const d = this.dock;
        if (!d || !this.base) return null;
        // Hovering burns a little more, the longer (and the more tries) it takes.
        const burn = Math.min(0.1, 0.03 * (d.misses + 1 - d.state.alt / d.startAlt));
        return { base: name(this.base), fuel: Math.max(0, 1 - this.lastTripFuel - burn), km: null, eta: null };
      }
      default:
        return null;
    }
  }

  /** Arrow keys in Docking: nudge the steering point. */
  private nudge(dx: number, dy: number) {
    const d = this.dock!;
    const s = d.steer ?? { x: d.state.x / STEER_RANGE, y: d.state.z / STEER_RANGE };
    const c = (v: number) => Math.max(-1, Math.min(1, v));
    d.steer = { x: c(s.x + dx * KEY_STEP), y: c(s.y + dy * KEY_STEP) };
  }

  /**
   * BaseView with no base: the state the M-at-Jezero defect left behind. Nothing reaches it now,
   * but if anything does, recover to the overview once rather than throwing from every frame
   * (which froze the scene). Checked at the intent and frame boundaries. Returns true if it recovered.
   */
  private recoverOrphanedBaseView(boundary: 'intent' | 'frame'): boolean {
    if (this.d.modes.mode !== 'baseView' || this.base !== null) return false;
    const message = `Mission invariant: baseView without an active base (at the ${boundary} boundary); recovered to SolarView`;
    console.error(`[mission] ${message}`);
    this.d.report?.(message);
    this.release(); // horizon, countdown, destination and the clock's saved speed
    this.d.setFocus(0); // the Sun: the overview
    return true;
  }

  /** Mode-specific meanings of intents. Returns true if it took the intent. */
  handle(intent: Intent): boolean {
    if (this.recoverOrphanedBaseView('intent')) return true; // the intent only recovers: it was meant for a broken view
    const { modes, state } = this.d;
    if (intent.type === 'dismiss' && (state.passportOpen || state.menuOpen)) return false; // Esc closes the passport or menu first
    switch (modes.mode) {
      case 'solarView':
      case 'focus':
        if (intent.type === 'enterBase') {
          const id = intent.baseId ?? baseOn(BODIES[state.focus].id)?.id;
          if (id) this.enter(id);
          return true;
        }
        // Pointing at (or clicking) the planet whose card is already open: go down to its base.
        if (intent.type === 'select' && intent.bodyId && state.selected?.id === intent.bodyId) {
          const base = baseOn(intent.bodyId);
          if (base) {
            this.enter(base.id);
            return true;
          }
        }
        return false;

      case 'baseView':
        if (intent.type === 'toggleHorizon') {
          this.toggleHorizon();
          return true;
        }
        if (intent.type === 'goldenHour') {
          this.goToGoldenHour();
          return true;
        }
        if (intent.type === 'frameMoonObservation') {
          this.frameMoonObservation(intent.id);
          return true;
        }
        if (intent.type === 'frameLandmark') {
          this.frameLandmark(intent.id);
          return true;
        }
        if (intent.type === 'landmarkOverview') {
          this.landmarkOverview();
          return true;
        }
        if (this.horizon) {
          // On the ground: drag (or the open hand) looks around, zoom steps closer or back, Esc stands up.
          // With a landmark framed both orbit it, in its own zoom range (near it, the eye on the ground patch).
          const lm = this.landmarkId;
          if (intent.type === 'rotate') {
            this.horizonLooks++;
            this.horizon.yaw += intent.dx;
            this.horizon.pitch = THREE.MathUtils.clamp(this.horizon.pitch - intent.dy * 0.5, this.moonObservationId === 'pad' ? -0.7 : -0.15, 0.6);
            if (lm) {
              const r = distanceRange(lm, this.horizon.yaw);
              this.horizon.distance = THREE.MathUtils.clamp(this.horizon.distance, r.min, r.max);
            }
            return true;
          }
          if (intent.type === 'zoom') {
            this.horizonLooks++;
            const r = lm ? distanceRange(lm, this.horizon.yaw) : { min: 0.7, max: 2.3 };
            this.horizon.distance = THREE.MathUtils.clamp(this.horizon.distance * intent.factor, r.min, r.max);
            return true;
          }
          if (intent.type === 'dismiss' && !state.weightOpen) {
            this.exitHorizon();
            return true;
          }
        }
        if(this.base?.base.id==='cape'&&intent.type==='rotate') {
          this.japanYaw+=intent.dx;this.japanElevation=THREE.MathUtils.clamp(this.japanElevation+intent.dy,.3,1.35);return true;
        }
        if(this.base?.base.id==='cape'&&intent.type==='zoom'){this.japanDistance=THREE.MathUtils.clamp(this.japanDistance*intent.factor,1.25,8);return true;}
        switch (intent.type) {
          case 'next': this.cycleDestination(1); return true;
          case 'prev': this.cycleDestination(-1); return true;
          case 'chooseDestination': this.choose(intent.baseId); return true;
          case 'select':
            if (!intent.bodyId) this.startCountdown(true); // Enter: launch
            else {
              // Pointing at a body: fly to its base.
              const base = baseOn(intent.bodyId);
              if (base && base.id !== this.base?.base.id) this.choose(base.id);
              else if (!base) this.d.flash(tf('noBaseThere', state.lang, { name: BODIES[bodyIndex(intent.bodyId)].name[state.lang] }));
            }
            return true;
          case 'launch': this.startCountdown(true); return true;
          case 'countdown':
            if (intent.n === 3) this.startCountdown(false);
            return true;
          case 'enterBase':
            if (intent.baseId && intent.baseId !== this.base?.base.id) {
              this.exitHorizon();
              this.enter(baseById(intent.baseId).id);
            }
            return true;
          case 'nextMoon':
            // Only leave a base when navigation can succeed; the general handler reports no moons.
            if (nextInSystem(BODIES, state.focus) !== null) this.release();
            return false; // then the usual handler flies to the moon, or explains why it can't
          case 'dismiss':
            if (state.weightOpen) return false;
            this.leave();
            return true;
          default:
            return false;
        }

      case 'build':
        // Drag (or the open hand) pans across the base instead of turning round it.
        if (intent.type === 'rotate') {
          const k = this.buildFrame * 0.6;
          this.buildPan.x = THREE.MathUtils.clamp(this.buildPan.x - intent.dx * k * 2, -1.6, 1.6);
          this.buildPan.y = THREE.MathUtils.clamp(this.buildPan.y - intent.dy * k * 2, -1.6, 1.6);
          return true;
        }
        return false;

      case 'launch':
        if (intent.type === 'dismiss') {
          this.abort();
          return true;
        }
        if (intent.type === 'countdown') {
          const c = this.countdown;
          if (c && !c.auto && intent.n === c.count - 1) {
            c.timer = 0;
            if (intent.n === 1) this.liftoff();
            else c.count = 2;
          }
          return true;
        }
        return false;

      case 'docking':
        if (!this.dock) return false;
        switch (intent.type) {
          case 'steer': this.dock.steer = { x: intent.x, y: intent.y }; return true;
          case 'next': this.nudge(1, 0); return true;
          case 'prev': this.nudge(-1, 0); return true;
          case 'zoom':
            if (intent.source !== 'pinch') this.nudge(0, intent.factor > 1 ? 1 : -1); // ↓ toward you, ↑ away
            return true;
          case 'select': this.dock.auto = true; return true;
          case 'dismiss': this.dock.auto = true; return true; // no way back up: land
          default: return false;
        }

      case 'travel':
        if (intent.type === 'select' && this.trip) {
          this.trip.lookBack = null; // skipping skips the look-back too
          this.trip.elapsed = Math.max(this.trip.elapsed, SKIP_TO * this.trip.seconds); // Enter / the button: skip
          return true;
        }
        return false;

      default:
        return false;
    }
  }

  /** Per frame, after the scene has moved: the rocket, the countdown, and where the camera goes. */
  update(dt: number, camera: THREE.PerspectiveCamera): CameraControl {
    this.recoverOrphanedBaseView('frame');
    this.seconds += dt;
    const mode = this.d.modes.mode;
    const shown = mode === 'baseView' || mode === 'launch' || mode === 'travel' || mode === 'docking' || mode === 'build';
    if (!shown) this.freeRocket(); // nothing to show it in: free it (rebuilt when needed)
    else {
      this.checkRocket();
      this.rocket.visible = true;
      this.kit!.rocket.update(dt);
      // The rocket and its pad dust: in the base pass at a showcase base (lit by its Sun, sorted with its glass), else with the planets.
      const onBase = this.rocketOnBaseLayer;
      const dustOnBase = this.baseShadows && !!this.dustPad && !!LAYOUTS[this.dustPad.base.id] && this.d.modes.mode !== 'travel';
      const key = `${onBase}|${dustOnBase}|${this.baseShadows}|${this.stacked}`;
      if (this.kit!.layers !== key) {
        setBaseLayer(this.kit!.rocket.group, onBase);
        this.kit!.rocket.setShadows(onBase && this.baseShadows);
        setBaseLayer(this.kit!.dust.mesh, dustOnBase);
        this.kit!.layers = key;
      }
      this.updateDust(dt, camera);
    }

    if (this.countdown) {
      this.countdown.timer += dt;
      if (this.countdown.auto && this.countdown.timer >= 1) {
        this.countdown.timer = 0;
        if (this.countdown.count === 1) this.liftoff();
        else this.countdown.count = (this.countdown.count - 1) as 2 | 1;
      } else if (!this.countdown.auto && this.countdown.timer > 5) {
        this.abort(); // the hand stopped counting
      }
    }

    if (this.d.modes.mode === 'travel' && this.trip) return this.fly(dt, camera);
    this.warp.update(camera, UP, 0, dt);

    if (mode === 'docking' && this.base && this.dock) return this.docking(dt, camera);
    if (!this.base || (mode !== 'baseView' && mode !== 'launch' && mode !== 'build')) {
      this.exitHorizon();
      return null;
    }
    // The rocket stands on the pad; the camera stays on the base as its planet turns.
    const pad = padFrame(this.base);
    this.rocket.position.copy(pad.center).addScaledVector(pad.normal, pad.size * 0.02);
    this.rocket.quaternion.setFromUnitVectors(UP, pad.normal);
    this.rocket.scale.setScalar(pad.size * 0.5 * (this.horizon ? 0.3 : 1)); // from the ground it would tower over the base
    this.kit!.rocket.setLander(!this.stacked);
    this.thrust(mode === 'launch' ? 0.25 : 0, atmosphereOf(this.base.base.body));
    this.legs(this.stacked ? 0 : 1); // a stack stands on the booster; the lander on its legs
    const side = new THREE.Vector3().crossVectors(UP, pad.normal);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    // Keep framing the base as the planet's overview boost fades on the way in (the size changes).
    this.d.rig.reframe(pad.size * 0.2, pad.size * (this.base.base.id==='cape'?1.1:LAYOUTS[this.base.base.id]?.frame ?? 0.55));
    if (mode === 'baseView' && this.d.modes.mode === 'baseView' && this.baseCamera?.(dt, camera)) return 'chase';
    if (this.horizon && mode === 'baseView') return this.horizonCamera(dt, camera);
    if (mode === 'build') {
      // From above, tilted a little toward the south: the grid reads, and dragging pans across the base.
      this.exitHorizon();
      const g = this.base.group;
      g.updateWorldMatrix(true, false);
      this.d.rig.reframe(pad.size * 0.2, pad.size * this.buildFrame);
      const south = new THREE.Vector3(0, 0, 1).transformDirection(g.matrixWorld);
      this.d.rig.setViewDirection(pad.normal.clone().multiplyScalar(0.94).addScaledVector(south, 0.34));
      return { target: g.localToWorld(new THREE.Vector3(this.buildPan.x, 0, this.buildPan.y)) };
    }
    if(this.base.base.id==='cape') {
      this.japanMapCamera(camera);return 'chase';
    }else this.d.rig.setViewDirection(pad.normal.clone().multiplyScalar(0.8).addScaledVector(side.normalize(), 0.6));
    return { target: pad.center };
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

  /** Standing on the plain outside the base, eye height, looking in across it with the sky behind. */
  private horizonCamera(dt: number, camera: THREE.PerspectiveCamera): CameraControl {
    const h = this.horizon!;
    const g = this.base!.group;
    g.updateWorldMatrix(true, false);
    // The eye orbits the centre: the base origin, or a framed landmark's (the eye kept clear of the modules).
    const lm = this.landmarkId;
    if (lm) this.refitLandmark(lm, h, camera);
    const distance = lm ? clearDistance(lm, h.yaw, h.distance) : h.distance;
    const eye = this.horizonEye.set(h.centre.x + Math.cos(h.yaw) * distance, h.height, h.centre.z + Math.sin(h.yaw) * distance);
    // A framed landmark sits in the middle of what the Explore card leaves clear: the view turns that much aside.
    const clear = this.landmarkFrame?.view ?? this.moonObservationFrame?.view;
    const turn = clear ? lookTurn(clear, THREE.MathUtils.degToRad(camera.fov), camera.aspect) : null;
    let yaw = h.yaw;
    let pitch = h.pitch;
    if (this.moonObservationId === 'earth') {
      const earth = this.node('cape').body.mesh.getWorldPosition(this.moonEarth);
      this.base!.body.mesh.getWorldPosition(this.moonCentre);
      g.getWorldQuaternion(this.moonOrientation).invert();
      const direction = earth.sub(this.moonCentre).normalize().applyQuaternion(this.moonOrientation);
      yaw += Math.atan2(-direction.z, -direction.x) - TRANQUILITY_OBSERVATION_POSE.yaw;
      pitch += Math.asin(THREE.MathUtils.clamp(direction.y, -1, 1)) - TRANQUILITY_OBSERVATION_POSE.pitch;
    }
    const heading = new THREE.Vector3(-Math.cos(yaw), 0, -Math.sin(yaw));
    if (turn) heading.applyAxisAngle(UP, turn.yaw);
    heading.y = Math.tan(THREE.MathUtils.clamp(pitch + (turn?.pitch ?? 0), -1.55, 1.55));
    const look = this.horizonLook.copy(heading).add(eye);
    // Eased in the base's frame, then placed: if the planet jumps (a time jump), the view jumps with it.
    const cam = (this.horizonCam ??= { eye: eye.clone(), look: look.clone() });
    const k = this.d.reducedMotion() ? 1 : 1 - Math.exp(-dt * 4);
    cam.eye.lerp(eye, k);
    cam.look.lerp(look, k);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(g.matrixWorld);
    camera.position.copy(g.localToWorld(cam.eye.clone()));
    camera.up.copy(up);
    camera.lookAt(g.localToWorld(cam.look.clone()));
    camera.updateMatrixWorld();
    return 'chase';
  }

  /** Docking: the sim steps, the rocket hovers over the pad accordingly, the camera watches from above. */
  private docking(dt: number, camera: THREE.PerspectiveCamera): CameraControl {
    const d = this.dock!;
    const pad = padFrame(this.base!);
    const n = pad.normal;
    // A fixed frame on the pad: 'toward' (where the camera sits, behind the rocket) and 'right'.
    // The camera's up is the pad's normal, so the rocket always stands upright on screen,
    // and steering right / down moves it right / down on screen.
    const toward = landingViewDirection(this.base!, n);
    const right = new THREE.Vector3().crossVectors(n, toward).normalize();
    if (d.settle > 0) {
      d.settle -= dt; // a moment on the ground (or off the pad) before the outcome
      if (d.settle <= 0) {
        if (d.state.outcome === 'landed') this.land();
        else {
          this.startDock(d.misses + 1, d.fromId);
          this.d.flash(t('missedPad', this.d.state.lang));
        }
        if (!this.dock) {
          if(this.base?.base.id==='cape'){camera.up.copy(n);camera.updateMatrixWorld();return 'chase';}
          return { target: pad.center };
        }
      }
    } else {
      const auto = d.auto || this.d.state.autoLand;
      const target = d.steer ? { x: d.steer.x * STEER_RANGE, z: d.steer.y * STEER_RANGE } : null;
      d.state = stepDocking(d.state, dt, d.params, target, auto);
      if (d.state.outcome) d.settle = 0.8;
    }
    const s = this.dock!.state;
    // The landing legs swing out from 40% of the way down, over a second.
    const dock = this.dock!;
    if (1 - s.alt / dock.startAlt >= LEGS_AT) dock.legT += dt;
    this.legs(legDeploy(1 - s.alt / dock.startAlt, dock.legT));
    const unit = pad.size * PAD_RADIUS;
    this.rocket.position.copy(pad.center)
      .addScaledVector(right, s.x * unit)
      .addScaledVector(toward, s.z * unit)
      .addScaledVector(n, Math.max(s.alt * unit, pad.size * 0.02));
    // Leaning into the sideways motion.
    const lean = new THREE.Vector3().copy(n).addScaledVector(right, s.vx * 0.12).addScaledVector(toward, s.vz * 0.12).normalize();
    this.rocket.quaternion.setFromUnitVectors(UP, lean);
    this.rocket.scale.setScalar(pad.size * 0.5);
    this.kit!.rocket.setLander(!this.stacked);
    this.thrust(s.outcome ? 0 : 0.6, atmosphereOf(this.base!.base.body));
    this.dockCamera(camera, pad.center, n, toward, s.alt * unit, pad.size, dt);
    return 'chase';
  }

  /**
   * Behind and above the rocket, looking down at ~40° with the pad's normal as up: the
   * rocket reads upright, the pad below it. Closes in as it comes down; eases there.
   */
  private dockCamera(camera: THREE.PerspectiveCamera, pad: THREE.Vector3, n: THREE.Vector3, toward: THREE.Vector3, height: number, size: number, dt: number) {
    const look = pad.clone().addScaledVector(n, height * 0.62);
    const extent = size * 0.8 + height * 0.8;
    const distance = extent / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const goal = look.clone().addScaledVector(n.clone().multiplyScalar(0.62).addScaledVector(toward, 0.78).normalize(), distance);
    const goalQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(goal, look, n));
    const k = this.d.reducedMotion() ? 1 : 1 - Math.exp(-dt * 3);
    camera.position.lerp(goal, k);
    camera.quaternion.slerp(goalQ, k);
    camera.up.copy(n);
    camera.updateMatrixWorld();
  }

  /**
   * Pad dust: in the last second of the countdown and the first moments of liftoff (the
   * launch pad), and the last part of a landing until it settles (the landing pad). How much
   * and what colour depend on the world; none with reduced motion.
   */
  private updateDust(dt: number, camera: THREE.Camera) {
    const mode = this.d.modes.mode;
    let emit = 0;
    if (mode === 'launch' && this.countdown && this.base) {
      emit = this.countdown.count === 1 ? 1 : this.countdown.count === 2 ? 0.25 : 0;
      this.dustPad = this.base;
    } else if (mode === 'travel' && this.trip) {
      emit = Math.max(0, 1 - this.trip.elapsed / 2.5);
      this.dustPad = this.trip.from;
    } else if (mode === 'docking' && this.dock && this.base) {
      const progress = 1 - this.dock.state.alt / this.dock.startAlt;
      emit = this.dock.state.outcome ? 0.5 * (this.dock.settle / 0.8) : THREE.MathUtils.smoothstep(progress, DUST_FROM, 0.97);
      this.dustPad = this.base;
    }
    if (this.d.reducedMotion()) emit = 0;
    const pad = this.dustPad;
    const dust = pad ? dustFor(pad.base.body) : { amount: 0, color: 0 };
    this.kit!.dust.update(dt, pad ? padFrame(pad) : null, camera, emit, dust.amount, dust.color, this.night);
  }

  /** Travel: the rocket along the arc, the chase camera behind it, the warp streaks. */
  private fly(dt: number, camera: THREE.PerspectiveCamera): CameraControl {
    const trip = this.trip!;
    trip.elapsed += dt;
    const fraction = trip.elapsed / trip.seconds;
    const rocket = this.kit!.rocket;
    // Booster separation partway out; the upper stage flies on (and will land on its own legs).
    if (this.stacked && fraction >= SEPARATE_AT) {
      this.stacked = false;
      rocket.separate(this.d.reducedMotion());
      if (!this.d.reducedMotion()) trip.lookBack = 0; // a look back at the booster falling away
    }
    rocket.setLander(trip.lander);
    this.legs(trip.lander ? Math.max(0, 1 - trip.elapsed) : 0); // a lander folds its legs in the first second
    const arc = this.arc(trip);
    const u = flightProgress(fraction);
    const pos = vec(bezier(arc, u));
    const dir = vec(bezierTangent(arc, u)).normalize();
    const size = padFrame(trip.from).size;
    this.rocket.position.copy(pos);
    this.rocket.quaternion.setFromUnitVectors(UP, dir);
    this.rocket.scale.setScalar(size * 0.5);
    // Still in the launch world's air for the first moments, then vacuum: the flame turns blue-white and spreads.
    this.thrust(1, fraction < 0.08 ? atmosphereOf(trip.from.base.body) : 'none');

    // Behind and a little above the rocket, looking past it.
    const back = Math.max(0.6, size * 4);
    const up = UP.clone().addScaledVector(dir, -UP.dot(dir));
    if (up.lengthSq() < 1e-6) up.set(1, 0, 0);
    up.normalize();
    const chasePos = pos.clone().addScaledVector(dir, -back).addScaledVector(up, back * 0.35);
    // Never underground: right after liftoff "behind the rocket" points into the planet.
    for (const node of [trip.from, trip.to]) keepAbove(chasePos, node.body.mesh.getWorldPosition(new THREE.Vector3()), node.body.body.radius * node.body.tilt.scale.x * 1.06);
    // A small shake at liftoff (none with reduced motion).
    if (!this.d.reducedMotion() && trip.elapsed < SHAKE_SECONDS) {
      const a = back * 0.015 * (1 - trip.elapsed / SHAKE_SECONDS);
      chasePos.add(new THREE.Vector3(Math.sin(this.seconds * 53) * a, Math.sin(this.seconds * 47 + 1) * a, Math.cos(this.seconds * 59) * a));
    }
    const look = new THREE.Matrix4().lookAt(chasePos, pos.clone().addScaledVector(dir, back), up);
    const chaseQ = new THREE.Quaternion().setFromRotationMatrix(look);
    // Separation: beside the upper stage, looking back at the booster tumbling away, then back to the chase.
    if (trip.lookBack !== null) {
      trip.lookBack += dt;
      const w = lookBackWeight(trip.lookBack);
      if (trip.lookBack >= LOOK_BACK_SECONDS) trip.lookBack = null;
      else if (w > 0) {
        const booster = rocket.booster.getWorldPosition(new THREE.Vector3());
        const side = new THREE.Vector3().crossVectors(dir, up).normalize();
        const eye = pos.clone().addScaledVector(side, back * 0.55).addScaledVector(dir, back * 0.2).addScaledVector(up, back * 0.15);
        for (const node of [trip.from, trip.to]) keepAbove(eye, node.body.mesh.getWorldPosition(new THREE.Vector3()), node.body.body.radius * node.body.tilt.scale.x * 1.06);
        const lookBackQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(eye, booster.lerp(pos, 0.35), up));
        chasePos.lerp(eye, w);
        chaseQ.slerp(lookBackQ, w);
      }
    }
    const blend = Math.min(1, trip.elapsed / 1.2); // ease from where the camera was
    const k = blend * blend * (3 - 2 * blend);
    camera.position.lerpVectors(trip.camStart.position, chasePos, k);
    camera.quaternion.slerpQuaternions(trip.camStart.quaternion, chaseQ, k);
    // Blending two safe camera positions can still cut a chord through a planet.
    for (const node of [trip.from, trip.to]) keepAbove(camera.position, node.body.mesh.getWorldPosition(new THREE.Vector3()), node.body.mesh.getWorldScale(new THREE.Vector3()).x * 1.06);
    camera.updateMatrixWorld();
    this.warp.update(camera, dir, this.d.reducedMotion() ? 0 : warpLevel(fraction), dt);

    if (fraction >= 1) this.arrive();
    return 'chase';
  }
}

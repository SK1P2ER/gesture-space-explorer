import { attachSun } from './solar/integration';
import { createSunPanel } from './solar/focus';
import { GuidedMission } from './app/guidedMission';
// Wiring and the frame loop. What the app does lives in src/app/: the mode
// machine (modes.ts), intent handling (intentHandler.ts), photos, tracking,
// debug tools, settings and the phone info sheet.
import * as THREE from 'three';
import { initNativeNormalMap } from './native/normalMap';
import { loadCode } from './net/loadCode';
import { within } from './net/sharedLoad';
import { frameSeconds } from './app/frameLoop';
import { createIntentHandler } from './app/intentHandler';
import { Mission } from './app/mission';
import { setupDebugTools } from './app/debugTools';
import { setupInfoSheet } from './app/infoSheet';
import { modeForFocus, ModeMachine } from './app/modes';
import { boardClock, journeyOngoing, restoreClock, type Journey, type SavedTime } from './app/journey';
import { canShareFile, download, snapshot, toPng } from './ui/photo';
import { PhotoFlow } from './app/photoFlow';
import { createState } from './app/state';
import { KEYS, readJezeroCompletedAt, readJezeroVisits, resetIfAsked, storage, writeLanguage } from './app/settings';
import {readCheckpoint,writeCheckpoint} from './app/checkpoint';
import {ResumeMission} from './ui/resumeMission';
import { updateBoardingDebug } from './ui/boardingDebug';
import { StudioStage } from './scene/studioStage';
import { HandHeadroom } from './performance/handHeadroom';
import { UltraSession } from './performance/ultraSession';
import { captureUltraPhoto } from './performance/ultraCapture';
import { recordHandPresentation } from './tracking/liveDelegateScore';
import { solarSearch } from './tracking/solarPolicy';
import { handProfile } from './tracking/handProfile';
import { MobileGovernor, useMobileGovernor } from './performance/mobileGovernor';
import type { PresentationMonitor } from './performance/presentationMonitor';
import { AtlasViewClock, drawBehindAtlas } from './performance/atlasRender';
import {JapanDetail} from './scene/japanDetail';
import {LocalSpaceport} from './scene/localSpaceport';
import {ActiveVehicle} from './ui/activeVehicle';
import {JapanViewControls} from './ui/japanViewControls';
import {landingTelemetry} from './sim/landingTelemetry';
import {RuntimeMetrics} from './performance/runtimeMetrics';
import { cameraEvents } from './performance/cameraEvents';
import type { DiagnosticsContext } from './performance/diagnostics';
import { startTracking, type TrackingDeps } from './app/tracking';
import { allowCameraAtBoot, HandControl } from './app/handControl';
import { attachPageLifecycle } from './app/pageLifecycle';
import { config } from './config';
import { BODIES, reachFactor } from './data/bodies';
import { BASES, baseById, baseOn } from './data/bases';
import { GestureEngine } from './gestures/engine';
import { ExtraGestures } from './gestures/extras';
import { attachKeyboardAndMouse } from './input/keyboard';
import { HandSteeringLease, steerFromPalm } from './gestures/steer';
import { createIntentBus, type Intent } from './intents';
import { pickable } from './navigation';
import {
  AutoTier, autoStartTier, currentDevice, isMobile, nextQualitySetting, PROFILES, readAutoMemory, renderPixelRatio,
  ResolutionGovernor, saveQuality, UltraGuard, writeAutoMemory, type Quality, type QualitySetting,
} from './quality';
import { CameraRig } from './scene/cameraRig';
import type { CinematicContext, CinematicRequest, MarsCinematicDirector } from './scene/marsCinematicDirector';
import type { CinematicControls } from './ui/cinematicControls';
import { pickBody } from './scene/picking';
import { ScenePipeline } from './scene/postprocessing';
import { SolarSystem } from './scene/solarSystem';
import { MAX_TIME, MIN_TIME, SimClock } from './sim/clock';
import { linkSearch, parseDeepLink } from './app/deepLink';
import { softwareGl } from './scene/softwareGl';
import { afterStartFresh, idleAtCape, startPlan, type StartFacts } from './app/startPlan';
import { flights, readFlight } from './app/flightLink';
import { CreditsDialog } from './ui/credits';
import { DebugOverlay } from './ui/debugOverlay';
import { GestureHud } from './ui/gestureHud';
import { Hud } from './ui/hud';
import { t, tf } from './ui/i18n';
import { PlanetLabels } from './ui/labels';
import { Recorder } from './ui/recorder';
import { TimeBar } from './ui/timeBar';
import { TimeDialOverlay } from './ui/timeDial';
import { WeightPanel } from './ui/weightPanel';
import { BasePanel } from './ui/basePanel';
import { SpaceportEntry } from './ui/spaceportEntry';
import { MissionOverlay } from './ui/missionOverlay';
import { LAYOUTS, Showcases } from './scene/baseKit/showcases';
import { isOuterStation } from './data/baseLayouts/outerStations';
import { Build } from './app/build';
import type { BuildPanel } from './ui/buildPanel';
import type { BuildGrab } from './gestures/buildGrab';
import { CELL } from './sim/buildRules';
import { skyOver, type SkyReport } from './app/baseSky';
import { clockLabel, nextSetting } from './sim/localSky';
import { SKY_MOONS } from './data/skyMoons';
import { SkyLabels } from './ui/skyLabels';
import { ChromeUi } from './ui/chrome';
import { CleanView } from './ui/cleanView';
import './ui/experience.css';
import './ui/spaceLine.css';
import { applyJourneyCamera } from './scene/journeyCamera';
import { LandingGuidance } from './ui/landingGuidance';
import './ui/landingDeck.css';
import { FlightRoute } from './ui/flightRoute';
import { flightSpeed } from './ui/flightSpeed';
import { LaunchIgnition } from './scene/launchIgnition';
import { LaunchExperience } from './ui/launchExperience';
import { MissionHud } from './ui/missionHud';
import { PassportPanel, type PassportMoonShortcut } from './ui/passportPanel';
import { JezeroPostcard } from './ui/jezeroPostcard';
import { MoonPostcard } from './ui/moonPostcard';
import { CountdownGesture } from './gestures/countdown';
import { DestinationPrep, JourneyTracker, JOURNEY_ROUTE, JOURNEY_ROUTES, MOON_ROUTE, MOON_RETURN_ROUTE, RETURN_ROUTE, parseJourneySim, type JourneyPhase, type JourneyRoute } from './app/journeyStatus';
import { JourneyStatusView } from './ui/journeyStatusView';
import { JezeroPractice } from './ui/jezeroPractice';
import type { MoonObservationId } from './app/moonObservations';
import { SunsetPreview } from './app/sunsetPreview';
import { StampToast } from './app/stampToast';
import { GroundPick } from './scene/groundPick';
import { exploreClear } from './ui/exploreClear';
import { GoldenCache } from './app/goldenCache';
import { gestureMessage } from './app/gestureMessage';
import { miniMap } from './app/miniMap';
import { DestinationPreviewCamera } from './scene/destinationPreviewCamera';
import { PickerFlowController } from './app/pickerFlowController';
import type { TerminalHud } from './ui/spaceport/terminalHud';
import { localHours, presetTimes, type TimePreset } from './app/timePresets';
import { nextJezeroLandmark } from './app/jezeroLandmarks';

// ?reset (user tests): a first visit. Before anything reads what was saved (app/settings.ts).
const unreset = resetIfAsked(location.search, storage);
if (unreset !== null) history.replaceState(history.state, '', `${location.pathname}${unreset}${location.hash}`);
const state = createState();
window.addEventListener('storage', (event) => {
  if (event.storageArea === storage && (event.key === KEYS.jezeroVisits || event.key === KEYS.jezeroCompletedAt || event.key === null)) {
    state.jezeroVisits = readJezeroVisits();
    state.jezeroCompletedAt = readJezeroCompletedAt();
  }
});
const runtimeMetrics=new RuntimeMetrics();
// Compile the tiny C++ texture kernel asynchronously; the JS path remains ready
// immediately, including browsers where WebAssembly or the request is blocked.
void initNativeNormalMap();
const modes = new ModeMachine();

// ---------------------------------------------------------------- scene ----
const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
// v2.4 auto-quality: under the chosen tier's pixel-ratio cap, render resolution follows the frame
// rate (quality.ts ResolutionGovernor). Texture detail is chosen for the full ratio, so a step
// never loads or drops a texture.
const device = currentDevice();
const mobileDevice = isMobile(device);
const entryQuery = new URLSearchParams(location.search);
// Only the hand pipeline consumes the effective profile. Never enable UHD from it.
const trackerQuery = solarSearch(navigator.userAgent, location.search);
const solarMobile = mobileDevice && trackerQuery !== location.search;
const redmiLive = handProfile(navigator.userAgent, location.search).redmi;
let freshHand = false;
const uhd = new UltraSession(entryQuery.get('ultra4k'), mobileDevice,
  (navigator as Navigator & { deviceMemory?: number }).deviceMemory);
let solarUhd = false;
const adaptive = new MobileGovernor(solarMobile || (redmiLive && entryQuery.get('handWorker') === 'auto'), solarMobile);
const handHeadroom = new HandHeadroom();
const standard = new ResolutionGovernor();
const selectGovernor = () => useMobileGovernor(mobileDevice, state.qualitySetting, entryQuery) ? adaptive : standard;
let governor = selectGovernor();
let monitor: PresentationMonitor | undefined;
let forcePresent = true;
let lastStage = '';
function restartSampling() {
  uhd.stop();
  adaptive.resetTiming();
  monitor?.reset();
  forcePresent = true;
}
document.addEventListener('visibilitychange', restartSampling);
canvas.addEventListener('webglcontextrestored', restartSampling);
// v2.4 Auto (quality.ts AutoTier): capable devices get High, weak ones stay on Low, learned per device.
const newAutoTier = () => new AutoTier(autoStartTier(device), readAutoMemory(storage), { version: __APP_VERSION__, now: Date.now, remember: (m) => writeAutoMemory(m, storage) });
let autoTier = state.qualitySetting === 'auto' ? newAutoTier() : null;
if (autoTier) state.quality = autoTier.tier; // what this device learned on an earlier visit
const fullPixelRatio = () => Math.min(devicePixelRatio, PROFILES[state.quality].pixelRatio);
const pixelRatio = () => renderPixelRatio(devicePixelRatio, PROFILES[state.quality].pixelRatio, governor.scale, mobileDevice);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !redmiLive });
renderer.setPixelRatio(pixelRatio());
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = config.render.exposure;
// Shader error checks cost synchronous GPU-process round trips on each program's first use
// (~25 ms on the first bloom frame, measured). three.js recommends them for development only.
renderer.debug.checkShaderErrors = import.meta.env.DEV;

const system = new SolarSystem(BODIES, renderer, PROFILES[state.quality]);
const japanBase=system.bases.find(b=>b.base.id==='cape')!;
const japanDetail=new JapanDetail(japanBase);
const activeVehicle=new ActiveVehicle();
// The shown date: starts now, at a week per second (see sim/clock.ts).
const clock = new SimClock(Date.now());
const rig = new CameraRig(innerWidth / innerHeight);
// The overview frames Neptune's orbit; anything farther out is a zoom-out away.
const outermost = BODIES.filter((b) => b.kind === 'planet').at(-1)!;
rig.setSystemRadius(outermost.orbitRadius + outermost.radius);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
rig.reducedMotion = system.shootingStars.reducedMotion = reducedMotion.matches; // fly-ins become cuts; no shooting stars
reducedMotion.addEventListener('change', (e) => (rig.reducedMotion = system.shootingStars.reducedMotion = e.matches));
const saturnV4 = entryQuery.get('saturn') === 'v4';
const saturnV3 = saturnV4 || entryQuery.get('saturn') === 'v3';
const iceSaturn = saturnV3 || entryQuery.get('saturn') === 'v2';
const cinematicSaturn = entryQuery.get('saturn') === 'cinematic';
focusCamera(0, true);
const pipeline = new ScenePipeline(renderer, system.scene, rig.camera, config.render);
pipeline.bloomEnabled = PROFILES[state.quality].bloom;
pipeline.setSamples(PROFILES[state.quality].msaa);
const ultraGuard = new UltraGuard();
let goldenVenus: Awaited<ReturnType<typeof import('./venus').installGoldenVenus>> | undefined;
if (entryQuery.get('venus') === 'golden') {
  const venus = system.nodes.find(node => node.body.id === 'venus');
  let disposed = false;
  if (venus) void import('./venus').then(module => module.installGoldenVenus(venus)).then(effect => {
    if (disposed) effect.dispose();
    else goldenVenus = effect;
  }).catch(error => console.warn('Venus texture unavailable, keeping original appearance', error));
  if (import.meta.hot) import.meta.hot.dispose(() => { disposed = true; goldenVenus?.dispose(); });
}
type VenusModule = typeof import('./venus/v2');
let venusFocus: ReturnType<VenusModule['createVenusFocus']> | undefined;
let venusAtmosphere: Awaited<ReturnType<VenusModule['installVenusV2']>> | undefined;
const venusVersion = entryQuery.get('venus');
if (venusVersion === 'v2' || venusVersion === 'v3') {
  const venus = system.nodes.find(node => node.body.id === 'venus');
  const limit = renderer.capabilities.maxTextureSize;
  const tier = limit < 2048 || state.qualitySetting === 'low' ? 'lite'
    : mobileDevice || limit < 4096 ? 'high' : 'ultra';
  let disposed = false;
  if (venus) void (venusVersion === 'v3' ? import('./venus/v3') : import('./venus/v2')).then(async module => {
    const install = 'installVenusV3' in module ? module.installVenusV3 : module.installVenusV2;
    const effect = await install(venus, tier);
    if (disposed) return effect.dispose();
    venusAtmosphere = effect;
    venusFocus = module.createVenusFocus(rig, system.scene);
  }).catch(error => console.warn('Venus atmosphere unavailable, keeping original appearance', error));
  if (import.meta.hot) import.meta.hot.dispose(() => {
    disposed = true;
    venusFocus?.dispose();
    venusAtmosphere?.dispose();
  });
}
let saturnEffect: Awaited<ReturnType<typeof import('./saturn').installSaturn>> | undefined;

if (cinematicSaturn) {
  const saturn = system.nodes.find(node => node.body.id === 'saturn');
  const limit = renderer.capabilities.maxTextureSize;
  let disposed = false;
  if (saturn) void import('./saturn').then(module =>
    module.installSaturn(saturn, mobileDevice || limit < 4096, state.qualitySetting === 'low' || limit < 2048)
  ).then(effect => {
    if (disposed) effect.dispose();
    else saturnEffect = effect;
  }).catch(error => console.warn('Keeping original Saturn', error));
  if (import.meta.hot) import.meta.hot.dispose(() => { disposed = true; saturnEffect?.dispose(); });
}
type IceV3 = Awaited<ReturnType<typeof import('./saturn/v3').installSaturnV3>>;
let iceSystem: Awaited<ReturnType<typeof import('./saturn/v2').installSaturnV2>> | undefined;
let tourSystem: IceV3 | undefined;
if (iceSaturn) {
  const saturn = system.nodes.find(node => node.body.id === 'saturn');
  const max = renderer.capabilities.maxTextureSize;
  const tier = max < 4096 || state.qualitySetting === 'low' ? 'lite'
    : mobileDevice ? 'high' : max < 8192 || state.qualitySetting === 'high' ? 'balanced' : 'ultra';
  let disposed = false;
  if (saturn) void (saturnV4 ? import('./saturn/v4') : saturnV3 ? import('./saturn/v3') : import('./saturn/v2')).then(async module => {
    const sky = venusVersion !== 'v3' && venusVersion !== 'v2';
    if ('installSaturnV3' in module) {
      const result = await module.installSaturnV3(saturn,tier,rig,system.scene,sky);
      if (!disposed) tourSystem = result;
      return result;
    }
    return module.installSaturnV2(saturn,tier,rig,system.scene,sky);
  }).then(effect => {
    if (disposed) effect.dispose();
    else iceSystem = effect;
  }).catch(error => console.warn('Keeping original Saturn', error));
  if (import.meta.hot) import.meta.hot.dispose(() => { disposed = true; iceSystem?.dispose(); });
}
const livingSun = entryQuery.get('livingSun') === 'v6' ? attachSun(renderer, system.nodes[0], mobileDevice) : null;
const sunPanel = livingSun && createSunPanel(rig, BODIES[0].radius, () => setFocus(0), livingSun.track);
if (import.meta.hot) import.meta.hot.dispose(() => { sunPanel?.dispose(); livingSun?.dispose(); });

function resize() {
  forcePresent = true;
  if (uhd.live) {
    solarUhd = uhd.ratio(renderer, innerWidth, innerHeight) !== null;
    if (solarUhd) pipeline.bloomEnabled = false;
    uhd.apply(renderer, innerWidth, innerHeight, pixelRatio());
  } else {
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(innerWidth, innerHeight, false);
  }
  pipeline.setSize(innerWidth, innerHeight);
  rig.resize(innerWidth / innerHeight);
}
addEventListener('resize', () => { restartSampling(); resize(); });
resize();
canvas.addEventListener('webglcontextlost', () => system.suspendTextureUploads());
canvas.addEventListener('webglcontextrestored', () => system.reloadTextures());

/** Low: 1K→2K textures, no bloom, pixel ratio 1. High: 2K→4K textures, bloom, pixel ratio ≤ 2, 4× MSAA. Ultra (desktop): pixel ratio ≤ 3, 8× MSAA. */
let prewarmPending = false;
/** The Quality button (and Ultra giving way to High): a fixed tier, or Auto. */
function setQualitySetting(setting: QualitySetting) {
  state.qualitySetting = setting;
  saveQuality(setting, storage);
  governor = selectGovernor();
  autoTier = setting === 'auto' ? newAutoTier() : null;
  setQuality(autoTier ? autoTier.tier : (setting as Quality));
}
/** The tier in effect, from the setting or from Auto. */
function setQuality(quality: Quality) {
  state.quality = quality;
  pipeline.bloomEnabled = !solarUhd && PROFILES[quality].bloom;
  pipeline.setSamples(PROFILES[quality].msaa);
  if (quality === 'ultra') ultraGuard.rearm();
  restartSampling();
  governor.reset(); // a new tier starts at its full resolution
  applyBaseLighting?.();
  resize();
  system.setTiers(PROFILES[quality]);
  system.setBeltCounts(PROFILES[quality]);
  system.setSkyTier(PROFILES[quality].skyTier);
  prewarmPending = true; // compile only after this frame replaces retired scene owners
}

// While the browser is idle after startup, compile the shaders the other quality needs, so switching
// never stalls. (Safari has no requestIdleCallback: a short delay instead.)
if ('requestIdleCallback' in window) requestIdleCallback(() => { prewarmPending = true; }, { timeout: 4000 });
else setTimeout(() => { prewarmPending = true; }, 1500);

/** Focus a body: fly there, in SolarView (the Sun) or Focus mode. */
function setFocus(index: number, instant = false) {
  state.focus = (index + BODIES.length) % BODIES.length;
  modes.go(modeForFocus(state.focus));
  focusCamera(state.focus, instant);
  if (state.selected) state.selected = BODIES[state.focus];
}

/** Fit the ring span in the available viewport without moving the planet. */
function saturnExtent(extent: number) {
  return extent * (rig.camera.aspect < 1 ? .59 : .45);
}

/** Fly to a close orbit view of a body; the Sun (index 0) means the overview. */
function focusCamera(index: number, instant = false) {
  const body = BODIES[index];
  // A comet's 11 km nucleus is a speck: frame its coma instead.
  const extent = body.kind === 'comet' ? 3 : body.radius * reachFactor(body);
  const ringView = (cinematicSaturn || iceSaturn) && body.id === 'saturn';
  if (ringView) rig.setViewDirection(new THREE.Vector3(-.96, .35, -.20));
  rig.focus(body.radius, ringView ? saturnExtent(extent) : extent, index === 0, instant);
}

// -------------------------------------------------------------- intents ----
const bus = createIntentBus();
const recorder = new Recorder();
const overlay = new DebugOverlay(config, recorder, () => uhd.live && governor === adaptive, redmiLive);
const hud = new Hud(bus.emit);
setupInfoSheet(bus);
const weightPanel = new WeightPanel(bus.emit);
const gestureHud = new GestureHud();
const gestures = new GestureEngine(config.gestures, config.smoothing, (p) =>
  pickBody(system.nodes, rig.camera, p, innerWidth, innerHeight, 40, mission.pickFilter() ?? pickable(BODIES[state.focus])),
);
const extras = new ExtraGestures(config.gestures, config.smoothing); // v1.2 gestures, layered on the engine
const photo = new PhotoFlow(
  canvas,
  // The overview (Sun focused) is "Solar System".
  () => (state.focus === 0 ? { id: 'solar-system', name: t('solarSystem', state.lang) } : { id: BODIES[state.focus].id, name: BODIES[state.focus].name[state.lang] }),
  () => state.watermark,
  () => state.lang,
);

// Dev builds only: a handle for poking at the scene from the console or test scripts.
if (import.meta.env.DEV) Object.assign(window, { __app: { renderer, system, pipeline, config, rig, clock, extras, modes, get governor() { return governor; }, get autoTier() { return autoTier; }, get mission() { return mission; }, get showcases() { return showcases; }, get build() { return build; }, bus, get journey() { return { tracker: journeyTracker, prep: journeyPrep, view: journeyView, phase: journeyPhase }; } } });
const labels = new PlanetLabels();

// Mouse hover → name label (only while not dragging).
let mouseHoverId: string | null = null;
canvas.addEventListener('pointermove', (e) => {
  mouseHoverId = e.buttons ? null : pickAt(e.clientX, e.clientY);
});
canvas.addEventListener('pointerleave', () => (mouseHoverId = null));
// Docking: the mouse steers (where it is on the screen).
canvas.addEventListener('pointermove', (e) => {
  if (modes.mode === 'docking' && e.pointerType === 'mouse') bus.emit({ type: 'steer', x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 });
});


/** The body under the mouse or a tap (client pixels): planets, and the moons of the system in focus. */
function pickAt(x: number, y: number) {
  if(localSpaceport.active)return null;
  return pickBody(system.nodes, rig.camera, { x: x / innerWidth, y: y / innerHeight }, innerWidth, innerHeight, 12, mission.pickFilter() ?? pickable(BODIES[state.focus]));
}

const spaceport = new SpaceportEntry();
const localSpaceport=new LocalSpaceport((x,y)=>bus.emit({type:'steer',x,y}));
photo.captureCanvas=()=>localSpaceport.canvas??canvas;
photo.captureSubject=()=>localSpaceport.active?{id:'tanegashima-spaceport',name:{en:'Japan spaceport',my:'ဂျပန်အာကာသစခန်း',ja:'日本の宇宙港'}[state.lang]}:state.focus===0?{id:'solar-system',name:t('solarSystem',state.lang)}:{id:BODIES[state.focus].id,name:BODIES[state.focus].name[state.lang]};
// Passport stamps wait while the picker owns the screen (app/stampToast.ts). `owning` is read only when a stamp
// arrives: pickerFlow is declared further down.
const stampToast = new StampToast({ flash: (text) => gestureHud.flash(text), hideFlash: () => gestureHud.hideFlash(), owning: () => pickerFlow.owns() });
const mission = new Mission({
  state, modes, rig, clock, bases: system.bases, bodies: system.nodes, scene: system.scene, setFocus,
  flash: (text) => stampToast.plainFlash(text),
  flashStamp: (text) => stampToast.show(text),
  reducedMotion: () => reducedMotion.matches,
  goldenHour: (node) => {
    const ms = nextSetting(node.body.body, node.base.lat, node.base.lon, clock.time);
    return ms === null ? null : { ms, sun: skyOver(node, ms).local.sun };
  },
  rocketOptions: () => ({ engines: 5, textureSize: PROFILES[state.quality].kitTexture, quality: state.quality === 'low' ? 'low' : 'high', design: 'shuttle' }),
  presentLaunch: (destination, complete, cancel) => {
    spaceport.render(state.lang, state.quality === 'low', reducedMotion.matches);
    return spaceport.startLaunch(destination.base.name[state.lang], complete, cancel);
  },
  report: (message) => overlay.report(message),
  liftedOff: (from, to) => shell?.liftedOff(from, to),
  landed: (baseId) => shell?.landed(baseId),
  exploreClear: () => exploreClear(),
});
const basePanel = new BasePanel(bus.emit);
// The SPCE-LINE message follows the flight and the destination's readiness.
const journeyTracker = new JourneyTracker(JOURNEY_ROUTES);
const journeyPrep = new DestinationPrep(parseJourneySim(location.search, import.meta.env.DEV || new URLSearchParams(location.search).has('debug')));
const journeyView = new JourneyStatusView(() => {
  const route = journeyTracker.route;
  if (!route || modes.mode !== 'baseView' || mission.base?.base.id !== route.to || mission.horizon || journeyTracker.phase !== 'arrived') return;
  journeyTracker.end();
  if (route.to === 'cape') localSpaceport.enter();
  else bus.emit({ type: 'toggleHorizon' });
}, () => {
  if (journeyTracker.route?.to === 'cape' && localSpaceport.status === 'failed') localSpaceport.enter();
  journeyPrep.retry(performance.now());
}, () => {
  if (journeyTracker.phase !== 'arrived') return;
  const trip = journeyTracker.route === RETURN_ROUTE ? mission.lastJezeroTrip :
    journeyTracker.route === MOON_RETURN_ROUTE ? mission.lastLunarTrip : null;
  if (trip) passportPanel.showJourney(trip.id);
  bus.emit({ type: 'togglePassport', open: true });
}, () => {
  if (journeyTracker.phase === 'arrived' && journeyTracker.route === RETURN_ROUTE && mission.lastJezeroTrip) {
    void jezeroPostcard.open(mission.lastJezeroTrip, state.lang);
  }
}, () => {
  if (journeyTracker.phase === 'arrived' && journeyTracker.route === MOON_ROUTE && mission.guidedLunarJourney) {
    void pickerFlow.planJourney(MOON_RETURN_ROUTE, journeyView.planMoonReturn);
  }
}, () => {
  if (journeyTracker.phase !== 'arrived') return;
  journeyTracker.end();
  basePanel.showOverview();
  if (terminalHud && mission.base?.base.id === 'cape') terminalHud.focus();
  else requestAnimationFrame(() => document.querySelector<HTMLElement>('#base-tab-overview')?.focus({ preventScroll: true }));
});
const returnJourneyButton = document.createElement('button');
returnJourneyButton.type = 'button';
returnJourneyButton.id = 'plan-tanegashima-return';
returnJourneyButton.className = 'chip';
returnJourneyButton.addEventListener('click', () => void pickerFlow.planJourney(RETURN_ROUTE, returnJourneyButton));
const groundJourneyActions = document.createElement('div');
groundJourneyActions.className = 'ground-journey-actions';
const moonViewActions = document.createElement('div');
function journeyShortcut(id: string, run: (button: HTMLButtonElement) => void) {
  const button = document.createElement('button');
  button.type = 'button'; button.id = id; button.className = 'chip'; button.hidden = true;
  button.addEventListener('click', () => run(button));
  return button;
}
const planJezero = journeyShortcut('plan-jezero-journey', (button) => void pickerFlow.planJourney(JOURNEY_ROUTE, button));
const practice = new JezeroPractice(() => bus.emit({ type: 'restartTracking' }),
  () => pickerFlow.planJourney(JOURNEY_ROUTE, planJezero, { fromPractice: true }));
const guidedMoon = journeyShortcut('start-guided-moon', (button) => void pickerFlow.planJourney(MOON_ROUTE, button, { guidedMoon: true }));
const planMoon = journeyShortcut('plan-moon-journey', (button) => void pickerFlow.planJourney(MOON_ROUTE, button, { guidedMoon: false }));
const moonReturn = journeyShortcut('plan-moon-return', (button) => void pickerFlow.planJourney(MOON_RETURN_ROUTE, button));
groundJourneyActions.append(planJezero, practice.root, guidedMoon, planMoon);
moonViewActions.append(moonReturn);

const jezeroViewActions = document.createElement('div');
jezeroViewActions.append(returnJourneyButton);
let journeyPhase: JourneyPhase | null = null;
/** Reduced motion: settle the rig's framing once chrome has measured the arrival card (this frame). */
let journeyFrameCut = false;
/** While Jezero is being prepared, the ways into exploring it wait. */
const journeyBlocks = (intent: Intent) => (journeyPhase === 'preparing' || journeyPhase === 'failed') && modes.mode === 'baseView'
  && (intent.type === 'toggleHorizon' || intent.type === 'goldenHour' || intent.type === 'toggleBuild');
function updateJourney(now: number) {
  const snap = () => ({ mode: modes.mode, baseId: mission.base?.base.id ?? null, destinationId: mission.destination?.base.id ?? null,
    countdown: !!mission.countdown, presenting: mission.presentingLaunch,
    trip: mission.trip ? { from: mission.trip.from.base.id, to: mission.trip.to.base.id } : null,
    horizon: !!mission.horizon, prep: journeyPrep.state });
  const previousRoute = journeyTracker.route;
  let phase = journeyTracker.update(snap());
  const route = journeyTracker.route;
  if (phase === null || route !== previousRoute) journeyPrep.reset();
  if (route && modes.mode === 'baseView' && mission.base?.base.id === route.to) {
    if (journeyPrep.state === 'idle') {
      if (route.to === 'cape' && !localSpaceport.requested) localSpaceport.enter();
      journeyPrep.begin(now);
    }
    if (route.to === 'cape' && localSpaceport.status === 'failed') journeyPrep.fail();
    else journeyPrep.update(now, route.to === 'cape' ? localSpaceport.active : !!showcases.get(route.to));
    phase = journeyTracker.update(snap());
  }
  if (phase === 'arrived' && journeyPhase !== 'arrived') basePanel.collapse(); // the arrival card is the next step
  // The card covers part of the scene: Mars is framed in what it leaves free (chrome's covering panels, measured now
  // rather than on the next 200 ms tick). Reduced motion: a cut (settled after chrome.update below), not an eased glide.
  if ((phase === 'arrived') !== (journeyPhase === 'arrived')) { chrome.remeasure(); journeyFrameCut = reducedMotion.matches; }
  journeyPhase = phase;
  // The base panel's ways into exploring wait while Jezero is prepared (the intents are held as well: journeyBlocks).
  const hold = phase === 'preparing' || phase === 'failed';
  for (const b of document.querySelectorAll<HTMLButtonElement>('#base-panel :is(.horizon, .golden, .build)')) {
    if (hold && !b.disabled) { b.disabled = true; b.dataset.journeyHeld = ''; }
    else if (!hold && 'journeyHeld' in b.dataset) { b.disabled = false; delete b.dataset.journeyHeld; }
  }
  const host = document.querySelector<HTMLElement>('#spaceport-view[open][data-purpose="mission"]');
  const focusFree = !checkpointPending && !state.menuOpen && !state.passportOpen && !state.weightOpen && !document.querySelector('dialog[open]') && !pickerFlow.owns();
  journeyView.render(phase, state.lang, host, focusFree, now, route ?? undefined, {
    jezero: phase === 'arrived' && route === RETURN_ROUTE ? mission.lastJezeroTrip : null,
    moon: phase === 'arrived' && route === MOON_RETURN_ROUTE ? mission.lastLunarTrip : null,
    arrivalCovered: pickerFlow.owns() || basePanel.expandedSheet,
    stampedAt: route ? state.passport[route.to] : undefined,
    passportOpen: state.passportOpen,
    canPlanMoonReturn: phase === 'arrived' && route === MOON_ROUTE && mission.guidedLunarJourney && canPlanJourney(MOON_RETURN_ROUTE),
  });
}
/** Set while the saved-mission offer is unanswered: true refuses an intent that would start, redirect or replace a journey. */
let missionLocked:((intent:Intent)=>boolean)|null=null;
const japanViewControls=new JapanViewControls(()=>{if(mission.base?.base.id!=='cape'){if(missionLocked?.({type:'enterBase',baseId:'cape'}))return;mission.enter('cape');}localSpaceport.enter();},()=>localSpaceport.leave(),()=>localSpaceport.active?localSpaceport.reset():mission.resetJapanView());
spaceport.root.prepend(japanViewControls.root);
// The launch preview covers the ground view: hand its camera back as it was when the preview closes.
spaceport.groundView={save:()=>localSpaceport.viewPose(),restore:(pose)=>localSpaceport.restoreView(pose as ReturnType<LocalSpaceport['viewPose']>)};
if (import.meta.env.DEV) Object.assign((window as unknown as { __app: object }).__app, { spaceport,japanDetail,localSpaceport,runtimeMetrics,state });
const missionOverlay = new MissionOverlay(bus.emit);
missionOverlay.onPlanJezeroReturn = (button) => void pickerFlow.planJourney(RETURN_ROUTE, button, { fromExplore: true });
missionOverlay.onPlanLunarReturn = (button) => void pickerFlow.planJourney(MOON_RETURN_ROUTE, button, { fromExplore: true });
const missionHud = new MissionHud();
const showcases = new Showcases(system.bases);
const earthSurface = system.nodes[BODIES.findIndex(body => body.id === 'earth')].mesh;
showcases.earthMap = () => (earthSurface.material as THREE.MeshStandardMaterial).map ?? null;
// v2.3: the base's own Sun; its shadow map is drawn only when something changes (BaseLighting).
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
const applyBaseLighting = () => {
  const q = state.quality;
  showcases.lighting = { shadows: q !== 'low', shadowSize: q === 'ultra' ? 4096 : 2048, envSize: q === 'ultra' ? 128 : 64 };
  showcases.textureSize = PROFILES[q].kitTexture;
  mission.baseShadows = q !== 'low';
};
applyBaseLighting();
showcases.rocketAt = (id) => {
  if (mission.base?.base.id !== id || !mission.rocketOnBaseLayer) return null;
  const g = mission.base.group;
  return g.worldToLocal(mission.rocket.getWorldPosition(new THREE.Vector3()));
};
const skies = new Map<string, SkyReport>();
const skyLabels = new SkyLabels();

// ------------------------------------------------------------ building (?flags=build) ----
// The bare address opens at the spaceport. Any parameter (the address bar always names a language) opens what it names.
// Where the processor draws the picture, the city would take seconds a frame: there the app starts at the solar system as before.
const cityTooHeavy = softwareGl(renderer.getContext());
const bareAddress = !location.search && !cityTooHeavy;
if (bareAddress) history.replaceState(history.state, '', `${location.pathname}?base=tanegashima&site=ground${location.hash}`);
const FLAGS = new Set((entryQuery.get('flags') ?? '').split(',').filter(Boolean));
// The combined AstroLife/Guided URL opens the passenger prototype directly.
const shellCode = FLAGS.has('astrolife') && !FLAGS.has('guided') ? await import('./shell/shell') : null;
// Code that only ?flags=cinematic or ?flags=build uses loads only with its flag (v2.5): visitors never download it.
// Without the flag, a stand-in does what the real object does until that feature is used: nothing.
// (Without either flag nothing is awaited here.)
const [cinematicCode, buildCode] = FLAGS.has('cinematic') || FLAGS.has('build') ? await Promise.all([
  FLAGS.has('cinematic') ? Promise.all([import('./scene/marsCinematicDirector'), import('./ui/cinematicControls')]) : null,
  FLAGS.has('build') ? Promise.all([import('./ui/buildPanel'), import('./gestures/buildGrab')]) : null,
]) : [null, null];
// The bus delivers the same intent object synchronously. Remember only the
// target installed by hand input, so losing tracking never cancels a key or drag.
const handSteering = new HandSteeringLease();
let handIntent: Intent | null = null;
// Both flags are required; the normal Explorer and bare / retain their controls.
const guided = FLAGS.has('astrolife') && FLAGS.has('guided') ? new GuidedMission((intent) => {
  if (intent.type === 'steer') handIntent = intent;
  bus.emit(intent);
}, () => ({
  mode:modes.mode, base:mission.base?.base.id ?? null, lang:state.lang,
  blocked:checkpointPending || spaceport.active || state.menuOpen || state.passportOpen || state.weightOpen || !!document.querySelector('dialog[open]'),
  sensitivity:state.steerSensitivity,
})) : null;
if (import.meta.env.DEV) Object.assign((window as unknown as {__app:object}).__app, {guided});
// ---------------------------------------------- 3D destination picker ----
// The Tanegashima ground link includes the picker. Other entries can opt in with ?flags=picker3d.
const entryBase = entryQuery.get('base')?.toLowerCase();
const tanegashimaGroundEntry = entryQuery.get('site') === 'ground' && (entryBase === 'tanegashima' || entryBase === 'cape');
// Tanegashima 2127 is the port of the app. ?flags=spaceport2126 opens the earlier redesign, ?flags=spaceport2125 the authored port,
// which also stays where there is no graphics card.
const spaceport2126 = FLAGS.has('spaceport2126') && !FLAGS.has('spaceport2127') && !shellCode && !guided;
const spaceport2127 = !spaceport2126 && (FLAGS.has('spaceport2127') || (!FLAGS.has('spaceport2125') && !cityTooHeavy)) && !shellCode && !guided;
/** Either redesign: they share the terminal HUD and a sky that follows the Sun. */
const newPort = spaceport2126 || spaceport2127;
// A download that never answers must leave the authored port time to open.
// Tanegashima 2127 brings a whole city, so it may take longer; its files are kept between the ground view and the launch.
if (spaceport2127) localSpaceport.loadDesign = spaceport.loadDesign = (signal: AbortSignal, onFile?: () => void) => within(40_000, signal, (end) => loadCode(() => import('./scene/spaceport2127')).then(({ openCity }) => openCity(state.quality === 'low', end, onFile)));
else if (spaceport2126) localSpaceport.loadDesign = spaceport.loadDesign = (signal) => within(8000, signal, () => loadCode(() => import('./scene/spaceport')));
if (spaceport2127) spaceport.useSimple = () => localSpaceport.simple;
const planetarium = !shellCode && !guided && FLAGS.has('planetarium') && !FLAGS.has('studio');
const pickerEnabled = !shellCode && (planetarium || FLAGS.has('picker3d') || (tanegashimaGroundEntry && !guided));
/**
 * The picker and free mode's screen flow, with their state (app/pickerFlowController.ts). What main.ts declares
 * further down reaches it as getters and callbacks, read only when used.
 */
const pickerFlow = new PickerFlowController({
  mobileDevice, planetarium, pickerEnabled, guided, state, modes, mission, spaceport, localSpaceport, system,
  checkpointPending: () => !!checkpointPending, buildActive: () => build.active, cinematicActive: () => cinematic.active,
  previewCamera: () => previewCamera, photoMode: () => document.body.classList.contains('photo-mode'),
  emit: (intent) => bus.emit(intent), saveCheckpoint: () => saveCheckpoint(), flash: (text) => gestureHud.flash(text),
  canPlanJourney: (route, fromExplore) => canPlanJourney(route, fromExplore),
  practiceReady: () => practiceOwns() && practice.readyToConfirm,
  loadView: () => loadCode(() => import('./ui/destinationPickerView')),
  viewport: () => ({ width: innerWidth, height: innerHeight }),
  dev: import.meta.env.DEV ? (exposed) => Object.assign((window as unknown as { __app: object }).__app, exposed) : undefined,
});
addEventListener('resize', () => pickerFlow.picker?.logic.setViewport(innerWidth, innerHeight));
// Tanegashima 2126: the terminal HUD replaces the ground view's cards. If it cannot load, they simply stay.
let terminalHud: TerminalHud | null = null;
if (newPort) void loadCode(() => import('./ui/spaceport/terminalHud')).then(({ TerminalHud }) => {
  terminalHud = new TerminalHud({
    startJourney: (button) => void pickerFlow.planJourney(JOURNEY_ROUTE, button),
    openFlight: (number, button) => {
      const route = flights.find((f) => f.number === number)?.route;
      if (route) void pickerFlow.planJourney(route, button, route === MOON_ROUTE ? { guidedMoon: false } : {});
    },
    goTo: (view) => localSpaceport.goTo(view, reducedMotion.matches),
    openPassport: () => bus.emit({ type: 'togglePassport', open: true }),
    openSettings: () => bus.emit({ type: 'toggleMenu', open: true }),
  });
}).catch((error: unknown) => console.warn('Terminal HUD unavailable; the base panel stays', error));
/**
 * SPIKE (?flags=picker3d,studio): free mode's screens 2–3 are drawn as a studio of their own (scene/studioStage.ts) by
 * this renderer in this loop, instead of the solar-system scene. Without the flag nothing below is created or changed.
 */
const studioStage = FLAGS.has('picker3d') && FLAGS.has('studio') ? new StudioStage() : null;
if (import.meta.env.DEV && studioStage) Object.assign((window as unknown as { __app: object }).__app, { studio: studioStage });
// The destination preview camera (scene/destinationPreviewCamera.ts); inspecting is the picker flow's.
const previewCamera = planetarium ? new DestinationPreviewCamera(new CameraRig(innerWidth / innerHeight)) : null;
/**
 * Hiding is not pausing: while screens 2–3 hide the time pill, time runs on as before, and Pause / Resume stays one
 * tap away in Settings (the same togglePause the time bar and Space send). Flag on only.
 */
const menuPause = pickerFlow.flow ? (() => {
  const b = document.createElement('button');
  b.id = 'menu-pause'; b.type = 'button';
  b.addEventListener('click', () => bus.emit({ type: 'togglePause' }));
  document.querySelector('#footer-menu .settings-options')?.prepend(b);
  return b;
})() : null;
const PAUSE_WORDS = { en: 'Pause', my: 'ရပ်ရန်', ja: '一時停止' } as const;
const FLOW_CHOOSE_WORDS = { en: '🪐 Choose a destination', my: '🪐 သွားမည့်နေရာ ရွေးရန်', ja: '🪐 行き先を選ぶ' } as const;
const FLOW_VIEW_WORDS = { en: '🧭 View journey', my: '🧭 ခရီးစဉ်ကြည့်ရန်', ja: '🧭 旅程を確認' } as const;
const RESUME_WORDS = { en: 'Resume', my: 'ပြန်စရန်', ja: '再開' } as const;
if (pickerEnabled) {
  if (guided) guided.palmSelects = false;
  void pickerFlow.load().catch(console.error);
}
// Every route into countdown hands input to the mission immediately, even between rendered frames.
const ignition = new LaunchIgnition(system.scene);
const launchExperience = new LaunchExperience();
const landingGuide = new LandingGuidance();
document.querySelector('#mission-hud')!.append(landingGuide.root);
const flightRoute = new FlightRoute();
document.body.append(flightRoute.root);
let boardingFlight = false;
modes.onChange((to) => {
  const arrived = boardingFlight && to === 'baseView' && mission.dock?.state.outcome === 'landed';
  if (to === 'launch') {
    boardingFlight = pickerFlow.flow?.screen === 'confirm' && !!pickerFlow.picker?.view.usesAtlas &&
      !planetarium && !guided?.session.active;
  } else if (to !== 'travel' && to !== 'docking') boardingFlight = false;
  if (to !== 'baseView') terminalHud?.collapse();
  document.body.classList.toggle('sl-landing', boardingFlight && to === 'docking');
  document.body.classList.toggle('sl-arrival', arrived);
  document.body.classList.toggle('sl-launch', boardingFlight && to === 'launch');
  document.body.classList.toggle('sl-travel', boardingFlight && to === 'travel');
  pickerFlow.launchStarted(to);
});
const jezeroLandmarksComplete = () => nextJezeroLandmark(state.jezeroVisits) === undefined;
function canPlanJourney(route: JourneyRoute, fromExplore = false) {
  return !shellCode && !guided?.session.active && !checkpointPending && !spaceport.active && !!mission.horizon === fromExplore &&
    modes.mode === 'baseView' && mission.base?.base.id === route.from && !pickerFlow.flowOpen() && !build.active && !cinematic.active &&
    !cinematicRequest && !state.menuOpen && !state.passportOpen && !state.weightOpen &&
    (!fromExplore || route !== RETURN_ROUTE || jezeroLandmarksComplete());
}

const practiceAvailable = () => canPlanJourney(JOURNEY_ROUTE) && !photo.pending && !document.body.classList.contains('clean-view');
const practiceOwns = () => practiceAvailable() && practice.visible;

/** One detection while the picker owns input: 👆 focus and selection, 👍 confirmation (Guided confirms itself). */
function pickerObserve(t: number) {
  const o = gestures.lastObs;
  let pointer = gestures.ui.pointer;
  // Show the mirrored fingertip immediately. Only a confirmed point can scan.
  let previewPoint: { x: number; y: number } | undefined;
  if (o?.indexTip && pickerFlow.picker?.view.atlas.root.hidden === false) {
    const margin = config.gestures.pointerMargin;
    const axis = (x: number) => Math.max(0, Math.min(1, (x - margin) / (1 - 2 * margin)));
    previewPoint = { x: axis(o.indexTip.x), y: axis(o.indexTip.y) };
    pointer = pointer && o.pose === 'point' ? previewPoint : null;
  }
  const action = pickerFlow.observe({ t, boardingThumb: o?.boardingThumb, pose: gestures.ui.pose, rawPose: o?.pose, pointer, previewPoint, palmX: o?.center?.x, thumbsUp: !!o?.thumbsUp, hand: !!o });
  const logic = pickerFlow.picker?.logic;
  if (logic?.boardingActive) updateBoardingDebug({
    pose: o?.pose ?? 'none', hand: !!o, raw: !!o?.thumbsUp, strict: !!o?.boardingThumb,
    waiting: logic.boarding.waiting, progress: logic.boarding.progress,
  });
  return action;
}
type Director = Pick<MarsCinematicDirector, 'active' | 'animating' | 'selected' | 'eye' | 'validate' | 'start' | 'update' | 'cancel' | 'dispose'>;
/** Never started, so never active: what the real director is without ?flags=cinematic. */
const idleDirector: Director = {
  active: false, animating: false, selected: null, eye: new THREE.Vector3(),
  validate() {}, start: () => false, update: () => false, cancel() {}, dispose() {},
};
const cinematic: Director = cinematicCode ? new cinematicCode[0].MarsCinematicDirector(rig.camera) : idleDirector;
let cinematicRequest: CinematicRequest | null = null;
const cinematicContext = (): CinematicContext | null => {
  const base = mission.base, owner = showcases.get('jezero'), landing = showcases.landingAt('jezero');
  return base?.base.id === 'jezero' && modes.mode === 'baseView' && owner && landing
    ? { base, owner, landing, mode: modes.mode, horizon: !!mission.horizon, quality: state.quality } : null;
};
const cancelCinematic = () => { cinematicRequest = null; cinematic.cancel(); };
/** Without the flag the panel is never shown (cinematicAvailable), so it needn't exist: a hidden, empty stand-in. */
const noControls: Pick<CinematicControls, 'root' | 'render' | 'dispose'> = { root: Object.assign(document.createElement('details'), { hidden: true }), render() {}, dispose() {} };
const cinematicControls: Pick<CinematicControls, 'root' | 'render' | 'dispose'> = !cinematicCode ? noControls : new cinematicCode[1].CinematicControls((request) => {
  if (!FLAGS.has('cinematic') || !cinematicContext()) return;
  cancelCinematic();
  if (request === 'panorama') mission.goToGoldenHour();
  else if (mission.horizon) mission.exitHorizon();
  cinematicRequest = request;
}, cancelCinematic);
function updateDestinationCamera(dt: number) {
  const id = planetarium && !pickerFlow.guidedStep() && pickerFlow.owns() ? pickerFlow.selected() : null;
  const site = id ? system.bases.find((node) => node.base.id === id) : undefined;
  const frame = { site, inspecting: pickerFlow.inspecting, camera: rig.camera, reducedMotion: reducedMotion.matches, width: innerWidth, height: innerHeight,
    origin: () => mission.base!.group.getWorldPosition(new THREE.Vector3()) };
  if (!previewCamera?.update(dt, frame)) {
    pickerFlow.previewEnded();
    return false;
  }
  return true;
}

mission.baseCamera = (dt) => {
  const owned = cinematic.update(dt, reducedMotion.matches, clock.paused, rig.viewInsets);
  if (owned && mission.horizon) mission.horizonEye.copy(cinematic.eye);
  return owned || updateDestinationCamera(dt);
};
if (import.meta.env.DEV) Object.assign((window as unknown as { __app: object }).__app, { cinematic });
attachPageLifecycle({
  suspend: () => { saveCheckpoint();cancelCinematic(); spaceport.close(); },
  // Keep the controls/listeners, but resume in manual mode rather than restoring a stale camera lease.
  // TrackingSession stops on every pagehide and whenever the page is hidden; pageshow deliberately never reopens the camera.
  resume: cancelCinematic,
  dispose: () => { terminalHud?.dispose(); ignition.dispose(); guided?.dispose(); journeyView.dispose(); saveCheckpoint();localSpaceport.dispose();japanViewControls.dispose();japanDetail.dispose();cancelCinematic(); cinematic.dispose(); cinematicControls.dispose(); spaceport.dispose(); },
});
showcases.operationsEnabled = FLAGS.has('operations');
showcases.operationsAt = (id) => {
  if ((mission.trip?.to.base.id === id && modes.mode === 'travel') ||
    (mission.base?.base.id === id && modes.mode === 'docking')) return 'landing';
  if (mission.base?.base.id !== id) return 'standby';
  return modes.mode === 'build' ? 'maintenance' : modes.mode === 'baseView' ? 'active' : 'standby';
};
const buildSite = () => mission.base?.base.id === 'jezero' ? { id: 'jezero', layout: LAYOUTS.jezero } : null;
const groundPick = new GroundPick();
/** A screen point (0–1) → the base's ground there, in base units (the curved ground, to within a hair: scene/groundPick.ts). */
function groundAt(x: number, y: number): [number, number] | null {
  const b = mission.base;
  if (!b) return null;
  return groundPick.at(b.group, rig.camera, x, y);
}
const build = new Build({
  state, modes, site: buildSite, groundAt,
  sol: () => (buildSite() ? skyOver(mission.base!, clock.time).sol : null),
  flash: (text) => gestureHud.flash(text),
  enabled: FLAGS.has('build'),
});
// Without ?flags=build, Build mode can't start: its panel stays hidden and nothing is ever grabbed.
const buildPanel: Pick<BuildPanel, 'render'> = buildCode ? new buildCode[0].BuildPanel(bus.emit) : { render() {} };
// The panel's size frames the Build camera. Observed rather than measured in the loop, where reading
// it straight after the panels' DOM writes forced a synchronous layout every frame.
let buildPanelSize = { width: 0, height: 0 };
new ResizeObserver(([entry]) => {
  const [box] = entry.borderBoxSize;
  buildPanelSize = { width: box.inlineSize, height: box.blockSize };
}).observe(document.querySelector('#build-panel')!);
const coarsePointer = matchMedia('(pointer: coarse)');
const buildGrab: Pick<BuildGrab, 'update' | 'reset'> = buildCode ? new buildCode[1].BuildGrab() : { update: () => [], reset() {} };
showcases.buildAt = (id) => {
  const site = buildSite();
  if (!site || site.id !== id) return null;
  const placed = build.placed(site.id, site.layout);
  const ghost = build.active ? build.ghost() : null;
  const preview = build.active ? build.preview() : null;
  return {
    placed, version: build.version,
    guides: build.active ? { layout: site.layout, placed, version: build.version, held: ghost?.item ?? null, cursor: build.cursor, ok: !preview?.blocked } : null,
  };
};
// The mouse in Build mode: hover shows what would go there; a click places it (a tap on a phone
// previews first, a second tap on the same cell places); press on a module and drag to move it.
const screen = (x: number, y: number) => ({ x: x / innerWidth, y: y / innerHeight });
const buildPointer = {
  down(x: number, y: number) {
    if (!build.active) return false;
    bus.emit({ type: 'buildCursor', ...screen(x, y) });
    if (!build.cursor || build.ghost()) return false; // empty ground: a drag pans, a click places (below)
    bus.emit({ type: 'buildGrab' });
    return true;
  },
  move: (x: number, y: number) => bus.emit({ type: 'buildCursor', ...screen(x, y) }),
  up: () => bus.emit({ type: 'buildDrop' }),
  click(x: number, y: number) {
    if (!build.active) return false;
    bus.emit({ type: 'buildCursor', ...screen(x, y) });
    const same = build.chosenBefore && build.cursor && build.chosenBefore[0] === build.cursor[0] && build.chosenBefore[1] === build.cursor[1];
    if (same && build.ghost()) {
      bus.emit({ type: 'buildGrab' });
      bus.emit({ type: 'buildDrop' });
    }
    return true;
  },
};
canvas.addEventListener('pointermove', (e) => {
  if (build.active && e.pointerType === 'mouse' && !e.buttons) bus.emit({ type: 'buildCursor', ...screen(e.clientX, e.clientY) });
});
const chrome = new ChromeUi(bus.emit, rig, state);
const cleanView = new CleanView(bus.emit, (active) => {
  system.setCleanView(active);
  if (active) rig.setInsets({ top: 0, right: 0, bottom: 0, left: 0 });
});
const header = document.querySelector<HTMLElement>('header.hud')!;
const updateHeaderSize = () => document.documentElement.style.setProperty('--header-bottom', `${Math.ceil(header.getBoundingClientRect().bottom)}px`);
// Updating the inset resizes panels watched by the picker. Write it after
// this observer delivery so those panels cannot invalidate the same batch.
new ResizeObserver(() => requestAnimationFrame(updateHeaderSize)).observe(header);
addEventListener('resize', updateHeaderSize);
bus.on(() => chrome.input()); // any intent (a gesture too) wakes the UI
// Near-sunset preview (sunsetPreview.ts): the clock just before a near-sunset action, read again after it is handled.
const sunsetPreview = new SunsetPreview();
// Explore's Landmarks (jezeroLandmarks.ts): a framed landmark sits in the part of the view the Explore card leaves clear
// (below it on phones and desktop, left of it in short landscape). The mission measures it once when a landmark is framed
// and again only when the viewport changes shape (never on the card's own changes). The landmark intents
// reach the mission like toggleHorizon (intentHandler passes them on); they move only the camera, never the clock.
// ui/exploreClear.ts measures the clear part.
let sunsetBefore: number | null = null;
bus.on((intent) => { if (intent.type === 'goldenHour') sunsetBefore = clock.time; });
const jezeroPostcard = new JezeroPostcard();
const moonPostcard = new MoonPostcard();
let moonPostcardRequest: MoonObservationId | null = null;
let moonPassportOrigin: PassportMoonShortcut | null = null;

function canExploreFromPassport() {
  return (modes.mode === 'solarView' || modes.mode === 'focus' || modes.mode === 'baseView') &&
    !mission.countdown && !checkpointPending && !guided?.session.active && !shell?.isOpen && !bookedJourney &&
    !pickerFlow.flowOpen() && !spaceport.active && !cinematic.active && !cinematicRequest &&
    !photo.pending && !journeyBlocks({ type: 'toggleHorizon' });
}

function exploreFromPassport(baseId: 'jezero' | 'tranquility', openView: () => boolean, focusId: string) {
  if (!state.passportOpen || !canExploreFromPassport()) return false;
  if (mission.base?.base.id !== baseId) {
    if (mission.base) mission.leave();
    localSpaceport.map();
    mission.enter(baseId);
  }
  if (!openView()) return false;
  journeyTracker.end();
  bus.emit({ type: 'togglePassport', open: false });
  saveCheckpoint();
  requestAnimationFrame(() => document.getElementById(focusId)?.focus({ preventScroll: true }));
  return true;
}

const passportPanel = new PassportPanel(bus.emit, (id) => {
  if (state.passport.jezero !== undefined) exploreFromPassport('jezero', () => mission.openJezeroExplore(id), 'scene');
}, (trip) => void jezeroPostcard.open(trip, state.lang), (shortcut) => {
  if (exploreFromPassport('tranquility', () => mission.openMoonExplore(shortcut.observation), 'moon-observation-' + shortcut.observation)) {
    moonPassportOrigin = shortcut;
  }
});
missionOverlay.onReturnToPassport = () => {
  if (!moonPassportOrigin || mission.base?.base.id !== 'tranquility' || !mission.horizon || state.passportOpen) return;
  passportPanel.showMoonShortcut(moonPassportOrigin);
  bus.emit({ type: 'togglePassport', open: true });
};
missionOverlay.onMoonPostcard = () => {
  if (mission.base?.base.id === 'tranquility' && mission.horizon && !state.passportOpen && !photo.pending) {
    moonPostcardRequest = mission.moonObservation;
  }
};
const countdownGesture = new CountdownGesture();
if (saturnV3) bus.on(intent => {
  if (intent.type === 'rotate' || intent.type === 'zoom') tourSystem?.stop();
});
bus.on(createIntentHandler({ state, modes, rig, clock, overlay, gestureHud, photo, mission, build, setFocus,
  beforeMission: (intent) => {
    if (missionLocked?.(intent)) return true;
    if (journeyBlocks(intent)) return true;
    if (guided?.intercept(intent)) return true;
    if (pickerFlow.intercept(intent)) return true;
    if (spaceport.active) return true;
    // A destination gesture must not change the next trip behind a hidden base panel.
    if (journeyTracker.phase === 'arrived' && !journeyView.card.hidden &&
        (intent.type === 'next' || intent.type === 'prev' || intent.type === 'chooseDestination')) {
      journeyTracker.end();
    }
    if(localSpaceport.active) {
      if(intent.type==='select'&&intent.bodyId)return true;
      if((modes.mode==='baseView'||modes.mode==='launch')&&intent.type==='rotate'){localSpaceport.rotate(intent.dx,intent.dy);return true;}
      if((modes.mode==='baseView'||modes.mode==='launch')&&intent.type==='zoom'){localSpaceport.zoom(intent.factor);return true;}
      if(modes.mode==='baseView'&&intent.type==='dismiss'&&!state.menuOpen&&!state.passportOpen&&!state.weightOpen){localSpaceport.leave();return true;}
    }
    if (!cinematic.active && !cinematicRequest) return false;
    if (intent.type === 'dismiss' && (state.menuOpen || state.passportOpen || state.weightOpen)) return false;
    const release: readonly Intent['type'][] = ['rotate', 'zoom', 'dismiss', 'next', 'prev', 'nextMoon', 'select',
      'enterBase', 'chooseDestination', 'launch', 'countdown', 'toggleBuild', 'toggleHorizon', 'goldenHour',
      'toggleWeightPanel', 'toggleMenu', 'togglePassport', 'toggleHelp', 'toggleTimeBar', 'timeJump', 'timeNow'];
    if (!release.includes(intent.type)) return false;
    cancelCinematic();
    return intent.type === 'dismiss' && intent.what !== 'info';
  },
}));
// After the handler: a near-sunset action that moved the clock starts (or continues) a preview; a manual time change
// (timeNow, timeJump) discards it. Speed and pause keep it.
bus.on((intent) => {
  if (intent.type === 'goldenHour' && sunsetBefore !== null) {
    sunsetPreview.sunsetApplied(sunsetBefore, clock.time, mission.base?.base.id ?? null);
    sunsetBefore = null;
  } else sunsetPreview.intent(intent.type);
  // Leaving Explore (or the base) clears the session at once, not on the next frame's sync: nothing can read a stale
  // Restore in between.
  sunsetPreview.sync(modes.mode === 'baseView' && !!mission.horizon, mission.base?.base.id ?? null);
});

for (const [id, intent] of [
  ['#photo', { type: 'photo' }],
  ['#watermark', { type: 'toggleWatermark' }],
  ['#true-scale', { type: 'toggleTrueScale' }],
  ['#weight', { type: 'toggleWeightPanel' }],
] as const) {
  document.querySelector<HTMLButtonElement>(id)!.addEventListener('click', (e) => {
    bus.emit(intent);
    (e.currentTarget as HTMLElement).blur(); // keep Space / Enter for the scene
  });
}
document.querySelector<HTMLButtonElement>('#quality')!.addEventListener('click', (e) => {
  setQualitySetting(nextQualitySetting(state.qualitySetting, mobileDevice));
  (e.currentTarget as HTMLElement).blur(); // keep Space / Enter for the scene
});

const timeBar = new TimeBar(bus.emit);
// Jezero time presets (timePresets.ts, sunsetPreview.ts): Day / Golden Hour / Night jump the existing clock to moments
// of Jezero's local day, anchored to the time saved before the first preset (so switching never drifts). Only the
// clock moves: the camera pose, pause and speed stay (clock.jumpTo keeps them); the lighting follows the time.
const presetSite = () => {
  const b = mission.base;
  return b && b.base.id === 'jezero' && modes.mode === 'baseView' && mission.horizon ? { body: b.body.body, lat: b.base.lat, lon: b.base.lon, id: b.base.id } : null;
};
missionOverlay.onPreset = (preset: TimePreset) => {
  const site = presetSite();
  if (!site) return;
  const before = clock.time;
  const times = presetTimes(site, sunsetPreview.state?.original ?? before);
  const to = times[preset];
  if (to === null) { gestureHud.flash(t('noSunset', state.lang)); return; } // no sunset soon: the existing message
  clock.jumpTo(to);
  sunsetPreview.presetApplied(preset, before, clock.time, site.id);
  missionOverlay.announceTime(tf('presetApplied', state.lang, { preset: t(`preset.${preset}`, state.lang), time: clockLabel(localHours(site, clock.time)) }));
};
/** Is there a Golden Hour for the sol of `anchor`? Cached per base and local hour (app/goldenCache.ts). */
const goldenCache = new GoldenCache();
// Restore previous time: back to the saved original, still exploring; focus stays in the time group.
missionOverlay.onRestore = () => {
  const to = sunsetPreview.restore();
  if (to === null) return;
  clock.jumpTo(to);
  missionOverlay.announceTime(t('timeRestored', state.lang));
  missionOverlay.focusPreset();
};
if (import.meta.env.DEV) Object.assign((window as unknown as { __app: object }).__app, { exploreClear, sunsetPreview, presetTimes: (ms?: number) => { const s = presetSite(); return s ? presetTimes(s, ms ?? sunsetPreview.state?.original ?? clock.time) : null; } });
const timeDial = new TimeDialOverlay();
photo.toast.shareButton.addEventListener('click', () => bus.emit({ type: 'sharePhoto' }));
photo.toast.saveButton.addEventListener('click', () => bus.emit({ type: 'savePhoto' }));
attachKeyboardAndMouse(canvas, bus, config, pickAt, buildPointer);

const performanceView = entryQuery.get('debug') === 'performance';
const debugUrl = entryQuery.has('debug') && !performanceView;
let auditIntent: ((t: number, gesture: string) => void) | undefined;
const handAudit = performanceView && entryQuery.get('handAudit') === '1';
if (performanceView) {
  void Promise.all([import('./performance/presentationMonitor'), import('./performance/dashboard')])
    .then(async ([metrics, ui]) => {
      monitor = new metrics.PresentationMonitor(new ui.PerformanceDashboard());
      if (handAudit) {
        (await import('./performance/handCounter')).mountHandCounter();
        if (entryQuery.get('handTrial') === '1') auditIntent = (await import('./performance/handProtocol')).mountHandTrials();
      }
    })
    .catch(error => console.warn('Performance dashboard unavailable', error));
}
document.querySelector('#version')!.textContent = `v${__APP_VERSION__}`;

// ?debug → 🩺 Diagnostics, beside Copy report. The panel and its recorder load when first opened, and nothing is
// recorded until Start. Without ?debug there is no button and no diagnostics code is fetched.
interface DiagnosticsHooks { frame(t: number, context: () => DiagnosticsContext): void; timing(t: number, detectMs: number, processingMs: number): void }
let diagnostics: DiagnosticsHooks | null = null;
if (debugUrl) {
  const copy = document.querySelector<HTMLButtonElement>('#preview .debug-copy')!;
  const toggle = Object.assign(document.createElement('button'), { type: 'button', className: 'debug-action', id: 'diagnostics-toggle', textContent: '🩺 Diagnostics' });
  toggle.hidden = copy.hidden;
  copy.after(toggle);
  const entryChunk = new URL(import.meta.url).pathname.split('/').pop() || null; // this module is the entry chunk
  toggle.addEventListener('click', () => {
    toggle.blur(); // keep Space / Enter for the scene
    void import('./ui/diagnosticsPanel').then(({ toggleDiagnostics }) => toggleDiagnostics({ appVersion: __APP_VERSION__, entryChunk, setHooks: (hooks) => { diagnostics = hooks; } }));
  });
}
const loadingPill = document.querySelector<HTMLElement>('#loading');
/** What a diagnostics segment is keyed by; read only while a session is recording. */
function diagnosticsContext(): DiagnosticsContext {
  return {
    mode: modes.mode, spaceport: localSpaceport.active,
    phase: mission.countdown ? 'countdown' : mission.horizon ? 'horizon' : 'none',
    camera: state.status.kind, handDelegate: state.status.kind === 'tracking' ? state.status.delegate : null, tier: state.quality,
    renderScale: localSpaceport.active ? Math.max(.6, governor.scale) : governor.scale,
    pixelRatio: (localSpaceport.renderer ?? renderer).getPixelRatio(),
    loading: loadingPill ? !loadingPill.hidden : false,
  };
}

const credits = new CreditsDialog();
document.querySelector('#credits-link')!.addEventListener('click', (e) => {
  e.preventDefault();
  credits.open(state.lang);
});

const debug = setupDebugTools(renderer, overlay, recorder, debugUrl, () => mission.lastLanding);

// ------------------------------------------------------------- tracking ----
bus.on((intent) => {
  if (intent !== handIntent) return;
  handIntent = null;
  if (mission.dock?.steer) handSteering.claim(mission.dock.steer, performance.now());
});
const trackingDeps: TrackingDeps = {
  auditIntent: handAudit ? (t, gesture) => auditIntent?.(t, gesture) : undefined,
  mobileLive: () => (solarMobile || uhd.live) && governor === adaptive,
  state, bus, gestures, extras, overlay, recorder, gestureHud, gestureMessage: (intent) => gestureMessage(intent, state, clock),
  timing: (start, detect, processing, hands, intents) => {
    const finish = performance.now();
    if ((solarMobile || uhd.live) && governor === adaptive) handHeadroom.sample(start, finish);
    if ((solarMobile || redmiLive) && governor === adaptive) {
      const cpuPair = hands === 2 && state.status.kind === 'tracking' && state.status.delegate === 'CPU';
      adaptive.noteInference(detect, finish - start, cpuPair, state.status.kind === 'tracking' && state.status.delegate === 'CPU');
      if (hands > 0) freshHand = true;
    }
    monitor?.hand(finish, start, detect, hands);
    runtimeMetrics.tracking(start, detect, processing, hands, intents);
    diagnostics?.timing(start, detect, processing);
  },
  // A count or a 👍 held when the camera stopped must be made again in the next session.
  stopped: () => { handHeadroom.reset(); monitor?.stopHand(); handSteering.release(mission.dock); countdownGesture.reset(); guided?.cameraStopped(); pickerFlow.picker?.logic.trackingLost(); spaceport.trackingStopped(); practice.handLost(); },
  frameMode: () => modes.mode,
  // In Build mode the pinch grabs modules: the engine's pinch-zoom is dropped there.
  // While the 3D picker owns input, none of the engine's own actions apply: 👆's dwell-select, ✋'s rotate, ✌️, ✊.
  // The same while the launch preview owns input (its own 👆 dwell, 👍, ✊ cancel and ✋ home apply instead).
  keep: (i) => spaceport.ownsHand || practiceOwns() ? false : guided?.session.active ? guided.session.stage==='exploring' && (i.type==='rotate'||i.type==='zoom') : pickerFlow.owns() ? planetarium && !pickerFlow.inputBlocked() && (i.type === 'rotate' || i.type === 'zoom') : !(modes.mode === 'build' && i.type === 'zoom'),
  // The launch countdown only listens at a base.
  more: (t) => {
    // The open launch preview owns the hand: nothing else counts, holds or confirms underneath it.
    if (spaceport.ownsHand) {
      countdownGesture.reset(); pickerFlow.picker?.logic.standDown();
      const o = gestures.lastObs;
      spaceport.observeHand({ t, pose: gestures.ui.pose, pointer: gestures.ui.pointer, thumbsUp: !!o?.thumbsUp, hand: !!o });
      return [];
    }
    if (practiceOwns()) {
      countdownGesture.reset();
      pickerFlow.picker?.logic.standDown();
      practice.observe(t, gestures.lastObs);
      return [];
    }
    const owns = pickerFlow.owns();
    if (pickerFlow.picker && !owns) pickerFlow.picker.logic.standDown();
    if(guided?.session.active) {
      guided.observe(t,gestures.lastObs); countdownGesture.reset();
      if (owns) { const a = pickerObserve(t); if (a.select) guided.chooseDestination(a.select); }
      return [];
    }
    // The flow owns 👆 here: no finger countdown (👆 is "1"), only its own preview and the screen's one 👍 action
    // (Confirm on screen 2, Launch on screen 3), sent by the flow itself.
    if (owns) {
      countdownGesture.reset();
      // An obscured control cannot receive a dwell or let a hold carry on behind the overlay.
      if (pickerFlow.inputBlocked()) {
        pickerFlow.picker!.logic.standDown();
        if (planetarium && gestures.lastObs?.thumbsUp) pickerFlow.picker!.logic.screenChanged(true);
        return [];
      }
      const a = pickerObserve(t);
      if (a.cancel || a.select || a.confirm) auditIntent?.(performance.now(), a.cancel ? 'back' : a.select ? 'choose' : 'confirm');
      if (a.cancel) pickerFlow.back();
      if (a.select) pickerFlow.choose(a.select);
      if (a.confirm) pickerFlow.confirm();
      return [];
    }
    if (modes.mode === 'build') {
      const o = gestures.lastObs;
      return buildGrab.update(t, o && o.pose === 'pinch' ? o.pinchPoint : null);
    }
    buildGrab.reset();
    if (modes.mode === 'docking') {
      const center = gestures.lastObs?.center;
      if (!center) return [];
      handIntent = { type: 'steer', ...steerFromPalm(center, state.steerSensitivity) };
      return [handIntent];
    }
    return modes.mode === 'baseView' || modes.mode === 'launch' ? countdownGesture.update(t, gestures.lastObs?.fingers ?? null) : (countdownGesture.reset(), []);
  },
};
/** Starts and stops the camera. Once the user turns it off, only 🖐 Turn on hand control turns it on again. */
const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
// Remember only explicit opt-out for this tab, never permission to start.
const cameraOffKey = 'gse.cameraOff';
function cameraOffInTab(): boolean {
  try {
    if (sessionStorage.getItem(cameraOffKey) === '1') return true;
    // A full store can still return null after losing an OFF write. Require a
    // working write path before auto-start, reserving the byte for a later OFF.
    sessionStorage.setItem(cameraOffKey, '0');
    return false;
  }
  catch { return true; }
}
const autoCamera = !cameraOffInTab() && allowCameraAtBoot(navigation?.type, 'wasDiscarded' in document && document.wasDiscarded === true);
const handControl = new HandControl(() => startTracking(trackingDeps), autoCamera);
// TrackingSession handles teardown. Keep automatic resumes gated even while the shell owns the screen.
window.addEventListener('pagehide', () => handControl.requireActivation());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) handControl.requireActivation();
});
if (!autoCamera) state.status = { kind: 'keyboard', reason: 'handControlPaused' };
// Dev only (tests): the engine, the tracking callbacks, and one tracking frame's layered gestures emitted as tracking.ts does.
if (import.meta.env.DEV) Object.assign((window as unknown as { __app: object }).__app, {
  gestures, trackingDeps,
  trackingFrame: (t: number) => { const out = trackingDeps.more(t); for (const i of out) bus.emit(i); return out; },
});
// 🖐 Turn on hand control: a new session replaces whatever stopped (it never reopens the camera by itself).
bus.on((intent) => {
  if (intent.type !== 'restartTracking') return;
  const accepted = !shell?.isOpen && !['loading', 'tracking'].includes(state.status.kind);
  cameraEvents.emit({ type: 'restart-requested', accepted }); // for the debug diagnostics only
  if (accepted) {
    try { sessionStorage.setItem(cameraOffKey, '0'); } catch { /* manual activation still works */ }
    handControl.turnOn();
  }
});
// Turn off camera: the same stop as a hidden page (every track ended), and it stays off until the user turns it on again.
bus.on((intent) => {
  if (intent.type === 'stopTracking' && (state.status.kind === 'loading' || state.status.kind === 'tracking')) {
    try { sessionStorage.setItem(cameraOffKey, '1'); } catch { /* storage blocked */ }
    handControl.turnOff();
  }
});

// ----------------------------------------------------------------- loop ----
const focusPos = new THREE.Vector3();
const atlasViewClock = new AtlasViewClock();
let lastNow = performance.now();
/** The previous frame's own CPU time (this callback), for Auto's headroom check. */
let lastCpuMs = 0;

// ------------------------------------------------------------- deep links (v2.4, app/deepLink.ts) ----
const link = parseDeepLink(location.search, {
  bodies: BODIES.map((b) => b.id),
  bases: BASES.map((b) => ({ id: b.id, body: b.body })),
  horizon: Object.keys(LAYOUTS),
  range: [MIN_TIME, MAX_TIME],
});
if (link.lang) state.lang = link.lang;
const boardRoute: JourneyRoute | undefined = !shellCode && !guided?.session.active ? readFlight(location.search, link.base) : undefined;
const savedMission=readCheckpoint(storage);
// Older station saves kept the surface view in the URL only.
if (savedMission?.phase === 'base' && savedMission.baseId === link.base && isOuterStation(link.base) && link.view === 'horizon') {
  savedMission.outpostExplore = true;
}
/**
 * What this load starts with (app/startPlan.ts): a saved journey to offer, the link's place, free mode's start on Earth
 * (the Tanegashima ground view: also after an explicit Start fresh, and where the saved checkpoint is only an idle
 * Cape), or the app's own start. Guided and the flag-off app keep theirs. The ground view is the ground-view link's own
 * entry: one enterBase, then the ground view's own loading and error handling (no extra stamp, nothing launched).
 */
const startFacts: StartFacts = {
  bare: bareAddress, groundLink: link.base === 'cape' && entryQuery.get('site') === 'ground',
  freeMode: (FLAGS.has('picker3d') || planetarium) && !guided && !shellCode,
  guidedActive: !!guided?.session.active,
  // Bookings have their own store. Offer the SPCE-LINE checkpoint on the next explorer visit.
  saved: shellCode ? null : savedMission,
  link,
};
// A flight never silently replaces an unfinished mission.
const startsWith = boardRoute ? (savedMission && !idleAtCape(savedMission) ? 'offer' : 'link') : startPlan(startFacts);
let checkpointPending: boolean = startsWith === 'offer';
let startOnGround = startsWith === 'ground';
let resumeOffer:ResumeMission|null=null;
let checkpointAt=0;
let resumedSurfaceFocus: string | null = null;
if(checkpointPending&&savedMission) {
  resumeOffer=new ResumeMission(savedMission,state.lang,resume=>{
    checkpointPending=false;resumeOffer=null;missionLocked=null;
    if(resume){
      pendingLink=false;
      if(savedMission.phase==='docking') journeyTracker.restoreApproach(savedMission.dock?.fromId,savedMission.baseId);
      const lang = state.lang; // the link's, or chosen since: over the one the journey was saved in
      mission.resume(savedMission);
      state.lang = lang;
      localSpaceport.restore(savedMission.view??'globe');
      if (mission.horizon && (savedMission.outpostExplore || savedMission.lunarExplore)) {
        resumedSurfaceFocus = savedMission.moonObservation ? 'moon-observation-' + savedMission.moonObservation : 'return-orbit';
      }
      if (savedMission.phase === 'base' && savedMission.baseId === 'tranquility' && savedMission.lunarTrip &&
          !savedMission.lunarExplore && !savedMission.lunarTrip.observed) {
        journeyTracker.restoreApproach(MOON_ROUTE.from, MOON_ROUTE.to);
      }
    }
    else {writeCheckpoint(storage,null);guided?.discard();const next=boardRoute ? 'link' : afterStartFresh(startFacts);startOnGround=next==='ground';pendingLink=next==='link';}
    saveCheckpoint();
  });
  // Until the offer is answered, nothing may start a different journey: checkpoints are not saved meanwhile,
  // and Continue would restore the old mission over it. Viewing, camera and settings stay free.
  const journey:readonly Intent['type'][]=['chooseDestination','launch','countdown','select','next','prev'];
  /** The base this intent would go down to, resolved the way Mission.handle does in each mode. */
  const entering=(intent:Intent,atBase:boolean)=>{
    if(intent.type==='enterBase')return intent.baseId??(atBase?undefined:baseOn(BODIES[state.focus].id)?.id);
    // Away from a base, selecting the body whose card is already open goes down to its base.
    if(intent.type==='select'&&intent.bodyId&&!atBase&&state.selected?.id===intent.bodyId)return baseOn(intent.bodyId)?.id;
    return undefined;
  };
  missionLocked=(intent)=>{
    const atBase=modes.mode==='baseView'||modes.mode==='launch'||modes.mode==='build';
    const target=entering(intent,atBase);
    const refused=target!==undefined ? target!==savedMission.baseId
      : intent.type==='toggleBuild'||(atBase&&journey.includes(intent.type));
    if(refused)resumeOffer?.remind(state.lang);
    return refused;
  };
}
// No checkpoint is offered on this load (none saved, or the link names another base): a restored guided
// journey has no native mission to continue, so it starts over before the link applies.
else guided?.discard();
// While the picker is open from the ground view, the view to return to is still the ground view.
function saveCheckpoint() {
  if (checkpointPending) return;
  if (!shellCode) {
    const snapshot = mission.checkpoint();
    if (snapshot) {
      snapshot.view = localSpaceport.requested || pickerFlow.fromGround ? 'spaceport' : 'globe';
      pickerFlow.patchCheckpoint(snapshot);
      writeCheckpoint(storage, snapshot);
    }
  }
  writeLanguage(state.lang);
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)saveCheckpoint();});
bus.on(intent => {
  if (intent.type === 'toggleHorizon' && isOuterStation(mission.base?.base.id)) saveCheckpoint();
});
if (link.time !== undefined) {
  clock.jumpTo(link.time);
  clock.paused = true; // a shared moment stays put until Space or the time bar
}
/** The body, base and view need the planets where the date puts them: applied on the first frame. */
let pendingLink = link.body !== undefined && !(boardRoute && checkpointPending) && !(checkpointPending && (
  savedMission?.phase !== 'base' || savedMission.lastLandmarkId !== undefined || savedMission.lunarExplore || savedMission.outpostExplore
));
function applyLink() {
  setFocus(BODIES.findIndex((b) => b.id === link.body), true); // a link cuts there: no fly-in
  if (link.base) bus.emit({ type: 'enterBase', baseId: link.base });
  if(link.base==='cape'&&new URLSearchParams(location.search).get('site')==='ground')localSpaceport.enter();
  if (link.view === 'horizon') bus.emit({ type: 'toggleHorizon' });
  if (boardRoute) {
    const entry = boardRoute === JOURNEY_ROUTE ? planJezero : boardRoute === MOON_ROUTE ? planMoon
      : boardRoute === RETURN_ROUTE ? returnJourneyButton : moonReturn;
    void pickerFlow.planJourney(boardRoute, entry, { guidedMoon: false });
  }
}
/** Free mode's start on Earth (startPlan 'ground'): Earth in view, its base, then the Tanegashima ground view. */
function startOnTheGround() {
  setFocus(BODIES.findIndex((b) => b.id === 'earth'), true);
  bus.emit({ type: 'enterBase', baseId: 'cape' });
  if (!planetarium) localSpaceport.enter();
}
/** The address bar follows the view, quietly (replaceState: Back isn't filled with views). */
let addressKey = '';
function followAddress() {
  if(checkpointPending)return;
  const view = shell?.isOpen ? { body: 'sun', base: null, horizon: false, lang: state.lang }
    : { body: BODIES[state.focus].id, base: mission.base?.base.id ?? null, horizon: mission.horizon !== null, lang: state.lang };
  const keepDate = link.time !== undefined && clock.paused && clock.time === link.time;
  const ground=localSpaceport.requested&&mission.base?.base.id==='cape';
  const key = `${view.body}|${view.base}|${view.horizon}|${view.lang}|${keepDate}|${ground}`;
  if (key === addressKey) return;
  addressKey = key;
  const query=new URLSearchParams(linkSearch(location.search, view, keepDate));
  query.delete('flight');
  if(ground)query.set('site','ground');else query.delete('site');
  const search=`?${query}`; // never empty: it names the language
  if (search !== location.search) history.replaceState(history.state, '', `${location.pathname}${search}${location.hash}`);
}

const shell = shellCode ? new shellCode.Shell({
  lang: () => state.lang,
  emit: bus.emit,
  canLeave: () => modes.mode === 'solarView' || modes.mode === 'focus' || (modes.mode === 'baseView' && !mission.countdown),
  storage,
  cover(open) {
    document.body.classList.toggle('shell-open', open);
    if (!open) {
      handControl.resume(); // respects both explicit camera-off and a returning page
      return;
    }
    handControl.pause('handControlPaused');
    state.selected = null;
    state.menuOpen = state.passportOpen = state.weightOpen = false;
    if (mission.base) mission.leave();
  },
  show(bodyId) {
    const index = BODIES.findIndex((b) => b.id === bodyId);
    if (index >= 0 && index !== state.focus) setFocus(index);
  },
  journey({ from, to, at }) {
    bookedJourney = { from, to, saved: boardClock(clock, at) };
    bus.emit({ type: 'enterBase', baseId: from });
    bus.emit({ type: 'chooseDestination', baseId: to });
  },
  flash: (text) => gestureHud.flash(text),
  capture: () => new Promise((resolve) => { sceneCopy = resolve; }),
  files: { png: toPng, download, canShare: canShareFile },
}) : null;
/** A copy of the next rendered frame is wanted (an AstroLife postcard): taken right after it's drawn, like a photo. */
let sceneCopy: ((copy: HTMLCanvasElement) => void) | null = null;
/** A booked journey under way in the explorer, and the clock as it was before boarding (app/journey.ts). */
let bookedJourney: (Journey & { saved: SavedTime }) | null = null;
if (shell && !pendingLink) shell.open();
else if (planetarium) state.status = { kind: 'keyboard', reason: 'handControlPaused' };
else handControl.resume();

/** Auto changes tier only where a rebuild can't interrupt anything: the overview, a body, a base at rest. */
function canSwitchTier() {
  if (photo.pending || document.hidden) return false;
  if (modes.mode === 'solarView' || modes.mode === 'focus') return true;
  return modes.mode === 'baseView' && !mission.horizon && !mission.countdown && !cinematic.active && !cinematicRequest;
}

renderer.setAnimationLoop((now) => {
  const cpuStart = performance.now();
  if (spaceport.active) {
    // The mission clock and auto-tier pause while exploring or presenting launch.
    const dt = frameSeconds(now - lastNow);
    lastNow = now;
    const preview = spaceport.viewer;
    if (preview) monitor?.begin(preview.renderer.info);
    try {
      spaceport.update(dt, reducedMotion.matches);
    } finally {
      monitor?.end(now, 'Launch preview', state.quality, 1);
    }
    if (governor === adaptive) adaptive.resetTiming();
    uhd.stop();
    if (solarUhd) resize();
    forcePresent = true;
    if (boardingFlight && spaceport.viewer?.departureShot === 'follow') {
      pickerFlow.picker?.view.atlas.missionAudio('liftoff', state.lang);
    }
    if (spaceport.active) {
      updateJourney(now);
      lastCpuMs = performance.now() - cpuStart;
      return;
    }
    // Completion can close the presentation during update. Render its mission
    // handoff now, rather than exposing the old pad frame for one screen refresh.
  }
  // Ultra that can't keep up gives way to High (once; choosing Ultra again re-arms it).
  if (ultraGuard.frame(now - lastNow, state.quality)) {
    setQualitySetting('high');
    gestureHud.flash(t('ultraTooSlow', state.lang));
  }
  // An opaque atlas or a hidden tab is not evidence of spare rendering capacity.
  const intervalMs = now - lastNow;
  const adaptiveOn = governor === adaptive;
  const measuring = !adaptiveOn || (!document.hidden && pickerFlow.picker?.view.atlas.root.hidden !== false);
  if (measuring && governor.frame(intervalMs) && !solarUhd) { monitor?.reset(); resize(); }
  // Never learn a higher detail tier from intentionally cheaper frames.
  const learn = measuring && !(adaptiveOn && (uhd.live || adaptive.handLimited)) && (!adaptiveOn || state.quality === 'high' || adaptive.scale === 1);
  const autoSwitch = learn ? autoTier?.frame(now - lastNow, lastCpuMs, governor.targetMs, canSwitchTier()) : null;
  if (autoSwitch && autoSwitch !== state.quality) setQuality(autoSwitch);
  const dt = frameSeconds(now - lastNow);
  lastNow = now;
  if (clock.advance(dt)) gestureHud.flash(t('timeLimit', state.lang));
  system.update(clock.time, clock.effectiveRate, dt);
  if (!reducedMotion.matches && !document.hidden && (modes.mode === 'focus' || modes.mode === 'solarView')) goldenVenus?.advance(dt);
  if (pendingLink) {
    pendingLink = false;
    applyLink();
  }
  if (startOnGround) {
    startOnGround = false;
    startOnTheGround();
  }
  cinematic.validate(cinematicContext());
  if ((cinematic.active || cinematicRequest) && [...document.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"][aria-modal="true"], #weight-panel:not([hidden]), #passport-panel:not([hidden]), #photo-toast:not([hidden])')]
    .some((panel) => !panel.hidden && panel.getClientRects().length > 0 && getComputedStyle(panel).visibility !== 'hidden')) cancelCinematic();
  // Open the dock when arriving at a globe, and end the preview with inspecting when the picker lets go (pickerFlowController.ts).
  pickerFlow.frameStart();
  const holdLanding=modes.mode==='docking'&&mission.base?.base.id==='cape'&&localSpaceport.requested&&localSpaceport.status==='loading';
  handSteering.expire(mission.dock, now);
  const view = mission.update(holdLanding?0:dt, rig.camera);
  const flight = boardingFlight && modes.mode === 'travel' ? mission.trip : null;
  if (flight && !reducedMotion.matches && !cinematic.active && !previewCamera?.active) {
    applyJourneyCamera(rig.camera, flight, mission.rocket);
  }
  landingGuide.render(boardingFlight && modes.mode === 'docking' ? mission.dock : null, state.lang, state.autoLand || !!mission.dock?.auto);
  flightRoute.render(flight, state.lang);
  const age = launchExperience.render(flight, state.lang, !reducedMotion.matches && state.quality !== 'low');
  ignition.update(flight ? mission.rocket : null, age, reducedMotion.matches, state.quality === 'low');
  if (boardingFlight && mission.presentingLaunch) document.body.classList.remove('sl-launch');
  const cue = flight && age < 2 ? 'liftoff' : boardingFlight ? mission.countdown?.count ?? null : null;
  pickerFlow.picker?.view.atlas.missionAudio(cue, state.lang);
  if (bookedJourney && !journeyOngoing(modes.mode, mission.base?.base.id ?? null, bookedJourney)) {
    restoreClock(clock, bookedJourney.saved);
    bookedJourney = null;
    shell?.journeyEnded();
  }
  // Guided's destination step under the picker: its card keeps step and time; the picker's card holds the choice and Confirm.
  if (guided) guided.pickerOwnsDestination = pickerFlow.wasOwning && pickerFlow.guidedStep();
  guided?.render();
  const atJapan=mission.base?.base.id==='cape'&&['baseView','launch','docking'].includes(modes.mode);
  localSpaceport.sync(atJapan,atJapan&&modes.mode==='docking',mission.trip?.to.base.id==='cape',state.quality==='low');
  if(atJapan)for(const object of mission.baseRoots())object.visible=false;
  // Showcase bases: built only while their world is in focus, or a rocket is on its way there.
  // The sky over the bases in view (local time, the Sun, Phobos, Deimos, Earth), once per frame.
  skies.clear();
  const skyFor = (id: string) => {
    if (!skies.has(id)) skies.set(id, skyOver(system.bases.find((b) => b.base.id === id)!, clock.time));
    return skies.get(id)!;
  };
  showcases.trueScale = state.trueScale;
  showcases.operationsPaused = clock.paused;
  showcases.update(
    (id) => mission.base?.base.id === id || mission.trip?.to.base.id === id || baseById(id).body === BODIES[state.focus].id,
    state.quality === 'low' ? 'low' : 'high', now / 1000, rig.camera, reducedMotion.matches,
    mission.horizon ? mission.base?.base.id ?? null : null,
    (id) => skyFor(id).local,
    mission.horizonEye,
    renderer,
  );
  cinematic.validate(cinematicContext()); // rebuilds may have retired the owner in this frame
  pipeline.baseOn = showcases.drawing;
  // Pass 2 walks only the base's planet (whose surface holds the base) and the rocket with its dust.
  pipeline.baseRoots = showcases.drawing && mission.base ? [system.nodes[BODIES.findIndex((b) => b.id === mission.base!.base.body)].pivot, ...mission.baseRoots()] : [];
  iceSystem?.update(dt, modes.mode === 'focus' && BODIES[state.focus].id === 'saturn' && !view && !previewCamera?.active,
    modes.mode === 'solarView', cleanView.active || !!shell?.isOpen || cinematic.active,
    governor.scale < .75 || (mobileDevice && state.status.kind === 'tracking'), state.lang);
  if (cinematicSaturn && modes.mode === 'focus' && BODIES[state.focus].id === 'saturn' && !view && !previewCamera?.active) {
    const body = BODIES[state.focus];
    rig.reframe(body.radius, saturnExtent(body.radius * reachFactor(body)));
  }
  if (saturnEffect && !reducedMotion.matches && !document.hidden &&
      (modes.mode === 'solarView' || (modes.mode === 'focus' && BODIES[state.focus].id === 'saturn'))) {
    saturnEffect.advance(dt);
  }
  if (venusAtmosphere) {
    const focus = modes.mode === 'focus' && BODIES[state.focus].id === 'venus' && !previewCamera?.active && !view;
    venusFocus?.update(dt, focus, BODIES[state.focus].radius);
    venusAtmosphere.conserve(!focus || governor.scale < .75 || (mobileDevice && state.status.kind === 'tracking'));
    if (!reducedMotion.matches && !document.hidden && (focus || modes.mode === 'solarView')) venusAtmosphere.advance(dt);
  }
  if (view !== 'chase') {
    rig.setTarget(view?.target ?? system.worldPosition(state.focus, focusPos));
    rig.update(dt);
    tourSystem?.apply();
  } else if (!cinematic.active && !previewCamera?.active) {
    if (modes.mode === 'docking' && !cleanView.active) {
      // The landing camera still follows the same rocket and pad. Reserve the
      // controls' measured space, including expanded Help, just as the orbit view does.
      rig.applyLandingInsets();
    } else if (rig.camera.view?.enabled) {
      rig.camera.clearViewOffset();
    }
  }
  if(atJapan&&modes.mode==='baseView'&&!previewCamera?.active) {
    const insets=rig.viewInsets;
    rig.camera.setViewOffset(innerWidth,innerHeight,(insets.right-insets.left)*innerWidth/2,(insets.bottom-insets.top)*innerHeight/2,innerWidth,innerHeight);
  }
  if (cinematicRequest) {
    const context = cinematicContext();
    if (context) cinematic.start(cinematicRequest, context, reducedMotion.matches);
    cinematicRequest = null;
  }
  system.setHorizon(mission.horizon ? state.focus : null);
  if(atJapan&&!localSpaceport.active&&!previewCamera?.active)mission.japanMapCamera(rig.camera);
  const japanNight=atJapan?skyFor('cape').local.night:0;
  if(newPort&&atJapan)localSpaceport.sunElevation=skyFor('cape').local.sunElevation;
  japanDetail.update();
  const siteView=localSpaceport.active?'ground':atJapan?'globe':'none';
  if(canvas.dataset.siteView!==siteView)canvas.dataset.siteView=siteView;
  if(canvas.dataset.siteDetail!==localSpaceport.status)canvas.dataset.siteDetail=localSpaceport.status;
  document.body.classList.toggle('local-spaceport-view',localSpaceport.active);
  document.body.classList.toggle('horizon', mission.horizon !== null);
  // Only pace covered visuals. Input, simulation and the picker still tick independently.
  const coveredView = redmiLive && state.status.kind === 'tracking'
    && !drawBehindAtlas(mobileDevice, modes.mode === 'baseView', pickerFlow.picker?.view.atlas.root.hidden === false,
      !!(photo.pending || sceneCopy || moonPostcardRequest));
  const viewDt = atlasViewClock.advance(coveredView, dt);
  if (viewDt !== null) {
    system.updateView(rig.camera, previewCamera?.active && pickerFlow.selected() ? BODIES.findIndex((b) => b.id === baseById(pickerFlow.selected()!).body) : state.focus, { height: innerHeight, pixelRatio: fullPixelRatio() }, viewDt, mission.horizon ? 0 : previewCamera?.active ? previewCamera.zoomDistance : rig.zoomDistance, state.trueScale,atJapan && !previewCamera?.active,
      (solarMobile || (redmiLive && uhd.live)) && adaptiveOn && modes.mode === 'solarView' && state.status.kind === 'tracking'
        && !photo.pending && !moonPostcardRequest && !sceneCopy && !previewCamera?.active);
    showcases.syncMaps(); // updateView can finish a fade and close the previously borrowed image.
  }
  // Reserve GPU time in mobile Auto Live and Android Solar Auto. Reduce decorative instancing
  // without touching any models, simulation timing or the camera stream.
  if (adaptiveOn && (solarMobile || uhd.live)) {
    const tracking = state.status.kind === 'tracking' && !photo.pending && !moonPostcardRequest;
    const at = performance.now();
    const redmiSolar = (solarMobile || redmiLive) && modes.mode === 'solarView' && !sceneCopy;
    if (adaptive.reserveForHands(tracking && (uhd.live || redmiSolar), handHeadroom.canUpscale(at), at, redmiSolar)) {
      system.setBeltCounts(adaptive.handLimited ? adaptive.handBelts : PROFILES[state.quality]);
      if (!solarUhd) resize();
    }
  }
  // A photo gets every pixel the tier allows; auto-quality measures afresh afterwards.
  if ((photo.pending || moonPostcardRequest) && governor.scale < 1) {
    governor.reset();
    resize();
  }
  if (overlay.enabled) {
    const target = adaptiveOn ? 1000 / adaptive.targetFps : governor.targetMs;
    overlay.resolutionInfo = `${Math.round((localSpaceport.active?Math.max(.6,governor.scale):governor.scale) * 100)}% · ${(localSpaceport.renderer??renderer).getPixelRatio().toFixed(2)}x · holds ${target ? Math.round(1000 / target) : '—'} fps`;
    overlay.tierInfo = autoTier ? `Auto: ${autoTier.describe()}` : `${state.qualitySetting} (fixed)`;
  }
  debug.frameStats?.setContext((localSpaceport.renderer??renderer).getContext() as WebGL2RenderingContext);
  // The picker's orbs follow this frame's camera; its labels and card are placed in the free band of the page.
  // When it takes over, the base sheet folds once (phones only) so the scene is the selection area; its handle reopens it.
  // The flow follows the mission: a broken confirmation is dropped for good, and screens it can no longer show close.
  pickerFlow.sync();
  const { picker, flow } = pickerFlow;
  const owning = pickerFlow.owns();
  // Hold passport stamp notifications while the picker is open; if already visible, clear and retain for return.
  stampToast.frame(owning, () => spaceport.active || checkpointPending || state.menuOpen || state.passportOpen || state.weightOpen);
  const flowScreen = pickerFlow.screenFor(owning);
  const dock = planetarium && flowScreen !== 'closed';
  const portSwitcher = pickerFlow.switcherAvailable();
  document.body.classList.toggle('tanegashima-switcher', portSwitcher);
  document.body.classList.toggle('destination-flow', !dock && flowScreen !== 'closed');
  document.body.classList.toggle('planetarium', dock);
  if (owning && !pickerFlow.wasOwning) basePanel.collapse();
  pickerFlow.settle(owning);
  if (!owning || !picker?.logic.boardingActive) updateBoardingDebug(null);
  basePanel.holdFolded = owning;
  // Its orbs are drawn in the base pass too, so the base model never paints over them.
  // SPIKE: the studio shows exactly when free mode's screen 2 or 3 is shown (never Guided's step, never photo mode).
  const studioOn = !!studioStage && !!picker && owning && flowScreen !== 'closed' && !!mission.base && !document.body.classList.contains('photo-mode');
  if (studioStage && picker) { if (studioOn) studioStage.enter(picker.view.object3d); else studioStage.exit(picker.view.object3d); }
  if (document.body.classList.contains('studio-view') !== studioOn) document.body.classList.toggle('studio-view', studioOn);
  if (owning && picker && !studioOn && pipeline.baseRoots.length) pipeline.baseRoots = [...pipeline.baseRoots, picker.view.object3d];
  // Acceptance shows as the launch countdown (or Guided's own ✓), never as a claim of the picker's.
  picker?.view.update(pickerFlow.viewState({
    active: owning && !document.body.classList.contains('photo-mode'), camera: studioOn ? studioStage!.camera : rig.camera, studio: studioOn, dock, portMode: portSwitcher ? (dock ? 'worlds' : 'spaceport') : undefined, handControl: state.status.kind === 'tracking',
    marker: previewCamera?.marker(rig.camera, dock, pickerFlow.inspecting) ?? null,
    reducedMotion: reducedMotion.matches, dt, flowScreen, now,
  }), now);
  if (menuPause) {
    const label = `${clock.paused ? '▶' : '⏸'} ${(clock.paused ? RESUME_WORDS : PAUSE_WORDS)[state.lang]}`;
    if (menuPause.textContent !== label) menuPause.textContent = label;
    menuPause.setAttribute('aria-pressed', String(clock.paused));
  }
  debug.frameStats?.beginGpu();

  pipeline.exposureScale=1;
  // SPIKE: one view is drawn per frame: the studio, or the ground view, or the solar-system pipeline.
  const atlasVisible = picker?.view.atlas.root.hidden === false;
  const capturing = !!(photo.pending || sceneCopy || moonPostcardRequest);
  const drawStage = drawBehindAtlas(mobileDevice, modes.mode === 'baseView', atlasVisible, capturing);
  const ground = !studioOn && localSpaceport.active && atJapan;
  const visible = studioOn || ground ? drawStage : !atlasVisible || capturing;
  // Always draw the first frame after a resize/transition and all capture/flight frames.
  // Only the final draw is paced. Controls, physics and city animation still tick every callback.
  const stage = !visible ? 'Atlas' : studioOn ? 'Studio' : ground ? 'Ground' : modes.mode;
  const stageRenderer = ground ? localSpaceport.renderer : renderer;
  const live = uhd.live && adaptiveOn && measuring && visible && !studioOn && !!stageRenderer;
  if (live) {
    const viewport = ground ? localSpaceport.host.getBoundingClientRect() : null;
    // This bound affects pixel selection only, never the actual render or simulation cadence.
    const tracking = state.status.kind === 'tracking';
    const budgetFps = tracking && !handHeadroom.canUpscale(performance.now()) ? 30 : adaptive.targetFps;
    const changed = uhd.tick(stageRenderer, viewport?.width ?? innerWidth, viewport?.height ?? innerHeight,
      stage !== lastStage || capturing || state.status.kind === 'loading' ? 0 : intervalMs, budgetFps,
      tracking || state.status.kind === 'loading');
    if (changed) forcePresent = true;
    if (ground ? solarUhd : changed) resize();
  } else if (uhd.live) {
    uhd.stop();
    if (solarUhd) resize();
  }
  pipeline.bloomEnabled = !solarUhd && PROFILES[state.quality].bloom && !(adaptiveOn && adaptive.reducedEffects);
  pipeline.recoveryAA = redmiLive && stage === 'solarView' && !capturing && state.status.kind === 'keyboard';
  const critical = stage !== lastStage || capturing || modes.mode === 'launch' || modes.mode === 'docking' || !!mission.countdown;
  const present = visible && (!adaptiveOn || adaptive.shouldDraw(now, critical || forcePresent, freshHand));
  freshHand = false;
  lastStage = stage;
  forcePresent = !visible;
  if (present && stageRenderer) monitor?.begin(stageRenderer.info, redmiLive && !debug.frameStats && stage === 'solarView'
    ? stageRenderer.getContext() as WebGL2RenderingContext : undefined);
  try {
    if (studioOn) {
      if (present) studioStage!.render(renderer, config.render.exposure, innerWidth / innerHeight);
    } else if (ground) {
      if (drawStage) localSpaceport.render({phase:modes.mode as 'baseView'|'launch'|'docking',stacked:mission.vehicleStacked,docking:mission.dock?.state??null},holdLanding?0:dt,state.quality==='low',japanNight,rig.viewInsets,reducedMotion.matches,governor.scale,present,live ? uhd : undefined);
    } else if (present) {
      livingSun?.update(rig.camera, dt, modes.mode === 'solarView' || modes.mode === 'focus',
        state.status.kind === 'tracking', reducedMotion.matches);
      pipeline.render();
    }
    if (redmiLive && adaptiveOn && present && state.status.kind === 'tracking') recordHandPresentation();
  } finally {
    if (present || !visible) monitor?.end(performance.now(), stage,
      live ? `${state.quality} / ${stageRenderer.domElement.width}×${stageRenderer.domElement.height}` :
      adaptiveOn ? `${state.quality} / ${adaptive.tier} · ${adaptive.targetFps}` : state.quality,
      ground ? localSpaceport.resolutionScale : governor.scale);
  }
  // With the picker flag, the vehicle marker yields to the picker's way in (the button never moves to dodge it).
  const touchdown = boardingFlight && mission.dock?.state.outcome === 'landed' && !reducedMotion.matches;
  const localPad = atJapan && localSpaceport.active;
  landingGuide.touchdown(touchdown ? (localPad ? localSpaceport.vehicleObject : mission.rocket) : null,
    localPad ? localSpaceport.camera ?? rig.camera : rig.camera);
  activeVehicle.update(localSpaceport.vehicleObject,localSpaceport.camera??rig.camera,localSpaceport.active&&!spaceport.active,state.lang,picker?.view.entryZone()??null);
  const earthMapVisible=atJapan||(modes.mode==='focus'&&BODIES[state.focus].id==='earth');
  // While the 3D picker is choosing, the Japan marker (a scene control) steps aside rather than sit among the orbs.
  // With the picker flag it also yields to screen 1's way in, like the vehicle marker (the way in never moves).
  // While landing, the button beside the landing card opens the ground view; the label could lie over Auto-land.
  japanViewControls.update(japanBase.group,rig.camera,earthMapVisible&&modes.mode!=='docking'&&!localSpaceport.active&&!spaceport.active&&!owning,picker?.view.entryZone()??null);
  if (!adaptiveOn || present) showcases.afterRender();
  debug.frameStats?.endGpu();
  if (photo.pending && uhd.photo && !studioOn && present && stageRenderer) {
    photo.afterRender(mark => {
      const view = ground ? localSpaceport.host.getBoundingClientRect() : null;
      const sizes = uhd.photoSizes(stageRenderer, view?.width ?? innerWidth, view?.height ?? innerHeight);
      // Direct pass only. No UHD bloom buffers, simulation step or camera feed.
      const bloom = !solarUhd && PROFILES[state.quality].bloom && !(adaptiveOn && adaptive.reducedEffects);
      if (!ground) pipeline.bloomEnabled = false;
      try {
        return captureUltraPhoto(stageRenderer, sizes,
          () => ground ? localSpaceport.redrawPhoto() : pipeline.render(), mark);
      } finally {
        if (!ground) pipeline.bloomEnabled = bloom;
      }
    });
  } else photo.afterRender();
  if (moonPostcardRequest) {
    const observation = moonPostcardRequest;
    moonPostcardRequest = null;
    if (!studioOn && mission.base?.base.id === 'tranquility' && mission.horizon &&
        mission.moonObservation === observation && !document.querySelector('dialog[open]')) {
      void moonPostcard.open(canvas, observation, new Date(), state.lang);
    }
  }
  if (sceneCopy) {
    const done = sceneCopy;
    sceneCopy = null;
    done(snapshot(canvas, null));
  }
  if (present || (!coveredView && (!redmiLive || !adaptiveOn || !adaptive.handLimited || modes.mode !== 'solarView'))) labels.update(
    system.nodes,
    rig.camera,
    (state.selected ?? BODIES[state.focus]).id,
    gestures.ui.pointer ? gestures.ui.hoverId : mouseHoverId,
    state.lang,
  );

  // Names in the horizon view's sky (after the camera has moved this frame).
  const horizonSky = mission.horizon && mission.base ? showcases.sky(mission.base.base.id) : null;
  skyLabels.render(
    horizonSky
      ? horizonSky.labelPoints().map(({ id, world }) => ({ id, world, text: (SKY_MOONS.find((m) => m.id === id)?.name ?? BODIES.find((b) => b.id === id)!.name)[state.lang] }))
      : [],
    rig.camera,
  );
  overlay.onRender(now);
  debug.update();
  // Show the same stabilized point and target the picker uses to select.
  const ownsPicker = picker && pickerFlow.owns();
  const atlasCursor = ownsPicker && picker && !picker.view.atlas.root.hidden
    ? picker.logic.displayCursor(now, innerWidth, innerHeight, reducedMotion.matches) : null;
  const pickerUi = ownsPicker && picker ? { ...gestures.ui,
    action: dock && (gestures.ui.action === 'rotate' || gestures.ui.action === 'zoom') ? gestures.ui.action : null,
    pointer: atlasCursor ? atlasCursor.pointer : picker.logic.cursorAt(now, innerWidth, innerHeight), hoverId: picker.logic.hover,
    progress: atlasCursor?.state === 'fist' ? picker.logic.confirmProgress : picker.logic.focusProgress } : null;
  // While the launch preview owns the hand it draws its own cursor dot and ring on the target: no global pointer ring.
  const spaceportUi = spaceport.ownsHand ? { ...gestures.ui, action: null, pointer: null, progress: 0 } : null;
  gestureHud.render(spaceportUi ?? pickerUi ?? (guided?.session.active ? {...gestures.ui,action:null,pointer:null} : gestures.ui), guided?.session.active ? {...extras.ui,action:null} : extras.ui, state.lang, atlasCursor?.state);
  // A preview lives only while Explore (the horizon view) is open at its base.
  sunsetPreview.sync(modes.mode === 'baseView' && !!mission.horizon, mission.base?.base.id ?? null);
  timeBar.render(clock, state.lang, state.timeBarOpen, now);
  timeDial.render(extras.ui.dialActive, clock, state.lang);
  credits.update(state.lang);
  const hereSky = mission.base && (modes.mode === 'baseView' || mission.horizon) ? skyFor(mission.base.base.id) : null;
  mission.setRocketNight(mission.base ? skyFor(mission.base.base.id).local.night : 0);
  const cinematicAvailable = FLAGS.has('cinematic') && modes.mode === 'baseView' && mission.base?.base.id === 'jezero';
  const spaceportAvailable = modes.mode === 'baseView' && mission.base?.base.id === 'cape';
  spaceport.render(state.lang, state.quality === 'low', reducedMotion.matches,spaceportAvailable);
  localSpaceport.setLanguage(state.lang);
  japanViewControls.render(state.lang,localSpaceport.active,localSpaceport.requested,localSpaceport.status,atJapan&&modes.mode==='docking',spaceport2127 ? localSpaceport : undefined);
  // The base sheet steps aside while the 3D picker is a selection view of its own: Guided's destination step (the
  // sheet's travel buttons do nothing there: Guided owns that choice), or the picker opened from the ground view (the
  // ground view's controls come back with Back). Elsewhere it stays, folded once, with its handle.
  // Free mode: the base sheet is screen 1's; screens 2–3 own the screen while they are up. Its Travel button opens the
  // flow, so it says so: "View journey" for a confirmation of this session, else "Choose a destination" (Launch is
  // only screen 3's). Guided and flag off: Launch, as before.
  basePanel.launchAction = pickerEnabled && flow && !guided?.session.active
    ? (flow.confirmedFor(pickerFlow.flowMission()) ? FLOW_VIEW_WORDS : FLOW_CHOOSE_WORDS)[state.lang] : null;
  const sheetAside = owning && (pickerFlow.guidedStep() || pickerFlow.fromGround || flowScreen !== 'closed');
  practice.render(practiceAvailable(), state.lang, state.status);
  const departureLabels = [
    [planJezero, JOURNEY_ROUTE, 'journey.planJezero', 'journey.reviewJezero'],
    [planMoon, MOON_ROUTE, 'journey.planMoon', 'journey.reviewMoon'],
    [guidedMoon, MOON_ROUTE, 'journey.moonGuide', 'journey.moonGuide'],
    [moonReturn, MOON_RETURN_ROUTE, 'journey.planTanegashima', 'journey.reviewTanegashima'],
  ] as const;
  for (const [button, route, plan, review] of departureLabels) {
    button.hidden = !canPlanJourney(route);
    const label = t(flow?.confirmedFor(pickerFlow.flowMission()) === route.to ? review : plan, state.lang);
    if (button.textContent !== label) button.textContent = label;
  }
  if (spaceportAvailable && groundJourneyActions.parentElement !== spaceport.root) spaceport.root.prepend(groundJourneyActions);
  returnJourneyButton.hidden = !canPlanJourney(RETURN_ROUTE);
  const returnLabel = t(flow?.confirmedFor(pickerFlow.flowMission()) === RETURN_ROUTE.to ? 'journey.reviewTanegashima' : 'journey.planTanegashima', state.lang);
  if (returnJourneyButton.textContent !== returnLabel) returnJourneyButton.textContent = returnLabel;
  if (mission.base?.base.id === RETURN_ROUTE.from && cinematicControls.root.parentElement !== jezeroViewActions) {
    jezeroViewActions.prepend(cinematicControls.root);
  }
  basePanel.render(modes.mode === 'baseView' && !mission.horizon && !sheetAside ? mission.base?.base ?? null : null, state.lang, mission.destination?.base.id ?? null, hereSky, build.enabled,
    spaceportAvailable ? spaceport.root : mission.base?.base.id === RETURN_ROUTE.from ? jezeroViewActions
      : mission.base?.base.id === MOON_RETURN_ROUTE.from ? moonViewActions : cinematicAvailable ? cinematicControls.root : undefined,
    bookedJourney && bookedJourney.from === mission.base?.base.id ? 'travel' : 'overview', spaceportAvailable ? japanViewControls.notice : undefined);
  if (pickerFlow.openPortOverview && spaceportAvailable && !sheetAside) {
    pickerFlow.openPortOverview = false;
    basePanel.showOverview();
  }
  // Before the shortcut's focus: Back returns to a HUD button, which must be on screen again to take it.
  terminalHud?.render({
    visible: spaceportAvailable && localSpaceport.active && !owning && flowScreen === 'closed' && !checkpointPending && !mission.horizon && journeyPhase === null,
    covered: state.menuOpen ? 'settings' : state.passportOpen ? 'passport' : state.weightOpen ? 'other' : null,
    lang: state.lang, timeMs: clock.time, view: localSpaceport.activeView,
    confirmed: flow?.confirmedFor(pickerFlow.flowMission()) ?? null,
    flights: terminalHud.departures((route) => canPlanJourney(route)),
  });
  if (pickerFlow.shortcutFocus) {
    pickerFlow.shortcutFocus.focus({ preventScroll: true });
    pickerFlow.shortcutFocus = null;
  }
  cinematicControls.render(cinematicAvailable, !!mission.horizon, state.lang, cinematic.selected, cinematic.animating, reducedMotion.matches);
  const buildStatus = build.active ? build.status() : null;
  buildPanel.render(buildStatus && mission.base ? {
    kind: build.kind, status: buildStatus, preview: build.preview(), best: state.baseLevels[mission.base.base.id] ?? 1,
    canUndo: build.canUndo, canRedo: build.canRedo, dust: skyFor(mission.base.base.id).sol.dust,
    touchHint: !state.buildHintSeen && coarsePointer.matches,
  } : null, state.lang);
  // Build camera: zoomed so a cell is at least ~44 px (52 with margin) in the free part of the screen.
  if (build.active) {
    const panel = buildPanelSize;
    const sheet = panel.width > innerWidth * 0.9; // phones: a bottom sheet
    const free = Math.min(sheet ? innerHeight - panel.height : innerHeight, sheet ? innerWidth : innerWidth - panel.width);
    mission.buildFrame = THREE.MathUtils.clamp((CELL * free) / (4 * 52), 0.35, 1.4);
  }
  missionOverlay.render({
    count: modes.mode === 'launch' ? mission.countdown?.count ?? null : null,
    byHand: !(mission.countdown?.auto ?? true),
    flyingTo: modes.mode === 'travel' ? mission.trip?.to.base.name[state.lang] ?? null : null,
    horizon: mission.horizon && hereSky ? hereSky : null,
    // Exploring on foot (the horizon view): the place's name, the looks taken (the hint goes after the first), a hand driving.
    explore: mission.horizon && hereSky && mission.base ? { base: mission.base.base.id === 'tranquility' ? t('journey.moonLookout', state.lang) : mission.base.base.name[state.lang],
      lunarReturn: canPlanJourney(MOON_RETURN_ROUTE, true),
      body: BODIES.find((b) => b.id === mission.base!.base.body)!.name[state.lang], looks: mission.horizonLooks, hand: state.status.kind === 'tracking',
      moonObservation: mission.base.base.id === 'tranquility' ? mission.moonObservation : undefined,
      passportReturn: moonPassportOrigin !== null,
      // Jezero's time group: the active preset, Restore's original, whether a sunset is ahead (Golden Hour).
      time: mission.base.base.id === 'jezero' ? { preset: sunsetPreview.activePreset(clock.time), restore: sunsetPreview.state?.original ?? null,
        golden: goldenCache.available(mission.base, sunsetPreview.state?.original ?? clock.time) } : null,
      // Jezero's Landmarks list: the framed landmark, and whether Back to overview has a pose to return to.
      landmarks: mission.base.base.id === 'jezero' ? { selected: mission.landmark, canReturn: mission.landmarkCanReturn,
        complete: jezeroLandmarksComplete(), returnAvailable: canPlanJourney(RETURN_ROUTE, true) } : null } : null,
    // Quantized so the overlay only rebuilds a few times a second.
    docking: modes.mode === 'docking' && mission.dock
      ? { altitude: Math.round((mission.dock.state.alt / mission.dock.startAlt) * 50) / 50, auto: mission.dock.auto || state.autoLand, sensitivity: state.steerSensitivity, telemetry: landingTelemetry(mission.dock.state, mission.dock.params),
        // Match the active steering owner, without generating any gesture intents.
        hand: state.status.kind !== 'tracking' ? 'off'
          : (guided?.session.active ? gestures.lastObs?.pose === 'palm' : !!gestures.lastObs?.center) ? 'steer' : 'show',
        jezeroReturn: mission.base?.base.id === RETURN_ROUTE.to && mission.dock.fromId === RETURN_ROUTE.from }
      : null,
  }, state.lang, guided?.session.active ?? false);
  mission.finishJezeroExploreEntry();
  if (pickerFlow.focusRestoredJezeroReturn) {
    const shortcut = document.getElementById('explore-plan-tanegashima-return');
    (shortcut && !shortcut.hidden ? shortcut : document.getElementById('return-orbit'))?.focus({ preventScroll: true });
    pickerFlow.focusRestoredJezeroReturn = false;
  }
  if (resumedSurfaceFocus) {
    document.getElementById(resumedSurfaceFocus)?.focus({ preventScroll: true });
    resumedSurfaceFocus = null;
  }
  mission.fitMoonObservation(innerWidth, innerHeight);
  if (pickerFlow.focusMoonDeck) {
    const focusId = mission.moonObservation ? `moon-observation-${mission.moonObservation}` : 'moon-explore-plan-return';
    (document.getElementById(focusId) ?? document.getElementById('return-orbit'))?.focus({ preventScroll: true });
    pickerFlow.focusMoonDeck = false;
  }
  updateJourney(now);
  const readout = mission.readout();
  if (flight && readout) readout.speed = flightSpeed(flight, state.lang);
  missionHud.render(readout, readout && miniMap(mission, modes.mode === 'travel', system), state.lang);
  if (moonPassportOrigin && (modes.mode !== 'baseView' || mission.base?.base.id !== 'tranquility' || (!mission.horizon && !pickerFlow.moonExploreBeforePicker))) {
    moonPassportOrigin = null;
  }
  const passportExplore = state.passportOpen && canExploreFromPassport();
  passportPanel.render(state.passportOpen, state.passport, state.lang, state.baseLevels, {
    visited: state.jezeroVisits,
    completedAt: state.jezeroCompletedAt,
    canOpen: passportExplore && state.passport.jezero !== undefined,
    trips: mission.jezeroTrips,
  }, mission.lunarTrips, passportExplore);
  weightPanel.render(state.weightOpen, state.weightKg, (state.selected ?? BODIES[state.focus]).id, state.lang);
  hud.render({
    lang: state.lang,
    focused: BODIES[state.focus],
    selected: state.selected,
    status: state.status,
    textures: system.textureStatus,
    quality: state.quality,
    qualitySetting: state.qualitySetting,
    watermark: state.watermark,
    trueScale: state.trueScale,
    weightKg: state.weightKg,
    timeMs: clock.time,
  });
  sunPanel?.render(state.lang, state.selected?.id === 'sun' && livingSun?.energy !== undefined,
    state.focus === 0 && modes.mode === 'solarView', livingSun?.energy);
  shell?.render();
  followAddress();
  resumeOffer?.render(state.lang);
  if(now-checkpointAt>1000){saveCheckpoint();checkpointAt=now;overlay.runtimeInfo=JSON.stringify(runtimeMetrics.report());}
  // Idle eligibility must see this frame's panel visibility before deciding to fade.
  const missionActive = modes.mode === 'launch' || modes.mode === 'travel' || modes.mode === 'docking';
  document.body.classList.toggle('mission-active', missionActive);
  if (document.body.dataset.mode !== modes.mode) document.body.dataset.mode = modes.mode;
  cleanView.update(state.lang, modes.mode);
  chrome.update(now, modes.mode, gestures.ui.pointer !== null);
  if (terminalHud?.insets) rig.setInsets(terminalHud.insets);
  if (journeyFrameCut) { journeyFrameCut = false; rig.settleFraming(); }
  if (cleanView.active) rig.setInsets({ top: 0, right: 0, bottom: 0, left: 0 });
  // Optional warm-up must not retain programs belonging to replaceable base or
  // mission owners. Defer until navigation returns to the persistent scene.
  if (prewarmPending && !showcases.hasEntries && (modes.mode === 'focus' || modes.mode === 'solarView')) {
    prewarmPending = false; // coalesce rapid quality requests
    void pipeline.prewarm();
  }
  lastCpuMs = performance.now() - cpuStart;
  const frameEnd = performance.now();
  if (!adaptiveOn || present) runtimeMetrics.render(frameEnd);
  diagnostics?.frame(frameEnd, diagnosticsContext);
  debug.frameStats?.frame(now, lastCpuMs);
});

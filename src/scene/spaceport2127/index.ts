import * as THREE from 'three';
import type { DesignFrame, DesignInput, DesignModule, PortDesign } from '../portDesign';
import { groundAt, type SpaceportSite } from '../spaceportCollision';
import { City, createSky } from './city';
import { type CityData, loadCity, type Look, TIERS, type Tier } from './cityData';
import { inPort } from './place';
import { directorFor, FOLLOW, LANDING_SIDE, PAD_SHOT, SHOTS } from './shots';

/** The kept data of the last city. The ground view and the launch share it, so a launch does not load it again. */
let kept: { tier: Tier; data: Promise<CityData> } | null = null;

function chooseTier(low: boolean): Tier {
  if (low) return 'low';
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8, cores = navigator.hardwareConcurrency || 4;
  if (matchMedia('(pointer: coarse)').matches) return 'low';
  return memory >= 8 && cores >= 8 ? 'high' : 'medium';
}

/**
 * Tanegashima 2127 (?flags=spaceport2127): the city of the film in place of the authored campus, in the Ground View and
 * in the launch. It only draws. The rocket, its heading, the mission and its physics are read, never changed.
 */
export async function openCity(low: boolean): Promise<DesignModule> {
  const tier = chooseTier(low);
  if (kept?.tier !== tier) kept = { tier, data: loadCity(tier) };
  const mine = kept;
  const data = await mine.data.catch((error) => { if (kept === mine) kept = null; throw error; });
  const { values, start, step, size } = data.heights, terrain: SpaceportSite['terrain'] = { x: start, z: start, dx: step, dz: step, columns: size, rows: size, heights: values };
  const site = (authored: SpaceportSite): SpaceportSite => {
    const box = (min: THREE.Vector3, max: THREE.Vector3) => { const b = new THREE.Box3().setFromPoints([min, max]); return { min: b.min.toArray(), max: b.max.toArray() }; };
    const place = (id: 'assembly' | 'control' | 'pad', bounds: SpaceportSite['landmarks'][number]['bounds'], shot: { eye: readonly number[]; target: readonly number[] }) =>
      ({ id, bounds, eye: [...shot.eye] as [number, number, number], target: [...shot.target] as [number, number, number] });
    return {
      ...authored, terrain, colliders: [],
      // The rocket comes home to the pad it left from: the city has no second one of that size.
      landing: { ...authored.landing, center: [0, groundAt({ terrain } as SpaceportSite, 0, 0), 0] },
      landmarks: [
        place('assembly', box(inPort(-240, -150, 8), inPort(-110, -20, 50)), SHOTS.terminal.wide),
        // The nearest thing to the campus's control tower: the domed station beside the pad.
        place('control', box(inPort(51, 2, 10), inPort(75, 26, 26)), { eye: inPort(112, -34, 40).toArray(), target: inPort(63, 14, 17).toArray() }),
        place('pad', box(inPort(-40, -40, 8), inPort(40, 40, 72)), SHOTS.vehicle.wide),
      ],
    };
  };
  const ground = { terrain } as SpaceportSite;

  class CityDesign implements PortDesign {
    readonly site: SpaceportSite;
    private readonly city: City;
    private readonly sky: ReturnType<typeof createSky>;
    private readonly light: Light;
    constructor(input: DesignInput) {
      const { scene, model, renderer } = input;
      this.site = site(input.site);
      this.city = new City(data, input.host === 'preview');
      this.sky = createSky(data, renderer);
      this.light = new Light(input, data, this.sky, this.city.mirrors);
      model.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        for (let up: THREE.Object3D | null = node; up; up = up.parent) if (/^CTRL[_ |]+Shuttle/.test(up.name)) return; // the rocket and its flames stay
        node.visible = false;
      });
      scene.add(this.city.root);
    }
    update(frame: DesignFrame) {
      const { night, lamp, haze } = this.light.update(frame);
      this.city.setLight(night, lamp, haze);
      this.city.update(frame.time, frame.camera);
    }
    dispose() { this.light.dispose(); this.sky.dispose(); this.city.dispose(); }
  }

  return {
    SpaceportDesign: CityDesign,
    CameraDirector: directorFor((x, z) => groundAt(ground, x, z)),
    PAD_SHOT, FOLLOW, viewShots: { overview: SHOTS.coast, terminal: SHOTS.terminal, deck: SHOTS.deck, garden: SHOTS.bridge },
    landingSide: LANDING_SIDE, wholePort: true,
    previewDay: () => ({
      sun: sunAt(data.look, 1).toArray(), sunColor: data.look.sun.color, sunIntensity: data.look.sun.strength,
      horizon: [.52, .62, .72], mid: [.3, .45, .66], zenith: [.12, .25, .5], sky: 1, hemiGround: 0, hemi: 0, hemiWhite: 0,
      fill: { sky: new THREE.Color(0), ground: new THREE.Color(0), intensity: 0 }, env: 1, exposure: 2 ** data.look.exposure, fog: [6000, 60000], landFade: [.1, .15, .2],
    }),
  };
}

interface Mood { sun: number; env: number; night: number; lamp: number; exposure: number; haze: THREE.Color; tint: THREE.Color }
const rgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b);
const DAY: Mood = { sun: 1, env: 1, night: 0, lamp: .5, exposure: 1, haze: rgb(.52, .62, .72), tint: rgb(1, 1, 1) };
const SUNSET: Mood = { sun: .75, env: .55, night: .45, lamp: .9, exposure: 1.05, haze: rgb(.86, .52, .36), tint: rgb(1, .62, .36) };
const NIGHT: Mood = { sun: .26, env: .15, night: 1, lamp: 1.6, exposure: 1.7, haze: rgb(.035, .05, .09), tint: rgb(.55, .68, 1) };

/** The Sun of the film by day, 7 deg high at sunset; at night the same light is the Moon. The picture of the sky stays where it is. */
function sunAt(look: Look, day: number, night = 0) {
  const d = inPort(...look.sun.direction).sub(inPort(0, 0, 0)).normalize(), high = Math.asin(d.y);
  const height = night > 0 ? THREE.MathUtils.lerp(THREE.MathUtils.degToRad(7), THREE.MathUtils.degToRad(38), night) : THREE.MathUtils.lerp(THREE.MathUtils.degToRad(7), high, day);
  const flat = Math.hypot(d.x, d.z);
  return d.set(d.x / flat * Math.cos(height), Math.sin(height), d.z / flat * Math.cos(height));
}

/** Takes over the host scene's Sun, fill, fog and tone while the city stands, and hands them back afterwards. */
class Light {
  private readonly sun: THREE.DirectionalLight | null = null;
  private readonly fill: THREE.HemisphereLight | null = null;
  private readonly hidden: THREE.Object3D[] = [];
  private readonly fog = new THREE.Fog(0, 6000, 60000);
  private readonly mood = { ...DAY, haze: DAY.haze.clone(), tint: DAY.tint.clone() };
  private readonly before;
  private frame = 0;
  constructor(private readonly input: DesignInput, private readonly data: CityData, private readonly sky: ReturnType<typeof createSky>, private readonly mirrors: readonly THREE.MeshStandardMaterial[]) {
    const { scene, renderer } = input;
    for (const child of scene.children) {
      if (child instanceof THREE.DirectionalLight) this.sun = child;
      else if (child instanceof THREE.HemisphereLight) this.fill = child;
      // The authored campus's own lamps would light spots in the air; the glow under the engines (longer reach) stays.
      else if ((child instanceof THREE.PointLight && child.distance === 24) || child.name === 'Preview daylight sky') { if (child.visible) this.hidden.push(child); }
    }
    for (const node of this.hidden) node.visible = false;
    const s = this.sun, c = s?.shadow.camera;
    this.before = {
      fog: scene.fog, background: scene.background, environment: scene.environment, tone: renderer.toneMapping,
      shadow: s && c && { size: s.shadow.mapSize.x, bias: s.shadow.bias, normalBias: s.shadow.normalBias, left: c.left, right: c.right, top: c.top, bottom: c.bottom, near: c.near, far: c.far, target: s.target.position.clone() },
    };
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.type = THREE.PCFShadowMap; // what three draws for the hosts' soft type anyway; named here, the shaders built ahead are the ones used
    // Reading the sky's light for every pixel took two thirds of a frame on a phone (Redmi 12 5G): there the sky and the
    // ground light the city as two plain colours, and only water and glass mirror the picture.
    scene.environment = this.plain ? null : this.sky.light;
    if (this.plain) for (const m of mirrors) { m.envMap = this.sky.light; m.envMapRotation.copy(this.sky.turn); }
    scene.environmentRotation.copy(this.sky.turn); scene.backgroundRotation.copy(this.sky.turn);
    if (s && this.follows) { s.shadow.bias = -.0006; s.shadow.normalBias = .35; this.sizeShadow(TIERS[data.tier].shadow || s.shadow.mapSize.x); }
  }
  private get plain() { return this.data.tier === 'low' && !!this.fill; }
  /** In the ground view the shadow map stays with the camera; the launch keeps its own maps, drawn once. */
  private get follows() { return this.input.host === 'ground'; }
  private sizeShadow(size: number) {
    const shadow = this.sun?.shadow;
    if (!shadow || shadow.mapSize.x === size) return;
    shadow.map?.dispose(); shadow.map = null; shadow.mapSize.set(size, size);
  }
  update({ sunElevation: e, camera, low, reduced }: DesignFrame) {
    const { scene, renderer } = this.input, { sun, fill, mood, data } = this;
    const day = THREE.MathUtils.smoothstep(e, 3, 14), night = 1 - THREE.MathUtils.smoothstep(e, -9, 0), from = night > 0 ? NIGHT : DAY, share = night > 0 ? night : day;
    for (const k of ['sun', 'env', 'night', 'lamp', 'exposure'] as const) mood[k] = THREE.MathUtils.lerp(SUNSET[k], from[k], share);
    mood.haze.lerpColors(SUNSET.haze, from.haze, share); mood.tint.lerpColors(SUNSET.tint, from.tint, share);
    this.fog.color.copy(mood.haze);
    scene.fog = this.fog; scene.background = this.sky.background; scene.backgroundIntensity = scene.environmentIntensity = mood.env;
    renderer.toneMappingExposure = 2 ** data.look.exposure * mood.exposure;
    if (fill && this.plain) {
      fill.color.copy(this.sky.mean.sky); fill.groundColor.copy(this.sky.mean.ground); fill.intensity = Math.PI * mood.env;
      for (const m of this.mirrors) m.envMapIntensity = mood.env;
    } else if (fill) fill.intensity = 0;
    if (sun) {
      sun.intensity = data.look.sun.strength * mood.sun; sun.color.setRGB(...data.look.sun.color).multiply(mood.tint);
      if (this.follows) this.followCamera(sun, sunAt(data.look, day, night), camera, low, reduced);
    }
    return mood;
  }
  private followCamera(sun: THREE.DirectionalLight, way: THREE.Vector3, camera: THREE.PerspectiveCamera, low: boolean, reduced: boolean) {
    const reach = THREE.MathUtils.clamp(camera.position.y * 1.3, 40, 260), texel = 2 * reach / sun.shadow.mapSize.x, c = sun.shadow.camera;
    const at = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(reach * .9).add(camera.position);
    at.set(Math.round(at.x / texel) * texel, Math.max(0, Math.round(at.y / texel) * texel), Math.round(at.z / texel) * texel);
    sun.target.position.copy(at); sun.target.updateMatrixWorld();
    sun.position.copy(at).addScaledVector(way, 600);
    if (c.right !== reach) { c.left = c.bottom = -reach; c.right = c.top = reach; c.near = 50; c.far = 1400; c.updateProjectionMatrix(); }
    if (!low && (!reduced || this.frame % 8 === 0) && this.frame % (this.data.tier === 'high' ? 1 : 2) === 0) this.input.renderer.shadowMap.needsUpdate = true;
    this.frame++;
  }
  dispose() {
    const { scene, renderer } = this.input, { before, sun } = this;
    for (const node of this.hidden) node.visible = true;
    renderer.toneMapping = before.tone;
    scene.fog = before.fog; scene.background = before.background; scene.environment = before.environment;
    scene.backgroundIntensity = scene.environmentIntensity = 1; scene.backgroundRotation.set(0, 0, 0); scene.environmentRotation.set(0, 0, 0);
    if (!sun || !before.shadow || !this.follows) return;
    const { size, bias, normalBias, target, ...camera } = before.shadow;
    sun.shadow.bias = bias; sun.shadow.normalBias = normalBias; sun.target.position.copy(target); sun.target.updateMatrixWorld();
    Object.assign(sun.shadow.camera, camera); sun.shadow.camera.updateProjectionMatrix(); this.sizeShadow(size);
  }
}

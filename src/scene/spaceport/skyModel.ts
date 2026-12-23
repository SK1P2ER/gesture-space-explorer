import * as THREE from 'three';
import { P24_EXPOSURE, P24_SUN_DIRECTION } from '../p24BlenderLook';
import type { LightingPreset } from '../previewDaylight';

/**
 * The daylight of Tanegashima 2126 as pure data: everything the sky, haze, sun and fill light need for one
 * Sun elevation. No renderer and no scene, so it is tested on its own.
 */
type RGB = readonly [number, number, number];
interface SkyKey {
  /** Sun elevation, degrees. */
  at: number;
  zenith: RGB; middle: RGB;
  /** The horizon, and also the fog: land and sea dissolve into exactly this colour. */
  haze: RGB;
  glow: RGB;
  cloud: RGB; cloudShade: RGB;
  sea: RGB;
  sun: RGB; sunIntensity: number;
  fill: RGB; bounce: RGB; fillIntensity: number;
  /** Exponential-squared fog density, per metre. */
  fog: number;
  stars: number;
}

// Linear, scene-referred values, balanced for the exposure the host already sets (1.14 by day … 1.29 at night). They pass
// through the same AgX curve as the port, which washes out bright colour: a vivid sky is a darker, purer one.
const NIGHT = {
  zenith: [.0045, .010, .034], middle: [.011, .027, .078], haze: [.030, .060, .128], glow: [0, 0, 0],
  cloud: [.048, .070, .125], cloudShade: [.016, .030, .066], sea: [.007, .020, .046],
  sun: [.66, .72, 1], sunIntensity: .66, fill: [.40, .44, .86], bounce: [.12, .12, .19], fillIntensity: .72,
  fog: .00027, stars: 1,
} as const;
const KEYS: readonly SkyKey[] = [
  { at: -14, ...NIGHT },
  { at: -9, ...NIGHT, zenith: [.009, .026, .095], middle: [.030, .068, .20], haze: [.150, .130, .235], glow: [.16, .055, .03], sunIntensity: .30, fillIntensity: .9, stars: .6 },
  { at: -4.5, zenith: [.022, .070, .245], middle: [.100, .150, .37], haze: [.44, .235, .270], glow: [.80, .24, .05],
    cloud: [.62, .27, .29], cloudShade: [.12, .12, .25], sea: [.022, .056, .110], sun: [1, .50, .30], sunIntensity: 0,
    fill: [.56, .60, .98], bounce: [.27, .21, .22], fillIntensity: 1.2, fog: .00028, stars: .1 },
  { at: 0, zenith: [.044, .120, .37], middle: [.270, .220, .43], haze: [.80, .325, .165], glow: [1.45, .44, .07],
    cloud: [1.25, .42, .20], cloudShade: [.33, .19, .30], sea: [.036, .085, .140], sun: [1, .42, .14], sunIntensity: 2.0,
    fill: [.80, .66, .84], bounce: [.42, .28, .20], fillIntensity: 1.35, fog: .00029, stars: 0 },
  { at: 6, zenith: [.050, .155, .46], middle: [.310, .290, .50], haze: [.86, .440, .215], glow: [1.45, .54, .12],
    cloud: [1.40, .66, .32], cloudShade: [.46, .30, .37], sea: [.038, .105, .165], sun: [1, .54, .23], sunIntensity: 4.4,
    fill: [.84, .74, .84], bounce: [.46, .33, .23], fillIntensity: 1.35, fog: .00027, stars: 0 },
  { at: 16, zenith: [.045, .180, .56], middle: [.160, .385, .78], haze: [.56, .64, .70], glow: [.80, .52, .26],
    cloud: [1.15, .98, .80], cloudShade: [.50, .54, .64], sea: [.030, .120, .20], sun: [1, .82, .60], sunIntensity: 3.3,
    fill: [.72, .80, .97], bounce: [.38, .35, .29], fillIntensity: 1.15, fog: .00023, stars: 0 },
  { at: 40, zenith: [.026, .135, .52], middle: [.085, .315, .80], haze: [.405, .640, .860], glow: [.42, .38, .28],
    cloud: [1.18, 1.18, 1.16], cloudShade: [.55, .66, .80], sea: [.024, .115, .20], sun: [1, .93, .82], sunIntensity: 3.5,
    fill: [.76, .85, 1], bounce: [.37, .36, .31], fillIntensity: .92, fog: .0002, stars: 0 },
];

const COLORS = ['zenith', 'middle', 'haze', 'glow', 'cloud', 'cloudShade', 'sea', 'sun', 'fill', 'bounce'] as const;
const NUMBERS = ['sunIntensity', 'fillIntensity', 'fog', 'stars'] as const;

export class SkyState {
  readonly zenith = new THREE.Color(); readonly middle = new THREE.Color(); readonly haze = new THREE.Color();
  readonly glow = new THREE.Color(); readonly cloud = new THREE.Color(); readonly cloudShade = new THREE.Color();
  readonly sea = new THREE.Color(); readonly sun = new THREE.Color(); readonly fill = new THREE.Color(); readonly bounce = new THREE.Color();
  sunIntensity = 0; fillIntensity = 0; fog = .0002; stars = 0;
  /** Toward the Sun's disc (it may be below the horizon). */
  readonly sunDirection = new THREE.Vector3();
  /** Toward the light that draws the shadows: the Sun, or the Moon once the Sun has gone. */
  readonly lightDirection = new THREE.Vector3();

  set(elevation: number): this {
    let i = 1;
    while (i < KEYS.length - 1 && KEYS[i].at < elevation) i++;
    const a = KEYS[i - 1], b = KEYS[i], t = THREE.MathUtils.smoothstep(elevation, a.at, b.at);
    for (const name of COLORS) {
      const from = a[name], to = b[name];
      this[name].setRGB(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t, THREE.LinearSRGBColorSpace);
    }
    for (const name of NUMBERS) this[name] = a[name] + (b[name] - a[name]) * t;
    sunDirection(elevation, this.sunDirection);
    if (elevation < -4.5) this.lightDirection.copy(MOON);
    else sunDirection(Math.max(elevation, 16), this.lightDirection);
    return this;
  }
}

/** The Sun's elevation (degrees) that stands for each light of the Launch Preview. */
export const PREVIEW_ELEVATION = { day: 40, sunset: 4, night: -20 } as const;

/**
 * Day in the Launch Preview, in the ground view's midday colours. The Sun stays where the preview has it: its shadow
 * maps are drawn once, for that direction, and the disc in the sky must agree with them.
 */
export function previewDay(): LightingPreset {
  const sky = new SkyState().set(PREVIEW_ELEVATION.day);
  const rgb = (color: THREE.Color): RGB => [color.r, color.g, color.b];
  return {
    sun: P24_SUN_DIRECTION, sunColor: rgb(sky.sun), sunIntensity: sky.sunIntensity,
    horizon: rgb(sky.haze), mid: rgb(sky.middle), zenith: rgb(sky.zenith), sky: 1,
    hemiGround: 0xffffff, hemi: 1, hemiWhite: 1, fill: { sky: sky.fill, ground: sky.bounce, intensity: sky.fillIntensity },
    env: .72, exposure: P24_EXPOSURE,
    // Linear, like the preview's other lights (another kind of fog would recompile every shader), about as thick as the ground's.
    fog: [900, 7600], landFade: [sky.sea.r, sky.sea.g, sky.sea.b],
  };
}

export const MOON = new THREE.Vector3(-.62, .56, .55).normalize();

/**
 * The open sea (+z) is the Pacific, east; so west is inland (-z) and south is -x. The Sun stands south-east over the
 * coast at noon and sets west-north-west behind the hills, inside the establishing shot. It never climbs quite as high
 * as the real one: an overhead Sun flattens every building.
 */
export function sunDirection(elevation: number, out: THREE.Vector3) {
  const high = THREE.MathUtils.smoothstep(elevation, 6, 50);
  const azimuth = THREE.MathUtils.lerp(.26, -2.02, high); // from west (-z), positive toward north (+x)
  const height = THREE.MathUtils.degToRad(elevation > 0 ? elevation * .8 : elevation);
  return out.set(Math.sin(azimuth) * Math.cos(height), Math.sin(height), -Math.cos(azimuth) * Math.cos(height));
}

const WIDTH = 128, HEIGHT = 64;
/**
 * The sky as a small equirectangular picture for the port's glass and metal to reflect. Painted on the CPU (8k texels),
 * so it needs no renderer; three filters it for roughness when it is first used. Make a new one when the light changes.
 */
export function paintSkyReflection(state: SkyState): THREE.DataTexture {
  const data = new Uint16Array(WIDTH * HEIGHT * 4), direction = new THREE.Vector3(), color = new THREE.Color(), ground = new THREE.Color();
  ground.copy(state.bounce).multiplyScalar(.45 * state.fillIntensity).lerp(state.sea, .35);
  const half = THREE.DataUtils.toHalfFloat, one = half(1);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    // three's equirect lookup: u = atan(z, x) / 2π + .5, v = asin(y) / π + .5
    const latitude = ((y + .5) / HEIGHT - .5) * Math.PI, longitude = ((x + .5) / WIDTH - .5) * Math.PI * 2;
    direction.set(Math.cos(latitude) * Math.cos(longitude), Math.sin(latitude), Math.cos(latitude) * Math.sin(longitude));
    const up = Math.max(direction.y, 0);
    color.copy(state.haze).lerp(state.middle, THREE.MathUtils.smoothstep(up, 0, .17)).lerp(state.zenith, THREE.MathUtils.smoothstep(up, .12, .85));
    const toward = Math.max(direction.dot(state.sunDirection), 0);
    const glow = .28 * toward ** 6 + .9 * toward ** 40;
    color.r += state.glow.r * glow; color.g += state.glow.g * glow; color.b += state.glow.b * glow;
    if (direction.y < 0) color.lerp(ground, THREE.MathUtils.smoothstep(-direction.y, 0, .12));
    const i = (y * WIDTH + x) * 4;
    data[i] = half(color.r); data[i + 1] = half(color.g); data[i + 2] = half(color.b); data[i + 3] = one;
  }
  const texture = new THREE.DataTexture(data, WIDTH, HEIGHT, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping);
  texture.name = 'T26 | sky reflection';
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

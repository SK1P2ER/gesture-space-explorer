import type * as THREE from 'three';
import { type Atmosphere, dustFor } from '../data/atmosphere';
import { setBaseLayer } from './baseKit/baseLighting';
import { type BaseNode, padFrame } from './bases';
import { DUST_PUFFS, PadDust } from './padDust';
import { Rocket, type RocketOptions } from './rocketKit';

/**
 * Owns the mission's rocket + pad-dust kit: lazy build on first use, rebuild when quality options change
 * (preserving booster separation), single-shot disposal when leaving bases/trips, base-layer/shadow syncing,
 * night dimming, and pad-dust settling.
 */
export class MissionRocket {
  private kit: { rocket: Rocket; key: string; dust: PadDust; layers?: string } | null = null;
  private night = 0;
  /** The pad the dust is on (it settles there after the engines stop). */
  private pad: BaseNode | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly options: () => RocketOptions,
  ) {}

  get dustPad(): BaseNode | null {
    return this.pad;
  }

  /** Lazy scene group: builds the rocket and its pad dust on first read, honouring whether the booster is stacked. */
  group(stacked: boolean): THREE.Group {
    if (!this.kit) this.build(stacked);
    return this.kit!.rocket.group;
  }

  /** Frees the current kit if quality options changed (the next read rebuilds it at the new quality). */
  sync() {
    if (this.kit && this.kit.key !== JSON.stringify(this.options())) this.free();
  }

  /** Disposes the rocket and its pad dust once, removing both from the scene. */
  free() {
    this.kit?.rocket.dispose();
    this.kit?.dust.dispose();
    this.kit = null;
  }

  /** Windows glow after dark; sunlit paint and dust dim. */
  setNight(night: number, onBase: boolean) {
    this.night = night;
    this.kit?.rocket.setNight(night, onBase);
  }

  /** Moves the rocket and its pad dust onto or off the base pass and updates shadow casting when the key changes. */
  setLayers(onBase: boolean, dustOnBase: boolean, shadows: boolean, stacked: boolean) {
    if (!this.kit) return;
    const key = `${onBase}|${dustOnBase}|${shadows}|${stacked}`;
    if (this.kit.layers === key) return;
    setBaseLayer(this.kit.rocket.group, onBase);
    this.kit.rocket.setShadows(onBase && shadows);
    setBaseLayer(this.kit.dust.mesh, dustOnBase);
    this.kit.layers = key;
  }

  /** The rocket and its dust as scene branches (for the base lighting pass). */
  roots(): THREE.Object3D[] {
    return this.kit ? [this.kit.rocket.group, this.kit.dust.mesh] : [];
  }

  /** The rocket's geometry/material stats, if currently built. */
  stats() {
    return this.kit?.rocket.stats() ?? null;
  }

  update(dt: number) {
    this.kit?.rocket.update(dt);
  }

  setThrust(level: number, seconds: number, air: Atmosphere, reducedMotion: boolean) {
    this.kit?.rocket.setThrust(level, seconds, air, reducedMotion);
  }

  setLegs(deploy: number) {
    this.kit?.rocket.setLegs(deploy);
  }

  setLander(lander: boolean) {
    this.kit?.rocket.setLander(lander);
  }

  restack() {
    this.kit?.rocket.restack();
  }

  separate(instant: boolean) {
    this.kit?.rocket.separate(instant);
  }

  boosterWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    return this.kit!.rocket.booster.getWorldPosition(out);
  }

  /** Updates pad dust emission and settling; remembers `activePad` while engines are near a pad. */
  updateDust(dt: number, camera: THREE.Camera, emit: number, activePad: BaseNode | null) {
    if (activePad) this.pad = activePad;
    const pad = this.pad;
    const dust = pad ? dustFor(pad.base.body) : { amount: 0, color: 0 };
    this.kit?.dust.update(dt, pad ? padFrame(pad) : null, camera, emit, dust.amount, dust.color, this.night);
  }

  private build(stacked: boolean) {
    const opts = this.options();
    const key = JSON.stringify(opts);
    const rocket = new Rocket(opts);
    if (!stacked) rocket.separate(true); // the booster is long gone: a lander
    const dust = new PadDust(opts.quality === 'low' ? DUST_PUFFS.few : DUST_PUFFS.full);
    this.scene.add(rocket.group, dust.mesh);
    this.kit = { rocket, key, dust };
  }
}

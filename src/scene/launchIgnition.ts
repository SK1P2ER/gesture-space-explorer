import * as THREE from 'three';

// One small procedural bloom, shared by the shuttle's two engines. No scene lights
// or postprocessing pass. Fade from a white-hot core into a soft amber fringe.
function ignitionMaterial() {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / size * 2 - 1;
    const y = (Math.floor(i / size) + 0.5) / size * 2 - 1;
    const r = Math.hypot(x, y);
    const core = Math.exp(-30 * r * r);
    pixels[4 * i] = 255;
    pixels[4 * i + 1] = 95 + 160 * core;
    pixels[4 * i + 2] = 30 + 225 * core;
    pixels[4 * i + 3] = 255 * Math.max(0, 1 - r) ** 2;
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return new THREE.SpriteMaterial({
    map, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  });
}

/** Presentation only. Read the firing nozzles each frame as the shuttle can
 * replace the procedural model mid-launch. */
export class LaunchIgnition {
  private readonly glows: THREE.Sprite[] = [];

  constructor(private readonly scene: THREE.Scene) {}

  update(rocket: THREE.Group | null, elapsed: number, reducedMotion: boolean, lowQuality: boolean) {
    const enabled = rocket?.visible && !reducedMotion && !lowQuality && elapsed > 0 && elapsed < 1.6;
    let count = 0;
    if (enabled) {
      const burst = THREE.MathUtils.smoothstep(elapsed, 0, 0.14);
      const fade = 1 - THREE.MathUtils.smoothstep(elapsed, 0.2, 1.6);
      rocket.traverseVisible((node) => {
        if (node.name !== 'flame' && node.name !== 'flame:booster-right' && node.name !== 'flame:upper') return;
        let glow = this.glows[count++];
        if (!glow) {
          glow = new THREE.Sprite(this.glows[0]?.material ?? ignitionMaterial());
          glow.name = 'launch:ignition';
          this.glows.push(glow);
        }
        if (!glow.parent) this.scene.add(glow);
        glow.layers.mask = node.layers.mask;
        // The rocket group lives directly under the scene. Offset along its
        // exhaust axis in nozzle space, including any stage and design offsets.
        glow.position.set(0, -0.09, 0);
        for (let object: THREE.Object3D | null = node; object && object !== this.scene; object = object.parent) {
          glow.position.multiply(object.scale).applyQuaternion(object.quaternion).add(object.position);
        }
        glow.scale.setScalar(rocket.scale.y * (0.48 + 0.48 * burst) * (0.65 + 0.35 * fade));
        glow.material.opacity = 0.58 * burst * fade;
      });
    }
    for (let i = count; i < this.glows.length; i++) this.glows[i].removeFromParent();
  }

  dispose() {
    for (const glow of this.glows) glow.removeFromParent();
    const material = this.glows[0]?.material;
    material?.map?.dispose();
    material?.dispose();
    this.glows.length = 0;
  }
}

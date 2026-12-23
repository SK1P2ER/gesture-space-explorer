import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Paint colours used by the bridge, the railway and the pad lights (the kit's palette, as vertex colours). */
export const PAINT = {
  ceramic: 0xe4e8e7, titanium: 0x98a3aa, navy: 0x1b3045, concrete: 0xb0b4b0, wood: 0xa8703f, glass: 0x1d3a4b,
  cyan: 0x6fe3e8, amber: 0xffa545, warm: 0xffd9a8, skin: 0xc79a78, rubber: 0x2b2f33,
} as const;
export type PaintColor = keyof typeof PAINT;
const GLOWS: Partial<Record<PaintColor, number>> = { cyan: 1, amber: 1, warm: 1 };

/**
 * Like the kit's Batch, but every colour (light strips included) ends in one mesh and one draw call. For slender things
 * seen from afar, where one roughness for all of them is enough.
 */
export class PaintBatch {
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly color = new THREE.Color();
  private readonly at = new THREE.Matrix4();

  /** Takes ownership of `geometry`. `paint` may choose per triangle from its centre, before `matrix` is applied. */
  add(paint: PaintColor | ((center: THREE.Vector3) => PaintColor), geometry: THREE.BufferGeometry, matrix?: THREE.Matrix4): this {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (flat !== geometry) geometry.dispose();
    for (const name of Object.keys(flat.attributes)) if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name);
    flat.clearGroups();
    const position = flat.getAttribute('position'), colors = new Float32Array(position.count * 4), center = new THREE.Vector3();
    for (let i = 0; i < position.count; i += 3) {
      center.set(0, 0, 0);
      for (let k = 0; k < 3; k++) { center.x += position.getX(i + k) / 3; center.y += position.getY(i + k) / 3; center.z += position.getZ(i + k) / 3; }
      const name = typeof paint === 'string' ? paint : paint(center);
      this.color.setHex(PAINT[name]);
      // Alpha carries "this is a lamp"; the material is opaque.
      for (let k = 0; k < 3; k++) colors.set([this.color.r, this.color.g, this.color.b, 1 - (GLOWS[name] ?? 0)], (i + k) * 4);
    }
    flat.setAttribute('color', new THREE.BufferAttribute(colors, 4));
    if (matrix) flat.applyMatrix4(matrix);
    this.parts.push(flat);
    return this;
  }

  box(paint: PaintColor, size: readonly [number, number, number], at: readonly [number, number, number], yaw = 0): this {
    return this.add(paint, new THREE.BoxGeometry(...size), this.at.makeRotationY(yaw).setPosition(...at));
  }

  /** A tapered round bar between two points. */
  strut(paint: PaintColor, from: THREE.Vector3, to: THREE.Vector3, bottom: number, top = bottom, sides = 8): this {
    const axis = to.clone().sub(from), length = axis.length();
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
    return this.add(paint, new THREE.CylinderGeometry(top, bottom, length, sides, 1, true), new THREE.Matrix4().compose(from.clone().add(to).multiplyScalar(.5), turn, new THREE.Vector3(1, 1, 1)));
  }

  build(name: string, material: THREE.Material): THREE.Mesh {
    const geometry = mergeGeometries(this.parts);
    for (const part of this.parts) part.dispose();
    this.parts.length = 0;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

export interface PaintMaterial { material: THREE.MeshStandardMaterial; setGlow(level: number): void }

export function createPaintMaterial(): PaintMaterial {
  const glow = { value: .5 };
  const material = new THREE.MeshStandardMaterial({ name: 'T26 | Paint', vertexColors: true, roughness: .46, metalness: .08 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPaintGlow = glow;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uPaintGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * (1.0 - vColor.a) * uPaintGlow;');
  };
  material.customProgramCacheKey = () => 't26-paint';
  return { material, setGlow(level) { glow.value = level; } };
}

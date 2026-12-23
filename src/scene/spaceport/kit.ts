import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** The shared palette of Tanegashima 2126. Every part draws with these, so a material is one program and one state. */
export function createKit() {
  const standard = (name: string, color: number, roughness: number, metalness: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ name: `T26 | ${name}`, color, roughness, metalness, ...extra });
  const materials = {
    ceramic: standard('White ceramic', 0xe9edec, .42, .04),
    titanium: standard('Brushed titanium', 0x9aa6ad, .38, .72),
    navy: standard('Navy structure', 0x14263a, .55, .35),
    concrete: standard('Pale concrete', 0xb4b8b4, .92, 0),
    wood: standard('Cedar', 0xa8703f, .68, 0),
    /** Opaque, sky-reflecting glazing: no sorting and no overdraw. Glows warm from inside at night. */
    glass: standard('Curved glass', 0x27495c, .12, .6, { emissive: 0xffb066, emissiveIntensity: 0 }),
    cyan: standard('Cyan guidance', 0x7fe6ea, .5, 0, { emissive: 0x54dfe6, emissiveIntensity: .5 }),
    amber: standard('Amber navigation', 0xffc27a, .5, 0, { emissive: 0xffa040, emissiveIntensity: .6 }),
  };
  return {
    materials,
    /** 0 day … 1 night: windows and guidance lights come up as daylight goes. */
    setNight(night: number) {
      materials.glass.emissiveIntensity = night * .32;
      materials.cyan.emissiveIntensity = .5 + night * 1.3;
      materials.amber.emissiveIntensity = .6 + night * 1.6;
    },
    dispose() { for (const material of Object.values(materials)) material.dispose(); },
  };
}
export type Kit = ReturnType<typeof createKit>;
export type KitMaterial = keyof Kit['materials'];

const IDENTITY = new THREE.Matrix4();

/** Collects static geometry and merges it into one mesh per material: a whole building costs a handful of draw calls. */
export class Batch {
  private readonly parts = new Map<KitMaterial, THREE.BufferGeometry[]>();

  /** Takes ownership of `geometry` (it is consumed). */
  add(material: KitMaterial, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4 = IDENTITY): this {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (flat !== geometry) geometry.dispose();
    for (const name of Object.keys(flat.attributes)) if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name);
    if (!flat.getAttribute('normal')) flat.computeVertexNormals();
    flat.morphAttributes = {};
    flat.clearGroups();
    flat.applyMatrix4(matrix);
    const list = this.parts.get(material);
    if (list) list.push(flat); else this.parts.set(material, [flat]);
    return this;
  }

  box(material: KitMaterial, size: readonly [number, number, number], at: readonly [number, number, number], yaw = 0): this {
    return this.add(material, new THREE.BoxGeometry(...size), new THREE.Matrix4().makeRotationY(yaw).setPosition(...at));
  }

  build(kit: Kit, name: string): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const [material, list] of this.parts) {
      const geometry = mergeGeometries(list);
      for (const part of list) part.dispose();
      const mesh = new THREE.Mesh(geometry, kit.materials[material]);
      mesh.name = `${name} | ${material}`;
      mesh.castShadow = material !== 'cyan' && material !== 'amber';
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.parts.clear();
    return group;
  }
}

/** Disposes every geometry below `root` (materials belong to the kit). */
export function disposeGeometry(root: THREE.Object3D) {
  root.traverse((node) => {
    if (node instanceof THREE.InstancedMesh) node.dispose();
    if (node instanceof THREE.Mesh || node instanceof THREE.Points || node instanceof THREE.LineSegments) node.geometry.dispose();
  });
  root.removeFromParent();
}

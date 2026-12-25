import * as THREE from 'three';
import { share } from './assets';
import { type Actor, type CityData, DOWN, type Skin, TIERS, UP } from './cityData';
import { createMaterials } from './materials';
import { CITY_MATRIX, CITY_TURN } from './place';

const LOOP = 20, FPS = 12;
/** Traffic jumps back to its start every 20 s. It shrinks away and returns around the jump instead of leaping. */
const HIDE = .35;

/** The city drawn in one scene, by one renderer. */
export class City {
  readonly root = new THREE.Group();
  private readonly turn = new THREE.Matrix3().setFromMatrix4(CITY_MATRIX);
  private readonly materials: ReturnType<typeof createMaterials>;
  /** What mirrors the sky: on phones only these get its picture (index.ts, Light). */
  readonly mirrors: THREE.MeshStandardMaterial[];
  private readonly own: { dispose(): void }[] = [];
  private readonly instanced: THREE.InstancedMesh[] = [];
  private readonly plants: { data: CityData['plants'][number]; meshes: (THREE.InstancedMesh | null)[] }[] = [];
  private readonly movers: { mesh: THREE.InstancedMesh; ids: number[]; moving: boolean }[] = [];
  private readonly poses: THREE.Matrix4[];
  private readonly parents: number[];
  private readonly rolled: (Float32Array | null)[];
  private readonly samples: { value: number }[] = [];
  private readonly inverse = CITY_MATRIX.clone().invert();
  private readonly seen = new THREE.Matrix4();
  private moved = -1;

  /** @param still the shadow map is drawn once, so nothing that moves may cast into it */
  constructor(private readonly data: CityData, still: boolean) {
    this.materials = createMaterials(this.turn, data.tier === 'low');
    const { solid, clear } = { solid: this.materials.solid, clear: this.materials.glass };
    this.root.name = 'Tanegashima 2127';
    this.root.applyMatrix4(CITY_MATRIX);
    const shared = (g: THREE.BufferGeometry) => { const copy = share(g); this.own.push(copy); return copy; };
    const add = <M extends THREE.Mesh>(mesh: M, name: string, casts: boolean, order = 0) => {
      mesh.name = `T27 | ${name}`; mesh.castShadow = casts; mesh.receiveShadow = true; mesh.renderOrder = order; mesh.matrixAutoUpdate = false;
      this.root.add(mesh);
      return mesh;
    };
    const instances = (g: THREE.BufferGeometry, material: THREE.Material, count: number) => {
      const mesh = new THREE.InstancedMesh(shared(g), material, count);
      mesh.boundingSphere = EVERYWHERE; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.instanced.push(mesh);
      return mesh;
    };

    const water = this.materials.ocean(data.look.water_ramp);
    this.own.push(water);
    this.mirrors = [water, this.materials.glass];
    add(new THREE.Mesh(shared(data.ocean), water), 'ocean', false, 1);
    for (const part of data.modules) {
      if (part.solid) add(new THREE.Mesh(shared(part.solid), solid), part.name, true);
      if (part.clear) add(new THREE.Mesh(shared(part.clear), clear), `${part.name} glass`, false, 3);
    }
    for (const plant of data.plants) {
      this.plants.push({
        data: plant,
        meshes: plant.lods.map((g, level) => {
          if (!g) return null;
          const mesh = add(instances(g, plant.boulder ? solid : this.materials.plant, plant.count), 'plants', level < 2);
          mesh.count = 0;
          return mesh;
        }),
      });
    }

    const { list, groups } = data.actors, ids = new Map(list.map((a, i) => [a.name, i]));
    this.poses = list.map(() => new THREE.Matrix4());
    this.parents = list.map((a) => ids.get(a.parent) ?? -1);
    this.rolled = this.measureRoads();
    for (const { geometry, clear: glass, ids: members } of groups) {
      const mesh = add(instances(geometry, glass ? clear : solid, members.length), 'traffic', !glass && !still, glass ? 3 : 0);
      this.movers.push({ mesh, ids: members, moving: members.some((i) => list[i].kind !== 'body' || list[i].samples > 1) });
    }
    if (data.people) this.addSkin(data.people, 'people', !still, add);
    if (data.wakes) this.addSkin(data.wakes, 'wakes', false, add);
    this.root.updateMatrixWorld(true);
  }

  private addSkin(skin: Skin, name: string, casts: boolean, add: (mesh: THREE.Mesh, name: string, casts: boolean, order?: number) => THREE.Mesh) {
    const bones = new THREE.DataTexture(skin.bones, skin.width, skin.height, THREE.RGBAFormat, THREE.FloatType);
    bones.needsUpdate = true;
    const uSample = { value: 0 }, uniforms = { uBones: { value: bones }, uSample, uPer: { value: skin.perRow }, uRows: { value: skin.rows } };
    const material = this.materials.skinned(uniforms), depth = this.materials.skinnedDepth(uniforms), geometry = share(skin.geometry);
    const mesh = add(new THREE.Mesh(geometry, material), name, casts, name === 'wakes' ? 2 : 0);
    mesh.customDepthMaterial = depth; geometry.boundingSphere = EVERYWHERE;
    this.samples.push(uSample); this.own.push(bones, material, depth, geometry);
  }

  /** How far each car has driven at every sample, so its wheels turn with the road. */
  private measureRoads() {
    const { list, tracks: t } = this.data.actors, driving = new Set(list.filter((a) => a.kind === 'wheel').map((a) => a.parent));
    return list.map((a) => {
      if (a.kind !== 'body' || a.samples < 2 || !driving.has(a.name)) return null;
      const way = new Float32Array(a.samples);
      for (let k = 1; k < a.samples; k++) {
        const o = a.offset + k * 10, q = o - 10, yaw = 2 * Math.atan2(t[o + 6], t[o + 3]);
        way[k] = way[k - 1] + (t[o] - t[q]) * Math.cos(yaw) + (t[o + 1] - t[q + 1]) * Math.sin(yaw);
      }
      return way;
    });
  }

  setLight(night: number, lamp: number, haze: THREE.Color) {
    const u = this.materials.uniforms;
    u.night.value = night; u.lamp.value = lamp; u.haze.value.copy(haze);
  }

  /** @param time seconds of scene time; it stands still with reduced motion */
  update(time: number, camera: THREE.PerspectiveCamera) {
    const t = time % LOOP, u = this.materials.uniforms;
    camera.updateMatrixWorld();
    u.time.value = time; u.eye.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.inverse);
    for (const s of this.samples) s.value = Math.min(t * FPS, 239.999);
    if (t !== this.moved) { this.moveTraffic(t, this.moved < 0); this.moved = t; }
    this.cull(camera, u.eye.value);
    if (TIERS[this.data.tier].least) this.cullTraffic(u.eye.value, TIERS[this.data.tier].least!);
  }

  private pose(a: Actor, t: number, out: THREE.Matrix4) {
    const T = this.data.actors.tracks, x = Math.min(t * FPS, a.samples - 1), k = Math.min(Math.floor(x), Math.max(0, a.samples - 2)), f = a.samples > 1 ? x - k : 0;
    const o = a.offset + k * 10, q = a.samples > 1 ? o + 10 : o, mix = (i: number) => T[o + i] + (T[q + i] - T[o + i]) * f;
    P.set(mix(0), mix(1), mix(2));
    Q.set(T[o + 4], T[o + 5], T[o + 6], T[o + 3]).slerp(R.set(T[q + 4], T[q + 5], T[q + 6], T[q + 3]), f);
    const size = a.samples > 1 && t > 0 ? THREE.MathUtils.smoothstep(Math.min(t, LOOP - t), 0, HIDE) : 1;
    return out.compose(P, Q, S.set(mix(7), mix(8), mix(9)).multiplyScalar(Math.max(size, 1e-3)));
  }

  /** Phones: only the vehicles, wheels and rotors in view and large enough to see. FRUSTUM is this frame's (cull). */
  private cullTraffic(eye: THREE.Vector3, least: number) {
    FRUSTUM.setFromProjectionMatrix(this.seen);
    for (const { mesh, ids } of this.movers) {
      const own = mesh.geometry.boundingSphere!;
      let shown = 0;
      for (const id of ids) {
        M.multiplyMatrices(UP, this.poses[id]).multiply(DOWN);
        SPHERE.copy(own).applyMatrix4(M);
        if (SPHERE.radius < least * SPHERE.center.distanceTo(eye) || !FRUSTUM.intersectsSphere(SPHERE)) continue;
        mesh.setMatrixAt(shown++, M);
      }
      mesh.count = shown; mesh.visible = shown > 0; mesh.instanceMatrix.needsUpdate = shown > 0;
    }
  }

  private moveTraffic(t: number, all: boolean) {
    const { list } = this.data.actors;
    list.forEach((a, i) => { if (a.kind === 'body' && (all || a.samples > 1)) this.pose(a, t, this.poses[i]); });
    list.forEach((a, i) => {
      if (a.kind === 'body') return;
      const parent = this.parents[i];
      if (parent < 0 || (!all && a.kind === 'wheel' && list[parent].samples < 2)) return;
      if (a.kind === 'wheel') {
        const way = this.rolled[parent], x = Math.min(t * FPS, list[parent].samples - 1), k = Math.min(Math.floor(x), list[parent].samples - 2);
        M.makeRotationY((way ? way[k] + (way[k + 1] - way[k]) * (x - k) : 0) / a.radius).setPosition(...a.local);
      } else {
        const m = a.matrix;
        M.makeRotationZ(a.sign * t * 40).premultiply(N.set(m[0][0], m[0][1], m[0][2], m[0][3], m[1][0], m[1][1], m[1][2], m[1][3], m[2][0], m[2][1], m[2][2], m[2][3], m[3][0], m[3][1], m[3][2], m[3][3]));
      }
      this.poses[i].multiplyMatrices(this.poses[parent], M);
    });
    if (TIERS[this.data.tier].least) return; // cullTraffic writes the matrices
    for (const { mesh, ids, moving } of this.movers) {
      if (!all && !moving) continue;
      ids.forEach((id, k) => mesh.setMatrixAt(k, M.multiplyMatrices(UP, this.poses[id]).multiply(DOWN)));
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Chooses, among 23 000 plants, those in view and their model by distance. Only after the camera has moved. */
  private cull(camera: THREE.PerspectiveCamera, eye: THREE.Vector3) {
    M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(CITY_MATRIX);
    if (M.elements.every((x, i) => Math.abs(x - this.seen.elements[i]) < 1e-3)) return;
    this.seen.copy(M);
    FRUSTUM.setFromProjectionMatrix(M);
    const tier = TIERS[this.data.tier], [near, middle, far] = tier.plants.map((x) => x * x);
    for (const { data, meshes } of this.plants) {
      const shown = [0, 0, 0], { spheres: s, matrices } = data;
      for (let i = 0; i < data.count; i++) {
        const j = i * 4, d = (s[j] - eye.x) ** 2 + (s[j + 1] - eye.y) ** 2 + (s[j + 2] - eye.z) ** 2;
        if (d > far || (tier.keep < 1 && d > 9e4 && (i * 7919 % 100) / 100 > tier.keep)) continue;
        SPHERE.center.set(s[j], s[j + 1], s[j + 2]); SPHERE.radius = s[j + 3] + (d < 4e4 ? 25 : 0); // near ones still throw shadows into view
        if (!FRUSTUM.intersectsSphere(SPHERE)) continue;
        if (tier.least && s[j + 3] ** 2 < (2 * tier.least) ** 2 * d) continue;
        const level = d < near ? 0 : d < middle ? 1 : 2, mesh = meshes[level];
        if (mesh) (mesh.instanceMatrix.array as Float32Array).set(matrices.subarray(i * 16, i * 16 + 16), shown[level]++ * 16);
      }
      meshes.forEach((mesh, level) => {
        if (!mesh) return;
        mesh.count = shown[level]; mesh.visible = shown[level] > 0;
        if (!mesh.visible) return;
        mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.addUpdateRange(0, shown[level] * 16); mesh.instanceMatrix.needsUpdate = true;
      });
    }
  }

  dispose() {
    this.root.removeFromParent();
    for (const mesh of this.instanced) mesh.dispose();
    for (const item of this.own) item.dispose();
    for (const m of [this.materials.solid, this.materials.plant, this.materials.glass]) m.dispose();
  }
}

/** The sky behind the city and the light it gives, for one renderer. */
export function createSky({ sky }: CityData, renderer: THREE.WebGLRenderer) {
  const texture = (data: Uint16Array | Float32Array) => {
    const t = new THREE.DataTexture(data as Uint16Array<ArrayBuffer>, sky.width, sky.height, THREE.RGBAFormat, sky.type);
    t.mapping = THREE.EquirectangularReflectionMapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.flipY = true; t.needsUpdate = true;
    return t;
  };
  const background = texture(sky.picture), probe = texture(sky.probe), generator = new THREE.PMREMGenerator(renderer), light = generator.fromEquirectangular(probe);
  generator.dispose(); probe.dispose();
  return { background, light: light.texture, mean: meanLight(sky), turn: new THREE.Euler(0, CITY_TURN, 0), dispose() { background.dispose(); light.dispose(); } };
}

/** The light of the sky's upper and lower half as two plain colours, for a hemisphere light. The picture's first row is its top. */
export function meanLight({ width, height, type, probe }: CityData['sky']): { sky: THREE.Color; ground: THREE.Color } {
  const read = type === THREE.HalfFloatType ? THREE.DataUtils.fromHalfFloat : (x: number) => x, half = (from: number, to: number) => {
    const sum = [0, 0, 0]; let weight = 0;
    for (let y = from; y < to; y += 4) {
      const up = Math.PI * ((y + .5) / height - .5), w = Math.cos(up) * Math.abs(Math.sin(up)); // the area of the row, and how squarely it shines
      for (let x = 0; x < width; x += 8) { const o = (y * width + x) * 4; for (let c = 0; c < 3; c++) sum[c] += read(probe[o + c]) * w; weight += w; }
    }
    return new THREE.Color().setRGB(sum[0] / weight, sum[1] / weight, sum[2] / weight);
  };
  return { sky: half(0, height / 2), ground: half(height / 2, height) };
}

const P = new THREE.Vector3(), Q = new THREE.Quaternion(), R = new THREE.Quaternion(), S = new THREE.Vector3(), M = new THREE.Matrix4(), N = new THREE.Matrix4();
/** Plants, traffic and walkers are spread over the whole city: they are drawn unless the camera looks at none of it. */
const EVERYWHERE = new THREE.Sphere(new THREE.Vector3(), 9000);
const FRUSTUM = new THREE.Frustum(), SPHERE = new THREE.Sphere();

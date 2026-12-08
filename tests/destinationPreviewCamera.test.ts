import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BODIES, reachFactor } from '../src/data/bodies';
import { type BaseNode, padFrame } from '../src/scene/bases';
import { CameraRig } from '../src/scene/cameraRig';
import { DestinationPreviewCamera, type PreviewFrame } from '../src/scene/destinationPreviewCamera';

const mars = BODIES.find((b) => b.id === 'mars')!;

/** A base on a world centred at `at`, standing on its +y pole: the pad's normal is +y. */
const site = (id = 'jezero', at = new THREE.Vector3(100, 0, 0)): BaseNode => {
  const mesh = new THREE.Object3D();
  mesh.position.copy(at);
  const tilt = new THREE.Object3D();
  const group = new THREE.Group();
  group.position.set(at.x, at.y + mars.radius, at.z);
  mesh.updateMatrixWorld();
  group.updateMatrixWorld();
  return { base: { id }, body: { body: mars, mesh, anchor: mesh, tilt }, group } as unknown as BaseNode;
};

const setup = (aspect = 1.5) => {
  const rig = new CameraRig(aspect);
  const preview = new DestinationPreviewCamera(rig);
  const camera = new THREE.PerspectiveCamera(50, aspect, 0.01, 10_000);
  camera.position.set(100, 40, 30);
  const origin = new THREE.Vector3(100, mars.radius, 0);
  const frame = (over: Partial<PreviewFrame> = {}): PreviewFrame => ({
    site: site(),
    inspecting: false,
    camera,
    reducedMotion: false,
    width: 1280,
    height: 800,
    origin: () => origin,
    ...over,
  });
  return { rig, preview, camera, origin, frame };
};

describe('DestinationPreviewCamera', () => {
  it('starts from the app camera on its first frame, framing the whole world', () => {
    const { rig, preview, camera, origin, frame } = setup();
    const adopt = vi.spyOn(rig, 'adopt');
    const view = vi.spyOn(rig, 'setViewDirection');
    const focus = vi.spyOn(rig, 'focus');
    const target = vi.spyOn(rig, 'setTarget');
    const read = vi.fn(() => origin);
    expect(preview.active).toBe(false);
    const node = site();
    expect(preview.update(0.016, frame({ site: node, origin: read }))).toBe(true);
    expect(preview.active).toBe(true);
    expect(adopt).toHaveBeenCalledTimes(1);
    expect(adopt.mock.calls[0][0]).toBe(camera.position); // from where the app camera is
    expect(adopt.mock.calls[0][1]).toBe(origin);
    expect(view.mock.calls[0][0].distanceTo(new THREE.Vector3(0, 1, 0))).toBeLessThan(1e-12); // the pad's up
    expect(focus).toHaveBeenCalledWith(mars.radius, mars.radius * reachFactor(mars), false);
    expect(target.mock.calls[0][0].equals(new THREE.Vector3(100, 0, 0))).toBe(true); // the world's centre
    // The same destination: no new framing, and the origin is not read again.
    preview.update(0.016, frame({ site: node, origin: read }));
    expect(read).toHaveBeenCalledTimes(1);
    expect(adopt).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('frames the pad while inspecting, without starting again from the app camera', () => {
    const { rig, preview, frame } = setup();
    const node = site();
    preview.update(0.016, frame({ site: node }));
    const adopt = vi.spyOn(rig, 'adopt');
    const focus = vi.spyOn(rig, 'focus');
    const target = vi.spyOn(rig, 'setTarget');
    preview.update(0.016, frame({ site: node, inspecting: true }));
    const pad = padFrame(node);
    expect(adopt).not.toHaveBeenCalled();
    expect(focus).toHaveBeenCalledWith(pad.size * 0.25, pad.size * 0.9, false);
    expect(target.mock.calls[0][0].equals(pad.center)).toBe(true);
    // Back to the world: framed again.
    preview.update(0.016, frame({ site: node, inspecting: false }));
    expect(focus).toHaveBeenLastCalledWith(mars.radius, mars.radius * reachFactor(mars), false);
  });

  it('frames again for another destination, still without adopting', () => {
    const { rig, preview, frame } = setup();
    preview.update(0.016, frame());
    const adopt = vi.spyOn(rig, 'adopt');
    const focus = vi.spyOn(rig, 'focus');
    preview.update(0.016, frame({ site: site('other') }));
    expect(adopt).not.toHaveBeenCalled();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('leaves room for the dock: right side on desktop, lower half on narrow screens', () => {
    const { rig, preview, frame } = setup();
    const insets = vi.spyOn(rig, 'setInsets');
    preview.update(0.016, frame({ width: 1280, height: 800 }));
    expect(insets).toHaveBeenLastCalledWith({ top: 0, left: 0, right: 360 / 1280, bottom: 0.15 });
    preview.update(0.016, frame({ width: 900, height: 800 }));
    expect(insets).toHaveBeenLastCalledWith({ top: 0, left: 0, right: 0.36, bottom: 0.15 });
    preview.update(0.016, frame({ width: 400, height: 800 })); // a phone
    expect(insets).toHaveBeenLastCalledWith({ top: 0, left: 0, right: 0, bottom: 0.48 });
    preview.update(0.016, frame({ width: 600, height: 400 })); // short landscape: not narrow
    expect(insets).toHaveBeenLastCalledWith({ top: 0, left: 0, right: 0.36, bottom: 0.15 });
  });

  it("follows the app camera's aspect", () => {
    const { rig, preview, camera, frame } = setup(1.5);
    const resize = vi.spyOn(rig, 'resize');
    preview.update(0.016, frame());
    expect(resize).not.toHaveBeenCalled();
    camera.aspect = 0.5;
    preview.update(0.016, frame());
    expect(resize).toHaveBeenCalledWith(0.5);
    expect(rig.camera.aspect).toBe(0.5);
    preview.update(0.016, frame());
    expect(resize).toHaveBeenCalledTimes(1);
  });

  it("copies the preview's view into the app camera without its children", () => {
    const { rig, preview, camera, frame } = setup();
    const parent = new THREE.Group();
    const child = new THREE.Object3D();
    parent.add(camera);
    camera.add(child);
    const copy = vi.spyOn(camera, 'copy');
    preview.update(0.016, frame());
    expect(copy).toHaveBeenCalledWith(rig.camera, false);
    expect(camera.parent).toBe(parent);
    expect(camera.children).toEqual([child]);
    expect(camera.position.equals(rig.camera.position)).toBe(true);
    expect(camera.quaternion.equals(rig.camera.quaternion)).toBe(true);
    expect(camera.matrixWorld.equals(camera.matrix)).toBe(true); // brought up to date (the parent is untransformed)
  });

  it('passes reduced motion on to its rig', () => {
    const { rig, preview, frame } = setup();
    preview.update(0.016, frame({ reducedMotion: true }));
    expect(rig.reducedMotion).toBe(true);
    expect(rig.flying).toBe(false); // a cut, not a flight
    preview.update(0.016, frame({ reducedMotion: false }));
    expect(rig.reducedMotion).toBe(false);
  });

  it('turns and zooms only while active', () => {
    const { rig, preview, frame } = setup();
    const rotate = vi.spyOn(rig, 'rotate');
    const zoom = vi.spyOn(rig, 'zoom');
    expect(preview.rotate(0.1, 0.2)).toBe(false);
    expect(preview.zoom(1.1)).toBe(false);
    expect(rotate).not.toHaveBeenCalled();
    expect(zoom).not.toHaveBeenCalled();
    preview.update(0.016, frame());
    expect(preview.rotate(0.1, 0.2)).toBe(true);
    expect(preview.zoom(1.1)).toBe(true);
    expect(rotate).toHaveBeenCalledWith(0.1, 0.2);
    expect(zoom).toHaveBeenCalledWith(1.1);
    expect(preview.zoomDistance).toBe(rig.zoomDistance);
    preview.reset();
    expect(preview.active).toBe(false);
    expect(preview.rotate(0.1, 0.2)).toBe(false);
    expect(rotate).toHaveBeenCalledTimes(1);
  });

  it('starts again from the app camera after a reset or a frame without a destination', () => {
    const { rig, preview, frame } = setup();
    const adopt = vi.spyOn(rig, 'adopt');
    preview.update(0.016, frame());
    preview.reset();
    preview.update(0.016, frame());
    expect(adopt).toHaveBeenCalledTimes(2);
    expect(preview.update(0.016, frame({ site: undefined }))).toBe(false);
    expect(preview.active).toBe(false);
    expect(preview.update(0.016, frame({ site: null }))).toBe(false);
    preview.update(0.016, frame());
    expect(adopt).toHaveBeenCalledTimes(3);
  });

  describe('marker', () => {
    /** An active, settled preview (reduced motion: no flight), and a camera looking at the pad from `at`. */
    const settled = () => {
      const s = setup();
      s.preview.update(0.016, s.frame({ reducedMotion: true }));
      return s;
    };
    const looking = (at: THREE.Vector3) => {
      const c = new THREE.PerspectiveCamera(50, 1.5, 0.01, 10_000);
      c.position.copy(at);
      c.lookAt(100, mars.radius, 0);
      c.updateMatrixWorld();
      return c;
    };

    it("is the pad's place on screen when the pad faces the camera", () => {
      const { preview } = settled();
      const above = looking(new THREE.Vector3(103, mars.radius + 20, 4));
      const marker = preview.marker(above, true, false);
      const pad = new THREE.Vector3(100, mars.radius, 0).project(above);
      expect(marker).not.toBeNull();
      expect(marker!.distanceTo(pad)).toBeLessThan(1e-9);
      expect(preview.marker(above, true, false)).toBe(marker); // one vector, reused
    });

    it('is hidden behind the world, off the dock, while inspecting, flying or inactive', () => {
      const { preview, frame } = settled();
      const above = looking(new THREE.Vector3(103, mars.radius + 20, 4));
      expect(preview.marker(looking(new THREE.Vector3(100, -20, 0)), true, false)).toBeNull(); // the pad faces away
      expect(preview.marker(above, false, false)).toBeNull();
      expect(preview.marker(above, true, true)).toBeNull();
      preview.update(0.016, frame({ site: site('other') })); // a new destination: the rig flies there
      expect(preview.flying).toBe(true);
      expect(preview.marker(above, true, false)).toBeNull();
      preview.reset();
      expect(preview.marker(above, true, false)).toBeNull();
    });
  });
});

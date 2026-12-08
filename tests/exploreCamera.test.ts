import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ExploreCamera } from '../src/app/exploreCamera';
import { type ClearView, distanceRange, landmarkPose } from '../src/app/jezeroLandmarks';
import { baseById } from '../src/data/bases';
import type { BaseNode } from '../src/scene/bases';

const makeBase = (id: string, position: [number, number, number] = [10, 0, 0]): BaseNode => {
  const mesh = new THREE.Group();
  const tilt = new THREE.Group();
  const group = new THREE.Group();
  group.position.set(...position);
  group.rotation.z = 0.25; // non-default local up so camera.up restoration is visibly verified
  group.scale.setScalar(0.1);
  group.updateMatrixWorld(true);
  mesh.updateMatrixWorld(true);
  tilt.updateMatrixWorld(true);
  return {
    base: baseById(id)!,
    group,
    body: { mesh, tilt, body: { radius: 1 } },
    pad: group,
  } as unknown as BaseNode;
};

describe('ExploreCamera', () => {
  it('restores near/far clip planes and camera.up on exit, and keeps exit() idempotent', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.05, 5000);
    camera.position.set(12, 3, 4);
    camera.updateMatrixWorld();
    const updateProj = vi.spyOn(camera, 'updateProjectionMatrix');
    const onEnter = vi.fn();
    const onExit = vi.fn();
    const jezero = makeBase('jezero');
    const cape = makeBase('cape', [0, 0, 0]);

    const explore = new ExploreCamera({
      camera,
      reducedMotion: () => true,
      earthNode: () => cape,
      onEnter,
      onExit,
    });

    explore.toggle(jezero, true);
    expect(explore.horizon).not.toBeNull();
    expect(onEnter).toHaveBeenCalledWith('jezero');
    expect(camera.near).toBe(0.002);
    expect(camera.far).toBe(1200);

    // Updating tilts camera.up to match the base group's local up.
    explore.update(jezero, 0.1, camera);
    expect(camera.up.y).toBeLessThan(0.99);

    const projCallsBeforeExit = updateProj.mock.calls.length;
    explore.exit(jezero);
    expect(explore.horizon).toBeNull();
    expect(camera.near).toBe(0.05);
    expect(camera.far).toBe(5000);
    expect(camera.up.toArray()).toEqual([0, 1, 0]);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(jezero);
    expect(updateProj).toHaveBeenCalledTimes(projCallsBeforeExit + 1);

    // Calling exit() every frame in Build mode must be a cheap no-op once exited.
    explore.exit(jezero);
    explore.exit(jezero);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(updateProj).toHaveBeenCalledTimes(projCallsBeforeExit + 1);
  });

  it('restores exact overview pose after switching landmarks and tracks pendingLandmark for checkpoints', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 2000);
    const onLandmark = vi.fn();
    const jezero = makeBase('jezero');
    const cape = makeBase('cape', [0, 0, 0]);
    const explore = new ExploreCamera({
      camera,
      reducedMotion: () => true,
      earthNode: () => cape,
      onExit: vi.fn(),
      onLandmark,
    });

    // Deferred entry stores pendingLandmark for checkpointing before finishJezeroEntry runs.
    expect(explore.openJezero(jezero, true, 'habitat')).toBe(true);
    expect(explore.landmark).toBeNull();
    expect(explore.checkpointLandmark).toBe('habitat');

    const horizonRef = explore.horizon!;
    explore.rotate(0.4, -0.2);
    explore.zoom(0.85);
    const saved = {
      yaw: horizonRef.yaw,
      pitch: horizonRef.pitch,
      distance: horizonRef.distance,
      centre: horizonRef.centre.clone(),
      height: horizonRef.height,
    };

    explore.finishJezeroEntry(jezero, true);
    expect(explore.horizon).toBe(horizonRef); // identity preserved
    expect(explore.landmark).toBe('habitat');
    expect(explore.checkpointLandmark).toBe('habitat');
    expect(explore.landmarkCanReturn).toBe(true);
    expect(onLandmark).toHaveBeenCalledWith('habitat');

    // Switching landmarks keeps the original overview pose saved before the first landmark.
    explore.frameLandmark(jezero, true, 'dish');
    expect(explore.landmark).toBe('dish');
    expect(onLandmark).toHaveBeenCalledWith('dish');

    explore.landmarkOverview();
    expect(explore.horizon).toBe(horizonRef);
    expect(explore.landmark).toBeNull();
    expect(explore.landmarkCanReturn).toBe(false);
    expect(explore.landmarkBand).toBeNull();
    expect(horizonRef.yaw).toBeCloseTo(saved.yaw, 12);
    expect(horizonRef.pitch).toBeCloseTo(saved.pitch, 12);
    expect(horizonRef.distance).toBeCloseTo(saved.distance, 12);
    expect(horizonRef.centre.distanceTo(saved.centre)).toBeLessThan(1e-12);
    expect(horizonRef.height).toBeCloseTo(saved.height, 12);
  });

  it('refits framed landmark distance only when viewport aspect changes', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 2000);
    const wideBand: ClearView = { cx: 0, cy: 0.05, w: 0.9, h: 0.75 };
    const narrowBand: ClearView = { cx: 0, cy: 0.2, w: 0.9, h: 0.4 };
    let currentBand = wideBand;
    const exploreClear = vi.fn(() => currentBand);
    const jezero = makeBase('jezero');
    const cape = makeBase('cape', [0, 0, 0]);
    const explore = new ExploreCamera({
      camera,
      reducedMotion: () => true,
      exploreClear,
      earthNode: () => cape,
      onExit: vi.fn(),
    });

    explore.toggle(jezero, true);
    explore.frameLandmark(jezero, true, 'pad');
    expect(exploreClear).toHaveBeenCalledTimes(1);
    const initialDist = explore.horizon!.distance;

    // Same aspect on update does not re-measure exploreClear.
    explore.update(jezero, 0.016, camera);
    expect(exploreClear).toHaveBeenCalledTimes(1);
    expect(explore.horizon!.distance).toBeCloseTo(initialDist, 12);

    // Changing viewport aspect re-measures exploreClear and scales distance cleanly within bounds.
    camera.aspect = 9 / 16;
    currentBand = narrowBand;
    explore.update(jezero, 0.016, camera);
    expect(exploreClear).toHaveBeenCalledTimes(2);
    expect(explore.landmarkBand).toEqual(narrowBand);
    const expectedFit = landmarkPose('pad', THREE.MathUtils.degToRad(45), 9 / 16, narrowBand).distance;
    const range = distanceRange('pad', explore.horizon!.yaw);
    expect(explore.horizon!.distance).toBeCloseTo(THREE.MathUtils.clamp(expectedFit, range.min, range.max), 9);
  });

  it('allows deeper downward pitch on Moon pad observation than normal Explore and caches moon clear band', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 2000);
    const onMoonObservation = vi.fn();
    const exploreClear = vi.fn((): ClearView => ({ cx: 0, cy: 0.05, w: 0.8, h: 0.7 }));
    const tranquility = makeBase('tranquility');
    const cape = makeBase('cape', [0, 0, 0]);
    const explore = new ExploreCamera({
      camera,
      reducedMotion: () => true,
      exploreClear,
      earthNode: () => cape,
      onExit: vi.fn(),
      onMoonObservation,
    });

    // Normal Tranquility Explore clamps downward pitch at -0.15 and upward pitch at 0.6.
    expect(explore.openMoon(tranquility, true, null)).toBe(true);
    explore.rotate(0, 5);
    expect(explore.horizon!.pitch).toBeCloseTo(-0.15, 12);
    explore.rotate(0, -5);
    expect(explore.horizon!.pitch).toBeCloseTo(0.6, 12);
    expect(explore.looks).toBe(2);

    // Framing Moon 'pad' allows downward pitch down to -0.7 and invokes onMoonObservation.
    explore.frameMoonObservation(tranquility, 'pad');
    expect(onMoonObservation).toHaveBeenCalledWith('pad');
    expect(explore.moonObservation).toBe('pad');
    explore.rotate(0, 5);
    expect(explore.horizon!.pitch).toBeCloseTo(-0.7, 12);

    // fitMoonObservation caches per (width, height).
    explore.fitMoonObservation(800, 600);
    explore.fitMoonObservation(800, 600);
    expect(exploreClear).toHaveBeenCalledTimes(1);
    explore.fitMoonObservation(600, 800);
    expect(exploreClear).toHaveBeenCalledTimes(2);
  });
});

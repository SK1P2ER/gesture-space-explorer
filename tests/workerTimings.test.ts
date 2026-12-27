import { afterEach, expect, it, vi } from 'vitest';
import { WorkerTimings, wasmFlavor } from '../src/tracking/workerTimings';

afterEach(() => vi.unstubAllGlobals());

it.each(['CPU', 'GPU'] as const)('profiles %s paired inference by current edge before stale suppression', delegate => {
  const data: DOMStringMap = {};
  const timings = new WorkerTimings(data, 2, delegate);
  timings.record(3, 10, 90, 70, 384, true, 84);
  timings.record(5, 110, 180, 65, 320, true, 75);
  timings.record(1, 200, 250, 48, 320, false, 51);
  timings.record(3, 300, 390, 82, 320, true, 93);
  timings.record(8, 400, 645, 236, 320, true, 253);
  expect(data).toMatchObject({
    workerDelegate: delegate, workerSamples: '5', pairSamples: '3', pairEdge: '320', pairExpired: '1',
    pairCopyP95Ms: '8.00', pairInferenceP50Ms: '82.00', pairInferenceP95Ms: '236.00',
    pairOverheadP95Ms: '9.00', pairTurnaroundP95Ms: '253.00',
  });
  timings.record(1, 1200, 1245, 35, 384, false);
  expect(data.pairSamples).toBe('1');
  expect(data.pairExpired).toBe('0');
  timings.record(1, 1800, 1845, 35, 480, false);
  expect(data.pairSamples).toBeUndefined();
  expect(data.pairTurnaroundP95Ms).toBeUndefined();
  timings.clear();
  expect(data).toEqual({});
});

it('separates main thread copy time, worker turnaround and inference', () => {
  const data: DOMStringMap = { presentations: '5' };
  const timings = new WorkerTimings(data, 2);
  timings.record(5, 120, 180, 52, 384);
  expect(data).toEqual({
    workerSamples: '1', workerHands: '2', workerEdge: '384', copyP95Ms: '5.00',
    roundTripP95Ms: '60.00', inferenceP95Ms: '52.00', overheadP95Ms: '8.00', presentations: '5',
  });
  timings.clear();
  expect(data).toEqual({ presentations: '5' });
});

it('publishes only at 500 ms intervals, discards invalid and expired timings, and clamps clock rounding', () => {
  const data: DOMStringMap = {};
  const timings = new WorkerTimings(data, 1);
  timings.record(-1, 1, 2, 1, 480);
  timings.record(1, 1, 2, NaN, 480);
  timings.record(1, 4, 3, 1, 480);
  expect(data).toEqual({});
  timings.record(100, 10, 110, 90, 640);
  for (let i = 1; i < 120; i++) timings.record(i, 110 + i, 120 + i, 10.01, 384);
  expect(data.workerSamples).toBe('1');
  timings.record(120, 600, 610, 10.01, 384);
  expect(data.workerSamples).toBe('120');
  expect(data.workerEdge).toBe('384');
  expect(data.copyP95Ms).toBe('114.00');
  expect(data.overheadP95Ms).toBe('0.00');
});

it('does not query the DOM outside the existing performance dashboard', () => {
  const getElementById = vi.fn();
  vi.stubGlobal('document', { getElementById });
  vi.stubGlobal('location', { search: '?debug=1' });
  expect(WorkerTimings.forDashboard(2)).toBeUndefined();
  expect(getElementById).not.toHaveBeenCalled();
  vi.stubGlobal('location', { search: '?debug=performance' });
  const timings = WorkerTimings.forDashboard(1);
  expect(timings).toBeInstanceOf(WorkerTimings);
  timings?.record(3, 20, 50, 18, 384);
  const dataset: DOMStringMap = {};
  getElementById.mockReturnValue({ dataset });
  timings?.record(3, 520, 550, 19, 384);
  expect(dataset.workerSamples).toBe('2');
  expect(getElementById).toHaveBeenCalledWith('performance-dashboard');
});

it('profiles selected WASM build and separates graph capacity from observed hand count', () => {
  expect(wasmFlavor('/wasm/vision_wasm_internal.wasm?x')).toBe('simd');
  expect(wasmFlavor('/wasm/vision_wasm_nosimd_internal.wasm')).toBe('scalar');
  expect(wasmFlavor('other.wasm')).toBe('unknown');
  const data: DOMStringMap = {};
  const timings = new WorkerTimings(data, 2, 'CPU', 'simd');
  timings.record(1, 20, 110, 80, 384, false, 91, 1);
  timings.record(1, 540, 710, 160, 384, false, 171, 2);
  expect(data).toMatchObject({workerWasm:'simd',soloGraphSamples:'1',fullGraphSamples:'1',
    soloGraphP95Ms:'80.00',fullGraphP95Ms:'160.00'});
  timings.record(1, 1200, 1320, 100, 320, true, 121, 2);
  expect(data.soloGraphP95Ms).toBeUndefined();
  timings.clear();
  expect(data).toEqual({});
});

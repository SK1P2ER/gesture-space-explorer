import { afterEach, expect, it, vi } from 'vitest';
import { WorkerTimings } from '../src/tracking/workerTimings';

afterEach(() => vi.unstubAllGlobals());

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

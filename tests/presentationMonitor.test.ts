import { expect, it } from 'vitest';
import { MobileGovernor, useMobileGovernor } from '../src/performance/mobileGovernor';
import { PresentationMonitor } from '../src/performance/presentationMonitor';
import type { PerformanceReading } from '../src/performance/dashboard';

function fixture() {
  const readings: PerformanceReading[] = [];
  const monitor = new PresentationMonitor({ update: r => readings.push(r) });
  const info = {
    autoReset: true, render: { calls: 0, triangles: 0 },
    reset() { this.render.calls = this.render.triangles = 0; },
  };
  function draw(now: number, stage = 'Ground') {
    monitor.begin(info);
    expect(info.autoReset).toBe(false);
    info.render.calls += 4;
    info.render.triangles += 5000;
    monitor.end(now, stage, 'high', 1);
  }
  return { monitor, info, readings, draw };
}

it('limits adaptation to mobile Auto and supports a matched baseline on the same phone', () => {
  const params = new URLSearchParams('?debug=performance');
  expect(useMobileGovernor(true, 'auto', params)).toBe(true);
  expect(useMobileGovernor(false, 'auto', params)).toBe(false);
  for (const fixed of ['low','high','ultra'] as const) expect(useMobileGovernor(true, fixed, params)).toBe(false);
  params.set('mobilePerf', 'off');
  expect(useMobileGovernor(true, 'auto', params)).toBe(false);
});

it('aggregates draw counters per submission, restores Three settings and samples hand callbacks separately', () => {
  const { monitor, info, readings, draw } = fixture();
  monitor.hand(0);
  draw(0);
  expect(info.autoReset).toBe(true);
  info.autoReset = false;
  for (let t = 10; t <= 500; t += 10) {
    if (t % 50 === 0) monitor.hand(t);
    draw(t);
  }
  expect(info.autoReset).toBe(false);
  expect(readings).toHaveLength(2);
  expect(readings[1]).toMatchObject({ fps: 100, handHz: 20, calls: 4, triangles: 5000, samples: 50 });
  monitor.stopHand();
  draw(1000);
  expect(readings.at(-1)?.handHz).toBeNull();
});

it('discards covered frames, tab pauses and previous scene timings', () => {
  const { monitor, readings, draw } = fixture();
  draw(10);
  draw(510);
  monitor.end(515, 'Atlas', 'low', 1);
  expect(readings.at(-1)).toMatchObject({ paused: true, samples: 0, fps: null, calls: null });
  draw(520, 'Studio');
  expect(readings.at(-1)).toMatchObject({ stage: 'Studio', paused: false, fps: null });
  monitor.reset();
  draw(10000, 'Studio');
  expect(readings.at(-1)?.samples).toBe(0);
});

it('counts presented frames rather than animation ticks at 120 Hz', () => {
  const { readings, draw } = fixture();
  const g = new MobileGovernor();
  for (let i = 0; i <= 120; ++i) {
    const now = 1000 * i / 120;
    if (g.shouldDraw(now)) draw(now);
  }
  expect(readings.at(-1)?.fps).toBeCloseTo(60);
});

it('counts submissions separately from hands and drops stale timings across reset', () => {
  const { monitor, readings, draw } = fixture();
  monitor.hand(110, 100, 8, 2);
  draw(130);
  monitor.hand(600, 580, 16, 0);
  draw(640);
  expect(readings.at(-1)?.counters).toEqual({
    sceneGpuP95Ms: null, renderSubmitP95Ms: null, sceneCalls: 4, sceneTriangles: 5000,
    sampleMs: 640, presentations: 2, handCallbacks: 2, handsSeen: 1,
    handP95Ms: 490, detectP95Ms: 16, submitP95Ms: 60,
  });
  monitor.hand(660, 645, 12, 1);
  monitor.reset();
  draw(9000);
  expect(readings.at(-1)?.counters).toMatchObject({
    presentations: 3, handCallbacks: 3, handsSeen: 2,
    handP95Ms: null, detectP95Ms: null, submitP95Ms: null,
  });
});

it('keeps submission costs separate when GPU queries are unsupported', () => {
  const { monitor, info, readings } = fixture();
  monitor.begin(info, { getExtension: () => null } as unknown as WebGL2RenderingContext);
  info.render.calls = 1;
  monitor.end(performance.now() + 5, 'solarView', 'low', 0.65);
  expect(readings[0].counters?.sceneGpuP95Ms).toBeNull();
  expect(readings[0].counters?.renderSubmitP95Ms).toBeGreaterThanOrEqual(5);
});

import { describe, expect, it } from 'vitest';
import { MobileGovernor } from '../src/performance/mobileGovernor';

function run(governor: MobileGovernor, hz: number, seconds: number) {
  const changes: number[] = [];
  for (let i = 0; i < hz * seconds; i++) {
    if (governor.frame(1000 / hz)) changes.push(governor.scale);
  }
  return changes;
}

describe('mobile adaptive presentation', () => {
  it('ignores spikes and pauses and clears incomplete pressure windows', () => {
    const g = new MobileGovernor();
    for (const pause of [251, 15_000, NaN, Infinity, 0, -1]) {
      expect(run(g, 20, 1.5)).toEqual([]);
      expect(g.frame(pause)).toBe(false);
    }
    for (let i = 0; i < 12; i++) {
      expect(g.frame(130)).toBe(false);
      expect(run(g, 60, 1)).toEqual([]);
    }
    expect(g.scale).toBe(1);
    expect(g.reducedEffects).toBe(false);
  });

  it('separates degradation and recovery thresholds with a settling period after resizing', () => {
    const g = new MobileGovernor();
    expect(run(g, 40, 2)).toEqual([0.85]);
    expect(g.tier).toBe('balanced');
    expect(g.reducedEffects).toBe(true);
    expect(run(g, 20, 1.5)).toEqual([]);
    expect(run(g, 45, 10)).toEqual([]);
    expect(run(g, 60, 4)).toEqual([]);
    expect(run(g, 60, 2)).toEqual([1]);
    expect(g.tier).toBe('high');
  });

  it('holds economy on a 30 Hz display and recovers on sustained 60 Hz', () => {
    const g = new MobileGovernor();
    expect(run(g, 20, 30)).toEqual([0.85, 0.75, 0.65]);
    expect(g.targetFps).toBe(30);
    expect(run(g, 30, 30)).toEqual([0.75]);
    expect(g.tier).toBe('economy');
    expect(run(g, 60, 15)).toEqual([0.85, 1]);
    expect(g.targetFps).toBe(60);
  });

  it('extends the cooldown if a recovery immediately overloads the device', () => {
    const g = new MobileGovernor();
    expect(run(g, 40, 2)).toEqual([0.85]);
    expect(run(g, 60, 7)).toEqual([1]);
    expect(run(g, 40, 4)).toEqual([0.85]);
    expect(run(g, 60, 18)).toEqual([]);
    expect(run(g, 60, 10)).toEqual([1]);
  });

  it('keeps quality through a pause but restores full resolution on explicit reset', () => {
    const g = new MobileGovernor();
    run(g, 20, 15);
    g.resetTiming();
    expect(g.scale).toBe(0.65);
    expect(g.frame(120_000)).toBe(false);
    expect(g.scale).toBe(0.65);
    g.reset();
    expect(g.scale).toBe(1);
    expect(g.tier).toBe('high');
    expect(g.shouldDraw(0)).toBe(true);
  });

  it.each([60, 90, 120, 144])('paces both targets on %i Hz without drift', hz => {
    const g = new MobileGovernor();
    function count() {
      let frames = 0;
      for (let i = 0; i < hz * 10; i++) {
        if (g.shouldDraw(1000 * i / hz)) frames++;
      }
      return frames;
    }
    expect(count()).toBe(600);
    run(g, 20, 15);
    expect(count()).toBe(300);
    expect(g.targetMs).toBeCloseTo(1000 / 60);
  });

  it('does not replay missed slots and always honors explicit draws', () => {
    const g = new MobileGovernor();
    expect(g.shouldDraw(1)).toBe(true);
    expect(g.shouldDraw(3)).toBe(false);
    expect(g.shouldDraw(3, true)).toBe(true);
    expect(g.shouldDraw(10_000)).toBe(true);
    expect(g.shouldDraw(10_001)).toBe(false);
    expect(g.shouldDraw(0)).toBe(true);
    expect(g.shouldDraw(NaN)).toBe(false);
  });
});

describe('mobile live hand GPU reservation', () => {
  it('temporarily lowers render cost without learning from the cheaper frames', () => {
    const g = new MobileGovernor();
    expect(g.reserveForHands(true, false, 0)).toBe(true);
    expect(g.scale).toBe(0.65);
    expect(g.targetFps).toBe(36);
    expect(g.reducedEffects).toBe(true);
    expect(run(g, 20, 12)).toEqual([]);
    expect(g.reserveForHands(false, false, 12000)).toBe(true);
    expect(g.scale).toBe(1);
    expect(g.targetFps).toBe(60);
    expect(g.reducedEffects).toBe(false);
  });

  it('requires sustained headroom before lifting the cap and honors reset', () => {
    const g = new MobileGovernor();
    expect(g.reserveForHands(true, true, 1)).toBe(false);
    expect(g.reserveForHands(true, false, 100)).toBe(true);
    expect(g.reserveForHands(true, true, 2000)).toBe(false);
    expect(g.reserveForHands(true, false, 2050)).toBe(false);
    expect(g.reserveForHands(true, true, 4049)).toBe(false);
    expect(g.handLimited).toBe(true);
    expect(g.reserveForHands(true, true, 4050)).toBe(true);
    expect(g.handLimited).toBe(false);
    g.reserveForHands(true, false, 4200);
    g.reset();
    expect(g.handLimited).toBe(false);
    expect(g.scale).toBe(1);
  });

  it('never raises the lowest tier and still honors forced presentation', () => {
    const g = new MobileGovernor();
    run(g, 20, 20);
    g.reserveForHands(true, false, 0);
    expect(g.targetFps).toBe(30);
    expect(g.shouldDraw(0)).toBe(true);
    expect(g.shouldDraw(1)).toBe(false);
    expect(g.shouldDraw(2, true)).toBe(true);
    g.reserveForHands(false, false, 3);
    expect(g.scale).toBe(0.65);
  });
});

describe('Redmi solar hand pacing', () => {
  it('uses each scarce render opportunity without removing high-refresh pacing', () => {
    const g = new MobileGovernor();
    g.reserveForHands(true, false, 0, true);
    expect(g.scale).toBe(0.65);
    for (let i = 0; i < 40; i++) expect(g.shouldDraw(i * 25)).toBe(true);
    g.resetTiming();
    let draws = 0;
    for (let i = 0; i < 120; i++) if (g.shouldDraw(i * 1000 / 120)) draws++;
    expect(draws).toBe(36);
  });

  it('preempts a skipped draw only for a new Redmi solar hand sample', () => {
    const g = new MobileGovernor();
    g.reserveForHands(true, false, 0, true);
    expect(g.shouldDraw(0)).toBe(true);
    expect(g.shouldDraw(16, false, true)).toBe(true);
    expect(g.shouldDraw(32)).toBe(false);
    expect(g.handBelts).toEqual({ asteroids: 160, kuiper: 40 });
    expect(g.reserveForHands(true, false, 40, false)).toBe(true);
    expect(g.handBelts).toEqual({ asteroids: 500, kuiper: 120 });
    expect(g.shouldDraw(40)).toBe(true);
    expect(g.shouldDraw(56, false, true)).toBe(false);
    expect(g.shouldDraw(57, true)).toBe(true);
    expect(g.reserveForHands(false, false, 60, true)).toBe(true);
    expect(g.handLimited).toBe(false);
    expect(g.scale).toBe(1);
  });
});

describe('Redmi solar inference pressure', () => {
  it('paces ordinary draws at 30 Hz under sustained inference load and prioritizes fresh hands', () => {
    const g = new MobileGovernor();
    g.reserveForHands(true, false, 0, true);
    for (const ms of [90, 85, NaN, 75, 90]) g.noteInference(ms);
    expect(g.targetFps).toBe(36);
    g.noteInference(95);
    expect(g.targetFps).toBe(30);
    let frames = 0;
    for (let i = 0; i < 40; i++) if (g.shouldDraw(i * 25)) frames++;
    expect(frames).toBe(30);
    expect(g.shouldDraw(1000)).toBe(true);
    expect(g.shouldDraw(1010, false, true)).toBe(true);
    expect(g.shouldDraw(1020)).toBe(false);
    expect(g.shouldDraw(1021, true)).toBe(true);
    for (let i = 1; i < 10; i++) expect(g.shouldDraw(1021 + i * 44)).toBe(true);
  });

  it('hysteretically recovers, isolates non-Redmi modes and clears pressure on camera off', () => {
    const g = new MobileGovernor();
    const sample = (cost: number, count: number) => {
      for (let i = 0; i < count; i++) g.noteInference(cost);
    };
    g.reserveForHands(true, false, 0);
    sample(110, 10);
    expect(g.targetFps).toBe(36);
    g.reserveForHands(true, false, 1000, true);
    sample(110, 3);
    sample(40, 9);
    sample(55, 1);
    sample(40, 9);
    expect(g.targetFps).toBe(30);
    sample(40, 1);
    expect(g.targetFps).toBe(36);
    sample(110, 3);
    g.reserveForHands(false, false, 3000, true);
    expect(g.targetFps).toBe(60);
    g.reserveForHands(true, false, 3100, true);
    expect(g.targetFps).toBe(36);
  });
});

describe('Redmi reserved resolution', () => {
  function trial(redmi = true) {
    const g = new MobileGovernor();
    g.reserveForHands(true, false, 0, redmi);
    let tick = 0;
    // A 50 Hz callback stream with a 30 Hz presentation budget.
    function sample(seconds: number, totalMs = 90, every = 5, force = false) {
      const changes = [];
      for (let n = 0; n < seconds * 50; n++) {
        if (tick % every === 0) g.noteInference(85, totalMs);
        g.shouldDraw(20 * tick++, force);
        if (g.frame(20)) changes.push(g.scale);
      }
      return changes;
    }
    return { g, sample };
  }

  it('recovers one step from sustained headroom including a deliberately sampled still hand', () => {
    const { g, sample } = trial();
    expect(sample(4)).toEqual([]);
    expect(sample(1)).toEqual([0.70]);
    expect(sample(12, 88, 8)).toEqual([]);
    expect(g.targetFps).toBe(30);
    expect(g.handBelts).toEqual({ asteroids: 160, kuiper: 40 });
    expect(g.handLimited).toBe(true);
    expect(g.scale).toBe(0.70);
    expect(g.reserveForHands(false, false, 17000)).toBe(true);
    expect(g.scale).toBe(1);
    expect(g.shouldDraw(17000, true)).toBe(true);
    g.reserveForHands(true, false, 17050, true);
    expect(g.scale).toBe(0.65);
  });

  it('does not train from forced frames, pauses, missing observations, slow results or other devices', () => {
    const { g, sample } = trial();
    expect(sample(6, 85, 5, true)).toEqual([]);
    expect(sample(6, 96)).toEqual([]);
    expect(sample(6, 80, 25)).toEqual([]);
    expect(sample(4)).toEqual([]);
    g.resetTiming();
    expect(sample(4)).toEqual([]);
    expect(g.scale).toBe(0.65);
    expect(trial(false).sample(12)).toEqual([]);
  });

  it('sheds after two late replies, then delays further recovery for 20 seconds', () => {
    const { g, sample } = trial();
    expect(sample(5)).toEqual([0.70]);
    expect(sample(0.2, 125)).toEqual([0.65]);
    expect(sample(20)).toEqual([]);
    expect(sample(6)).toEqual([0.70]);
    expect(g.frame(251)).toBe(true);
    expect(g.scale).toBe(0.65);
  });

  it('drops on missed presentation targets even when tracking remains fast', () => {
    const { g, sample } = trial();
    expect(sample(5)).toEqual([0.70]);
    for (let i = 0; i < 25; i++) {
      if (i % 3 === 0) g.noteInference(85, 90);
      g.shouldDraw(5000 + i * 40);
      expect(g.frame(40)).toBe(i === 24);
    }
    expect(g.scale).toBe(0.65);
  });
});

it('keeps fractional presentation slots through uneven 30 Hz tracking ticks', () => {
  const g = new MobileGovernor();
  g.reserveForHands(true, false, 0, true);
  for (let i = 0; i < 4; i++) g.noteInference(104);
  let frames = 0;
  for (let i = 0; i < 60; i++) {
    if (g.shouldDraw(i * 1000 / 30 + (i % 2 ? 5 : 0))) frames++;
  }
  expect(frames).toBe(60);
});

it('does not bank future slots across a sustained near-30 Hz interval', () => {
  const g = new MobileGovernor();
  g.reserveForHands(true, false, 0, true);
  for (let i = 0; i < 4; i++) g.noteInference(104);
  for (let i = 0; i < 3000; i++) g.shouldDraw(i * 33);
  expect(g.shouldDraw(2999 * 33 + 17)).toBe(false);
  expect(g.shouldDraw(2999 * 33 + 33.34)).toBe(true);
});

describe('Redmi CPU pair presentation budget', () => {
  function trial() {
    const g = new MobileGovernor();
    g.reserveForHands(true, false, 0, true);
    let now = 0;
    function window(dt = 20, cpu = true, force = false) {
      let draws = 0;
      for (let i = 0; i * dt < 1000; i++) {
        if (i % 7 === 0) g.noteInference(147, 156, cpu);
        if (g.shouldDraw(now, force)) draws++;
        g.frame(dt);
        now += dt;
      }
      return draws;
    }
    return { g, window };
  }

  it('uses spare CPU-pair render slots without changing quality, releases on pressure or loss', () => {
    const { g, window } = trial();
    window();
    expect(g.targetFps).toBe(38);
    expect(window()).toBeGreaterThanOrEqual(37);
    expect(g.scale).toBe(.65);
    g.noteInference(161, 191, true);
    expect(g.targetFps).toBe(30);
    window();
    expect(g.targetFps).toBe(38);
    g.noteInference(100, 105, false);
    expect(g.targetFps).toBe(30);
    window();
    g.frame(251);
    expect(g.targetFps).toBe(30);
    window();
    g.reserveForHands(false, false, 6000);
    expect(g.targetFps).toBe(60);
  });

  it('requires callback headroom, non-forced draws and CPU pairs', () => {
    for (const args of [[25, true, false], [20, false, false], [20, true, true]] as const) {
      const { g, window } = trial();
      window(args[0], args[1], args[2]);
      expect(g.targetFps).toBe(30);
    }
    const { g, window } = trial();
    window();
    for (let i = 0; i < 13; i++) g.frame(20);
    expect(g.targetFps).toBe(30);
  });
});

describe('Redmi Auto paired latency budget', () => {
  it('paces fresh pairs near 35 FPS, yielding on sustained latency and recovering on fresh results', () => {
    const g = new MobileGovernor(true);
    g.reserveForHands(true, false, 0, true);
    let tick = 0;
    function runSecond(cost: number) {
      let frames = 0;
      for (let i = 0; i < 60; i++) {
        const fresh = tick % 9 === 0;
        if (fresh) g.noteInference(cost - 5, cost, true);
        const drew = g.shouldDraw(tick++ * 1000 / 60, false, fresh);
        if (fresh) expect(drew).toBe(true);
        if (drew) frames++;
        g.frame(1000 / 60);
      }
      return frames;
    }
    runSecond(160);
    runSecond(160);
    expect(g.targetFps).toBe(36);
    const fps = (runSecond(160) + runSecond(160) + runSecond(160)) / 3;
    expect(fps).toBeGreaterThanOrEqual(35);
    expect(fps).toBeLessThanOrEqual(37);
    g.noteInference(174, 180, true);
    expect(g.targetFps).toBe(36);
    g.noteInference(174, 180, true);
    expect(g.targetFps).toBe(30);
    runSecond(180);
    expect(g.targetFps).toBe(30);
    runSecond(150);
    runSecond(150);
    expect(g.targetFps).toBe(36);
    g.noteInference(140, 150, false);
    expect(g.targetFps).toBe(30);
    g.reserveForHands(false, false, 9000);
    expect(g.targetFps).toBe(60);
  });
});

it('only grants extra solar CPU frames with timely results and spare display slots', () => {
  for (const solar of [false, true]) {
    const g = new MobileGovernor(true, solar);
    g.reserveForHands(true, false, 0, true);
    for (let i = 0; i < 90; i++) {
      if (i % 5 === 0) g.noteInference(78, 83, false, true);
      g.frame(1000 / 60);
      g.shouldDraw(i * 1000 / 60);
    }
    expect(g.targetFps).toBe(solar ? 36 : 30);
    g.noteInference(115, 130, false, true);
    expect(g.targetFps).toBe(30);
    g.reserveForHands(false, true, 2000, true);
    expect(g.targetFps).toBe(60);
  }
});

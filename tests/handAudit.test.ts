import { afterEach, describe, expect, it, vi } from 'vitest';
import { HandAudit, type HandAuditSample, noteSkeletonDraw } from '../src/tracking/handAudit';

const enabled = '?debug=performance&handAudit=1';

function setup(search = enabled) {
  const dataset: Record<string, string> = {};
  const host = new EventTarget();
  const events: (HandAuditSample | null)[] = [];
  host.addEventListener('hand-audit', e => events.push((e as CustomEvent).detail));
  vi.stubGlobal('window', host);
  vi.stubGlobal('document', { getElementById: (name: string) => name === 'performance-dashboard' ? { dataset } : null });
  vi.stubGlobal('location', { search });
  return { dataset, events };
}

afterEach(() => vi.unstubAllGlobals());

describe('local hand audit', () => {
  it('requires both explicit flags', () => {
    for (const query of ['', '?handAudit=1', '?debug=performance', '?debug=performance&handAudit=0']) {
      setup(query);
      expect(HandAudit.start(false)).toBeUndefined();
    }
  });

  it('joins only the first drawing with the same timestamp and publishes counts without points', () => {
    const { dataset, events } = setup();
    const audit = HandAudit.start(true)!;
    audit.begin({ t: 10, hands: [
      { handedness: 'Left', score: .9, landmarks: [[0, 1, 2]] },
      { handedness: 'Right', score: .8, landmarks: [] },
    ] }, 2, 30, 'ok');
    noteSkeletonDraw(9, 0);
    noteSkeletonDraw(10, 2);
    noteSkeletonDraw(10, 1);
    audit.finish();
    noteSkeletonDraw(10, 0);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      model: 'lite', reason: 'ok', t: 10, raw: 2, rawAt: 30, consumed: 2, consumedAt: expect.any(Number),
      labels: ['Left', 'Right'], drawn: 2, drawnAt: expect.any(Number), processedAt: expect.any(Number),
    });
    expect(events[0]?.processedAt).toBeGreaterThanOrEqual(events[0]!.drawnAt!);
    expect(JSON.parse(dataset.handAudit)).toEqual(events[0]);
    audit.clear();
    expect(dataset.handAudit).toBeUndefined();
    expect(events[1]).toBeNull();
  });

  it('distinguishes rejected late replies, clears and skipped preview draws', () => {
    const { events } = setup();
    const audit = HandAudit.start(false)!;
    audit.begin({ t: 1, hands: [] }, 2, 300, 'expired');
    noteSkeletonDraw(1, 0);
    audit.finish();
    audit.begin({ t: 2, hands: [] }, null, null, 'copy-timeout');
    noteSkeletonDraw(1, 2);
    audit.finish();
    expect(events[0]).toMatchObject({ model: 'full', raw: 2, consumed: 0, drawn: 0, reason: 'expired' });
    expect(events[1]).toMatchObject({ raw: null, rawAt: null, drawn: null, drawnAt: null, reason: 'copy-timeout' });
    audit.clear();
  });

  it('drops cancelled frames and ignores cleanup from an older worker', () => {
    const { events } = setup();
    const lite = HandAudit.start(true)!;
    lite.begin({ t: 1, hands: [] }, 0, 1, 'ok');
    const full = HandAudit.start(false)!;
    lite.clear();
    lite.finish();
    full.begin({ t: 2, hands: [] }, 0, 2, 'ok');
    full.clear();
    full.finish();
    expect(events).toEqual([null]);
  });
});

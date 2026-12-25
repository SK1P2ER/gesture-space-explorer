import { describe, expect, it } from 'vitest';
import { DestinationPicker, type PickerInput } from '../src/app/destinationPicker';
import { config } from '../src/config';
import { GestureEngine } from '../src/gestures/engine';
import { ASPECT, fixtureHand, place } from './helpers/hands';

const ctx = { terminal: 'confirm', boarding: true, active: true, selected: 'jezero', confirmByGesture: true } as const;
const view = { width: 1366, height: 768 };
const fist = fixtureHand('fist');
const tilted = fixtureHand('fist');
tilted.landmarks[4][1] -= .05;
const up = fixtureHand('thumb_up');
const palm = fixtureHand('right_hands');

function session(mobile = false) {
  const p = new DestinationPicker();
  const engine = new GestureEngine(config.gestures, config.smoothing, () => null);
  let t = 0;
  function feed(hand: typeof fist | null, count: number, gap = 50) {
    let n = 0;
    for (let i = 0; i < count; i++) {
      t += gap;
      engine.update({ t, aspect: ASPECT, hands: hand ? [place(hand)] : [] });
      const obs = engine.lastObs;
      const input: PickerInput = {
        t, pose: engine.ui.pose, rawPose: obs?.pose, hand: !!obs, pointer: null, palmX: obs?.center.x,
        thumbsUp: !!obs?.thumbsUp, boardingThumb: obs?.boardingThumb,
      };
      if (p.observe(input, [], view, { ...ctx, mobile }).confirm) n++;
    }
    return n;
  }
  p.screenChanged();
  return { p, feed };
}

describe('Free boarding from recorded landmarks', () => {
  it('blocks the carryover fist, an immediate true thumb, no hand and a raised fist tip', () => {
    const {p, feed} = session();
    for (const h of [fist, up, null, tilted]) expect(feed(h, 50)).toBe(0);
    expect(p.waitingRelease).toBe(true);
    feed(palm, 12);
    expect(p.waitingRelease).toBe(false);
    expect(feed(tilted, 50)).toBe(0);
    expect(p.confirmProgress).toBe(0);
    expect(feed(up, 50)).toBe(1);
  });
  it('resets on the first invalid thumb and needs the entire 800 ms again', () => {
    const {p, feed} = session();
    feed(palm, 12);
    feed(fist, 8);
    expect(feed(up, 9)).toBe(0);
    expect(p.confirmProgress).toBe(0.5);
    feed(tilted, 1);
    expect(p.confirmProgress).toBe(0);
    expect(feed(up, 16)).toBe(0);
    expect(feed(up, 1)).toBe(1);
    expect(feed(up, 30)).toBe(0);
  });
  it('arms and launches once from recorded hand landmarks at 328 ms on mobile', () => {
    const {p, feed} = session(true);
    expect(feed(up, 12, 328)).toBe(0);
    expect(feed(palm, 6, 328)).toBe(0);
    expect(p.waitingRelease).toBe(false);
    expect(feed(up, 16, 328)).toBe(1);
    expect(feed(up, 10, 328)).toBe(0);
  });
  for (const reason of ['stall', 'dropout', 'stop', 'new pass']) {
    it('requires a new palm after ' + reason, () => {
      const {p, feed} = session();
      feed(palm, 12);
      feed(up, 12);
      expect(p.confirmProgress).toBeGreaterThan(0);
      if (reason === 'stall') feed(up, 1, 400);
      if (reason === 'dropout') feed(null, 1);
      if (reason === 'stop') p.trackingLost();
      if (reason === 'new pass') p.screenChanged();
      expect(p.confirmProgress).toBe(0);
      expect(feed(up, 30)).toBe(0);
      feed(palm, 12);
      expect(feed(up, 30)).toBe(1);
    });
  }
});

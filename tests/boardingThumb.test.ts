import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { isBoardingThumb } from '../src/gestures/boardingThumb';
import { observeHand } from '../src/gestures/perception';
import type { Recording } from '../src/ui/recorder';
import { ASPECT, fixtureHand } from './helpers/hands';

describe('boarding thumb geometry', () => {
  for (const name of ['thumb_up', 'fist']) {
    it(`recognizes each recorded ${name} frame on both sides`, () => {
      const rec: Recording = JSON.parse(readFileSync(new URL(`./fixtures/${name}.landmarks.json`, import.meta.url), 'utf8'));
      const hands = rec.frames.flatMap(f => f.hands);
      expect(hands.length).toBeGreaterThan(10);
      for (const hand of hands) {
        expect(observeHand(hand, ASPECT, config.gestures).pose).toBe('fist');
        expect(isBoardingThumb(hand, ASPECT)).toBe(name === 'thumb_up');
        for (const point of hand.landmarks) point[0] = 1 - point[0];
        expect(isBoardingThumb(hand, ASPECT)).toBe(name === 'thumb_up');
      }
    });
  }

  it.each([1, ASPECT, 16 / 9])('rejects the false launch fist at aspect %s', aspect => {
    const hand = fixtureHand('fist');
    hand.landmarks[4][1] -= 0.05;
    expect(observeHand(hand, aspect, config.gestures)).toMatchObject({ pose: 'fist', thumbsUp: true });
    expect(isBoardingThumb(hand, aspect)).toBe(false);
  });

  it('preserves the same thumb geometry across video crops and hand sizes', () => {
    for (const aspect of [9 / 16, 1, 16 / 9]) {
      const hand = fixtureHand('thumb_up');
      for (const p of hand.landmarks) {
        p[0] = 0.5 + (p[0] - 0.5) * ASPECT / aspect * 0.5;
        p[1] *= 0.5;
      }
      expect(isBoardingThumb(hand, aspect)).toBe(true);
    }
  });

  it('requires the thumb tip to clear the raised knuckles', () => {
    const hand = fixtureHand('thumb_up');
    hand.landmarks[6][1] = hand.landmarks[4][1] + 0.05;
    expect(isBoardingThumb(hand, ASPECT)).toBe(false);
  });

  it('rejects a sideways thumb even when it clears the other fingers', () => {
    const hand = fixtureHand('thumb_up');
    hand.landmarks[4][0] -= 0.12;
    expect(isBoardingThumb(hand, ASPECT)).toBe(false);
  });
});

import type { Hand, HandFrame } from './types';

// Compare against a fixed pose so a slow pan cannot masquerade as jitter.
// Keep all finger tips in the comparison for pinch and fist transitions.
function samePose(hand: Hand, anchor: Hand) {
  if (hand.handedness !== anchor.handedness || hand.landmarks.length !== 21) return false;
  return hand.landmarks.every(([x, y], i) => {
    const [ax, ay] = anchor.landmarks[i];
    return (x - ax) ** 2 + (y - ay) ** 2 <= 0.018 ** 2;
  });
}

/** Per-run Redmi policy. Skip capture before bitmap allocation. No timers
 * or retained camera images. A changed pose lifts the cap on this reply. */
export class StillHandCadence {
  private anchor?: Hand;
  private since = 0;
  private samples = 0;
  private last = -Infinity;
  private next = -Infinity;

  ready(now: number) { return now >= this.next; }

  record({ t, hands }: HandFrame) {
    this.next = -Infinity;
    const hand = hands.length === 1 ? hands[0] : undefined;
    if (!hand || hand.landmarks.length !== 21) {
      this.anchor = undefined;
      return;
    }
    if (!this.anchor || t <= this.last || t - this.last > 250 || !samePose(hand, this.anchor)) {
      this.anchor = hand;
      this.since = t;
      this.samples = 0;
    }
    this.last = t;
    if (++this.samples >= 6 && t - this.since >= 750) this.next = t + 125;
  }
}

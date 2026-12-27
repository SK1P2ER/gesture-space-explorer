import type { Hand, HandFrame } from './types';

// Compare against a fixed pose so a slow pan cannot masquerade as jitter.
// Keep all finger tips in the comparison for pinch and fist transitions.
function samePose(hand: Hand, anchor: Hand) {
  if (hand.handedness !== anchor.handedness || hand.landmarks.length !== 21) return false;
  // A single tip can begin a pinch before the palm moves. Conversely,
  // coherent motion across the hand is stronger evidence than one noisy joint.
  let dx = 0, dy = 0;
  for (let i = 0; i < 21; i++) {
    const [x, y] = hand.landmarks[i];
    const [ax, ay] = anchor.landmarks[i];
    const limit = i > 0 && i % 4 === 0 ? 0.012 : 0.018;
    dx += x - ax;
    dy += y - ay;
    if ((x - ax) ** 2 + (y - ay) ** 2 > limit ** 2) return false;
  }
  return dx * dx + dy * dy <= (21 * 0.009) ** 2;
}

/** Per-run Redmi policy. Skip capture before bitmap allocation. No timers
 * or retained camera images. A changed pose lifts the cap on this reply. */
export class StillHandCadence {
  // At 30 camera Hz, waiting a full 12 Hz period can quantize a
  // stationary hand down to 10 Hz. Leave the second camera tick eligible.
  private readonly stillInterval: number;

  constructor(lite = false) {
    this.stillInterval = lite ? 60 : 125;
  }

  private anchor?: Hand;
  private since = 0;
  private samples = 0;
  private last = -Infinity;
  private next = -Infinity;

  ready(now: number) { return now >= this.next; }

  record({ t, hands }: HandFrame, discoveryPending = false) {
    this.next = -Infinity;
    const hand = hands.length === 1 ? hands[0] : undefined;
    if (hand?.landmarks.length !== 21) {
      this.anchor = undefined;
      return;
    }
    if (!this.anchor || t <= this.last || t - this.last > 250 || !samePose(hand, this.anchor)) {
      this.anchor = hand;
      this.since = t;
      this.samples = 0;
    }
    this.last = t;
    if (++this.samples >= 6 && t - this.since >= 750 && !discoveryPending) this.next = t + this.stillInterval;
  }
}

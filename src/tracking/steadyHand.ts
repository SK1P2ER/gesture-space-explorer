import type { Hand, HandFrame, Point3 } from './types';

const directMotion = 0.02;
const noiseFloor = 0.006;

// Filter display coordinates only. Large movements bypass smoothing to avoid
// trailing the hand. Small corrections converge at the same rate at 15–60 Hz.
export function followGain(delta: number, dtMs: number) {
  if (dtMs <= 0 || dtMs > 140 || delta >= directMotion) return 1;
  const motion = Math.max(0, (delta - noiseFloor) / (directMotion - noiseFloor));
  return 1 - (1 - motion) ** 2 * Math.exp(-dtMs / 100);
}

// Handedness can flip when fingers curl. Match the wrist and four knuckles
// spatially, skipping smoothing if either frame has overlapping candidates.
const anchors = [0, 5, 9, 13, 17];
function palmMotion(a: Hand, b: Hand) {
  let sum = 0;
  for (const index of anchors) {
    const [x, y] = a.landmarks[index];
    const [ox, oy] = b.landmarks[index];
    sum += (x - ox) ** 2 + (y - oy) ** 2;
  }
  return Math.sqrt(sum / anchors.length);
}

export function steadySkeleton(frame: HandFrame, previous: HandFrame | null, progress = 1): HandFrame {
  if (!previous?.hands.length || !frame.hands.length || frame.t <= previous.t || frame.t - previous.t > 140) return frame;
  const dt = frame.t - previous.t;
  const hands = frame.hands.map(hand => {
    const matches = previous.hands.filter(old => palmMotion(hand, old) < directMotion);
    if (matches.length !== 1) return hand;
    const [old] = matches;
    if (frame.hands.some(other => other !== hand && palmMotion(other, old) < directMotion)) return hand;
    // Moving fingers can follow faster than the palm. Don't let a sweep
    // leave individual joints trailing the palm.
    const palmGain = followGain(palmMotion(hand, old), dt);
    const landmarks = hand.landmarks.map(([x,y,z],i): Point3 => {
      const [ox,oy] = old.landmarks[i];
      const gain = Math.max(palmGain, followGain(Math.hypot(x-ox,y-oy),dt));
      // A sweep or a fast individual finger always lands on the detection tick.
      const step = gain === 1 ? 1 : gain * progress;
      return [ox + (x - ox) * step, oy + (y - oy) * step, z];
    });
    return {...hand, landmarks};
  });
  return {t:frame.t,hands};
}

// Start moving on detection, then spread the remaining correction over the
// expected interval. Always filter the next detection from the settled target.
export function skeletonTransition(frame: HandFrame, previous: HandFrame | null, start: number) {
  const target = steadySkeleton(frame, previous);
  if (target === frame || !previous) return { target, sample: null };
  const duration = Math.min(48, frame.t - previous.t);
  const sample = (now: number) => {
    const elapsed = Math.max(0, now - start);
    if (elapsed >= duration) return target;
    return steadySkeleton(frame, previous, 0.4 + 0.6 * elapsed / duration);
  };
  return { target, sample };
}

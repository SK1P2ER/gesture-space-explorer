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

// Only the preview may anticipate motion. Translate the latest measured pose
// as a unit, so finger curls never get predicted as a pinch or a pointing pose.
export function mobileSkeletonTransition(frame: HandFrame, previous: HandFrame | null, received: number) {
  const age = received - frame.t;
  const dt = previous ? frame.t - previous.t : 0;
  const direct = { target: steadySkeleton(frame, previous), sample: null };
  if (previous?.hands.length !== 1 || frame.hands.length !== 1 ||
      !(dt >= 12 && dt <= 240 && age >= 0 && age <= 250)) return direct;

  const hand = frame.hands[0], old = previous.hands[0];
  if (hand.handedness !== old.handedness || Math.min(hand.score, old.score) < 0.65) return direct;
  let dx = 0, dy = 0;
  for (const i of anchors) {
    dx += (hand.landmarks[i][0] - old.landmarks[i][0]) / anchors.length;
    dy += (hand.landmarks[i][1] - old.landmarks[i][1]) / anchors.length;
  }
  const distance = Math.hypot(dx, dy);
  if (!(distance > noiseFloor * 2 && distance < 0.24)) return direct;

  // The preview video and canvas share a CSS mirror. Stay in raw, normalized
  // video space. Cap lead by time, observed displacement and frame extent.
  const horizon = Math.min(100, age + 50, dt, dt * 0.055 / distance);
  const translate = (ms: number): HandFrame => {
    const landmarks = hand.landmarks.map(([x, y, z]): Point3 => [x + dx * ms / dt, y + dy * ms / dt, z]);
    return { t: frame.t, hands: [{ ...hand, landmarks }] };
  };
  const target = translate(horizon);
  // Correct most of the measured delay immediately. Blend the residual on
  // render ticks and stop completely rather than drifting on a lost hand.
  const lead = Math.min(age, horizon * 0.8);
  const sample = (now: number) => {
    const elapsed = Math.max(0, now - received);
    return elapsed >= horizon - lead ? target : translate(lead + elapsed);
  };
  return { target, sample };
}

import type { HandFrame, Point3 } from './types';

// Filter display coordinates only. Large movements bypass smoothing to avoid
// trailing the hand. Small corrections converge at the same rate at 15–60 Hz.
export function followGain(delta: number, dtMs: number) {
  if (dtMs <= 0 || dtMs > 140 || delta >= 0.024) return 1;
  const motion = Math.max(0, (delta - 0.004) / 0.02);
  return 1 - (1 - motion) ** 2 * Math.exp(-dtMs / 85);
}

export function steadySkeleton(frame: HandFrame, previous: HandFrame | null): HandFrame {
  if (!previous || !frame.hands.length || frame.t <= previous.t || frame.t - previous.t > 140) return frame;
  const available = [...previous.hands];
  const hands = frame.hands.map(hand => {
    const wrist = hand.landmarks[0];
    let best = -1, distance = 0.14;
    available.forEach((old,i) => {
      const d = Math.hypot(old.landmarks[0][0] - wrist[0], old.landmarks[0][1] - wrist[1]);
      if (old.handedness === hand.handedness && d < distance) { best = i; distance = d; }
    });
    if (best < 0) return hand;
    const [old] = available.splice(best,1);
    const landmarks = hand.landmarks.map(([x,y,z],i): Point3 => {
      const [ox,oy] = old.landmarks[i];
      const gain = followGain(Math.hypot(x-ox,y-oy),frame.t-previous.t);
      return [ox+(x-ox)*gain,oy+(y-oy)*gain,z];
    });
    return {...hand, landmarks};
  });
  return {t:frame.t,hands};
}

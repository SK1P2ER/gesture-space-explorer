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

function palmShift(hand: Hand, old: Hand, minimum = noiseFloor * 2) {
  let dx = 0, dy = 0;
  for (const i of anchors) {
    dx += (hand.landmarks[i][0] - old.landmarks[i][0]) / anchors.length;
    dy += (hand.landmarks[i][1] - old.landmarks[i][1]) / anchors.length;
  }
  const distance = Math.hypot(dx, dy);
  if (!(distance > minimum && distance < 0.24)) return null;
  // A single mislocated knuckle, or a hand turning in place, can move the
  // centroid. Only extrapolate a coherent translation of the palm.
  for (const i of anchors) {
    const x = hand.landmarks[i][0] - old.landmarks[i][0] - dx;
    const y = hand.landmarks[i][1] - old.landmarks[i][1] - dy;
    if (Math.hypot(x, y) > Math.max(.018, distance * .6)) return null;
  }
  return { dx, dy, distance };
}

// Only the preview may anticipate motion. Translate the latest measured pose
// as a unit, so finger curls never get predicted as a pinch or a pointing pose.
export function mobileSkeletonTransition(
  frame: HandFrame, previous: HandFrame | null, received: number, older?: HandFrame | null,
) {
  if (frame.hands.length !== 2) return singleTransition(frame, previous, received, older);

  // Keep three distinct, confidently paired observations before projecting.
  // Never extrapolate through a loss, label swap or crossing.
  if (!previous || !older || !separated(frame) || !separated(previous) || !separated(older) ||
      !samePair(frame, previous) || !samePair(previous, older)) {
    return { target: steadySkeleton(frame, previous), sample: null };
  }
  const tracks = frame.hands.map(hand => {
    const isolate = (f: HandFrame) => ({ t: f.t, hands: f.hands.filter(h => h.handedness === hand.handedness) });
    return singleTransition(isolate(frame), isolate(previous), received, isolate(older), true);
  });
  const target = { t: frame.t, hands: tracks.map(track => track.target.hands[0]) };
  if (!tracks.some(track => track.sample)) return { target, sample: null };
  const sample = (now: number) => {
    const poses = tracks.map(track => track.sample?.(now) ?? track.target);
    return poses.every((pose, i) => pose === tracks[i].target)
      ? target : { t: frame.t, hands: poses.map(pose => pose.hands[0]) };
  };
  return { target, sample };
}

function separated({ hands }: HandFrame) {
  return hands.length === 2 && hands[0].handedness !== hands[1].handedness &&
    hands.every(hand => hand.score >= .65) && palmMotion(hands[0], hands[1]) > .18;
}

function samePair(frame: HandFrame, previous: HandFrame) {
  const dt = frame.t - previous.t;
  return dt >= 12 && dt <= 240 && frame.hands.every(hand => {
    const i = hand.handedness === previous.hands[0].handedness ? 0 : 1;
    const step = palmMotion(hand, previous.hands[i]);
    return step < .24 && step + .04 < palmMotion(hand, previous.hands[1 - i]);
  });
}

function singleTransition(
  frame: HandFrame, previous: HandFrame | null, received: number, older?: HandFrame | null, paired = false,
) {
  const age = received - frame.t;
  const dt = previous ? frame.t - previous.t : 0;
  const direct = { target: steadySkeleton(frame, previous), sample: null };
  if (previous?.hands.length !== 1 || frame.hands.length !== 1 ||
      !(dt >= 12 && dt <= 240 && age >= 0 && age <= 250)) return direct;

  const hand = frame.hands[0], old = previous.hands[0];
  if (hand.handedness !== old.handedness || !(Math.min(hand.score, old.score) >= 0.65)) return direct;
  const shift = palmShift(hand, old);
  if (!shift) return direct;
  const { dx, dy, distance } = shift;

  // Use only raw measurements to establish velocity. A reversal or sharp
  // deceleration cancels lead immediately. Never carry motion across a loss.
  let sustained = false, predictablePair = false;
  if (older?.hands.length === 1) {
    const first = older.hands[0], oldDt = previous.t - older.t;
    if (first.handedness === old.handedness && first.score >= .65 && oldDt >= 12 && oldDt <= 240) {
      const prior = palmShift(old, first);
      if (prior) {
        const alignment = (dx * prior.dx + dy * prior.dy) / (distance * prior.distance);
        const ratio = (distance / dt) / (prior.distance / oldDt);
        if (alignment < .65 || ratio < .5) return { target: frame, sample: null };
        // A turning or braking pair should stay at its measured pose.
        // A high-confidence straight sweep may finish a small extra
        // correction between detections, without changing the first draw.
        if (paired && (alignment < .85 || ratio < .7)) return { target: frame, sample: null };
        predictablePair = paired && age >= 80 && age <= 210 && alignment > .98
          && ratio >= .9 && ratio <= 1.1 && Math.min(hand.score, old.score, first.score) >= .85;
        sustained = dt >= 90 && alignment > .93 && ratio >= .75 && ratio <= 1.35;
      }
    }
  }

  // The preview video and canvas share a CSS mirror. Stay in raw, normalized
  // video space. Cap lead by time, observed displacement and frame extent.
  // Keep both offsets below half the minimum accepted separation.
  const limit = paired ? .055 : .08;
  const sweepLimit = predictablePair ? dt + Math.min(20, dt / 8) : dt;
  let horizon = sustained ? Math.min(180, age + 50, sweepLimit, dt * limit / distance)
    : Math.min(100, age + 50, dt, dt * .055 / distance);
  // Keep a single rigid offset even near the image boundary.
  for (const [x, y] of hand.landmarks) {
    if (dx) horizon = Math.min(horizon, dt * ((dx > 0 ? 1 : 0) - x) / dx);
    if (dy) horizon = Math.min(horizon, dt * ((dy > 0 ? 1 : 0) - y) / dy);
  }
  if (!(horizon > 0)) return direct;
  const translate = (ms: number): HandFrame => {
    const landmarks = hand.landmarks.map(([x, y, z]): Point3 => [x + dx * ms / dt, y + dy * ms / dt, z]);
    return { t: frame.t, hands: [{ ...hand, landmarks }] };
  };
  const target = translate(horizon);
  // Correct most of the measured delay immediately. Blend the residual on
  // render ticks and stop completely rather than drifting on a lost hand.
  const lead = Math.min(age, Math.min(dt, horizon) * 0.8);
  // At 6 Hz the residual paired correction could finish before
  // the next screen refresh. Keep the first stroke and endpoint unchanged,
  // but spread that residual over at most half a detection interval. Only
  // stable sweeps qualify. No interpolation state survives a new detection.
  const remaining = horizon - lead;
  const duration = paired && sustained && age >= 80
    ? Math.min(72, dt / 2, 250 - age)
    : 0;
  const sample = (now: number) => {
    const elapsed = Math.max(0, now - received);
    if (duration > remaining) {
      if (elapsed >= duration) return target;
      const u = elapsed / duration;
      return translate(lead + remaining * u * (2 - u));
    }
    return elapsed >= remaining ? target : translate(lead + elapsed);
  };
  return { target, sample };
}

/** Preview only. At sparse camera cadence, damp small stationary tremors
 * against the last displayed pose. Never feed this into motion prediction. */
export function settleSparsePalm(target: HandFrame, displayed: HandFrame | null): HandFrame {
  if (target.hands.length !== 1 || displayed?.hands.length !== 1) return target;
  const dt = target.t - displayed.t;
  const hand = target.hands[0], old = displayed.hands[0];
  if (dt < 50 || dt > 250 || hand.handedness !== old.handedness ||
      !(Math.min(hand.score, old.score) >= .65)) return target;
  const motion = palmMotion(hand, old);
  if (!(motion < directMotion)) return target;
  const landmarks = hand.landmarks.map(([x, y, z], i): Point3 => {
    const [ox, oy] = old.landmarks[i];
    const delta = Math.max(motion, Math.hypot(x - ox, y - oy));
    if (delta >= directMotion) return [x, y, z];
    // Dampen tiny tremors most strongly. The same displacement after a
    // long gap gets a larger correction, avoiding a fixed-lag slow drift.
    const floor = Math.min(.36, .16 + dt / 1000);
    const gain = floor + (1 - floor) * Math.max(0, delta - noiseFloor) / (directMotion - noiseFloor);
    return [ox + (x - ox) * gain, oy + (y - oy) * gain, z];
  });
  return { t: target.t, hands: [{ ...hand, landmarks }] };
}

/**
 * A small jump in an otherwise resting palm can cross the prediction
 * threshold. Do not amplify that jump unless the raw captures agree on a
 * direction. Keep the displayed pose out of the velocity estimate.
 */
export function redmiSkeletonTransition(
  frame: HandFrame, previous: HandFrame | null, received: number,
  older: HandFrame | null, displayed: HandFrame | null,
) {
  if (frame.hands.length === 1 && previous?.hands.length === 1 &&
      displayed?.t === previous.t && frame.t - previous.t >= 50 && frame.t - previous.t <= 250 &&
      received >= frame.t && received - frame.t <= 250) {
    const hand = frame.hands[0], old = previous.hands[0];
    if (hand.handedness === old.handedness && Math.min(hand.score, old.score) >= .65 &&
        palmMotion(hand, old) < directMotion) {
      const first = older?.hands[0];
      let moving = false;
      if (older && older.hands.length === 1 && first && first.handedness === old.handedness &&
          first.score >= .65 && previous.t > older.t && previous.t - older.t <= 250) {
        const a = palmShift(old, first, noiseFloor), b = palmShift(hand, old, noiseFloor);
        moving = !!a && !!b && a.dx * b.dx + a.dy * b.dy > .85 * a.distance * b.distance;
      }
      if (!moving) return { target: settleSparsePalm(frame, displayed), sample: null };
    }
  }
  const transition = mobileSkeletonTransition(frame, previous, received, older);
  if (transition.sample) return transition;
  return { target: settleSparsePalm(transition.target, displayed), sample: null };
}

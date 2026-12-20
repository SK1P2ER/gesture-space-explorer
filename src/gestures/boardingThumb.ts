import type { Hand, Point3 } from '../tracking/types';

const MAX_TIP_SLOPE = Math.tan(35 * Math.PI / 180);

/**
 * Boarding only. The caller checks that the same hand has four folded fingers.
 * Compare in image-height units so camera aspect, mirroring and hand size do
 * not change the result. A curled thumb can point up at its base while the
 * last joint lies across the fist, so require an upright tip as well.
 */
export function isBoardingThumb(hand: Hand, aspect: number): boolean {
  const p = hand.landmarks;
  if (p.length !== 21 || !Number.isFinite(aspect) || aspect <= 0) return false;
  const length = (a: Point3, b: Point3) => Math.hypot((a[0] - b[0]) * aspect, a[1] - b[1]);
  const palm = length(p[0], p[9]);
  const base = p[2], joint = p[3], tip = p[4];
  const reach = length(base, tip);

  // Within 45° of vertical overall and 35° at the last joint.
  if (!(palm > 0 && reach > 0.5 * palm &&
    base[1] - tip[1] > Math.abs(base[0] - tip[0]) * aspect &&
    (joint[1] - tip[1]) * MAX_TIP_SLOPE > Math.abs(joint[0] - tip[0]) * aspect &&
    reach > 0.93 * (length(base, joint) + length(joint, tip)))) return false;

  // Clear the top of the folded fingers, including their raised knuckles.
  for (let i = 5; i < 21; i++) {
    if (!(p[i][1] - tip[1] > 0.3 * palm)) return false;
  }
  return true;
}

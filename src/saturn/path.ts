import { MathUtils, Vector3 } from 'three';

/**
 * Saturn-local camera rail, in seconds and planet radii. +Y is the north pole,
 * +Z is the equatorial projection of the signature view. The path is analytic
 * so scrubbing, pausing and replaying never accumulate integration error.
 */
export function flybyPose(t: number) {
  const ease = (a: number, b: number) => MathUtils.smootherstep(t, a, b);
  if (t <= 0 || t >= 20) return { eye: new Vector3(0, 2, 5), target: new Vector3() };

  // Nonnegative blends approach the outer edge, skim the A ring and track
  // the middle of Cassini (1.18 + .695 * 1.15) before climbing out.
  const departure = ease(14.9, 20);
  const radius = 5 - 2.68 * ease(0, 9) - .34 * ease(8, 14) + 3.02 * departure;
  const altitude = 2 - 1.90 * ease(.8, 9.6) + 1.90 * ease(14.5, 20);
  const angle = -.38 * ease(0, 6) + .84 * ease(5, 16) - .46 * departure;
  const s = Math.sin(angle), c = Math.cos(angle);
  const eye = new Vector3(radius * s, altitude, radius * c);

  // Look down-ring during the pass. A shallow downward pitch keeps the
  // nearest ice in the foreground without losing Saturn on the inside bend.
  const skim = ease(3, 10) * (1 - ease(12, 17));
  const lead = 1.04 * skim;
  const inward = MathUtils.lerp(radius, .92, skim);
  const target = new Vector3(
    eye.x - inward * s + lead * c,
    -.14 * skim,
    eye.z - inward * c - lead * s,
  );
  return { eye, target };
}

import { MathUtils, Vector3 } from 'three';

/** Seconds, Saturn-local radii, and radians measured from +Z toward +X. */
export function cinematicPose(t: number, shadowAngle: number) {
  const ease = (a: number, b: number) => MathUtils.smootherstep(t, a, b);
  const approach = ease(0, 8);
  const descent = ease(4, 11);
  const crossing = ease(9, 17);
  const climb = ease(18, 26);
  const settle = ease(24, 30);
  const finalRadius = 3 / Math.hypot(1, .39);

  // Cross the A ring and Cassini division into the B ring. Stay above the
  // ice even when the shadow is aligned with the final viewing direction.
  const radius = 2.64 + 3.6 * (1 - approach) - .46 * descent - .47 * crossing
    + 1.68 * climb + (finalRadius - 3.39) * settle;
  const height = .09 + 1.72 * (1 - approach) + .55 * (1 - descent)
    + 1.45 * climb + (.39 * finalRadius - 1.54) * settle;

  // Choose the orbital sense that continues toward the signature view.
  // The sweep is symmetric about shadow transit, with a small overshoot
  // even for a transit directly in front of the final camera.
  const shadow = Math.atan2(Math.sin(shadowAngle), Math.cos(shadowAngle));
  const sense = shadow > 0 ? -1 : 1;
  const sweep = .72 * (ease(10, 25) * 2 - 1) - 1.15 * (1 - ease(1, 15));
  const angle = (shadow + sense * sweep) * (1 - ease(17.5, 30));
  const s = Math.sin(angle), c = Math.cos(angle);
  const eye = new Vector3(radius * s, height, radius * c);

  // Pan along the grains, then bring Saturn back into frame at transit.
  const skim = ease(4, 11) * (1 - ease(13, 19));
  const lead = sense * 1.12 * skim;
  const inward = (radius - .78) * skim;
  const target = new Vector3(inward * s + lead * c, -.19 * skim, inward * c - lead * s);
  const bank = sense * (.09 * skim - .055 * ease(15, 20) * (1 - ease(22, 28)));
  return { eye, target, bank };
}

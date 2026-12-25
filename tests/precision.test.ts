import { expect, it } from 'vitest';
import { DestinationPicker } from '../src/app/destinationPicker';

function trace(width: number, dt: number) {
  const picker = new DestinationPicker();
  let t = 0;
  return (x: number, y = .5) => {
    t += dt;
    picker.observe({ t, hand: true, pose: 'point', pointer: { x, y }, thumbsUp: false },
      [], { width, height: 800 }, { active: true, atlas: true, terminal: 'select', selected: null, confirmByGesture: true });
    return picker.cursorAt(t, width, 800)!;
  };
}

it('follows a sustained diagonal correction smaller than the resting dead zone', () => {
  for (const dt of [16, 33, 66]) {
    const sample = trace(1920, dt);
    let cursor = sample(.5);
    for (let i = 1; i <= 8; i++) {
      const next = sample(.5 + i * .001, .5 - i * .0005);
      if (i >= 3) expect(next.x).toBeGreaterThan(cursor.x);
      cursor = next;
    }
    expect(cursor.x).toBeGreaterThan(.505);
    expect(cursor.y).toBeLessThan(.4975);
    expect(sample(.502, .5)).toEqual(cursor);
  }
});

it('rejects short bursts of tremor and responds immediately to a compact-screen sweep', () => {
  const sample = trace(390, 33);
  const rest = sample(.5);
  for (const x of [.503, .508, .501, .497, .493, .499, .505, .509]) {
    expect(sample(x)).toEqual(rest);
  }
  expect(sample(.53).x).toBeCloseTo(.53, 6);
});

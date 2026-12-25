import type { PickerTarget } from '../app/destinationPicker';

type Bounds = Pick<DOMRectReadOnly, 'x' | 'y' | 'width' | 'height'>;

/** Planet artwork rotates inside stationary hit boxes. Reuse the measurements
 * while the field stays put. The viewport also controls compact CSS rules. */
export class AtlasTargets {
  private cache?: { field: Bounds; width: number; height: number; base: string; targets: PickerTarget[] };

  constructor(private readonly measure: () => PickerTarget[]) {}

  read(field: Bounds, width: number, height: number, base: string): readonly PickerTarget[] {
    const prev = this.cache;
    if (prev && prev.base === base && prev.width === width && prev.height === height &&
        prev.field.x === field.x && prev.field.y === field.y &&
        prev.field.width === field.width && prev.field.height === field.height) return prev.targets;

    const targets = this.measure();
    this.cache = { field, width, height, base, targets };
    return targets;
  }

  clear() {
    this.cache = undefined;
  }
}

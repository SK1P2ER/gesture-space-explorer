import type { Base } from '../data/bases';
import type { Body } from '../data/bodies';
import { presetTimes } from './timePresets';

/** The parts of a base node (scene/bases.ts) the cache reads. */
export interface GoldenSite {
  base: Pick<Base, 'id' | 'lat' | 'lon'>;
  body: { body: Body };
}

/**
 * Is there a Golden Hour for the sol of `anchor` (a sunset within the next days)? Cached per base and local hour:
 * the answer is worked out again only when the base or the hour changes.
 */
export class GoldenCache {
  private cache = { key: '', value: true };

  constructor(private readonly times: typeof presetTimes = presetTimes) {}

  available(node: GoldenSite, anchor: number): boolean {
    const key = `${node.base.id}|${Math.floor(anchor / 3_600_000)}`;
    if (this.cache.key !== key)
      this.cache = {
        key,
        value: this.times({ body: node.body.body, lat: node.base.lat, lon: node.base.lon }, anchor).golden !== null,
      };
    return this.cache.value;
  }
}

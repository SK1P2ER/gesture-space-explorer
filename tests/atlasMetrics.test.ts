import { describe, expect, it } from 'vitest';
import { BASES } from '../src/data/bases';
import { LANGS } from '../src/data/bodies';
import { atlasMetrics } from '../src/ui/atlasMetrics';
import { worlds } from '../src/ui/atlasWorlds';

const world = (id: string) => worlds.find((w) => w.id === id)!;

describe('Atlas card measurements', () => {
  it('shows the fictional liner time and a rounded lunar distance', () => {
    expect(atlasMetrics(world('moon'), 'cape', 'en')).toEqual([
      ['Flight (fiction)', '18 hours'],
      ['Distance now', '≈ 384,000 km'],
      ['Day / night', '≈ 127 / -173 °C'],
      ['Gravity', '1.62 m/s²'],
    ]);
  });
  it('uses the landing moon for travel and the pictured planet for physical data', () => {
    const jupiter = world('jupiter');
    expect(atlasMetrics(jupiter, 'cape', 'en')[0][1]).toBe('46 days');
    expect(atlasMetrics(jupiter, 'conamara', 'en').map((row) => row[1])).toEqual([
      'Here',
      '0 km',
      '≈ -110 °C',
      '23.1 m/s²',
    ]);
  });
  it('distinguishes preview-only worlds and simulator routes without liner schedules', () => {
    expect(atlasMetrics(world('venus'), 'jezero', 'en')[0][1]).toBe('Preview only');
    expect(atlasMetrics(world('earth'), 'jezero', 'en')[0]).toEqual(['Sim flight', '5–14 s']);
  });
  it('formats localized times and supplies all four measurements for every base and language', () => {
    expect(atlasMetrics(world('mars'), 'cape', 'my')[0][1]).toBe('၉ ရက်');
    expect(atlasMetrics(world('mars'), 'cape', 'ja')[0][1]).toBe('9日');
    for (const lang of LANGS)
      for (const base of BASES)
        for (const w of worlds) {
          const rows = atlasMetrics(w, base.id, lang);
          expect(rows).toHaveLength(4);
          expect(rows.flat().every((s) => s && !/undefined|NaN/.test(s))).toBe(true);
        }
  });
});

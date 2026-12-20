import { describe, expect, it } from 'vitest';
import { boardingChecks } from '../src/ui/boardingChecks';

const frame: Parameters<typeof boardingChecks>[0] = {
  active: true, lang: 'en', screen: 'confirm', currentBase: 'cape',
  confirmed: 'jezero', selected: 'jezero', refused: false, waitingRelease: false,
  entry: { canOpen: false, saved: null, journey: 'jezero' },
};

describe('boarding checks', () => {
  it('reports a live confirmation even when there is no scheduled flight number', () => {
    const result = boardingChecks({ ...frame, currentBase: 'kraken' });
    expect(result.ready).toBe(true);
    expect(result.checks.map(c => c.ok)).toEqual([true, true, true]);
  });

  it.each([null, 'missing'])('has no navigation from %s', currentBase => {
    const result = boardingChecks({ ...frame, currentBase });
    expect(result.checks.map(c => c.ok)).toEqual([false, false, false]);
    expect(result.ready).toBe(false);
  });

  it.each([null, 'cape', '@atlas-venus'])('rejects an unreachable destination %s', confirmed => {
    const result = boardingChecks({ ...frame, confirmed, selected: confirmed, entry: { ...frame.entry, journey: confirmed } });
    expect(result.checks.map(c => c.ok)).toEqual([true, false, false]);
    expect(result.ready).toBe(false);
  });

  it('requires the active mission to still own the selected destination', () => {
    const cases: Partial<typeof frame>[] = [
      { active: false }, { screen: 'select' }, { selected: 'kraken' }, { refused: true },
      { entry: { ...frame.entry, journey: null, saved: 'jezero' } },
      { entry: { ...frame.entry, journey: 'kraken' } },
    ];
    for (const change of cases) {
      const result = boardingChecks({ ...frame, ...change });
      expect(result.checks[2].ok).toBe(false);
      expect(result.ready).toBe(false);
    }
  });

  it.each(['en', 'ja', 'my'] as const)('shows the release instruction separately from route lock in %s', lang => {
    const held = boardingChecks({ ...frame, lang, waitingRelease: true });
    expect(held.ready).toBe(false);
    expect(held.checks.every(c => c.ok && c.label)).toBe(true);
    expect(held.status).not.toBe(boardingChecks({ ...frame, lang }).status);
  });
});

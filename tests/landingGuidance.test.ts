import { describe, expect, it } from 'vitest';
import { padIndicator } from '../src/ui/landingGuidance';
import { dockingParams, startDocking } from '../src/sim/docking';
import { landingTelemetry } from '../src/sim/landingTelemetry';

describe('landing guidance', () => {
  it('uses screen-right x and screen-down z, pointing back toward the pad', () => {
    expect(padIndicator(1, 0)).toEqual({ left: 80, top: 50, correction: '←' });
    expect(padIndicator(-1, -1).correction).toBe('↘');
    expect(padIndicator(0, 1).correction).toBe('↑');
    expect(padIndicator(0, -1).correction).toBe('↓');
    expect(padIndicator(-1, 0).correction).toBe('→');
  });
  it('keeps large offsets inside the dial while preserving their bearing', () => {
    expect(padIndicator(30, 40)).toEqual({ left: 77, top: 86, correction: '↖' });
  });
  it('distinguishes a miss, an aligned descent and confirmed contact', () => {
    const params = dockingParams(3.7);
    const state = startDocking(1);
    expect(landingTelemetry(state, params).alignment).toBe('aligned');
    expect(landingTelemetry({ ...state, outcome: 'missed', x: 1.2, alt: 0 }, params).alignment).toBe('missed');
    expect(landingTelemetry({ ...state, outcome: 'landed', alt: 0 }, params).alignment).toBe('touchdown');
  });
});

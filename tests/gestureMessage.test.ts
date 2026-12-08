import { describe, expect, it, vi } from 'vitest';
import { gestureMessage } from '../src/app/gestureMessage';
import { BODIES } from '../src/data/bodies';
import type { Intent } from '../src/intents';

const mars = BODIES.findIndex((b) => b.id === 'mars');
const en = { focus: mars, lang: 'en' as const };
const clock = (paused: boolean) => ({ paused });

describe('gestureMessage', () => {
  it('names the focused body for a switch, either way', () => {
    expect(gestureMessage({ type: 'next' }, en, clock(false))).toBe('✌️ detected → switching to Mars');
    expect(gestureMessage({ type: 'prev' }, en, clock(false))).toBe('✌️ detected → switching to Mars');
  });

  it('names the focused body for a select', () => {
    expect(gestureMessage({ type: 'select' }, en, clock(false))).toBe('☝️ selected → Mars');
  });

  it('says paused or resumed from the clock after the toggle', () => {
    expect(gestureMessage({ type: 'togglePause' }, en, clock(true))).toBe('✊ → paused');
    expect(gestureMessage({ type: 'togglePause' }, en, clock(false))).toBe('✊ → resumed');
  });

  it('speaks the app language', () => {
    const earth = BODIES.findIndex((b) => b.id === 'earth');
    const my = { focus: earth, lang: 'my' as const };
    expect(gestureMessage({ type: 'select' }, my, clock(false))).toBe(`☝️ ရွေးပြီး → ${BODIES[earth].name.my}`);
    expect(gestureMessage({ type: 'togglePause' }, my, clock(true))).toBe('✊ → ရပ်ထား');
  });

  it('says nothing for other intents, and reads the clock only for the pause toggle', () => {
    const paused = vi.fn(() => false);
    const watched = {
      get paused() {
        return paused();
      },
    };
    const others: Intent[] = [{ type: 'goldenHour' }, { type: 'next' }, { type: 'select', bodyId: 'mars' }];
    expect(gestureMessage(others[0], en, watched)).toBeNull();
    gestureMessage(others[1], en, watched);
    gestureMessage(others[2], en, watched);
    expect(paused).not.toHaveBeenCalled();
    gestureMessage({ type: 'togglePause' }, en, watched);
    expect(paused).toHaveBeenCalledTimes(1);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StampToast } from '../src/app/stampToast';

let owning = false;
let flashes: string[] = [];
let hides = 0;
const toast = () =>
  new StampToast({
    flash: (text) => flashes.push(text),
    hideFlash: () => hides++,
    owning: () => owning,
  });
const free = () => false;

beforeEach(() => {
  vi.useFakeTimers();
  owning = false;
  flashes = [];
  hides = 0;
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('StampToast', () => {
  it('shows a stamp at once while the picker is closed', () => {
    const s = toast();
    s.show('Jezero stamped');
    expect(flashes).toEqual(['Jezero stamped']);
  });

  it('holds a stamp that arrives while the picker owns the screen, and shows it once the picker closes', () => {
    const s = toast();
    owning = true;
    s.show('Jezero stamped');
    s.frame(true, free);
    expect(flashes).toEqual([]);
    expect(hides).toBe(0);
    owning = false;
    s.frame(false, free);
    expect(flashes).toEqual(['Jezero stamped']);
    s.frame(false, free);
    expect(flashes).toEqual(['Jezero stamped']); // shown once
  });

  it('takes back a stamp still showing when the picker opens within 1250 ms, and shows it again after', () => {
    const s = toast();
    s.show('Jezero stamped');
    vi.advanceTimersByTime(1249);
    owning = true;
    s.frame(true, free);
    expect(hides).toBe(1);
    s.frame(true, free);
    expect(hides).toBe(1); // taken down once
    owning = false;
    s.frame(false, free);
    expect(flashes).toEqual(['Jezero stamped', 'Jezero stamped']);
  });

  it('leaves a stamp alone once its 1250 ms have passed', () => {
    const s = toast();
    s.show('Jezero stamped');
    vi.advanceTimersByTime(1250);
    owning = true;
    s.frame(true, free);
    owning = false;
    s.frame(false, free);
    expect(hides).toBe(0);
    expect(flashes).toEqual(['Jezero stamped']);
  });

  it('a newer stamp restarts the 1250 ms, and an older timer never clears it', () => {
    const s = toast();
    s.show('Cape stamped');
    vi.advanceTimersByTime(1000);
    s.show('Jezero stamped');
    vi.advanceTimersByTime(1000); // past the first stamp's 1250 ms, within the second's
    s.frame(true, free);
    expect(hides).toBe(1);
    s.frame(false, free);
    expect(flashes).toEqual(['Cape stamped', 'Jezero stamped', 'Jezero stamped']);
  });

  it('waits while something else covers the screen, and reads that only while a stamp is held', () => {
    const s = toast();
    const blocked = vi.fn(() => true);
    s.frame(false, blocked);
    expect(blocked).not.toHaveBeenCalled(); // nothing held
    owning = true;
    s.show('Jezero stamped');
    s.frame(true, blocked);
    expect(blocked).not.toHaveBeenCalled(); // the picker is open
    owning = false;
    s.frame(false, blocked);
    s.frame(false, blocked);
    expect(blocked).toHaveBeenCalledTimes(2);
    expect(flashes).toEqual([]);
    blocked.mockReturnValue(false);
    s.frame(false, blocked);
    expect(flashes).toEqual(['Jezero stamped']);
  });

  it('a held stamp that shows while the picker has opened again is held again', () => {
    const s = toast();
    owning = true;
    s.show('Jezero stamped');
    s.frame(false, free); // the frame saw the picker closed, but it owns the screen again by the time the stamp shows
    expect(flashes).toEqual([]);
    owning = false;
    s.frame(false, free);
    expect(flashes).toEqual(['Jezero stamped']);
  });

  it('any other message ends the retention: the picker opening then takes nothing down', () => {
    const s = toast();
    s.show('Jezero stamped');
    s.plainFlash('Landed on Mars');
    expect(flashes).toEqual(['Jezero stamped', 'Landed on Mars']);
    owning = true;
    s.frame(true, free);
    owning = false;
    s.frame(false, free);
    expect(hides).toBe(0);
    expect(flashes).toEqual(['Jezero stamped', 'Landed on Mars']);
  });

  it('a plain message does not drop a stamp already held for the picker', () => {
    const s = toast();
    owning = true;
    s.show('Jezero stamped');
    s.plainFlash('Launch aborted');
    owning = false;
    s.frame(false, free);
    expect(flashes).toEqual(['Launch aborted', 'Jezero stamped']);
  });
});

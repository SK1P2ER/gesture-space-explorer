import { describe, expect, it } from 'vitest';
import { JOURNEY_ROUTE, MOON_ROUTE, type JourneyRoute } from '../src/app/journeyStatus';
import { BASES } from '../src/data/bases';
import { COPY, type CopyKey, copy, jstLabel, statusText } from '../src/ui/spaceport/copy';
import { flightStatus, portDepartures, sameFlights } from '../src/ui/spaceport/departureStatus';

const LANGS = ['en', 'ja', 'my'] as const;
const all = () => portDepartures(() => true);

describe('departures', () => {
  it('lists the app’s own flights that leave Tanegashima, never the arrivals', () => {
    expect(all().map(({ number, from, to }) => [number, from, to])).toEqual([
      ['SL-226', 'cape', 'jezero'],
      ['SL-228', 'cape', 'tranquility'],
    ]);
    for (const f of all()) expect(BASES.some((b) => b.id === f.to)).toBe(true);
  });

  it('asks the app about the exact route of each flight', () => {
    const asked: JourneyRoute[] = [];
    const list = portDepartures((route) => { asked.push(route); return route === MOON_ROUTE; });
    expect(asked).toEqual([JOURNEY_ROUTE, MOON_ROUTE]);
    expect(list.map((f) => f.available)).toEqual([false, true]);
  });

  it('derives the status from the app’s state', () => {
    const [mars, moon] = all();
    expect(flightStatus(mars, null, false)).toBe('ready');
    expect(flightStatus(mars, 'jezero', false)).toBe('reviewed');
    expect(flightStatus(moon, 'jezero', false)).toBe('ready');
    expect(flightStatus({ ...mars, available: false }, 'jezero', false)).toBe('closed');
    // While its pass opens, the app no longer offers the journey: still boarding.
    expect(flightStatus({ ...mars, available: false }, 'jezero', true)).toBe('boarding');
  });

  it('notices only a real change', () => {
    expect(sameFlights(all(), all())).toBe(true);
    expect(sameFlights(all(), portDepartures((r) => r === MOON_ROUTE))).toBe(false);
    expect(sameFlights(all(), all().slice(1))).toBe(false);
  });
});

describe('the clock', () => {
  it('is UTC+9 and rolls the day over', () => {
    expect(jstLabel(Date.UTC(2126, 3, 10, 3, 0), 'en')).toEqual({ time: '12:00 JST', date: 'Apr 10, 2126' });
    expect(jstLabel(Date.UTC(2126, 3, 10, 14, 59, 59), 'en')).toEqual({ time: '23:59 JST', date: 'Apr 10, 2126' });
    expect(jstLabel(Date.UTC(2126, 3, 10, 15, 0), 'en')).toEqual({ time: '00:00 JST', date: 'Apr 11, 2126' });
    expect(jstLabel(Date.UTC(2126, 11, 31, 15, 5), 'en')).toEqual({ time: '00:05 JST', date: 'Jan 1, 2127' });
  });

  it('holds before 1970 and before Japan had a standard time', () => {
    expect(jstLabel(Date.UTC(1969, 11, 31, 14, 59), 'en')).toEqual({ time: '23:59 JST', date: 'Dec 31, 1969' });
    expect(jstLabel(Date.UTC(1700, 0, 1, 0, 30), 'en').time).toBe('09:30 JST');
  });

  it('reads in Japanese and Burmese', () => {
    const ms = Date.UTC(2126, 3, 10, 15, 0);
    expect(jstLabel(ms, 'ja')).toEqual({ time: '00:00 JST', date: '2126年4月11日' });
    expect(jstLabel(ms, 'my')).toEqual({ time: '၀၀:၀၀ JST', date: '၂၁၂၆ ဧ ၁၁' });
  });
});

describe('copy', () => {
  it('has every text in three languages', () => {
    for (const key of Object.keys(COPY) as CopyKey[]) {
      for (const lang of LANGS) {
        expect(copy(key, lang).trim(), `${key} ${lang}`).not.toBe('');
        expect(copy(key, lang), `${key} ${lang}`).toBe(copy(key, lang).trim());
      }
    }
  });

  it('gives each status its own word, and says the flights are simulated', () => {
    for (const lang of LANGS) {
      expect(new Set((['ready', 'reviewed', 'boarding', 'closed'] as const).map((s) => statusText(s, lang))).size).toBe(4);
    }
    expect(copy('simulated', 'en')).toMatch(/simulated/i);
    expect(copy('simulated', 'ja')).toContain('シミュレーション');
    expect(copy('simulated', 'my')).toContain('သရုပ်ပြ');
  });
});

import { expect, it } from 'vitest';
import { flightHref, flightNumber, flights, readFlight } from '../src/app/flightLink';

it('round trips each public flight without personal data or automatic launch', () => {
  expect(new Set(flights.map(f => f.number)).size).toBe(4);
  for (const f of flights) for (const lang of ['en', 'my', 'ja']) {
    const url = new URL(flightHref(f.number, lang), 'https://example.test');
    expect([...url.searchParams.keys()]).toEqual(['base', 'flight', 'lang']);
    expect(url.searchParams.get('lang')).toBe(lang);
    expect(url.searchParams.get('base')).toBe(f.from === 'cape' ? 'tanegashima' : f.from);
    expect(readFlight(url.search, f.from)).toBe(f.route);
    expect(flightNumber(f.from, f.to)).toBe(f.number);
  }
});

it('ignores conflicting or unsupported routes', () => {
  const search = '?base=tanegashima&flight=SL-226';
  for (const extra of ['&base=cape', '&flight=SL-227', '&site=ground', '&view=horizon', '&body=mars'])
    expect(readFlight(search + extra, 'cape')).toBeUndefined();
  expect(readFlight(search, 'jezero')).toBeUndefined();
  expect(readFlight('?base=jezero&flight=unknown', 'jezero')).toBeUndefined();
  expect(flightNumber('jezero', 'kraken')).toBe('');
});

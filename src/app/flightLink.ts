import { JOURNEY_ROUTE, RETURN_ROUTE, MOON_ROUTE, MOON_RETURN_ROUTE } from './journeyStatus';

// Public route numbers are stable across languages. No passenger data in links.
export const flights = [
  { ...JOURNEY_ROUTE, number: 'SL-226', route: JOURNEY_ROUTE },
  { ...RETURN_ROUTE, number: 'SL-227', route: RETURN_ROUTE },
  { ...MOON_ROUTE, number: 'SL-228', route: MOON_ROUTE },
  { ...MOON_RETURN_ROUTE, number: 'SL-229', route: MOON_RETURN_ROUTE },
] as const;

export function flightNumber(from: string, to: string): string {
  return flights.find(f => f.from === from && f.to === to)?.number ?? '';
}

export function flightHref(number: string, lang: string): string {
  const flight = flights.find(f => f.number === number);
  if (!flight) throw new RangeError('Unknown flight');
  const base = flight.from === 'cape' ? 'tanegashima' : flight.from;
  return '/?' + new URLSearchParams({ base, flight: number, lang }).toString();
}

export function readFlight(search: string, base?: string) {
  const params = new URLSearchParams(search);
  if (params.getAll('flight').length !== 1 || params.getAll('base').length !== 1 ||
      ['site', 'view', 'body', 'journeySim'].some(key => params.has(key))) return;
  return flights.find(f => f.number === params.get('flight') && f.from === base)?.route;
}

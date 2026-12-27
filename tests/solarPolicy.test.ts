import { expect, it } from 'vitest';
import { handProfile } from '../src/tracking/handProfile';
import { wantsLiteModel } from '../src/tracking/liteModel';
import { solarSearch } from '../src/tracking/solarPolicy';

const android = 'Mozilla/5.0 (Linux; Android 10; K) Chrome/159 Mobile Safari/537.36';
const solar = '?lang=my&livingSun=v6';

it.each(['', '&ultra4k=live'])('uses Lite Auto with two hands for the Android V6 trial %s', suffix => {
  const effective = solarSearch(android, solar + suffix);
  const detector = new URLSearchParams(effective);
  expect(handProfile(android, effective)).toEqual({ redmi: true, single: false });
  expect(detector.get('handWorker')).toBe('auto');
  expect(detector.has('handCount')).toBe(false);
  expect(wantsLiteModel(effective)).toBe(true);
  expect(detector.get('lang')).toBe('my');
  expect(solarSearch(android, effective)).toBe(effective);
});

it.each(['Windows', 'iPhone Safari', 'iPad Safari', 'NotAndroid', ''])('leaves %s alone', ua => {
  expect(solarSearch(ua, solar)).toBe(solar);
});

it.each([
  '', '?livingSun=legacy', '?livingSun=v6&livingSun=v6', '?livingSun=legacy&livingSun=v6',
  ...['handCount=1', 'handCount=2', 'handWorker=gpu', 'handDelegate=cpu', 'handProfile=redmi',
    'handModel=full', 'handModel=', 'mobilePerf=off', 'mobilePerf=on&mobilePerf=off',
    'ultra4k=off', 'ultra4k=live&ultra4k=off'].map(flag => `${solar}&${flag}`),
])('retains raw legacy or explicitly configured query %s', search => {
  expect(solarSearch(android, search)).toBe(search);
});

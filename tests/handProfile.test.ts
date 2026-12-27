import { expect, it } from 'vitest';
import { handProfile } from '../src/tracking/handProfile';

const android = 'Mozilla/5.0 (Linux; Android 10; K) Chrome/159.0.0.0 Mobile Safari/537.36';
const query = '?ultra4k=live&handProfile=redmi&handWorker=gpu';

it('requires an explicit single-hand request on the Android trial', () => {
  expect(handProfile(android, `${query}&handCount=1`)).toEqual({ redmi: true, single: true });
  expect(handProfile(android, `${query.replace('gpu', 'cpu')}&handCount=1`)).toEqual({ redmi: true, single: true });
});

it.each(['', '&handCount=2', '&handCount=', '&handCount=0', '&handCount=01', '&handCount=1&handCount=2'])(
  'retains two hands for profile suffix %s', suffix => {
    expect(handProfile(android, query + suffix)).toEqual({ redmi: true, single: false });
  },
);

it.each([
  ['Windows', query],
  ['iPhone Safari', query],
  [android, '?ultra4k=live'],
  [android, '?handProfile=redmi'],
  [android, `${query}&mobilePerf=off`],
  [android, `${query}&handDelegate=cpu`],
  [android, `${query}&handProfile=other`],
])('leaves %s %s unchanged even with a single-hand flag', (ua, search) => {
  expect(handProfile(ua, `${search}&handCount=1`)).toEqual({ redmi: false, single: false });
});

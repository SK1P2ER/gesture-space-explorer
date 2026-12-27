/** Query opt-in only. The caller also checks the active mobile quality policy
 * and worker support. Never infer a phone model from a reduced Chrome UA. */
export function handProfile(ua: string, search: string) {
  const params = new URLSearchParams(search);
  const profiles = params.getAll('handProfile');
  const counts = params.getAll('handCount');
  const redmi = /\bAndroid\b/i.test(ua)
    && params.get('ultra4k') === 'live'
    && params.get('mobilePerf') !== 'off'
    && !params.has('handDelegate')
    && profiles.length === 1 && profiles[0] === 'redmi';
  // Duplicate or malformed count flags must never disable two-hand gestures.
  return { redmi, single: redmi && counts.length === 1 && counts[0] === '1' };
}

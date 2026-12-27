/**
 * Opt the Android Living Sun experiment into the existing CPU-first dual-hand
 * pipeline. Its detector profile requires the Live flag. The returned query is
 * internal to tracking and camera constraints. Never give it to UltraSession,
 * replace the address bar or persist it in a share link.
 */
export function solarSearch(ua: string, search: string): string {
  if (!/\bAndroid\b/i.test(ua)) return search;
  const params = new URLSearchParams(search);
  const suns = params.getAll('livingSun');
  if (suns.length !== 1 || suns[0] !== 'v6') return search;
  if (['handDelegate', 'handProfile', 'handWorker', 'handModel', 'handCount'].some(k => params.has(k))) return search;
  if (params.getAll('mobilePerf').includes('off')) return search;
  const ultra = params.getAll('ultra4k');
  if (ultra.length > 1 || (ultra.length === 1 && ultra[0] !== 'live')) return search;

  params.set('ultra4k', 'live');
  params.set('handProfile', 'redmi');
  params.set('handWorker', 'auto');
  params.set('handModel', 'lite');
  return `?${params.toString()}`;
}

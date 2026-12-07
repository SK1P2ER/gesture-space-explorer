import type { Lang } from '../data/bodies';

/** Canvas text never starts a web font download, and document.fonts.ready only waits for one already running: before a
 *  postcard draws Burmese, load the self-hosted Noto Sans Myanmar (one variable file, every weight). On failure the
 *  stack's system fonts draw it. */
export async function myanmarFontReady(lang: Lang): Promise<void> {
  if (lang !== 'my' || !document.fonts?.load) return;
  try {
    await document.fonts.load("16px 'Noto Sans Myanmar'", 'မ');
  } catch {
    // Offline or blocked: the fallback fonts in each stack.
  }
}

import { backoff, pause } from './assetQueue';

const STYLE = /Unable to preload CSS for (\S+)/;
/** Chrome, Firefox and Safari word a lost module differently. */
const LOST = /dynamically imported module|Importing a module script failed/i;

/** Asks for a lost style sheet again. Vite does so only once per page and would then show the code's parts without it. */
function addStyle(href: string): Promise<void> {
  for (const old of document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')) if (old.href === href) old.remove();
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.crossOrigin = ''; link.href = href;
    link.onload = () => resolve(); link.onerror = () => reject(new Error(`Unable to preload CSS for ${href}`));
    document.head.append(link);
  });
}

/** import() for code that comes later: lost on the way, it is asked for again, up to three times in all. */
export async function loadCode<T>(load: () => Promise<T>): Promise<T> {
  let style: string | undefined;
  for (let attempt = 1; ; attempt++) {
    try {
      if (style) await addStyle(style);
      return await load();
    } catch (error) {
      const message = String((error as Error)?.message);
      style = STYLE.exec(message)?.[1];
      if (attempt >= 3 || !(style || LOST.test(message))) throw error;
      await pause(backoff(attempt));
    }
  }
}

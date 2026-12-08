import { BODIES } from '../data/bodies';
import type { Intent } from '../intents';
import { tf } from '../ui/i18n';
import type { AppState } from './state';

/**
 * On-screen confirmation for discrete gesture events (after the intent is applied): the focused body's name for a
 * switch or a select, paused or resumed for the pause toggle, nothing for the rest. `clock.paused` is read only for
 * the pause toggle.
 */
export function gestureMessage(
  intent: Intent,
  state: Pick<AppState, 'focus' | 'lang'>,
  clock: { readonly paused: boolean },
): string | null {
  const vars = { name: BODIES[state.focus].name[state.lang] };
  switch (intent.type) {
    case 'next':
    case 'prev':
      return tf('flash.switch', state.lang, vars);
    case 'select':
      return tf('flash.select', state.lang, vars);
    case 'togglePause':
      return tf(clock.paused ? 'flash.paused' : 'flash.resumed', state.lang, vars);
    default:
      return null;
  }
}

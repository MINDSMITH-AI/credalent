import type { KeyboardEvent, MouseEvent } from 'react';

/** How soon a second tap still belongs to the first: the usual double-click time. */
const DOUBLE_TAP_MS = 500;

// One memory for the whole page: the first tap may be on another card, or on the button that opened this one.
// shortcut: two taps on different places within the window also count as one, so the second is pressed again;
// compare the two places if that is ever reported.
let touched = false;
let tappedAt = -Infinity;
let tappedBefore = -Infinity;
let undo = (_cancelled: number) => {};
globalThis.window?.addEventListener(
  'pointerdown',
  (e) => {
    // A second finger is no tap.
    if (!e.isPrimary) return;
    const before = [touched, tappedAt, tappedBefore] as const;
    const { pointerId } = e;
    undo = (cancelled) => {
      // Only its own cancel: a palm taken away must not forget the tap made after it.
      if (cancelled === pointerId) [touched, tappedAt, tappedBefore] = before;
    };
    // A finger or a pen.
    touched = e.pointerType === 'touch' || e.pointerType === 'pen';
    if (touched) [tappedBefore, tappedAt] = [tappedAt, e.timeStamp];
  },
  true,
);
// A scroll or a pinch takes the pointer away: it was no tap.
globalThis.window?.addEventListener('pointercancel', (e) => undo(e.pointerId), true);

/**
 * One gesture, one step (AIV-P1-767). For a button that applies and can take the place of the one that showed its
 * preview: the preview can answer before the gesture ends, and its second click, or a held key's repeat, is never the
 * confirmation. The browser counts a mouse's clicks (and Chromium a finger's) and marks a key's repeats. WebKit counts
 * each tap as the first, so a tap is also timed against the one before. A key's click counts 0 and is never held back.
 */
export function onePress(press?: () => void) {
  return {
    onKeyDown: (e: KeyboardEvent) => {
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
    },
    onClick: (e: MouseEvent) => {
      // The recorded tap is this click's own only if it is just behind it: a click without one is never held back.
      const tappedTwice = touched && e.timeStamp - tappedAt < DOUBLE_TAP_MS && tappedAt - tappedBefore < DOUBLE_TAP_MS;
      const again = e.detail > 1 || (e.detail === 1 && tappedTwice);
      // A submit button held back must not submit either.
      if (again) e.preventDefault();
      else press?.();
    },
  };
}

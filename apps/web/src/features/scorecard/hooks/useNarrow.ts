import { useSyncExternalStore } from 'react';

const QUERY = '(max-width: 1099px)';
const subscribe = (notify: () => void) => {
  const list = window.matchMedia(QUERY);
  list.addEventListener('change', notify);
  return () => list.removeEventListener('change', notify);
};
const none = () => () => {};

/** The one-column layout (AIV-P1-714): under 1100 px; the wide three zones where the browser cannot say (server, jsdom). */
export const useNarrow = () =>
  useSyncExternalStore(
    typeof window === 'undefined' || !window.matchMedia ? none : subscribe,
    () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(QUERY).matches : false),
    () => false,
  );

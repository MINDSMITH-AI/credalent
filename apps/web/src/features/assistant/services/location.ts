/** The candidate page's `?job=` (AIV-P1-043), read when the drawer asks: the shell renders above the page's params. */
export const jobParam = (): string | null => new URLSearchParams(window.location.search).get('job');

const ASK = 'credalent:ask';

/**
 * A page's suggested question (the shared Agent strip, AIV-P1-508) opens the Ask Credalent drawer and asks it there:
 * the drawer is the shell's, above the page, so the page reaches it by a window event, not by props.
 */
export const askCredalent = (question: string) => window.dispatchEvent(new CustomEvent(ASK, { detail: question }));

/** The drawer's side of askCredalent; returns the unsubscribe. */
export function onAskCredalent(ask: (question: string) => void) {
  const listener = (event: Event) => {
    if (event instanceof CustomEvent && typeof event.detail === 'string') ask(event.detail);
  };
  window.addEventListener(ASK, listener);
  return () => window.removeEventListener(ASK, listener);
}
